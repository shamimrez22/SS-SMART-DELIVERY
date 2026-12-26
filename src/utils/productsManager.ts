import type { Product, ProductReview } from '../types';
import {
  deleteProductFromFirestore,
  FIREBASE_DATABASE_ID,
  FIREBASE_PROJECT_ID,
  saveProductToFirestore,
  saveStoreMetaToFirestore,
  subscribeLiveProductsFromFirestore,
  subscribeLiveStoreMetaFromFirestore,
} from './firebase';
import { LOCAL_ADMIN_TOKEN } from './localAuth';
import { subscribeRealtimeEvent } from './realtimeSync';
import { idbGet, idbSet, safeLocalSet } from './scaledStore';

export const PRODUCTS_STORAGE_KEY = 'bt-products-v2';
const PRODUCTS_FAST_CACHE_KEY = 'bt-products-top-v1';
export const PRODUCTS_UPDATED_EVENT = 'bt-products-updated';
export const PRODUCTS_READY_EVENT = 'bt-products-ready';

let memoryCache: Product[] | null = null;
let hydratedFromIdb = false;
let hydratedFromServer = false;
let hydratedFirstBatch = false;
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
  return liveProductsResolved || hasPersistedProductCache();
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
        // Catalog exceeds localStorage full limit: drop stale full cache and store the newest
        // product cards + images in the fast top cache so frame 0 always shows current photos.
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
    if (raw) {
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
    memoryCache = [];
    return memoryCache;
  } catch {
    memoryCache = [];
    return memoryCache;
  }
}

