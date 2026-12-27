import type { Product, ProductReview } from '../types';
import { LIVE_SNAPSHOT } from '../defaults/liveSnapshot';
import {
  deleteProductFromFirestore,
  saveProductToFirestore,
  saveStoreMetaToFirestore,
  subscribeLiveProductsFromFirestore,
  subscribeLiveStoreMetaFromFirestore,
} from './firebase';
import {
  attachStoreWakeupSync,
  bumpLocalKnownVersionsNow,
  checkBootMetaChanged,
  consumeBootProducts,
  onStoreVersionWakeChange,
} from './firestoreBoot';
import { idbGet, idbSet, safeLocalSet } from './scaledStore';

export const PRODUCTS_STORAGE_KEY = 'bt-products-v2';
const PRODUCTS_FAST_CACHE_KEY = 'bt-products-top-v1';
export const PRODUCTS_UPDATED_EVENT = 'bt-products-updated';
export const PRODUCTS_READY_EVENT = 'bt-products-ready';

let memoryCache: Product[] | null = null;
let hydratedFromIdb = false;
let hydratedFromBoot = false;
let realtimeAttached = false;
let cloudProductsAuthoritative = false;
let cloudProductsSyncedFlag = false;
let liveProductsResolved = false;
let lastCloudProducts: Product[] | null = null;
const preloadedUrls = new Set<string>();

export function preloadImageUrls(urls: (string | undefined | null)[], limitCount = 24): Promise<void> {
  if (typeof window === 'undefined') return Promise.resolve();
  const targets: string[] = [];
  for (let i = 0; i < urls.length && targets.length < limitCount; i += 1) {
    const raw = (urls[i] || '').trim();
    if (!raw || preloadedUrls.has(raw)) continue;
    if (/^(javascript|vbscript):/i.test(raw)) continue;
    if (/^data:image\//i.test(raw)) continue;
    preloadedUrls.add(raw);
    targets.push(raw);
  }
  if (targets.length === 0) return Promise.resolve();

  const tasks = targets.map(
    (src) =>
      new Promise<void>((resolve) => {
        const img = new Image();
        img.decoding = 'async';
        img.referrerPolicy = 'no-referrer';
        const done = () => resolve();
        img.onload = done;
        img.onerror = done;
        img.src = src;
        if (img.complete) resolve();
      })
  );

  return Promise.race([
    Promise.all(tasks).then(() => undefined),
    new Promise<void>((resolve) => {
      window.setTimeout(resolve, 1400);
    }),
  ]);
}

function markProductsResolved(): void {
  if (liveProductsResolved) return;
  liveProductsResolved = true;
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(PRODUCTS_READY_EVENT));
  }
}

export function hasLiveProductsResolved(): boolean {
  return liveProductsResolved || LIVE_SNAPSHOT.products.length > 0 || hasPersistedProductCache();
}

export function applyAuthoritativeProducts(next: Product[]): void {
  const sorted = [...next].sort(
    (a, b) => (Date.parse(b.createdAt || '') || 0) - (Date.parse(a.createdAt || '') || 0)
  );
  cloudProductsAuthoritative = true;
  markProductsResolved();
  persistAndEmit(sorted);
}

function writeFastTopCache(next: Product[]): void {
  try {
    const fastSlice: Product[] = [];
    let runningBytes = 2;
    const budgetBytes = 1_800_000;
    const maxItems = Math.min(next.length, 18);
    for (let i = 0; i < maxItems; i += 1) {
      const p = next[i];
      const entry = JSON.stringify(p);
      if (fastSlice.length > 0 && runningBytes + entry.length + 1 > budgetBytes) break;
      if (entry.length > budgetBytes) continue;
      fastSlice.push(p);
      runningBytes += entry.length + 1;
    }
    if (fastSlice.length > 0) {
      safeLocalSet(PRODUCTS_FAST_CACHE_KEY, JSON.stringify(fastSlice));
    } else {
      localStorage.removeItem(PRODUCTS_FAST_CACHE_KEY);
    }
  } catch {
    // Ignore storage quota issues
  }
}

