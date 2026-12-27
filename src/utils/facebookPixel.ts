// Dynamic Meta (Facebook) Pixel helper — loads safely only when enabled with a valid numeric Pixel ID.

type FbqFn = ((...args: unknown[]) => void) & {
  callMethod?: (...args: unknown[]) => void;
  queue?: unknown[][];
  push?: (...args: unknown[]) => void;
  loaded?: boolean;
  version?: string;
};

declare global {
  interface Window {
    fbq?: FbqFn;
    _fbq?: FbqFn;
    __btActiveFbPixelId?: string;
    __btInitializedFbPixelIds?: Record<string, true>;
  }
}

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

function trackSingleEvent(
  eventName: string,
  params?: Record<string, unknown>,
  options?: { eventID?: string }
): boolean {
  if (!isFacebookPixelActive() || !window.__btActiveFbPixelId) return false;
  try {
    const pixelId = window.__btActiveFbPixelId;
    if (options?.eventID) {
      window.fbq?.('trackSingle', pixelId, eventName, params || {}, options);
    } else if (params) {
      window.fbq?.('trackSingle', pixelId, eventName, params);
    } else {
      window.fbq?.('trackSingle', pixelId, eventName);
    }
    return true;
  } catch {
    return false;
  }
}

export function syncFacebookPixel(enabled: boolean, rawPixelId?: string): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  const pixelId = enabled ? extractFacebookPixelId(rawPixelId) : '';
  if (!pixelId) {
    window.__btActiveFbPixelId = undefined;
    return;
  }
  if (window.__btActiveFbPixelId === pixelId && window.fbq) {
    return;
  }

  try {
    if (!window.fbq) {
      const fbq: FbqFn = function (...args: unknown[]) {
        if (fbq.callMethod) {
          fbq.callMethod(...args);
        } else {
          fbq.queue?.push(args);
        }
      };
      fbq.push = fbq;
      fbq.loaded = true;
      fbq.version = '2.0';
      fbq.queue = [];
      window.fbq = fbq;
      window._fbq = fbq;

      const existingScript = document.querySelector('script[data-bt-fb-pixel="1"]');
      if (!existingScript) {
        const script = document.createElement('script');
        script.async = true;
        script.src = 'https://connect.facebook.net/en_US/fbevents.js';
        script.setAttribute('data-bt-fb-pixel', '1');
        document.head.appendChild(script);
      }
    }

    if (!window.__btInitializedFbPixelIds) {
      window.__btInitializedFbPixelIds = {};
    }
    window.__btActiveFbPixelId = pixelId;

    if (!window.__btInitializedFbPixelIds[pixelId]) {
      window.fbq('init', pixelId);
      window.__btInitializedFbPixelIds[pixelId] = true;
    }
    window.fbq('trackSingle', pixelId, 'PageView');
  } catch {
    // Ignore blocked script errors
  }
}

export function sendTestFacebookPixelEvent(): boolean {
  return trackSingleEvent('PageView', undefined, { eventID: `test-${Date.now()}` });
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
