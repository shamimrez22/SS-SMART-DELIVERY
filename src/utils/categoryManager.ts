import { DEFAULT_CATEGORIES } from '../data/mockData';
import type { Category } from '../types';

export const CATEGORIES_STORAGE_KEY = 'bt-categories-v2';
export const CATEGORIES_UPDATED_EVENT = 'bt-categories-updated';

export function getCategories(): Category[] {
  try {
    const raw = localStorage.getItem(CATEGORIES_STORAGE_KEY);
    if (!raw) return DEFAULT_CATEGORIES;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.length === 0) return DEFAULT_CATEGORIES;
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
  localStorage.setItem(CATEGORIES_STORAGE_KEY, JSON.stringify(categories));
  window.dispatchEvent(new CustomEvent(CATEGORIES_UPDATED_EVENT, { detail: categories }));
  return categories;
}

export function resetCategories(): Category[] {
  return saveCategories(DEFAULT_CATEGORIES);
}

export function subscribeCategories(callback: (categories: Category[]) => void): () => void {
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
