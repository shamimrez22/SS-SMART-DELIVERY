import { DEFAULT_CATEGORIES } from '../defaults/mockData';
import { LIVE_SNAPSHOT } from '../defaults/liveSnapshot';
import type { Category } from '../types';
import {
  deleteCategoryFromFirestore,
  saveCategoryToFirestore,
  saveStoreMetaToFirestore,
  subscribeLiveCategoriesFromFirestore,
  subscribeLiveStoreMetaFromFirestore,
} from './firebase';
import {
  attachStoreWakeupSync,
  bumpLocalKnownVersionsNow,
  checkBootMetaChanged,
  consumeBootCategories,
  onStoreVersionWakeChange,
} from './firestoreBoot';

export const CATEGORIES_STORAGE_KEY = 'bt-categories-v2';
export const CATEGORIES_UPDATED_EVENT = 'bt-categories-updated';
export const CATEGORIES_READY_EVENT = 'bt-categories-ready';

let realtimeAttached = false;
let hydratedFromBoot = false;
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
  return true;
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
  if (!hydratedFromBoot) {
    hydratedFromBoot = true;
    void checkBootMetaChanged().then(({ metaChanged }) => {
      if (!metaChanged || cloudCategoriesAuthoritative) return;
      return consumeBootCategories().then((bootCategories) => {
        if (bootCategories === null || cloudCategoriesAuthoritative) return;
        persistAndEmit(bootCategories);
        markCategoriesResolved();
      });
    });
  }

  if (realtimeAttached) return;
  realtimeAttached = true;
  attachStoreWakeupSync();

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

  onStoreVersionWakeChange(() => {
    void consumeBootCategories().then((fresh) => {
      if (fresh !== null) {
        persistAndEmit(fresh);
        markCategoriesResolved();
      }
    });
  });
}

export function getCategories(): Category[] {
  if (memoryCategories) return memoryCategories;
  try {
    const raw = localStorage.getItem(CATEGORIES_STORAGE_KEY);
    if (raw === null) {
      memoryCategories = LIVE_SNAPSHOT.categories;
      return memoryCategories;
    }
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    if (parsed.length === 0) {
      memoryCategories = [];
      return [];
    }
    memoryCategories = parsed as Category[];
    return memoryCategories;
  } catch {
    return LIVE_SNAPSHOT.categories;
  }
}

export async function saveCategoriesAsync(
  categories: Category[],
  _authToken?: string | null
): Promise<{ cloudSynced: boolean; serverSynced: boolean }> {
  const knownById = new Map<string, Category>();
  for (const old of [...getCategories(), ...(lastCloudCategories || [])]) {
    const key = old.id || old.slug;
    if (key) knownById.set(key, old);
  }
  const nextIds = new Set(categories.map((c) => c.id || c.slug));
  const [savedList, deletedList, metaSynced] = await Promise.all([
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
  const cloudSynced = Boolean(metaSynced && allSaved && allDeleted);
  if (cloudSynced) {
    cloudCategoriesAuthoritative = true;
    cloudCategoriesSyncedFlag = true;
    lastCloudCategories = categories;
    persistAndEmit(categories);
    bumpLocalKnownVersionsNow();
  }

  return { cloudSynced, serverSynced: cloudSynced };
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
