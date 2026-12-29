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
  bumpLocalKnownVersionsNow,
  checkBootMetaChanged,
  consumeBootHomeProductsFast,
  consumeBootProductBySku,
} from './firestoreBoot';
import { isBackendApiUnavailable, markBackendApiUnavailable } from './mediaUpload';
import { idbGet, idbSet, safeLocalSet } from './scaledStore';
import {
  didPruneStaleCachesThisBoot,
  ensureFreshLocalCacheForSnapshot,
  isFirestoreNewerThanSnapshot,
} from './snapshotGate';

export const PRODUCTS_STORAGE_KEY = 'bt-products-v2';
const PRODUCTS_FAST_CACHE_KEY = 'bt-products-top-v1';
export const PRODUCTS_UPDATED_EVENT = 'bt-products-updated';
export const PRODUCTS_READY_EVENT = 'bt-products-ready';

let memoryCache: Product[] | null = null;
let hydratedFromIdb = false;
let realtimeAttached = false;
let productsStreamAttached = false;
let stage1ProductsUnsub: (() => void) | null = null;
let stage2Scheduled = false;
let fullStreamConfirmed = false;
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
  return liveProductsResolved;
}

export function applyAuthoritativeProducts(next: Product[]): void {
  const sorted = [...next].sort(
    (a, b) => (Date.parse(b.createdAt || '') || 0) - (Date.parse(a.createdAt || '') || 0)
  );
  cloudProductsAuthoritative = true;
  persistAndEmit(sorted);
  markProductsResolved();
}

function mergeFastHomeCards(fastCards: Product[], existing: Product[], limitCount = 50): Product[] {
  const byId = new Map<string, Product>();
  for (const p of existing) {
    byId.set(p.id, p);
  }
  const merged = fastCards.map((card) => {
    const prev = byId.get(card.id);
    if (!prev) return card;
    return {
      ...card,
      description: card.description || prev.description || '',
      descriptionEn: card.descriptionEn || prev.descriptionEn,
      careInstructions: card.careInstructions || prev.careInstructions,
      gallery: card.gallery && card.gallery.length > 0 ? card.gallery : prev.gallery,
      unit: card.unit || prev.unit,
      material: card.material || prev.material,
      origin: card.origin || prev.origin,
      tags: card.tags && card.tags.length > 0 ? card.tags : prev.tags,
      reviews: prev.reviews && prev.reviews.length > 0 ? prev.reviews : card.reviews,
    };
  });
  // If Firestore returned fewer than limitCount, that IS the complete live catalog —
  // never resurrect deleted/stale items from old local cache or LIVE_SNAPSHOT!
  if (fastCards.length < limitCount) {
    return merged.sort(
      (a, b) => (Date.parse(b.createdAt || '') || 0) - (Date.parse(a.createdAt || '') || 0)
    );
  }
  // Keep any non-overlapping products (e.g. Page 2+) from existing list until Stage 2 confirms
  const fastIds = new Set(fastCards.map((c) => c.id));
  const rest = existing.filter((p) => !fastIds.has(p.id));
  return [...merged, ...rest].sort(
    (a, b) => (Date.parse(b.createdAt || '') || 0) - (Date.parse(a.createdAt || '') || 0)
  );
}

function toFastCardSnapshot(p: Product): Product {
  return {
    id: p.id,
    sku: p.sku,
    postId: p.postId,
    name: p.name,
    nameEn: p.nameEn,
    category: p.category,
    subcategory: p.subcategory,
    price: p.price,
    discountPercent: p.discountPercent,
    salePrice: p.salePrice,
    dhakaDeliveryCharge: p.dhakaDeliveryCharge,
    outsideDeliveryCharge: p.outsideDeliveryCharge,
    stock: p.stock,
    description: '',
    image: p.image,
    variants: p.variants,
    featured: p.featured,
    directToLanding: p.directToLanding,
    rating: p.rating,
    reviews: [],
    vendorId: p.vendorId,
    createdAt: p.createdAt,
  };
}

