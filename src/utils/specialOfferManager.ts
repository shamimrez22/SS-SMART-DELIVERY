import { DEFAULT_SPECIAL_OFFERS } from '../data/mockData';
import type { HeroSlide, SpecialOfferSettings } from '../types';
import {
  deleteHeroSlideFromFirestore,
  saveHeroSlideToFirestore,
  saveStoreMetaToFirestore,
  subscribeLiveHeroSlidesFromFirestore,
  subscribeLiveStoreMetaFromFirestore,
} from './firebase';

export const OFFERS_STORAGE_KEY = 'bt-special-offers-v2';
export const OFFERS_UPDATED_EVENT = 'bt-offers-updated';

let realtimeAttached = false;
let cloudOffersSyncedFlag = false;
let lastCloudSlides: HeroSlide[] | null = null;

function persistAndEmit(next: SpecialOfferSettings): void {
  try {
    localStorage.setItem(OFFERS_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota errors
  }
  window.dispatchEvent(new CustomEvent(OFFERS_UPDATED_EVENT, { detail: next }));
}

function hydrateOffersFromCloud(): void {
  if (realtimeAttached || typeof window === 'undefined') return;
  realtimeAttached = true;

  subscribeLiveStoreMetaFromFirestore((meta) => {
    if (meta.offersSynced === true) cloudOffersSyncedFlag = true;
    const hasOfferFields =
      typeof meta.popupEnabled === 'boolean' ||
      typeof meta.popupTitle === 'string' ||
      typeof meta.popupSubtitle === 'string' ||
      typeof meta.popupCouponCode === 'string' ||
      typeof meta.popupDiscountText === 'string' ||
      typeof meta.promoBannerTitle === 'string' ||
      typeof meta.promoBannerText === 'string';
    if (hasOfferFields) {
      const current = getSpecialOffers();
      persistAndEmit({
        ...current,
        popupEnabled:
          typeof meta.popupEnabled === 'boolean' ? meta.popupEnabled : current.popupEnabled,
        popupTitle: typeof meta.popupTitle === 'string' ? meta.popupTitle : current.popupTitle,
        popupSubtitle:
          typeof meta.popupSubtitle === 'string' ? meta.popupSubtitle : current.popupSubtitle,
        popupCouponCode:
          typeof meta.popupCouponCode === 'string' ? meta.popupCouponCode : current.popupCouponCode,
        popupDiscountText:
          typeof meta.popupDiscountText === 'string'
            ? meta.popupDiscountText
            : current.popupDiscountText,
        promoBannerTitle:
          typeof meta.promoBannerTitle === 'string'
            ? meta.promoBannerTitle
            : current.promoBannerTitle,
        promoBannerText:
          typeof meta.promoBannerText === 'string' ? meta.promoBannerText : current.promoBannerText,
      });
    }
    if (cloudOffersSyncedFlag && lastCloudSlides && lastCloudSlides.length > 0) {
      persistAndEmit({ ...getSpecialOffers(), heroSlides: lastCloudSlides });
    }
  });

  subscribeLiveHeroSlidesFromFirestore((remoteSlides) => {
    lastCloudSlides = remoteSlides;
    if (remoteSlides.length > 0) {
      persistAndEmit({ ...getSpecialOffers(), heroSlides: remoteSlides });
    }
  });
}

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
  const prev = getSpecialOffers();
  const nextIds = new Set(next.heroSlides.map((s) => s.id));
  persistAndEmit(next);

  next.heroSlides.forEach((slide, idx) => {
    void saveHeroSlideToFirestore(slide, idx).catch(() => {});
  });
  prev.heroSlides.forEach((old) => {
    if (!nextIds.has(old.id)) {
      void deleteHeroSlideFromFirestore(old.id).catch(() => {});
    }
  });
  void saveStoreMetaToFirestore({
    offersSynced: true,
    popupEnabled: Boolean(next.popupEnabled),
    popupTitle: next.popupTitle,
    popupSubtitle: next.popupSubtitle,
    popupCouponCode: next.popupCouponCode,
    popupDiscountText: next.popupDiscountText,
    promoBannerTitle: next.promoBannerTitle,
    promoBannerText: next.promoBannerText,
  }).catch(() => {});
  return next;
}

export function subscribeSpecialOffers(
  callback: (offers: SpecialOfferSettings) => void
): () => void {
  hydrateOffersFromCloud();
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
