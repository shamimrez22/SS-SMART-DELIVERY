// Dynamic Meta (Facebook) Pixel helper — uses Meta's official fbevents.js bootstrap,
// buffers early events until cloud siteSettings confirm the Pixel ID, and detects ad-blocker failures.

type FbqFn = ((...args: unknown[]) => void) & {
  callMethod?: (...args: unknown[]) => void;
  queue?: unknown[];
  push?: (...args: unknown[]) => void;
  loaded?: boolean;
  version?: string;
};

interface PendingPixelEvent {
  eventName: string;
  params?: Record<string, unknown>;
  options?: { eventID?: string };
  createdAt: number;
}

declare global {
  interface Window {
    fbq?: FbqFn;
    _fbq?: FbqFn;
    __btActiveFbPixelId?: string;
    __btInitializedFbPixelIds?: Record<string, true>;
    __btFbPixelScriptStatus?: 'idle' | 'loading' | 'loaded' | 'blocked';
    __btFbPixelInitialPageViewSent?: Record<string, true>;
  }
}

const PENDING_MAX = 30;
const PENDING_TTL_MS = 20_000;
let pendingEvents: PendingPixelEvent[] = [];

/**
 * Extracts a clean numeric Meta Pixel ID (5–25 digits) whether the user pastes
 * only digits ("123456789012345"), a full Meta Pixel snippet (fbq('init', '123...')),
 * or an Events Manager / noscript URL (?id=123...).
 */
