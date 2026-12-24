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
  }
}

function sanitizePixelId(raw?: string): string {
  const digits = String(raw || '').replace(/[^\d]/g, '');
  return /^\d{5,25}$/.test(digits) ? digits : '';
}

function isPixelActive(): boolean {
  return typeof window !== 'undefined' && Boolean(window.__btActiveFbPixelId && window.fbq);
}

export function syncFacebookPixel(enabled: boolean, rawPixelId?: string): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  const pixelId = enabled ? sanitizePixelId(rawPixelId) : '';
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

    window.__btActiveFbPixelId = pixelId;
    window.fbq('init', pixelId);
    window.fbq('track', 'PageView');
  } catch {
    // Ignore blocked script errors
  }
}

export function trackFbPageView(): void {
  if (!isPixelActive()) return;
  try {
    window.fbq?.('track', 'PageView');
  } catch {
    // ignore
  }
}

export function trackFbViewContent(params: {
  id: string;
  name: string;
  price: number;
  category?: string;
}): void {
  if (!isPixelActive()) return;
  try {
    window.fbq?.('track', 'ViewContent', {
      content_ids: [params.id],
      content_name: params.name,
      content_type: 'product',
      content_category: params.category || undefined,
      value: Math.max(0, Number(params.price) || 0),
      currency: 'BDT',
    });
  } catch {
    // ignore
  }
}

export function trackFbAddToCart(params: {
  id: string;
  name: string;
  price: number;
  quantity?: number;
}): void {
  if (!isPixelActive()) return;
  try {
    const qty = Math.max(1, Number(params.quantity) || 1);
    window.fbq?.('track', 'AddToCart', {
      content_ids: [params.id],
      content_name: params.name,
      content_type: 'product',
      value: Math.max(0, (Number(params.price) || 0) * qty),
      currency: 'BDT',
      num_items: qty,
    });
  } catch {
    // ignore
  }
}

export function trackFbPurchase(params: {
  orderId: string;
  total: number;
  items: { productId: string; quantity: number }[];
}): void {
  if (!isPixelActive()) return;
  try {
    window.fbq?.('track', 'Purchase', {
      content_ids: params.items.map((i) => i.productId),
      content_type: 'product',
      value: Math.max(0, Number(params.total) || 0),
      currency: 'BDT',
      num_items: params.items.reduce((sum, i) => sum + Math.max(1, Number(i.quantity) || 1), 0),
      order_id: params.orderId,
    });
  } catch {
    // ignore
  }
}

export function trackFbContact(channel?: string): void {
  if (!isPixelActive()) return;
  try {
    window.fbq?.('track', 'Contact', channel ? { content_name: channel } : undefined);
  } catch {
    // ignore
  }
}
