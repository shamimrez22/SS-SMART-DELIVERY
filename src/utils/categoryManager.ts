import { DEFAULT_CATEGORIES } from '../data/mockData';
import type { Category } from '../types';
import {
  deleteCategoryFromFirestore,
  saveCategoryToFirestore,
  saveStoreMetaToFirestore,
  subscribeLiveCategoriesFromFirestore,
  subscribeLiveStoreMetaFromFirestore,
} from './firebase';
import { LOCAL_ADMIN_TOKEN } from './localAuth';
import { subscribeRealtimeEvent } from './realtimeSync';

export const CATEGORIES_STORAGE_KEY = 'bt-categories-v2';
export const CATEGORIES_UPDATED_EVENT = 'bt-categories-updated';

let realtimeAttached = false;
let hydratedFromServer = false;
let cloudCategoriesAuthoritative = false;
let cloudCategoriesSyncedFlag = false;
let lastCloudCategories: Category[] | null = null;

function persistAndEmit(next: Category[]): void {
  try {
    localStorage.setItem(CATEGORIES_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota errors
  }
  window.dispatchEvent(new CustomEvent(CATEGORIES_UPDATED_EVENT, { detail: next }));
}

function hydrateCategories(): void {
  if (typeof window === 'undefined') return;
  if (!hydratedFromServer) {
    hydratedFromServer = true;
    void fetch('/api/store/categories', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { categories?: Category[] } | null) => {
        if (cloudCategoriesAuthoritative) return;
        if (data && Array.isArray(data.categories) && data.categories.length > 0) {
          persistAndEmit(data.categories);
        }
      })
      .catch(() => {});
  }

  if (realtimeAttached) return;
  realtimeAttached = true;

  subscribeRealtimeEvent('categories', (payload) => {
    const data = payload as { categories?: Category[] } | null;
    if (data && Array.isArray(data.categories)) {
      persistAndEmit(data.categories);
    }
  });

  subscribeLiveStoreMetaFromFirestore((meta) => {
    if (meta.categoriesSynced === true) {
      cloudCategoriesSyncedFlag = true;
      if (lastCloudCategories !== null) {
        cloudCategoriesAuthoritative = true;
        persistAndEmit(lastCloudCategories);
      }
    }
  });

  subscribeLiveCategoriesFromFirestore((remote) => {
    lastCloudCategories = remote;
    if (remote.length > 0 || cloudCategoriesSyncedFlag) {
      cloudCategoriesAuthoritative = true;
      persistAndEmit(remote);
    }
  });

  const syncLatest = () => {
    if (cloudCategoriesAuthoritative) return;
    void fetch('/api/store/categories', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { categories?: Category[] } | null) => {
        if (cloudCategoriesAuthoritative) return;
        if (data && Array.isArray(data.categories) && data.categories.length > 0) {
          persistAndEmit(data.categories);
        }
      })
      .catch(() => {});
  };
  window.addEventListener('focus', syncLatest);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') syncLatest();
  });
}

async function pushCategoriesToServer(
  categories: Category[],
  authToken?: string | null
): Promise<void> {
  if (!authToken || authToken === LOCAL_ADMIN_TOKEN) return;
  try {
    await fetch('/api/admin/categories', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${authToken}`,
      },
      body: JSON.stringify({ categories }),
    });
  } catch {
    // Keep local save
  }
}

export function getCategories(): Category[] {
  try {
    const raw = localStorage.getItem(CATEGORIES_STORAGE_KEY);
    if (!raw) return DEFAULT_CATEGORIES;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return DEFAULT_CATEGORIES;
    if (parsed.length === 0) return cloudCategoriesSyncedFlag ? [] : DEFAULT_CATEGORIES;
    return (parsed as Category[]).map((cat) => {
      if (cat.subcategories && cat.subcategories.length > 0) return cat;
      const fallback = DEFAULT_CATEGORIES.find((d) => d.id === cat.id || d.slug === cat.slug);
      return fallback?.subcategories ? { ...cat, subcategories: fallback.subcategories } : cat;
    });
  } catch {
    return DEFAULT_CATEGORIES;
  }
}

export function saveCategories(categories: Category[], authToken?: string | null): Category[] {
  const prev = getCategories();
  const nextIds = new Set(categories.map((c) => c.id || c.slug));
  persistAndEmit(categories);
  void pushCategoriesToServer(categories, authToken);

  categories.forEach((cat, idx) => {
    void saveCategoryToFirestore(cat, idx).catch(() => {});
  });
  prev.forEach((old) => {
    if (!nextIds.has(old.id || old.slug)) {
      void deleteCategoryFromFirestore(old.id || old.slug).catch(() => {});
    }
  });
  void saveStoreMetaToFirestore({ categoriesSynced: true }).catch(() => {});
  return categories;
}

export function resetCategories(authToken?: string | null): Category[] {
  return saveCategories(DEFAULT_CATEGORIES, authToken);
}

export function subscribeCategories(callback: (categories: Category[]) => void): () => void {
  hydrateCategories();
  const handleCustom = () => callback(getCategories());
  const handleStorage = (e: StorageEvent) => {
    if (e.key === CATEGORIES_STORAGE_KEY) {
      callback(getCategories());
    }
  };
  window.addEventListener(CATEGORIES_UPDATED_EVENT, handleCustom);
  window.addEventListener('storage', handleStorage);
  return () => {
    window.removeEventListener(CATEGORIES_UPDATED_EVENT, handleCustom);
    window.removeEventListener('storage', handleStorage);
  };
}
