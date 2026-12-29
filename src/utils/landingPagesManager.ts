import type { LandingPageConfig, Product } from '../types';
import { LIVE_SNAPSHOT } from '../defaults/liveSnapshot';
import {
  deleteLandingPageFromFirestore,
  saveLandingPageToFirestore,
  saveStoreMetaToFirestore,
  subscribeLiveLandingPagesFromFirestore,
  subscribeLiveStoreMetaFromFirestore,
} from './firebase';
import { getDiscountedPrice } from './formatters';
import {
  bumpLocalKnownVersionsNow,
  consumeBootLandingPageBySlug,
  consumeBootLandingPages,
} from './firestoreBoot';
import { idbGet, idbSet, safeLocalSet, slugifyText } from './scaledStore';
import {
  didPruneStaleCachesThisBoot,
  ensureFreshLocalCacheForSnapshot,
  isFirestoreNewerThanSnapshot,
} from './snapshotGate';

export const LANDING_PAGES_STORAGE_KEY = 'bt-landing-pages-v2';
export const LANDING_PAGES_UPDATED_EVENT = 'bt-landing-pages-updated';

export const DEFAULT_LANDING_PAGES: LandingPageConfig[] = [
  {
    id: 'lp-jamdani-eid',
    slug: 'royal-jamdani-offer',
    headline: 'ROYAL MAROON DHAKAI JAMDANI — LIMITED FESTIVE OFFER!',
    subheadline:
      'Authentic 84-count cotton Jamdani handwoven by master weavers. Order now with zero advance payment and nationwide cash on delivery.',
    productId: 'bt-101',
    offerPrice: 7480,
    regularPrice: 8500,
    badgeText: '12% SPECIAL DISCOUNT + FREE DELIVERY',
    highlights: [
      '100% AUTHENTIC RUPGANJ HANDLOOM DHAKAI JAMDANI',
      'INSPECT QUALITY IN PERSON BEFORE PAYING ON DELIVERY',
      'COMPLIMENTARY PREMIUM GIFT BOX PACKAGING',
      'EASY 7-DAY EXCHANGE GUARANTEE',
    ],
    ctaText: 'ORDER NOW — CASH ON DELIVERY',
    active: true,
    createdAt: '2026-12-20T10:00:00Z',
  },
];

let memoryPages: LandingPageConfig[] | null = null;
let hydratedFromIdb = false;
let realtimeAttached = false;
let lpStreamAttached = false;
let cloudLpAuthoritative = false;
let cloudLpSyncedFlag = false;
let lastCloudPages: LandingPageConfig[] | null = null;

function persistAndEmit(next: LandingPageConfig[]): void {
  memoryPages = next;
  safeLocalSet(LANDING_PAGES_STORAGE_KEY, JSON.stringify(next));
  void idbSet(LANDING_PAGES_STORAGE_KEY, next);
  window.dispatchEvent(new CustomEvent(LANDING_PAGES_UPDATED_EVENT, { detail: next }));
}

export function ensureUniqueLandingSlug(
  desired: string,
  existing: LandingPageConfig[],
  excludeId?: string
): string {
  const base = slugifyText(desired) || `offer-${Date.now()}`;
  const used = new Set(
    existing.filter((p) => p.id !== excludeId).map((p) => p.slug.toLowerCase())
  );
  if (!used.has(base)) return base;
  let counter = 2;
  while (used.has(`${base}-${counter}`)) counter += 1;
  return `${base}-${counter}`;
}

