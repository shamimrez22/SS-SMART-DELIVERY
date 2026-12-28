import { readJsonSafe } from './http';
import { isBackendApiUnavailable, markBackendApiUnavailable } from './mediaUpload';

type RealtimeEventType =
  | 'settings'
  | 'products'
  | 'landingPages'
  | 'categories'
  | 'coupons'
  | 'offers'
  | 'ordersPing'
  | 'messagesPing';

type Listener = (payload: unknown) => void;

const listeners: Record<RealtimeEventType, Set<Listener>> = {
  settings: new Set(),
  products: new Set(),
  landingPages: new Set(),
  categories: new Set(),
  coupons: new Set(),
  offers: new Set(),
  ordersPing: new Set(),
  messagesPing: new Set(),
};

let source: EventSource | null = null;
let probeStarted = false;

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
  if (typeof window === 'undefined' || source || probeStarted) return;
  probeStarted = true;
  if (isBackendApiUnavailable()) return;
  void fetch('/api/health', { cache: 'no-store' })
    .then((res) => {
      const ct = (res.headers.get('content-type') || '').toLowerCase();
      if (res.status === 404 || res.status === 405 || res.status === 503 || ct.includes('text/html')) {
        markBackendApiUnavailable();
        return null;
      }
      return readJsonSafe<{ ok?: boolean }>(res);
    })
    .then((parsed) => {
      if (!parsed || !parsed.ok || !parsed.data?.ok || source) return;
      try {
        source = new EventSource('/api/store/events');
        attachEvent(source, 'settings');
        attachEvent(source, 'products');
        attachEvent(source, 'landingPages');
        attachEvent(source, 'categories');
        attachEvent(source, 'coupons');
        attachEvent(source, 'offers');
        attachEvent(source, 'ordersPing');
        attachEvent(source, 'messagesPing');
        source.onerror = () => {
          // Browser EventSource automatically reconnects
        };
      } catch {
        source = null;
      }
    })
    .catch(() => {
      // Static host without Express backend — Firestore live listeners handle real-time sync
    });
}

export function subscribeRealtimeEvent(type: RealtimeEventType, listener: Listener): () => void {
  ensureEventSource();
  listeners[type].add(listener);
  return () => {
    listeners[type].delete(listener);
  };
}
