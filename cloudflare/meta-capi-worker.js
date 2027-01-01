// Cloudflare Worker for Meta (Facebook) Conversions API (CAPI)
// Deploy in Cloudflare Workers (either as route `yourdomain/api/meta-capi/*` or standalone worker).
// Required Secrets / Env Vars in Cloudflare Dashboard -> Settings -> Variables and Secrets:
//   - META_CAPI_ACCESS_TOKEN   (Secret)  — from Meta Events Manager -> Settings -> Generate access token
//   - META_PIXEL_ID            (Text)    — e.g. 2193251097972914
// Optional Env Vars:
//   - ALLOWED_ORIGINS          (Text)    — comma-separated, e.g. https://ss-smart-delivery1.shopbd.workers.dev
//   - META_CAPI_TEST_EVENT_CODE (Text)   — e.g. TEST667 (remove after finishing tests!)
//   - META_GRAPH_API_VERSION   (Text)    — defaults to v21.0

const ALLOWED_EVENTS = new Set([
  'PageView',
  'ViewContent',
  'AddToCart',
  'InitiateCheckout',
  'Purchase',
  'Search',
  'Contact',
]);

const DEFAULT_ALLOWED_ORIGINS = [
  'https://ss-smart-delivery1.shopbd.workers.dev',
];

const ipHits = new Map();

function isRateLimited(ip) {
  const now = Date.now();
  if (ipHits.size > 5000) {
    for (const [k, v] of ipHits.entries()) {
      if (v.resetAt <= now) ipHits.delete(k);
    }
  }
  const cur = ipHits.get(ip);
  if (!cur || cur.resetAt <= now) {
    ipHits.set(ip, { count: 1, resetAt: now + 60_000 });
    return false;
  }
  if (cur.count >= 40) return true;
  cur.count += 1;
  return false;
}

function getAllowedOrigins(env) {
  const raw = String(env.ALLOWED_ORIGINS || '').trim();
  const list = raw
    ? raw.split(',').map((s) => s.trim().replace(/\/+$/, '')).filter(Boolean)
    : DEFAULT_ALLOWED_ORIGINS;
  return new Set(list);
}

function isDisallowedSourceHost(urlStr) {
  try {
    const parsed = new URL(urlStr);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return true;
    const host = parsed.hostname.toLowerCase();
    return (
      !host ||
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '0.0.0.0' ||
      host === '[::1]' ||
      host.endsWith('.run.app') ||
      host.endsWith('.googleusercontent.com') ||
      host.endsWith('.local') ||
      host.startsWith('ais-dev-') ||
      host.startsWith('ais-pre-')
    );
  } catch {
    return true;
  }
}