function persistAndEmit(next: Product[]): void {
  memoryCache = next;
  void preloadImageUrls(next.slice(0, 18).map((p) => p.image), 18);
  void idbSet(PRODUCTS_STORAGE_KEY, next);
  try {
    if (next.length === 0) {
      safeLocalSet(PRODUCTS_STORAGE_KEY, '[]');
      localStorage.removeItem(PRODUCTS_FAST_CACHE_KEY);
    } else {
      const serialized = next.length <= 120 ? JSON.stringify(next) : '';
      if (serialized && serialized.length < 1_500_000) {
        safeLocalSet(PRODUCTS_STORAGE_KEY, serialized);
        localStorage.removeItem(PRODUCTS_FAST_CACHE_KEY);
      } else {
        localStorage.removeItem(PRODUCTS_STORAGE_KEY);
        writeFastTopCache(next);
      }
    }
  } catch {
    // Rely on IndexedDB + cloud sync
  }
  window.dispatchEvent(new CustomEvent(PRODUCTS_UPDATED_EVENT, { detail: next }));
}

function readInitialSync(): Product[] {
  if (memoryCache) return memoryCache;
  try {
    const raw = localStorage.getItem(PRODUCTS_STORAGE_KEY);
    if (raw !== null) {
      const parsed = JSON.parse(raw);
      memoryCache = Array.isArray(parsed) ? (parsed as Product[]) : [];
      return memoryCache;
    }
    const fastRaw = localStorage.getItem(PRODUCTS_FAST_CACHE_KEY);
    if (fastRaw) {
      const parsedFast = JSON.parse(fastRaw);
      memoryCache = Array.isArray(parsedFast) ? (parsedFast as Product[]) : [];
      return memoryCache;
    }
    memoryCache = LIVE_SNAPSHOT.products;
    return memoryCache;
  } catch {
    memoryCache = LIVE_SNAPSHOT.products;
    return memoryCache;
  }
}

export function hasPersistedProductCache(): boolean {
  if (LIVE_SNAPSHOT.products.length > 0) return true;
  if (typeof window === 'undefined') return false;
  try {
    const raw = localStorage.getItem(PRODUCTS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) return true;
    }
    const fastRaw = localStorage.getItem(PRODUCTS_FAST_CACHE_KEY);
    if (fastRaw) {
      const parsedFast = JSON.parse(fastRaw);
      if (Array.isArray(parsedFast) && parsedFast.length > 0) return true;
    }
    return false;
  } catch {
    return false;
  }
}

function mergeWithExistingDetails(incoming: Product[]): Product[] {
  const existing = readInitialSync();
  if (existing.length === 0) return incoming;
  const byId = new Map(existing.map((p) => [p.id, p]));
  return incoming.map((p) => {
    const prev = byId.get(p.id);
    if (!prev) return p;
    return {
      ...p,
      description: p.description || prev.description,
      descriptionEn: p.descriptionEn || prev.descriptionEn,
      careInstructions: p.careInstructions || prev.careInstructions,
      gallery: p.gallery?.length ? p.gallery : prev.gallery,
    };
  });
}

export function hydrateProductsFromDB(): void {
  if (!hydratedFromIdb && typeof window !== 'undefined') {
    hydratedFromIdb = true;
    let explicitlyEmpty = false;
    try {
      const raw = localStorage.getItem(PRODUCTS_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length === 0) explicitlyEmpty = true;
      }
    } catch {
      // ignore
    }
    void idbGet<Product[]>(PRODUCTS_STORAGE_KEY).then((stored) => {
      if (
        !explicitlyEmpty &&
        Array.isArray(stored) &&
        stored.length > 0 &&
        !cloudProductsAuthoritative
      ) {
        memoryCache = stored;
        void preloadImageUrls(stored.slice(0, 18).map((p) => p.image), 18);
        window.dispatchEvent(new CustomEvent(PRODUCTS_UPDATED_EVENT, { detail: stored }));
      }
    });
  }

  // Only hit REST products query if live storeMeta is newer than our baked 0ms snapshot
  if (!hydratedFromBoot && typeof window !== 'undefined') {
    hydratedFromBoot = true;
    void checkBootMetaChanged().then(({ metaChanged }) => {
      if (!metaChanged || cloudProductsAuthoritative) return;
      return consumeBootProducts().then((bootProducts) => {
        if (bootProducts === null || cloudProductsAuthoritative) return;
        const merged = mergeWithExistingDetails(bootProducts);
        persistAndEmit(merged);
        markProductsResolved();
      });
    });
  }

  if (!realtimeAttached && typeof window !== 'undefined') {
    realtimeAttached = true;
    attachStoreWakeupSync();

    // Shared singleton storeMeta listener — syncs even when the very last product is deleted
    subscribeLiveStoreMetaFromFirestore((meta) => {
      if (meta.productsSynced === true) {
        cloudProductsSyncedFlag = true;
        if (lastCloudProducts !== null) {
          cloudProductsAuthoritative = true;
          persistAndEmit(lastCloudProducts);
          markProductsResolved();
        }
      }
    });

    // Live real-time Firestore stream across ALL browsers & devices
    subscribeLiveProductsFromFirestore((remoteProducts, hasDocs, serverConfirmed) => {
      const sorted = [...remoteProducts].sort(
        (a, b) => (Date.parse(b.createdAt || '') || 0) - (Date.parse(a.createdAt || '') || 0)
      );
      lastCloudProducts = sorted;
      if (hasDocs || cloudProductsSyncedFlag || serverConfirmed) {
        cloudProductsAuthoritative = true;
        persistAndEmit(sorted);
        markProductsResolved();
      }
    });

    // Wake-up safety net: refresh straight from Firestore REST only when storeMeta updateTime changed
    onStoreVersionWakeChange(() => {
      void consumeBootProducts().then((fresh) => {
        if (!fresh) return;
        const next = cloudProductsAuthoritative ? mergeWithExistingDetails(fresh) : fresh;
        persistAndEmit(next);
        markProductsResolved();
      });
    });
  }
}

