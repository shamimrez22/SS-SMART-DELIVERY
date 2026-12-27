import type { HeroSlide, SpecialOfferSettings } from '../types';
import {
  deleteHeroSlideFromFirestore,
  saveHeroSlideToFirestore,
  saveStoreMetaToFirestore,
  subscribeLiveHeroSlidesFromFirestore,
  subscribeLiveStoreMetaFromFirestore,
} from './firebase';
import {
  attachStoreWakeupSync,
  bumpLocalKnownVersionsNow,
  consumeBootHeroSlides,
  consumeBootStoreMeta,
  onStoreVersionWakeChange,
} from './firestoreBoot';

export const OFFERS_STORAGE_KEY = 'bt-special-offers-v2';
export const OFFERS_UPDATED_EVENT = 'bt-offers-updated';

let realtimeAttached = false;
let hydratedFromBoot = false;
let cloudOffersAuthoritative = false;
let cloudOffersSyncedFlag = false;
let liveOffersResolved = false;
let lastCloudSlides: HeroSlide[] | null = null;
let memoryOffers: SpecialOfferSettings | null = null;

export const OFFERS_READY_EVENT = 'bt-offers-ready';

function markOffersResolved(): void {
  if (liveOffersResolved) return;
  liveOffersResolved = true;
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(OFFERS_READY_EVENT));
  }
}

export function hasLiveOffersResolved(): boolean {
  if (liveOffersResolved) return true;
  if (typeof window === 'undefined') return false;
  try {
    const raw = localStorage.getItem(OFFERS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<SpecialOfferSettings>;
      if (Array.isArray(parsed.heroSlides) && parsed.heroSlides.length > 0) {
        return true;
      }
    }
  } catch {
    // ignore
  }
  return false;
}

const EMPTY_INITIAL_OFFERS: SpecialOfferSettings = {
  popupEnabled: false,
  popupTitle: '',
  popupSubtitle: '',
  popupCouponCode: '',
  popupDiscountText: '',
  promoBannerTitle: '',
  promoBannerText: '',
  heroSlides: [],
};

