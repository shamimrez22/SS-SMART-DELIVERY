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
let memoryCategories: Category[] | null = null;

function persistAndEmit(next: Category[]): void {
  memoryCategories = next;
  try {
    localStorage.setItem(CATEGORIES_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota errors — memoryCategories holds the live state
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

  subscribeLiveCategoriesFromFirestore((remote, serverConfirmed) => {
    lastCloudCategories = remote;
    if (remote.length > 0 || cloudCategoriesSyncedFlag || serverConfirmed) {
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
): Promise<boolean> {
  if (!authToken || authToken === LOCAL_ADMIN_TOKEN) return false;
  try {
    const res = await fetch('/api/admin/categories', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${authToken}`,
      },
      body: JSON.stringify({ categories }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export function getCategories(): Category[] {
  if (memoryCategories) return memoryCategories;
  try {
    const raw = localStorage.getItem(CATEGORIES_STORAGE_KEY);
    if (!raw) return DEFAULT_CATEGORIES;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return DEFAULT_CATEGORIES;
    if (parsed.length === 0) return cloudCategoriesSyncedFlag ? [] : DEFAULT_CATEGORIES;
    memoryCategories = (parsed as Category[]).map((cat) => {
      if (cat.subcategories && cat.subcategories.length > 0) return cat;
      const fallback = DEFAULT_CATEGORIES.find((d) => d.id === cat.id || d.slug === cat.slug);
      return fallback?.subcategories ? { ...cat, subcategories: fallback.subcategories } : cat;
    });
    return memoryCategories;
  } catch {
    return DEFAULT_CATEGORIES;
  }
}

export async function saveCategoriesAsync(
  categories: Category[],
  authToken?: string | null
): Promise<{ cloudSynced: boolean; serverSynced: boolean }> {
  const prev = getCategories();
  const nextIds = new Set(categories.map((c) => c.id || c.slug));
  const [serverSynced, savedList, deletedList, metaSynced] = await Promise.all([
    pushCategoriesToServer(categories, authToken),
    Promise.all(
      categories.map((cat, idx) => saveCategoryToFirestore(cat, idx).catch(() => false))
    ),
    Promise.all(
      prev
        .filter((old) => !nextIds.has(old.id || old.slug))
        .map((old) => deleteCategoryFromFirestore(old.id || old.slug).catch(() => false))
    ),
    saveStoreMetaToFirestore({ categoriesSynced: true }).catch(() => false),
  ]);

  const allSaved = savedList.length === 0 || savedList.every(Boolean);
  const allDeleted = deletedList.length === 0 || deletedList.every(Boolean);
  const cloudSynced = Boolean(metaSynced && allSaved && allDeleted);
  if (cloudSynced) {
    cloudCategoriesAuthoritative = true;
    cloudCategoriesSyncedFlag = true;
    persistAndEmit(categories);
  }

  return { cloudSynced, serverSynced: Boolean(serverSynced && cloudSynced) };
}

export function saveCategories(categories: Category[], authToken?: string | null): Category[] {
  void saveCategoriesAsync(categories, authToken);
  return categories;
}

export function resetCategories(authToken?: string | null): Category[] {
  return saveCategories(DEFAULT_CATEGORIES, authToken);
}

export function subscribeCategories(callback: (categories: Category[]) => void): () => void {
  hydrateCategories();
  const handleCustom = (e: Event) => {
    const detail = (e as CustomEvent<Category[]>).detail;
    callback(Array.isArray(detail) ? detail : getCategories());
  };
  const handleStorage = (e: StorageEvent) => {
    if (e.key === CATEGORIES_STORAGE_KEY) {
      memoryCategories = null;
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
