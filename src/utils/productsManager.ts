import { DEFAULT_PRODUCTS } from '../data/mockData';
import type { Product, ProductReview } from '../types';
import {
  deleteProductFromFirestore,
  saveProductToFirestore,
  subscribeLiveProductsFromFirestore,
} from './firebase';
import { LOCAL_ADMIN_TOKEN } from './localAuth';
import { subscribeRealtimeEvent } from './realtimeSync';
import { idbGet, idbSet, safeLocalSet } from './scaledStore';

export const PRODUCTS_STORAGE_KEY = 'bt-products-v2';
export const PRODUCTS_UPDATED_EVENT = 'bt-products-updated';

let memoryCache: Product[] | null = null;
let hydratedFromIdb = false;
let hydratedFromServer = false;
let realtimeAttached = false;

function readInitialSync(): Product[] {
  if (memoryCache) return memoryCache;
  try {
    const raw = localStorage.getItem(PRODUCTS_STORAGE_KEY);
    if (!raw) {
      memoryCache = DEFAULT_PRODUCTS;
      return memoryCache;
    }
    const parsed = JSON.parse(raw);
    memoryCache =
      Array.isArray(parsed) && parsed.length > 0 ? (parsed as Product[]) : DEFAULT_PRODUCTS;
    return memoryCache;
  } catch {
    memoryCache = DEFAULT_PRODUCTS;
    return memoryCache;
  }
}

export function hydrateProductsFromDB(): void {
  if (!hydratedFromIdb && typeof window !== 'undefined') {
    hydratedFromIdb = true;
    void idbGet<Product[]>(PRODUCTS_STORAGE_KEY).then((stored) => {
      if (Array.isArray(stored) && stored.length > 0 && !hydratedFromServer) {
        memoryCache = stored;
        window.dispatchEvent(new CustomEvent(PRODUCTS_UPDATED_EVENT, { detail: stored }));
      }
    });
  }

  if (!hydratedFromServer && typeof window !== 'undefined') {
    hydratedFromServer = true;
    void fetch('/api/store/products', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { products?: Product[] } | null) => {
        if (data && Array.isArray(data.products) && data.products.length > 0) {
          memoryCache = data.products;
          safeLocalSet(PRODUCTS_STORAGE_KEY, JSON.stringify(data.products));
          window.dispatchEvent(new CustomEvent(PRODUCTS_UPDATED_EVENT, { detail: data.products }));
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
        const next = idx >= 0 ? current.map((p, i) => (i === idx ? evt.product! : p)) : [evt.product!, ...current];
        memoryCache = next;
        void idbSet(PRODUCTS_STORAGE_KEY, next);
        window.dispatchEvent(new CustomEvent(PRODUCTS_UPDATED_EVENT, { detail: next }));
      } else if (evt.action === 'delete' && evt.id) {
        const next = current.filter((p) => p.id !== evt.id);
        memoryCache = next;
        void idbSet(PRODUCTS_STORAGE_KEY, next);
        window.dispatchEvent(new CustomEvent(PRODUCTS_UPDATED_EVENT, { detail: next }));
      } else if (evt.action === 'sync') {
        void fetch('/api/store/products', { cache: 'no-store' })
          .then((res) => (res.ok ? res.json() : null))
          .then((data: { products?: Product[] } | null) => {
            if (data && Array.isArray(data.products)) {
              memoryCache = data.products;
              void idbSet(PRODUCTS_STORAGE_KEY, data.products);
              window.dispatchEvent(new CustomEvent(PRODUCTS_UPDATED_EVENT, { detail: data.products }));
            }
          })
          .catch(() => {});
      }
    });

    // Live permanent catalog sync from Firestore (merges cloud products into local cache)
    subscribeLiveProductsFromFirestore((remoteProducts) => {
      if (!remoteProducts.length) return;
      const map = new Map<string, Product>();
      for (const p of readInitialSync()) map.set(p.id, p);
      for (const p of remoteProducts) map.set(p.id, p);
      const merged = Array.from(map.values()).sort(
        (a, b) => (Date.parse(b.createdAt || '') || 0) - (Date.parse(a.createdAt || '') || 0)
      );
      memoryCache = merged;
      void idbSet(PRODUCTS_STORAGE_KEY, merged);
      window.dispatchEvent(new CustomEvent(PRODUCTS_UPDATED_EVENT, { detail: merged }));
    });

    // Wake-up sync: whenever any phone/PC tab becomes visible again, pull freshest catalog immediately
    const syncLatestProducts = () => {
      void fetch('/api/store/products', { cache: 'no-store' })
        .then((res) => (res.ok ? res.json() : null))
        .then((data: { products?: Product[] } | null) => {
          if (data && Array.isArray(data.products) && data.products.length > 0) {
            memoryCache = data.products;
            void idbSet(PRODUCTS_STORAGE_KEY, data.products);
            window.dispatchEvent(new CustomEvent(PRODUCTS_UPDATED_EVENT, { detail: data.products }));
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
): Promise<{ ok: boolean }> {
  // Persist permanently to Firestore in parallel when verified admin is connected
  const cloudOk = await saveProductToFirestore(product).catch(() => false);
  if (!authToken || authToken === LOCAL_ADMIN_TOKEN) return { ok: cloudOk };
  try {
    const res = await fetch('/api/admin/products/upsert', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${authToken}`,
      },
      body: JSON.stringify({ product }),
    });
    return { ok: res.ok || cloudOk };
  } catch {
    return { ok: cloudOk };
  }
}

export async function deleteProductOnServer(
  productId: string,
  authToken?: string | null
): Promise<void> {
  void deleteProductFromFirestore(productId).catch(() => {});
  if (!authToken || authToken === LOCAL_ADMIN_TOKEN) return;
  try {
    await fetch(`/api/admin/products/${encodeURIComponent(productId)}`, {
      method: 'DELETE',
      headers: {
        Authorization: `Bearer ${authToken}`,
      },
    });
  } catch {
    // Keep local save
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
  memoryCache = products;
  // Async IndexedDB holds massive catalogs cleanly with zero UI freeze
  void idbSet(PRODUCTS_STORAGE_KEY, products);
  // Keep fast localStorage mirror only when payload is compact enough (< ~1.5MB)
  if (products.length <= 120) {
    try {
      const serialized = JSON.stringify(products);
      if (serialized.length < 1_500_000) {
        safeLocalSet(PRODUCTS_STORAGE_KEY, serialized);
      }
    } catch {
      // Rely on IndexedDB + server sync
    }
  }
  if (!options?.skipServerPush) {
    void pushProductsToServer(products, authToken);
  }
  window.dispatchEvent(new CustomEvent(PRODUCTS_UPDATED_EVENT, { detail: products }));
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
