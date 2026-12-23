import { DEFAULT_SPECIAL_OFFERS } from '../data/mockData';
import type { SpecialOfferSettings } from '../types';

export const OFFERS_STORAGE_KEY = 'bt-special-offers-v2';
export const OFFERS_UPDATED_EVENT = 'bt-offers-updated';

export function getSpecialOffers(): SpecialOfferSettings {
  try {
    const raw = localStorage.getItem(OFFERS_STORAGE_KEY);
    if (!raw) return DEFAULT_SPECIAL_OFFERS;
    const parsed = JSON.parse(raw) as Partial<SpecialOfferSettings>;
    return {
      ...DEFAULT_SPECIAL_OFFERS,
      ...parsed,
      heroSlides:
        Array.isArray(parsed.heroSlides) && parsed.heroSlides.length > 0
          ? parsed.heroSlides
          : DEFAULT_SPECIAL_OFFERS.heroSlides,
    };
  } catch {
    return DEFAULT_SPECIAL_OFFERS;
  }
}

export function saveSpecialOffers(next: SpecialOfferSettings): SpecialOfferSettings {
  localStorage.setItem(OFFERS_STORAGE_KEY, JSON.stringify(next));
  window.dispatchEvent(new CustomEvent(OFFERS_UPDATED_EVENT, { detail: next }));
  return next;
}

export function subscribeSpecialOffers(
  callback: (offers: SpecialOfferSettings) => void
): () => void {
  const handleCustom = () => callback(getSpecialOffers());
  const handleStorage = (e: StorageEvent) => {
    if (e.key === OFFERS_STORAGE_KEY) {
      callback(getSpecialOffers());
    }
  };
  window.addEventListener(OFFERS_UPDATED_EVENT, handleCustom);
  window.addEventListener('storage', handleStorage);
  return () => {
    window.removeEventListener(OFFERS_UPDATED_EVENT, handleCustom);
    window.removeEventListener('storage', handleStorage);
  };
}