export function buildAutoLandingPageForProduct(product: Product): LandingPageConfig {
  const offerPrice = getDiscountedPrice(product.price, product.discountPercent, product.salePrice);
  const hasDiscount = Boolean(
    (typeof product.salePrice === 'number' && product.salePrice > 0 && product.salePrice < product.price) ||
      (product.discountPercent && product.discountPercent > 0)
  );
  return {
    id: `auto-lp-${product.id}`,
    slug: slugifyText(product.sku || product.nameEn || product.name || product.id) || product.id,
    headline: product.name,
    subheadline: product.description || product.descriptionEn || '',
    productId: product.id,
    mainImage: product.image,
    relatedCategory: product.category,
    offerPrice,
    regularPrice: product.price,
    badgeText: hasDiscount ? `${product.discountPercent}% SPECIAL DISCOUNT` : 'SPECIAL OFFER',
    highlights: [],
    ctaText: 'অর্ডার কনফার্ম করুন',
    active: true,
    createdAt: product.createdAt,
  };
}

export function resolveProductLandingPage(
  product: Product,
  pages: LandingPageConfig[]
): { config: LandingPageConfig; isAuto: boolean } {
  const existing = pages.find((lp) => lp.productId === product.id && lp.active !== false);
  if (existing) {
    return { config: existing, isAuto: false };
  }
  return { config: buildAutoLandingPageForProduct(product), isAuto: true };
}

export function hydrateLandingPagesFromDB(): void {
  if (!hydratedFromIdb && typeof window !== 'undefined') {
    hydratedFromIdb = true;
    let explicitlyEmpty = false;
    try {
      const raw = localStorage.getItem(LANDING_PAGES_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length === 0) explicitlyEmpty = true;
      }
    } catch {
      // ignore
    }
    void idbGet<LandingPageConfig[]>(LANDING_PAGES_STORAGE_KEY).then((stored) => {
      if (
        !explicitlyEmpty &&
        !didPruneStaleCachesThisBoot() &&
        Array.isArray(stored) &&
        stored.length > 0 &&
        !cloudLpAuthoritative
      ) {
        memoryPages = stored;
        window.dispatchEvent(new CustomEvent(LANDING_PAGES_UPDATED_EVENT, { detail: stored }));
      }
    });
  }

  if (!realtimeAttached && typeof window !== 'undefined') {
    realtimeAttached = true;

    const attachLpStream = () => {
      if (lpStreamAttached) return;
      lpStreamAttached = true;
      subscribeLiveLandingPagesFromFirestore((remotePages, hasDocs, serverConfirmed) => {
        const sorted = [...remotePages].sort(
          (a, b) => (Date.parse(b.createdAt || '') || 0) - (Date.parse(a.createdAt || '') || 0)
        );
        lastCloudPages = sorted;
        if (hasDocs || cloudLpSyncedFlag || serverConfirmed) {
          cloudLpAuthoritative = true;
          persistAndEmit(sorted);
        }
      });
    };

    const mergeAndEmit = (incoming: LandingPageConfig[]) => {
      if (incoming.length === 0) return;
      const byId = new Map<string, LandingPageConfig>();
      for (const existing of getLandingPages()) {
        byId.set(existing.id, existing);
      }
      for (const item of incoming) {
        if (item && item.id) byId.set(item.id, item);
      }
      const merged = Array.from(byId.values()).sort(
        (a, b) => (Date.parse(b.createdAt || '') || 0) - (Date.parse(a.createdAt || '') || 0)
      );
      if (!cloudLpAuthoritative) {
        memoryPages = merged;
        window.dispatchEvent(new CustomEvent(LANDING_PAGES_UPDATED_EVENT, { detail: merged }));
      }
    };

    const params = new URLSearchParams(window.location.search);
    const lpSlug = (params.get('lp') || '').trim();
    const shouldFetchImmediately =
      Boolean(lpSlug) || LIVE_SNAPSHOT.landingPages.length === 0 || getLandingPages().length === 0;

    if (lpSlug) {
      void consumeBootLandingPageBySlug(lpSlug).then((hit) => {
        if (hit && !cloudLpAuthoritative) {
          mergeAndEmit([hit]);
        }
      });
    }

    if (shouldFetchImmediately) {
      void consumeBootLandingPages().then((fastList) => {
        if (Array.isArray(fastList) && fastList.length > 0 && !cloudLpAuthoritative) {
          mergeAndEmit(fastList);
        }
      });
      attachLpStream();
    }

    subscribeLiveStoreMetaFromFirestore((meta) => {
      if (meta.landingPagesSynced === true) {
        cloudLpSyncedFlag = true;
      }
      if (isFirestoreNewerThanSnapshot(meta.updatedAtMs)) {
        attachLpStream();
        if (meta.landingPagesSynced === true && lastCloudPages !== null) {
          cloudLpAuthoritative = true;
          persistAndEmit(lastCloudPages);
        }
      } else {
        cloudLpAuthoritative = true;
      }
    });
  }
}

