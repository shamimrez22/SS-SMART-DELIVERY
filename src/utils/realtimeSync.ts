type RealtimeEventType = 'settings' | 'products' | 'landingPages';

type Listener = (payload: unknown) => void;

const listeners: Record<RealtimeEventType, Set<Listener>> = {
  settings: new Set(),
  products: new Set(),
  landingPages: new Set(),
};

let source: EventSource | null = null;

function ensureEventSource(): void {
  if (typeof window === 'undefined' || source) return;
  try {
    source = new EventSource('/api/store/events');
    source.addEventListener('settings', (evt) => {
      try {
        const data = JSON.parse((evt as MessageEvent).data);
        listeners.settings.forEach((fn) => fn(data));
      } catch {
        // Ignore malformed event
      }
    });
    source.addEventListener('products', (evt) => {
      try {
        const data = JSON.parse((evt as MessageEvent).data);
        listeners.products.forEach((fn) => fn(data));
      } catch {
        // Ignore malformed event
      }
    });
    source.addEventListener('landingPages', (evt) => {
      try {
        const data = JSON.parse((evt as MessageEvent).data);
        listeners.landingPages.forEach((fn) => fn(data));
      } catch {
        // Ignore malformed event
      }
    });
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