export function extractFacebookPixelId(raw?: string): string {
  const input = String(raw || '').trim();
  if (!input) return '';

  const initMatch = input.match(/fbq\(\s*['"]init['"]\s*,\s*['"](\d{5,25})['"]/i);
  if (initMatch?.[1]) return initMatch[1];

  const urlMatch = input.match(/[?&]id=(\d{5,25})/i);
  if (urlMatch?.[1]) return urlMatch[1];

  const digits = input.replace(/[^\d]/g, '');
  return /^\d{5,25}$/.test(digits) ? digits : '';
}

export function isFacebookPixelActive(): boolean {
  return typeof window !== 'undefined' && Boolean(window.__btActiveFbPixelId && window.fbq);
}

export function isFacebookPixelScriptBlocked(): boolean {
  return typeof window !== 'undefined' && window.__btFbPixelScriptStatus === 'blocked';
}

function dispatchToFbq(
  pixelId: string,
  eventName: string,
  params?: Record<string, unknown>,
  options?: { eventID?: string }
): boolean {
  if (typeof window === 'undefined' || !window.fbq) return false;
  try {
    if (options?.eventID) {
      window.fbq('trackSingle', pixelId, eventName, params || {}, options);
    } else if (params) {
      window.fbq('trackSingle', pixelId, eventName, params);
    } else {
      window.fbq('trackSingle', pixelId, eventName);
    }
    return true;
  } catch {
    return false;
  }
}

function flushPendingEvents(pixelId: string): void {
  if (!pendingEvents.length) return;
  const now = Date.now();
  const toSend = pendingEvents.filter((ev) => now - ev.createdAt <= PENDING_TTL_MS);
  pendingEvents = [];
  for (const ev of toSend) {
    dispatchToFbq(pixelId, ev.eventName, ev.params, ev.options);
  }
}

function trackSingleEvent(
  eventName: string,
  params?: Record<string, unknown>,
  options?: { eventID?: string }
): boolean {
  if (typeof window === 'undefined') return false;
  if (!isFacebookPixelActive() || !window.__btActiveFbPixelId) {
    // Buffer early events (e.g. direct landing page ViewContent) until cloud settings arrive
    const now = Date.now();
    pendingEvents = pendingEvents.filter((ev) => now - ev.createdAt <= PENDING_TTL_MS);
    if (pendingEvents.length >= PENDING_MAX) pendingEvents.shift();
    pendingEvents.push({ eventName, params, options, createdAt: now });
    return false;
  }
  return dispatchToFbq(window.__btActiveFbPixelId, eventName, params, options);
}

function ensureFbqBootstrap(): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  if (!window.fbq) {
    // Exact official Meta Pixel bootstrap queue using `arguments`
    const fbq: FbqFn = function () {
      if (fbq.callMethod) {
        // eslint-disable-next-line prefer-rest-params
        fbq.callMethod.apply(fbq, arguments as unknown as unknown[]);
      } else {
        // eslint-disable-next-line prefer-rest-params
        fbq.queue?.push(arguments);
      }
    };
    fbq.push = fbq;
    fbq.loaded = true;
    fbq.version = '2.0';
    fbq.queue = [];
    window.fbq = fbq;
    if (!window._fbq) window._fbq = fbq;
  }

  const existingScript = document.querySelector('script[data-bt-fb-pixel="1"]');
  if (!existingScript) {
    window.__btFbPixelScriptStatus = 'loading';
    const script = document.createElement('script');
    script.async = true;
    script.src = 'https://connect.facebook.net/en_US/fbevents.js';
    script.setAttribute('data-bt-fb-pixel', '1');
    script.onload = () => {
      window.__btFbPixelScriptStatus = 'loaded';
    };
    script.onerror = () => {
      window.__btFbPixelScriptStatus = 'blocked';
    };
    document.head.appendChild(script);
  }
}

export function syncFacebookPixel(
  enabled: boolean,
  rawPixelId?: string,
  authoritative = false
): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  const pixelId = enabled ? extractFacebookPixelId(rawPixelId) : '';
  if (!pixelId) {
    window.__btActiveFbPixelId = undefined;
    if (authoritative) {
      pendingEvents = [];
    }
    return;
  }
  if (window.__btActiveFbPixelId === pixelId && window.fbq) {
    flushPendingEvents(pixelId);
    return;
  }

  try {
    ensureFbqBootstrap();
    if (!window.__btInitializedFbPixelIds) {
      window.__btInitializedFbPixelIds = {};
    }
    if (!window.__btFbPixelInitialPageViewSent) {
      window.__btFbPixelInitialPageViewSent = {};
    }
    window.__btActiveFbPixelId = pixelId;

    if (!window.__btInitializedFbPixelIds[pixelId]) {
      window.fbq?.('init', pixelId);
      window.__btInitializedFbPixelIds[pixelId] = true;
    }
    if (!window.__btFbPixelInitialPageViewSent[pixelId]) {
      window.fbq?.('trackSingle', pixelId, 'PageView');
      window.__btFbPixelInitialPageViewSent[pixelId] = true;
    }
    flushPendingEvents(pixelId);
  } catch {
    window.__btFbPixelScriptStatus = 'blocked';
  }
}

export function sendTestFacebookPixelEvent(): boolean {
  if (!isFacebookPixelActive() || !window.__btActiveFbPixelId) return false;
  return dispatchToFbq(window.__btActiveFbPixelId, 'PageView', undefined, {
    eventID: `test-${Date.now()}`,
  });
}

export function trackFbPageView(): void {
  trackSingleEvent('PageView');
}

export function trackFbViewContent(params: {
  id: string;
  name: string;
  price: number;
  category?: string;
}): void {
  trackSingleEvent('ViewContent', {
    content_ids: [params.id],
    content_name: params.name,
    content_type: 'product',
    content_category: params.category || undefined,
    value: Math.max(0, Number(params.price) || 0),
    currency: 'BDT',
  });
}

export function trackFbAddToCart(params: {
  id: string;
  name: string;
  price: number;
  quantity?: number;
}): void {
  const qty = Math.max(1, Number(params.quantity) || 1);
  trackSingleEvent('AddToCart', {
    content_ids: [params.id],
    content_name: params.name,
    content_type: 'product',
    value: Math.max(0, (Number(params.price) || 0) * qty),
    currency: 'BDT',
    num_items: qty,
  });
}

export function trackFbInitiateCheckout(params: {
  total: number;
  items: { productId: string; quantity: number }[];
}): void {
  if (!params.items.length) return;
  trackSingleEvent('InitiateCheckout', {
    content_ids: params.items.map((i) => i.productId),
    content_type: 'product',
    value: Math.max(0, Number(params.total) || 0),
    currency: 'BDT',
    num_items: params.items.reduce((sum, i) => sum + Math.max(1, Number(i.quantity) || 1), 0),
  });
}

export function trackFbPurchase(params: {
  orderId: string;
  total: number;
  items: { productId: string; quantity: number }[];
}): void {
  trackSingleEvent(
    'Purchase',
    {
      content_ids: params.items.map((i) => i.productId),
      content_type: 'product',
      value: Math.max(0, Number(params.total) || 0),
      currency: 'BDT',
      num_items: params.items.reduce((sum, i) => sum + Math.max(1, Number(i.quantity) || 1), 0),
      order_id: params.orderId,
    },
    { eventID: params.orderId }
  );
}

export function trackFbContact(channel?: string): void {
  trackSingleEvent('Contact', channel ? { content_name: channel } : undefined);
}