function persistAndEmit(next: SpecialOfferSettings): void {
  memoryOffers = next;
  try {
    localStorage.setItem(OFFERS_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota errors — memoryOffers holds the authoritative live state
  }
  window.dispatchEvent(new CustomEvent(OFFERS_UPDATED_EVENT, { detail: next }));
}

function applyOfferMetaFields(meta: Record<string, unknown>): void {
  const current = getSpecialOffers();
  const hasOfferFields =
    typeof meta.popupEnabled === 'boolean' ||
    typeof meta.popupTitle === 'string' ||
    typeof meta.popupSubtitle === 'string' ||
    typeof meta.popupCouponCode === 'string' ||
    typeof meta.popupDiscountText === 'string' ||
    typeof meta.promoBannerTitle === 'string' ||
    typeof meta.promoBannerText === 'string';
  if (!hasOfferFields) return;
  persistAndEmit({
    ...current,
    popupEnabled: typeof meta.popupEnabled === 'boolean' ? meta.popupEnabled : current.popupEnabled,
    popupTitle: typeof meta.popupTitle === 'string' ? meta.popupTitle : current.popupTitle,
    popupSubtitle: typeof meta.popupSubtitle === 'string' ? meta.popupSubtitle : current.popupSubtitle,
    popupCouponCode:
      typeof meta.popupCouponCode === 'string' ? meta.popupCouponCode : current.popupCouponCode,
    popupDiscountText:
      typeof meta.popupDiscountText === 'string'
        ? meta.popupDiscountText
        : current.popupDiscountText,
    promoBannerTitle:
      typeof meta.promoBannerTitle === 'string' ? meta.promoBannerTitle : current.promoBannerTitle,
    promoBannerText:
      typeof meta.promoBannerText === 'string' ? meta.promoBannerText : current.promoBannerText,
  });
}

function hydrateOffers(): void {
  if (typeof window === 'undefined') return;

  // Instant millisecond-0 Firestore REST prefetch (already started in index.html head!)
  if (!hydratedFromBoot) {
    hydratedFromBoot = true;
    void consumeBootStoreMeta().then((meta) => {
      if (!meta || cloudOffersAuthoritative) return;
      if (meta.offersSynced === true) cloudOffersSyncedFlag = true;
      applyOfferMetaFields(meta);
    });
    void consumeBootHeroSlides().then((bootSlides) => {
      if (bootSlides === null || cloudOffersAuthoritative) return;
      persistAndEmit({ ...getSpecialOffers(), heroSlides: bootSlides });
      markOffersResolved();
    });
  }

  if (realtimeAttached) return;
  realtimeAttached = true;
  attachStoreWakeupSync();

  subscribeLiveStoreMetaFromFirestore((meta) => {
    if (meta.offersSynced === true) {
      cloudOffersSyncedFlag = true;
      cloudOffersAuthoritative = true;
    }
    const metaRecord = meta as Record<string, unknown>;
    applyOfferMetaFields(metaRecord);
    if (cloudOffersSyncedFlag && lastCloudSlides !== null) {
      persistAndEmit({ ...getSpecialOffers(), heroSlides: lastCloudSlides });
      markOffersResolved();
    }
  });

  subscribeLiveHeroSlidesFromFirestore((remoteSlides, serverConfirmed) => {
    lastCloudSlides = remoteSlides;
    if (remoteSlides.length > 0 || cloudOffersSyncedFlag || serverConfirmed) {
      cloudOffersAuthoritative = true;
      markOffersResolved();
      persistAndEmit({ ...getSpecialOffers(), heroSlides: remoteSlides });
    }
  });

  // Wake-up safety net: refresh straight from Firestore REST only when storeMeta updateTime changed
  onStoreVersionWakeChange(() => {
    void consumeBootHeroSlides().then((freshSlides) => {
      if (freshSlides !== null) {
        persistAndEmit({ ...getSpecialOffers(), heroSlides: freshSlides });
        markOffersResolved();
      }
    });
    void consumeBootStoreMeta().then((meta) => {
      if (meta) applyOfferMetaFields(meta);
    });
  });
}

export function getSpecialOffers(): SpecialOfferSettings {
  if (memoryOffers) return memoryOffers;
  try {
    const raw = localStorage.getItem(OFFERS_STORAGE_KEY);
    if (!raw) return EMPTY_INITIAL_OFFERS;
    const parsed = JSON.parse(raw) as Partial<SpecialOfferSettings>;
    memoryOffers = {
      ...EMPTY_INITIAL_OFFERS,
      ...parsed,
      heroSlides: Array.isArray(parsed.heroSlides) ? parsed.heroSlides : [],
    };
    return memoryOffers;
  } catch {
    return EMPTY_INITIAL_OFFERS;
  }
}

function sameSlide(a: HeroSlide | undefined, b: HeroSlide): boolean {
  if (!a) return false;
  return (
    a.id === b.id &&
    a.title === b.title &&
    a.kicker === b.kicker &&
    a.subtitle === b.subtitle &&
    a.ctaLabel === b.ctaLabel &&
    a.ctaCategory === b.ctaCategory &&
    a.image === b.image &&
    Boolean(a.fullBanner) === Boolean(b.fullBanner) &&
    a.gradient === b.gradient
  );
}

export async function saveSpecialOffersAsync(
  next: SpecialOfferSettings,
  _authToken?: string | null
): Promise<{ cloudSynced: boolean; serverSynced: boolean; error?: string }> {
  const prev = getSpecialOffers();
  const prevById = new Map(prev.heroSlides.map((s, idx) => [s.id, { slide: s, idx }]));
  const nextIds = new Set(next.heroSlides.map((s) => s.id));
  persistAndEmit(next);

  let cloudError: string | undefined;
  const slidesToWrite = next.heroSlides
    .map((slide, idx) => ({ slide, idx }))
    .filter(({ slide, idx }) => {
      const prior = prevById.get(slide.id);
      return !prior || prior.idx !== idx || !sameSlide(prior.slide, slide);
    });

  const [savedSlides, deletedSlides, metaSynced] = await Promise.all([
    Promise.all(
      slidesToWrite.map(({ slide, idx }) =>
        saveHeroSlideToFirestore(slide, idx).catch((err) => {
          if (!cloudError) cloudError = err instanceof Error ? err.message : String(err);
          return false;
        })
      )
    ),
    Promise.all(
      prev.heroSlides
        .filter((old) => !nextIds.has(old.id))
        .map((old) =>
          deleteHeroSlideFromFirestore(old.id).catch((err) => {
            if (!cloudError) cloudError = err instanceof Error ? err.message : String(err);
            return false;
          })
        )
    ),
    saveStoreMetaToFirestore({
      offersSynced: true,
      popupEnabled: Boolean(next.popupEnabled),
      popupTitle: next.popupTitle,
      popupSubtitle: next.popupSubtitle,
      popupCouponCode: next.popupCouponCode,
      popupDiscountText: next.popupDiscountText,
      promoBannerTitle: next.promoBannerTitle,
      promoBannerText: next.promoBannerText,
    }).catch((err) => {
      if (!cloudError) cloudError = err instanceof Error ? err.message : String(err);
      return false;
    }),
  ]);

  const allSlidesSaved = savedSlides.length === 0 || savedSlides.every(Boolean);
  const allSlidesDeleted = deletedSlides.length === 0 || deletedSlides.every(Boolean);
  const cloudSynced = Boolean(metaSynced && allSlidesSaved && allSlidesDeleted);
  if (cloudSynced) {
    cloudOffersAuthoritative = true;
    cloudOffersSyncedFlag = true;
    bumpLocalKnownVersionsNow();
  }

  return { cloudSynced, serverSynced: cloudSynced, error: cloudSynced ? undefined : cloudError };
}

export function saveSpecialOffers(
  next: SpecialOfferSettings,
  authToken?: string | null
): SpecialOfferSettings {
  void saveSpecialOffersAsync(next, authToken);
  return next;
}

export function subscribeSpecialOffers(
  callback: (offers: SpecialOfferSettings) => void
): () => void {
  hydrateOffers();
  const handleCustom = (e: Event) => {
    const detail = (e as CustomEvent<SpecialOfferSettings>).detail;
    callback(detail ?? getSpecialOffers());
  };
  const handleStorage = (e: StorageEvent) => {
    if (e.key === OFFERS_STORAGE_KEY) {
      memoryOffers = null;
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