function writeFastTopCache(next: Product[]): void {
  try {
    const fastSlice: Product[] = [];
    let runningBytes = 2;
    const budgetBytes = 2_400_000;
    const maxItems = Math.min(next.length, 50);
    for (let i = 0; i < maxItems; i += 1) {
      const card = toFastCardSnapshot(next[i]);
      const entry = JSON.stringify(card);
      if (fastSlice.length > 0 && runningBytes + entry.length + 1 > budgetBytes) break;
      if (entry.length > budgetBytes) continue;
      fastSlice.push(card);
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

let pendingPersistTimer: number | null = null;

function flushPersistToStorage(next: Product[]): void {
  void preloadImageUrls(next.slice(0, 50).map((p) => p.image), 50);
  void idbSet(PRODUCTS_STORAGE_KEY, next);
  try {
    if (next.length === 0) {
      safeLocalSet(PRODUCTS_STORAGE_KEY, '[]');
      localStorage.removeItem(PRODUCTS_FAST_CACHE_KEY);
    } else {
      const serialized = next.length <= 60 ? JSON.stringify(next) : '';
      if (serialized && serialized.length < 1_200_000) {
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
}

function persistAndEmit(next: Product[]): void {
  memoryCache = next;
  // Paint React UI IMMEDIATELY before any JSON.stringify / localStorage / IndexedDB disk work
  window.dispatchEvent(new CustomEvent(PRODUCTS_UPDATED_EVENT, { detail: next }));
  if (typeof window === 'undefined') return;
  if (pendingPersistTimer !== null) {
    window.clearTimeout(pendingPersistTimer);
  }
  pendingPersistTimer = window.setTimeout(() => {
    pendingPersistTimer = null;
    flushPersistToStorage(memoryCache ?? next);
  }, 0);
}

function readInitialSync(): Product[] {
  ensureFreshLocalCacheForSnapshot();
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
        !didPruneStaleCachesThisBoot() &&
        Array.isArray(stored) &&
        stored.length > 0 &&
        !cloudProductsAuthoritative &&
        !liveProductsResolved
      ) {
        memoryCache = stored;
        void preloadImageUrls(stored.slice(0, 50).map((p) => p.image), 50);
        window.dispatchEvent(new CustomEvent(PRODUCTS_UPDATED_EVENT, { detail: stored }));
      }
    });
  }

  if (!realtimeAttached && typeof window !== 'undefined') {
    realtimeAttached = true;

    const attachFullProductsStream = () => {
      // Stage 2: Load remaining products smoothly in background (up to 500) without blocking Home Page
      subscribeLiveProductsFromFirestore(
        (remoteProducts, hasDocs, serverConfirmed) => {
          const sorted = [...remoteProducts].sort(
            (a, b) => (Date.parse(b.createdAt || '') || 0) - (Date.parse(a.createdAt || '') || 0)
          );
          lastCloudProducts = sorted;
          if (hasDocs || cloudProductsSyncedFlag || serverConfirmed) {
            fullStreamConfirmed = true;
            if (stage1ProductsUnsub) {
              stage1ProductsUnsub();
              stage1ProductsUnsub = null;
            }
            cloudProductsAuthoritative = true;
            persistAndEmit(sorted);
            markProductsResolved();
          }
        },
        () => {
          if (isBackendApiUnavailable()) {
            markProductsResolved();
            return;
          }
          void fetch('/api/sql/products')
            .then((r) => {
              const ct = (r.headers.get('content-type') || '').toLowerCase();
              if (r.status === 404 || r.status === 405 || r.status === 503 || ct.includes('text/html')) {
                markBackendApiUnavailable();
                return null;
              }
              return r.ok ? r.json() : null;
            })
            .then((json: { products?: Product[]; configured?: boolean } | null) => {
              if (json?.configured && Array.isArray(json.products) && !cloudProductsAuthoritative) {
                persistAndEmit(json.products);
              }
            })
            .catch(() => undefined)
            .finally(() => {
              markProductsResolved();
            });
        },
        500
      );
    };

    const attachProductsStream = () => {
      if (productsStreamAttached) return;
      productsStreamAttached = true;

      // Stage 1: Ultra-lightweight REST fetch for ALL Home Page products (up to 50 cards — no gallery/description bloat!)
      // Avoids competing with duplicate WebSocket queries so every Home Page product photo starts downloading ASAP.
      let fullStreamStarted = false;
      const startFullStreamOnce = () => {
        if (fullStreamStarted) return;
        fullStreamStarted = true;
        attachFullProductsStream();
      };

      void consumeBootHomeProductsFast(50)
        .then((fastCards) => {
          if (fullStreamConfirmed) return;
          if (!Array.isArray(fastCards)) {
            startFullStreamOnce();
            return;
          }
          if (fastCards.length === 0) {
            markProductsResolved();
            startFullStreamOnce();
            return;
          }
          const currentList = memoryCache || [];
          const merged = mergeFastHomeCards(fastCards, currentList, 50);
          // Warm all Home Page product photos immediately in parallel
          void preloadImageUrls(merged.slice(0, 50).map((p) => p.image), 50);
          persistAndEmit(merged);
          markProductsResolved();
        })
        .catch(() => {
          startFullStreamOnce();
        });

      // Stage 2: Load full descriptions, extra gallery photos, and remaining pages (51-500) silently in background
      // after the Home Page finishes painting its images.
      if (!stage2Scheduled) {
        stage2Scheduled = true;
        window.setTimeout(() => {
          startFullStreamOnce();
        }, 850);
      }
    };

    // If bundled snapshot/cache has no products yet OR URL directly opens a landing/product link,
    // start fetching immediately in parallel (never wait for storeMeta round-trip!)
    const bootParams = new URLSearchParams(window.location.search);
    const bootSku = (bootParams.get('product') || '').trim();

    if (bootSku) {
      void consumeBootProductBySku(bootSku).then((hit) => {
        if (!hit || fullStreamConfirmed) return;
        const current = memoryCache || [];
        const without = current.filter((p) => p.id !== hit.id);
        const merged = [hit, ...without].sort(
          (a, b) => (Date.parse(b.createdAt || '') || 0) - (Date.parse(a.createdAt || '') || 0)
        );
        persistAndEmit(merged);
        markProductsResolved();
      });
    }

    // Always fetch live products immediately in parallel (reusing index.html's pre-boot promise)
    // so new browsers paint newly uploaded products directly instead of flashing stale snapshot items!
    attachProductsStream();

    // Safety fallback: if a visitor is offline or Firestore is completely blocked by a firewall,
    // fall back to bundled snapshot after 2.5s rather than keeping the skeleton up forever.
    window.setTimeout(() => {
      if (!liveProductsResolved) {
        if (!memoryCache) {
          memoryCache = LIVE_SNAPSHOT.products;
        }
        markProductsResolved();
      }
    }, 2500);

    // Ultra-fast REST meta check runs in parallel with Firestore SDK (~100ms, 1 tiny read unit)
    void checkBootMetaChanged()
      .then(({ metaChanged }) => {
        if (metaChanged) {
          attachProductsStream();
        }
      })
      .catch(() => undefined);

    // Shared singleton storeMeta listener (only ~1 read unit) — keeps live updates synced across devices
    subscribeLiveStoreMetaFromFirestore((meta) => {
      if (meta.productsSynced === true) {
        cloudProductsSyncedFlag = true;
      }
      if (isFirestoreNewerThanSnapshot(meta.updatedAtMs)) {
        attachProductsStream();
        if (meta.productsSynced === true && lastCloudProducts !== null) {
          cloudProductsAuthoritative = true;
          persistAndEmit(lastCloudProducts);
          markProductsResolved();
        }
      } else {
        // GitHub LIVE_SNAPSHOT matches Firestore — safe to mark resolved immediately
        if (!memoryCache) {
          memoryCache = LIVE_SNAPSHOT.products;
        }
        markProductsResolved();
      }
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
