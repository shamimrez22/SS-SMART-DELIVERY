type RealtimeEventType =
  | 'settings'
  | 'products'
  | 'landingPages'
  | 'categories'
  | 'coupons'
  | 'offers';

type Listener = (payload: unknown) => void;

const listeners: Record<RealtimeEventType, Set<Listener>> = {
  settings: new Set(),
  products: new Set(),
  landingPages: new Set(),
  categories: new Set(),
  coupons: new Set(),
  offers: new Set(),
};

let source: EventSource | null = null;

function attachEvent(es: EventSource, type: RealtimeEventType): void {
  es.addEventListener(type, (evt) => {
    try {
      const data = JSON.parse((evt as MessageEvent).data);
      listeners[type].forEach((fn) => fn(data));
    } catch {
      // Ignore malformed event
    }
  });
}

function ensureEventSource(): void {
  if (typeof window === 'undefined' || source) return;
  try {
    source = new EventSource('/api/store/events');
    attachEvent(source, 'settings');
    attachEvent(source, 'products');
    attachEvent(source, 'landingPages');
    attachEvent(source, 'categories');
    attachEvent(source, 'coupons');
    attachEvent(source, 'offers');
    source.onerror = () => {
      // Browser EventSource automatically reconnects
    };
  } catch {
    source = null;
  }
}

export function subscribeRealtimeEvent(type: RealtimeEventType, listener: Listener): () => void {
  ensureEventSource();
  listeners[type].add(listener);
  return () => {
    listeners[type].delete(listener);
  };
}
