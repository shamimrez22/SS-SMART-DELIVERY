import { DEFAULT_CATEGORIES } from '../defaults/mockData';
import type { Category } from '../types';
import {
  deleteCategoryFromFirestore,
  saveCategoryToFirestore,
  saveStoreMetaToFirestore,
  subscribeLiveCategoriesFromFirestore,
  subscribeLiveStoreMetaFromFirestore,
} from './firebase';
import { getAdminAuthBearerToken } from './adminAuthToken';
import { subscribeRealtimeEvent } from './realtimeSync';

export const CATEGORIES_STORAGE_KEY = 'bt-categories-v2';
export const CATEGORIES_UPDATED_EVENT = 'bt-categories-updated';
export const CATEGORIES_READY_EVENT = 'bt-categories-ready';

let realtimeAttached = false;
let hydratedFromServer = false;
let cloudCategoriesAuthoritative = false;
let cloudCategoriesSyncedFlag = false;
let liveCategoriesResolved = false;
let lastCloudCategories: Category[] | null = null;
let memoryCategories: Category[] | null = null;

function markCategoriesResolved(): void {
  if (liveCategoriesResolved) return;
  liveCategoriesResolved = true;
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(CATEGORIES_READY_EVENT));
  }
}

export function hasLiveCategoriesResolved(): boolean {
  if (liveCategoriesResolved) return true;
  if (typeof window === 'undefined') return false;
  try {
    const raw = localStorage.getItem(CATEGORIES_STORAGE_KEY);
    if (!raw) return false;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) && parsed.length > 0;
  } catch {
    return false;
  }
}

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
        markCategoriesResolved();
      }
    }
  });

  subscribeLiveCategoriesFromFirestore((remote, serverConfirmed) => {
    lastCloudCategories = remote;
    if (remote.length > 0 || cloudCategoriesSyncedFlag || serverConfirmed) {
      cloudCategoriesAuthoritative = true;
      persistAndEmit(remote);
      markCategoriesResolved();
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
  const token = await getAdminAuthBearerToken(authToken);
  if (!token) return false;
  try {
    const res = await fetch('/api/admin/categories', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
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
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    if (parsed.length === 0) {
      memoryCategories = [];
      return [];
    }
    memoryCategories = parsed as Category[];
    return memoryCategories;
  } catch {
    return [];
  }
}

export async function saveCategoriesAsync(
  categories: Category[],
  authToken?: string | null
): Promise<{ cloudSynced: boolean; serverSynced: boolean }> {
  const knownById = new Map<string, Category>();
  for (const old of [...getCategories(), ...(lastCloudCategories || [])]) {
    const key = old.id || old.slug;
    if (key) knownById.set(key, old);
  }
  const nextIds = new Set(categories.map((c) => c.id || c.slug));
  const [serverSynced, savedList, deletedList, metaSynced] = await Promise.all([
    pushCategoriesToServer(categories, authToken),
    Promise.all(
      categories.map((cat, idx) => saveCategoryToFirestore(cat, idx).catch(() => false))
    ),
    Promise.all(
      Array.from(knownById.values())
        .filter((old) => !nextIds.has(old.id || old.slug))
        .map((old) => deleteCategoryFromFirestore(old.id || old.slug).catch(() => false))
    ),
    saveStoreMetaToFirestore({ categoriesSynced: true }).catch(() => false),
  ]);

  const allSaved = savedList.length === 0 || savedList.every(Boolean);
  const allDeleted = deletedList.length === 0 || deletedList.every(Boolean);
  const cloudSynced = Boolean((metaSynced && allSaved && allDeleted) || serverSynced);
  if (cloudSynced) {
    cloudCategoriesAuthoritative = true;
    cloudCategoriesSyncedFlag = true;
    lastCloudCategories = categories;
    persistAndEmit(categories);
  }

  return { cloudSynced, serverSynced: Boolean(serverSynced || cloudSynced) };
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
