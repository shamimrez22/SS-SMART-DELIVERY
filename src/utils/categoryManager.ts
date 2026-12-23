import { DEFAULT_CATEGORIES } from '../data/mockData';
import type { Category } from '../types';
import {
  deleteCategoryFromFirestore,
  saveCategoryToFirestore,
  saveStoreMetaToFirestore,
  subscribeLiveCategoriesFromFirestore,
  subscribeLiveStoreMetaFromFirestore,
} from './firebase';

export const CATEGORIES_STORAGE_KEY = 'bt-categories-v2';
export const CATEGORIES_UPDATED_EVENT = 'bt-categories-updated';

let realtimeAttached = false;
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

function hydrateCategoriesFromCloud(): void {
  if (realtimeAttached || typeof window === 'undefined') return;
  realtimeAttached = true;

  subscribeLiveStoreMetaFromFirestore((meta) => {
    if (meta.categoriesSynced === true) {
      cloudCategoriesSyncedFlag = true;
      if (lastCloudCategories !== null) {
        persistAndEmit(lastCloudCategories);
      }
    }
  });

  subscribeLiveCategoriesFromFirestore((remote) => {
    lastCloudCategories = remote;
    if (remote.length > 0 || cloudCategoriesSyncedFlag) {
      persistAndEmit(remote);
    }
  });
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

export function saveCategories(categories: Category[]): Category[] {
  const prev = getCategories();
  const nextIds = new Set(categories.map((c) => c.id || c.slug));
  persistAndEmit(categories);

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

export function resetCategories(): Category[] {
  return saveCategories(DEFAULT_CATEGORIES);
}

export function subscribeCategories(callback: (categories: Category[]) => void): () => void {
  hydrateCategoriesFromCloud();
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
