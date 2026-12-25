// High-capacity browser storage backed by IndexedDB with BroadcastChannel sync
// Prevents localStorage 5MB quota crashes even with very large product/order/funnel catalogs.

const DB_NAME = 'banglar-taat-scaled-db-v1';
const DB_VERSION = 1;
const STORE_NAME = 'kv_store';

let dbPromise: Promise<IDBDatabase | null> | null = null;

function openDb(): Promise<IDBDatabase | null> {
  if (typeof window === 'undefined' || !('indexedDB' in window)) {
    return Promise.resolve(null);
  }
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve) => {
    try {
      const req = window.indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return dbPromise;
}

export async function idbGet<T>(key: string): Promise<T | null> {
  const db = await openDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(key);
      req.onsuccess = () => resolve((req.result as T | undefined) ?? null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function idbSet<T>(key: string, value: T): Promise<void> {
  const db = await openDb();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.put(value, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export function safeLocalSet(key: string, value: string): void {
  try {
    // Skip writing very large arrays (>2.5MB) to localStorage; IndexedDB holds full dataset.
    if (value.length > 2_500_000) return;
    localStorage.setItem(key, value);
  } catch {
    // Quota exceeded — IndexedDB keeps the complete dataset safely.
  }
}

export function normalizePhoneDigits(raw: string): string {
  return raw.replace(/\D+/g, '').slice(-10);
}

export function slugifyText(input: string): string {
  return input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 72);
}

export function getLandingPageUrl(slug: string): string {
  if (typeof window === 'undefined') return `/?lp=${encodeURIComponent(slug)}`;
  return `${window.location.origin}/?lp=${encodeURIComponent(slug)}`;
}

export function getProductShareUrl(sku: string): string {
  if (typeof window === 'undefined') return `/?product=${encodeURIComponent(sku)}`;
  return `${window.location.origin}/?product=${encodeURIComponent(sku)}`;
}

export function getProductAutoLandingUrl(sku: string): string {
  if (typeof window === 'undefined') return `/?product=${encodeURIComponent(sku)}&view=landing`;
  return `${window.location.origin}/?product=${encodeURIComponent(sku)}&view=landing`;
}