export function hasPersistedProductCache(): boolean {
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

type FirestoreRestValue = {
  stringValue?: string;
  integerValue?: string;
  doubleValue?: number;
  booleanValue?: boolean;
  nullValue?: null;
  arrayValue?: { values?: FirestoreRestValue[] };
  mapValue?: { fields?: Record<string, FirestoreRestValue> };
};

function decodeFirestoreRestValue(v?: FirestoreRestValue): unknown {
  if (!v) return undefined;
  if ('stringValue' in v) return v.stringValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return Number(v.doubleValue);
  if ('booleanValue' in v) return Boolean(v.booleanValue);
  if ('nullValue' in v) return null;
  if (v.arrayValue) {
    return Array.isArray(v.arrayValue.values)
      ? v.arrayValue.values.map(decodeFirestoreRestValue)
      : [];
  }
  if (v.mapValue?.fields) {
    const out: Record<string, unknown> = {};
    for (const [k, val] of Object.entries(v.mapValue.fields)) {
      out[k] = decodeFirestoreRestValue(val);
    }
    return out;
  }
  return undefined;
}

async function fetchProductsFastFromFirestoreRest(pageSize = 24): Promise<Product[]> {
  if (!FIREBASE_PROJECT_ID || !FIREBASE_DATABASE_ID) return [];
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    FIREBASE_PROJECT_ID
  )}/databases/${encodeURIComponent(FIREBASE_DATABASE_ID)}/documents/products?pageSize=${pageSize}`;
  try {
    const res = await fetch(url, { cache: 'no-store' });
    if (!res.ok) return [];
    const json = (await res.json()) as {
      documents?: { fields?: Record<string, FirestoreRestValue> }[];
    };
    const docs = Array.isArray(json.documents) ? json.documents : [];
    const parsed: Product[] = [];
    for (const docItem of docs) {
      const fields = docItem.fields;
      if (!fields) continue;
      const data: Record<string, unknown> = {};
      for (const [k, val] of Object.entries(fields)) {
        data[k] = decodeFirestoreRestValue(val);
      }
      const id = String(data.id || '').trim();
      if (!id) continue;
      parsed.push({
        id,
        sku: String(data.sku || ''),
        postId: typeof data.postId === 'string' && data.postId.trim() ? data.postId.trim() : undefined,
        name: String(data.name || ''),
        nameEn: typeof data.nameEn === 'string' ? data.nameEn : String(data.name || ''),
        category: String(data.category || ''),
        subcategory:
          typeof data.subcategory === 'string' && data.subcategory.trim()
            ? data.subcategory.trim()
            : undefined,
        price: Number(data.price) || 0,
        discountPercent: typeof data.discountPercent === 'number' ? data.discountPercent : undefined,
        dhakaDeliveryCharge:
          typeof data.dhakaDeliveryCharge === 'number' ? data.dhakaDeliveryCharge : undefined,
        outsideDeliveryCharge:
          typeof data.outsideDeliveryCharge === 'number' ? data.outsideDeliveryCharge : undefined,
        stock: Number(data.stock) || 0,
        unit: typeof data.unit === 'string' ? data.unit : undefined,
        material: typeof data.material === 'string' ? data.material : undefined,
        origin: typeof data.origin === 'string' ? data.origin : undefined,
        description: String(data.description || ''),
        descriptionEn: typeof data.descriptionEn === 'string' ? data.descriptionEn : undefined,
        careInstructions:
          typeof data.careInstructions === 'string' ? data.careInstructions : undefined,
        image: String(data.image || ''),
        gallery: Array.isArray(data.gallery) ? data.gallery.map(String) : undefined,
        variants: Array.isArray(data.variants) ? data.variants.map(String) : undefined,
        tags: Array.isArray(data.tags) ? data.tags.map(String) : undefined,
        featured: Boolean(data.featured),
        directToLanding: Boolean(data.directToLanding),
        rating: typeof data.rating === 'number' ? data.rating : 5,
        reviews: [],
        vendorId: typeof data.vendorId === 'string' ? data.vendorId : 'v-rupgonj',
        createdAt: typeof data.createdAt === 'string' ? data.createdAt : new Date().toISOString(),
      });
    }
    return parsed.sort(
      (a, b) => (Date.parse(b.createdAt || '') || 0) - (Date.parse(a.createdAt || '') || 0)
    );
  } catch {
    return [];
  }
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
        !hydratedFromServer &&
        !cloudProductsAuthoritative
      ) {
        memoryCache = stored;
        void preloadImageUrls(stored.slice(0, 18).map((p) => p.image), 18);
        window.dispatchEvent(new CustomEvent(PRODUCTS_UPDATED_EVENT, { detail: stored }));
      }
    });
  }

  if (!hydratedFirstBatch && typeof window !== 'undefined' && !hasPersistedProductCache()) {
    hydratedFirstBatch = true;
    void fetchProductsFastFromFirestoreRest(24).then((batch) => {
      if (cloudProductsAuthoritative || batch.length === 0) return;
      if (!memoryCache || memoryCache.length === 0) {
        memoryCache = batch;
        void preloadImageUrls(batch.slice(0, 12).map((p) => p.image), 12);
        markProductsResolved();
        window.dispatchEvent(new CustomEvent(PRODUCTS_UPDATED_EVENT, { detail: batch }));
      }
    });
  }

  if (!hydratedFromServer && typeof window !== 'undefined') {
    hydratedFromServer = true;
    void fetch('/api/store/products', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { products?: Product[] } | null) => {
        if (cloudProductsAuthoritative) return;
        if (data && Array.isArray(data.products) && data.products.length > 0) {
          persistAndEmit(data.products);
          markProductsResolved();
        }
      })
      .catch(() => {
        // Offline fallback
      });
  }

  if (!realtimeAttached && typeof window !== 'undefined') {
    realtimeAttached = true;
    subscribeRealtimeEvent('products', (payload) => {
      const evt = payload as { action?: string; product?: Product; id?: string } | null;
      if (!evt) return;
      const current = readInitialSync();
      if (evt.action === 'upsert' && evt.product?.id) {
        const idx = current.findIndex((p) => p.id === evt.product!.id);
        const next =
          idx >= 0
            ? current.map((p, i) => (i === idx ? evt.product! : p))
            : [evt.product!, ...current];
        persistAndEmit(next);
      } else if (evt.action === 'delete' && evt.id) {
        persistAndEmit(current.filter((p) => p.id !== evt.id));
      } else if (evt.action === 'sync') {
        void fetch('/api/store/products', { cache: 'no-store' })
          .then((res) => (res.ok ? res.json() : null))
          .then((data: { products?: Product[] } | null) => {
            if (data && Array.isArray(data.products)) {
              persistAndEmit(data.products);
            }
          })
          .catch(() => {});
      }
    });

    // Track cloud catalog sync flag so even deleting the very last product syncs everywhere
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

    // Real-time catalog sync from Firestore across ALL browsers & devices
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

    // Wake-up sync: whenever any phone/PC tab becomes visible again, pull freshest server catalog
    const syncLatestProducts = () => {
      if (cloudProductsAuthoritative) return;
      void fetch('/api/store/products', { cache: 'no-store' })
        .then((res) => (res.ok ? res.json() : null))
        .then((data: { products?: Product[] } | null) => {
          if (cloudProductsAuthoritative) return;
          if (data && Array.isArray(data.products) && data.products.length > 0) {
            persistAndEmit(data.products);
          }
        })
        .catch(() => {});
    };
    window.addEventListener('focus', syncLatestProducts);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') syncLatestProducts();
    });
  }
}

export async function pushProductsToServer(
  products: Product[],
  authToken?: string | null
): Promise<void> {
  if (!authToken || authToken === LOCAL_ADMIN_TOKEN) return;
  try {
    await fetch('/api/admin/products', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${authToken}`,
      },
      body: JSON.stringify({ products }),
    });
  } catch {
    // Keep local save
  }
}