async function sha256Hex(value) {
  const bytes = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function normalizeBdPhoneForMeta(raw) {
  const map = { '০': '0', '১': '1', '২': '2', '৩': '3', '৪': '4', '৫': '5', '৬': '6', '৭': '7', '৮': '8', '৯': '9' };
  const digits = String(raw || '').replace(/[০-৯]/g, (c) => map[c] || c).replace(/\D/g, '');
  let local = digits;
  if (digits.startsWith('8801') && digits.length === 13) local = digits.slice(2);
  else if (digits.startsWith('008801') && digits.length === 15) local = digits.slice(4);
  if (!/^01[3-9]\d{8}$/.test(local)) return '';
  if (/^(\d)\1{7}$/.test(local.slice(3))) return '';
  return `88${local}`;
}

function corsHeaders(origin) {
  const headers = {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  };
  if (origin) {
    headers['Access-Control-Allow-Origin'] = origin;
    headers['Access-Control-Allow-Methods'] = 'POST, OPTIONS';
    headers['Access-Control-Allow-Headers'] = 'Content-Type';
    headers['Vary'] = 'Origin';
  }
  return headers;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const origin = (request.headers.get('Origin') || '').replace(/\/+$/, '');
    const allowedOrigins = getAllowedOrigins(env);
    const originAllowed = !origin || allowedOrigins.has(origin) || origin === url.origin;
    const responseOrigin = origin && originAllowed ? origin : '';

    if (request.method === 'OPTIONS') {
      if (!originAllowed) {
        return new Response(JSON.stringify({ ok: false, error: 'Origin not allowed' }), {
          status: 403,
          headers: corsHeaders(''),
        });
      }
      return new Response(null, { status: 204, headers: corsHeaders(responseOrigin) });
    }

    if (url.pathname !== '/api/meta-capi/event' && url.pathname !== '/') {
      return new Response(JSON.stringify({ ok: false, error: 'Not found' }), {
        status: 404,
        headers: corsHeaders(responseOrigin),
      });
    }

    if (request.method !== 'POST') {
      return new Response(JSON.stringify({ ok: false, error: 'Method not allowed' }), {
        status: 405,
        headers: corsHeaders(responseOrigin),
      });
    }

    if (!originAllowed) {
      return new Response(JSON.stringify({ ok: false, error: 'Origin not allowed' }), {
        status: 403,
        headers: corsHeaders(''),
      });
    }

    const clientIp =
      request.headers.get('CF-Connecting-IP') ||
      String(request.headers.get('X-Forwarded-For') || '').split(',')[0].trim() ||
      '';
    if (isRateLimited(clientIp || 'unknown')) {
      return new Response(JSON.stringify({ ok: false, error: 'Too many requests' }), {
        status: 429,
        headers: corsHeaders(responseOrigin),
      });
    }

    const pixelId = String(env.META_PIXEL_ID || '').replace(/\D/g, '');
    const accessToken = String(env.META_CAPI_ACCESS_TOKEN || '').trim();
    if (!/^\d{5,25}$/.test(pixelId) || !accessToken) {
      return new Response(JSON.stringify({ ok: false, configured: false }), {
        status: 503,
        headers: corsHeaders(responseOrigin),
      });
    }

    let body;
    try {
      const text = await request.text();
      if (text.length > 16_384) {
        return new Response(JSON.stringify({ ok: false, error: 'Payload too large' }), {
          status: 413,
          headers: corsHeaders(responseOrigin),
        });
      }
      body = JSON.parse(text || '{}');
    } catch {
      return new Response(JSON.stringify({ ok: false, error: 'Invalid JSON' }), {
        status: 400,
        headers: corsHeaders(responseOrigin),
      });
    }

    const eventName = String(body.event_name || '').trim();
    const eventId = String(body.event_id || '').trim().slice(0, 120);
    const sourceUrl = String(body.event_source_url || '').trim().slice(0, 1000);

    if (!ALLOWED_EVENTS.has(eventName) || !eventId || !sourceUrl || isDisallowedSourceHost(sourceUrl)) {
      return new Response(JSON.stringify({ ok: false, error: 'Invalid event payload' }), {
        status: 400,
        headers: corsHeaders(responseOrigin),
      });
    }

    const rawCustom = body.custom_data && typeof body.custom_data === 'object' ? body.custom_data : {};
    const customData = {};
    if (eventName === 'Purchase' || eventName === 'InitiateCheckout' || eventName === 'AddToCart' || eventName === 'ViewContent') {
      const value = Math.round(Number(rawCustom.value || 0));
      if (!Number.isFinite(value) || value <= 0 || value > 50_000_000) {
        return new Response(JSON.stringify({ ok: false, error: 'Invalid value' }), {
          status: 400,
          headers: corsHeaders(responseOrigin),
        });
      }
      customData.value = value;
      customData.currency = 'BDT';
      customData.content_type = 'product';
      if (Array.isArray(rawCustom.content_ids)) {
        const ids = rawCustom.content_ids.map((x) => String(x || '').trim().slice(0, 80)).filter(Boolean).slice(0, 50);
        if (ids.length) customData.content_ids = ids;
      }
      if (Array.isArray(rawCustom.contents)) {
        const contents = rawCustom.contents
          .slice(0, 50)
          .map((item) => {
            const id = String(item?.id || '').trim().slice(0, 80);
            const qty = Math.max(1, Math.min(999, Math.round(Number(item?.quantity || 1))));
            const price = item?.item_price !== undefined ? Math.max(0, Math.round(Number(item.item_price || 0))) : undefined;
            if (!id) return null;
            return price !== undefined ? { id, quantity: qty, item_price: price } : { id, quantity: qty };
          })
          .filter(Boolean);
        if (contents.length) customData.contents = contents;
      }
      if (eventName === 'Purchase') {
        if (!customData.content_ids?.length) {
          return new Response(JSON.stringify({ ok: false, error: 'Missing order items' }), {
            status: 400,
            headers: corsHeaders(responseOrigin),
          });
        }
        customData.order_id = String(rawCustom.order_id || eventId).trim().slice(0, 120);
      }
      if (typeof rawCustom.num_items === 'number' && Number.isFinite(rawCustom.num_items)) {
        customData.num_items = Math.max(1, Math.min(999, Math.round(rawCustom.num_items)));
      }
      if (typeof rawCustom.content_name === 'string' && rawCustom.content_name.trim()) {
        customData.content_name = rawCustom.content_name.trim().slice(0, 180);
      }
      if (typeof rawCustom.content_category === 'string' && rawCustom.content_category.trim()) {
        customData.content_category = rawCustom.content_category.trim().slice(0, 120);
      }
    } else if (eventName === 'Search' && typeof rawCustom.search_string === 'string') {
      customData.search_string = rawCustom.search_string.trim().slice(0, 120);
    } else if (typeof rawCustom.content_name === 'string' && rawCustom.content_name.trim()) {
      customData.content_name = rawCustom.content_name.trim().slice(0, 120);
    }

    const rawUser = body.user_data && typeof body.user_data === 'object' ? body.user_data : {};
    const userData = {};
    if (clientIp && clientIp !== 'unknown') userData.client_ip_address = clientIp;
    const ua = request.headers.get('User-Agent') || '';
    if (ua) userData.client_user_agent = ua.slice(0, 500);
    if (typeof rawUser.fbp === 'string' && /^fb\.\d+\.\d+\.[A-Za-z0-9._-]+$/.test(rawUser.fbp.trim())) {
      userData.fbp = rawUser.fbp.trim().slice(0, 200);
    }
    if (typeof rawUser.fbc === 'string' && /^fb\.\d+\.\d+\.[A-Za-z0-9._-]+$/.test(rawUser.fbc.trim())) {
      userData.fbc = rawUser.fbc.trim().slice(0, 250);
    }
    const phoneNorm = normalizeBdPhoneForMeta(rawUser.phone);
    if (phoneNorm) userData.ph = [await sha256Hex(phoneNorm)];
    const emailNorm = String(rawUser.email || '').trim().toLowerCase();
    if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailNorm)) {
      userData.em = [await sha256Hex(emailNorm)];
    }
    const fullName = String(rawUser.name || '').trim().toLowerCase().replace(/\s+/g, ' ');
    if (fullName) {
      const parts = fullName.split(' ');
      if (parts[0]) userData.fn = [await sha256Hex(parts[0])];
      if (parts.length > 1) userData.ln = [await sha256Hex(parts.slice(1).join(' '))];
    }
    const cityNorm = String(rawUser.city || '').trim().toLowerCase().replace(/[^a-z\u0980-\u09ff]/g, '');
    if (cityNorm) userData.ct = [await sha256Hex(cityNorm)];
    userData.country = [await sha256Hex('bd')];

    const eventPayload = {
      event_name: eventName,
      event_time: Math.floor(Date.now() / 1000),
      event_id: eventId,
      event_source_url: sourceUrl,
      action_source: 'website',
      user_data: userData,
      custom_data: customData,
    };

    const metaBody = { data: [eventPayload] };
    const testCode = String(env.META_CAPI_TEST_EVENT_CODE || '').trim();
    if (testCode) metaBody.test_event_code = testCode;

    const apiVersion = /^v\d+\.\d+$/.test(String(env.META_GRAPH_API_VERSION || ''))
      ? String(env.META_GRAPH_API_VERSION)
      : 'v21.0';
    const endpoint = `https://graph.facebook.com/${apiVersion}/${pixelId}/events?access_token=${encodeURIComponent(accessToken)}`;

    try {
      const metaRes = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(metaBody),
      });
      if (!metaRes.ok) {
        return new Response(JSON.stringify({ ok: false, status: metaRes.status }), {
          status: 502,
          headers: corsHeaders(responseOrigin),
        });
      }
      const metaJson = await metaRes.json().catch(() => ({}));
      return new Response(
        JSON.stringify({ ok: true, events_received: metaJson.events_received ?? 1 }),
        { status: 200, headers: corsHeaders(responseOrigin) }
      );
    } catch {
      return new Response(JSON.stringify({ ok: false, error: 'Upstream error' }), {
        status: 502,
        headers: corsHeaders(responseOrigin),
      });
    }
  },
};