export async function pushProductsToServer(
  _products: Product[],
  _authToken?: string | null
): Promise<boolean> {
  return true;
}

export async function upsertProductOnServer(
  product: Product,
  _authToken?: string | null
): Promise<{ ok: boolean; cloudSynced: boolean }> {
  const cloudWriteOk = await saveProductToFirestore(product).catch(() => false);
  const metaWriteOk = cloudWriteOk
    ? await saveStoreMetaToFirestore({ productsSynced: true }).catch(() => false)
    : false;
  const cloudSynced = cloudWriteOk && metaWriteOk;
  if (cloudSynced) {
    cloudProductsAuthoritative = true;
    cloudProductsSyncedFlag = true;
    bumpLocalKnownVersionsNow();
  }
  return { ok: cloudSynced, cloudSynced };
}

export async function deleteProductOnServer(
  productId: string,
  _authToken?: string | null
): Promise<{ ok: boolean; cloudSynced: boolean }> {
  const cloudOk = await deleteProductFromFirestore(productId).catch(() => false);
  const metaOk = cloudOk
    ? await saveStoreMetaToFirestore({ productsSynced: true }).catch(() => false)
    : false;
  const synced = cloudOk && metaOk;
  if (synced) {
    cloudProductsAuthoritative = true;
    cloudProductsSyncedFlag = true;
    bumpLocalKnownVersionsNow();
  }
  return { ok: synced, cloudSynced: synced };
}

export function getProducts(): Product[] {
  return readInitialSync();
}

export function saveProducts(
  products: Product[],
  authToken?: string | null,
  options?: { skipServerPush?: boolean }
): Product[] {
  persistAndEmit(products);
  if (!options?.skipServerPush) {
    void pushProductsToServer(products, authToken);
  }
  return products;
}

export function addProductReview(
  productId: string,
  review: Omit<ProductReview, 'id' | 'date'>
): Product[] {
  const products = getProducts();
  const dateStr = new Date().toISOString().slice(0, 10);
  const next = products.map((p) => {
    if (p.id !== productId) return p;
    const newReview: ProductReview = {
      ...review,
      id: `rev-${Date.now()}`,
      date: dateStr,
    };
    const reviews = [newReview, ...p.reviews];
    const avg = reviews.reduce((sum, r) => sum + r.rating, 0) / reviews.length;
    return {
      ...p,
      reviews,
      rating: Number(avg.toFixed(1)),
    };
  });
  return saveProducts(next);
}

export function subscribeProducts(callback: (products: Product[]) => void): () => void {
  hydrateProductsFromDB();
  const handleCustom = () => callback(getProducts());
  const handleStorage = (e: StorageEvent) => {
    if (e.key === PRODUCTS_STORAGE_KEY) {
      memoryCache = null;
      callback(getProducts());
    }
  };
  window.addEventListener(PRODUCTS_UPDATED_EVENT, handleCustom);
  window.addEventListener('storage', handleStorage);
  return () => {
    window.removeEventListener(PRODUCTS_UPDATED_EVENT, handleCustom);
    window.removeEventListener('storage', handleStorage);
  };
}