export async function upsertProductOnServer(
  product: Product,
  authToken?: string | null
): Promise<{ ok: boolean; cloudSynced: boolean }> {
  const cloudWriteOk = await saveProductToFirestore(product).catch(() => false);
  const metaWriteOk = cloudWriteOk
    ? await saveStoreMetaToFirestore({ productsSynced: true }).catch(() => false)
    : false;
  const cloudSynced = cloudWriteOk && metaWriteOk;
  if (cloudSynced) {
    cloudProductsAuthoritative = true;
    cloudProductsSyncedFlag = true;
  }
  if (!authToken || authToken === LOCAL_ADMIN_TOKEN) {
    return { ok: cloudSynced, cloudSynced };
  }
  try {
    await fetch('/api/admin/products/upsert', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${authToken}`,
      },
      body: JSON.stringify({ product }),
    });
    return { ok: cloudSynced, cloudSynced };
  } catch {
    return { ok: cloudSynced, cloudSynced };
  }
}

export async function deleteProductOnServer(
  productId: string,
  authToken?: string | null
): Promise<{ ok: boolean; cloudSynced: boolean }> {
  const cloudOk = await deleteProductFromFirestore(productId).catch(() => false);
  const metaOk = cloudOk
    ? await saveStoreMetaToFirestore({ productsSynced: true }).catch(() => false)
    : false;
  if (cloudOk && metaOk) {
    cloudProductsAuthoritative = true;
    cloudProductsSyncedFlag = true;
  }
  if (!authToken || authToken === LOCAL_ADMIN_TOKEN) {
    return { ok: cloudOk && metaOk, cloudSynced: cloudOk && metaOk };
  }
  try {
    await fetch(`/api/admin/products/${encodeURIComponent(productId)}`, {
      method: 'DELETE',
      headers: {
        Authorization: `Bearer ${authToken}`,
      },
    });
    return { ok: cloudOk && metaOk, cloudSynced: cloudOk && metaOk };
  } catch {
    return { ok: cloudOk && metaOk, cloudSynced: cloudOk && metaOk };
  }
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