export async function pushLandingPagesToServer(
  _pages: LandingPageConfig[],
  _authToken?: string | null
): Promise<boolean> {
  return true;
}

export function getLandingPages(): LandingPageConfig[] {
  ensureFreshLocalCacheForSnapshot();
  if (memoryPages) return memoryPages;
  try {
    const raw = localStorage.getItem(LANDING_PAGES_STORAGE_KEY);
    if (raw === null) {
      memoryPages = LIVE_SNAPSHOT.landingPages;
      return memoryPages;
    }
    const parsed = JSON.parse(raw);
    memoryPages = Array.isArray(parsed) ? (parsed as LandingPageConfig[]) : [];
    return memoryPages;
  } catch {
    memoryPages = LIVE_SNAPSHOT.landingPages;
    return memoryPages;
  }
}

export async function saveLandingPagesAsync(
  pages: LandingPageConfig[],
  _authToken?: string | null
): Promise<{ cloudSynced: boolean; serverSynced: boolean }> {
  const prev = getLandingPages();
  const nextIds = new Set(pages.map((p) => p.id));
  const changed = pages.filter((lp) => {
    const old = prev.find((x) => x.id === lp.id);
    return !old || old !== lp;
  });
  const removed = prev.filter((old) => !nextIds.has(old.id));
  const touched = changed.length > 0 || removed.length > 0;

  const [savedList, deletedList, metaSynced] = await Promise.all([
    Promise.all(changed.map((lp) => saveLandingPageToFirestore(lp).catch(() => false))),
    Promise.all(removed.map((old) => deleteLandingPageFromFirestore(old.id).catch(() => false))),
    touched ? saveStoreMetaToFirestore({ landingPagesSynced: true }).catch(() => false) : Promise.resolve(true),
  ]);

  const allSaved = savedList.length === 0 || savedList.every(Boolean);
  const allDeleted = deletedList.length === 0 || deletedList.every(Boolean);
  const cloudSynced = Boolean(touched ? metaSynced && allSaved && allDeleted : cloudLpSyncedFlag);
  if (cloudSynced) {
    cloudLpAuthoritative = true;
    cloudLpSyncedFlag = true;
    persistAndEmit(pages);
    bumpLocalKnownVersionsNow();
  }

  return { cloudSynced, serverSynced: cloudSynced };
}

export function saveLandingPages(
  pages: LandingPageConfig[],
  authToken?: string | null
): LandingPageConfig[] {
  void saveLandingPagesAsync(pages, authToken);
  return pages;
}

export function subscribeLandingPages(
  callback: (pages: LandingPageConfig[]) => void
): () => void {
  hydrateLandingPagesFromDB();
  const handleCustom = () => callback(getLandingPages());
  const handleStorage = (e: StorageEvent) => {
    if (e.key === LANDING_PAGES_STORAGE_KEY) {
      memoryPages = null;
      callback(getLandingPages());
    }
  };
  window.addEventListener(LANDING_PAGES_UPDATED_EVENT, handleCustom);
  window.addEventListener('storage', handleStorage);
  return () => {
    window.removeEventListener(LANDING_PAGES_UPDATED_EVENT, handleCustom);
    window.removeEventListener('storage', handleStorage);
  };
}
