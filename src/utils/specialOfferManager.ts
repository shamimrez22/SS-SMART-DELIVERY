import { DEFAULT_SPECIAL_OFFERS } from '../data/mockData';
import type { HeroSlide, SpecialOfferSettings } from '../types';
import {
  deleteHeroSlideFromFirestore,
  saveHeroSlideToFirestore,
  saveStoreMetaToFirestore,
  subscribeLiveHeroSlidesFromFirestore,
  subscribeLiveStoreMetaFromFirestore,
} from './firebase';
import { LOCAL_ADMIN_TOKEN } from './localAuth';
import { subscribeRealtimeEvent } from './realtimeSync';

export const OFFERS_STORAGE_KEY = 'bt-special-offers-v2';
export const OFFERS_UPDATED_EVENT = 'bt-offers-updated';

let realtimeAttached = false;
let hydratedFromServer = false;
let cloudOffersSyncedFlag = false;
let lastCloudSlides: HeroSlide[] | null = null;

function normalizeOffers(incoming: Partial<SpecialOfferSettings>): SpecialOfferSettings {
  return {
    ...DEFAULT_SPECIAL_OFFERS,
    ...incoming,
    heroSlides:
      Array.isArray(incoming.heroSlides) && incoming.heroSlides.length > 0
        ? incoming.heroSlides
        : getSpecialOffers().heroSlides,
  };
}

function persistAndEmit(next: SpecialOfferSettings): void {
  try {
    localStorage.setItem(OFFERS_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota errors
  }
  window.dispatchEvent(new CustomEvent(OFFERS_UPDATED_EVENT, { detail: next }));
}

function hydrateOffers(): void {
  if (typeof window === 'undefined') return;
  if (!hydratedFromServer) {
    hydratedFromServer = true;
    void fetch('/api/store/offers', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { offers?: Partial<SpecialOfferSettings> | null } | null) => {
        if (data?.offers && typeof data.offers === 'object') {
          persistAndEmit(normalizeOffers(data.offers));
        }
      })
      .catch(() => {});
  }

  if (realtimeAttached) return;
  realtimeAttached = true;

  subscribeRealtimeEvent('offers', (payload) => {
    const data = payload as { offers?: Partial<SpecialOfferSettings> } | null;
    if (data?.offers && typeof data.offers === 'object') {
      persistAndEmit(normalizeOffers(data.offers));
    }
  });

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

  const syncLatest = () => {
    void fetch('/api/store/offers', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { offers?: Partial<SpecialOfferSettings> | null } | null) => {
        if (data?.offers && typeof data.offers === 'object') {
          persistAndEmit(normalizeOffers(data.offers));
        }
      })
      .catch(() => {});
  };
  window.addEventListener('focus', syncLatest);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') syncLatest();
  });
}

async function pushOffersToServer(
  next: SpecialOfferSettings,
  authToken?: string | null
): Promise<void> {
  if (!authToken || authToken === LOCAL_ADMIN_TOKEN) return;
  try {
    await fetch('/api/admin/offers', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${authToken}`,
      },
      body: JSON.stringify({ offers: next }),
    });
  } catch {
    // Keep local save
  }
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

export function saveSpecialOffers(
  next: SpecialOfferSettings,
  authToken?: string | null
): SpecialOfferSettings {
  const prev = getSpecialOffers();
  const nextIds = new Set(next.heroSlides.map((s) => s.id));
  persistAndEmit(next);
  void pushOffersToServer(next, authToken);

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
  hydrateOffers();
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
