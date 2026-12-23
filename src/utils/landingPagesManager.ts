import type { LandingPageConfig } from '../types';
import {
  deleteLandingPageFromFirestore,
  saveLandingPageToFirestore,
  saveStoreMetaToFirestore,
  subscribeLiveLandingPagesFromFirestore,
  subscribeLiveStoreMetaFromFirestore,
} from './firebase';
import { LOCAL_ADMIN_TOKEN } from './localAuth';
import { subscribeRealtimeEvent } from './realtimeSync';
import { idbGet, idbSet, safeLocalSet, slugifyText } from './scaledStore';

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
let hydratedFromServer = false;
let realtimeAttached = false;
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

export function hydrateLandingPagesFromDB(): void {
  if (!hydratedFromIdb && typeof window !== 'undefined') {
    hydratedFromIdb = true;
    void idbGet<LandingPageConfig[]>(LANDING_PAGES_STORAGE_KEY).then((stored) => {
      if (
        Array.isArray(stored) &&
        stored.length > 0 &&
        !hydratedFromServer &&
        !cloudLpAuthoritative
      ) {
        memoryPages = stored;
        window.dispatchEvent(new CustomEvent(LANDING_PAGES_UPDATED_EVENT, { detail: stored }));
      }
    });
  }

  if (!hydratedFromServer && typeof window !== 'undefined') {
    hydratedFromServer = true;
    void fetch('/api/store/landing-pages', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { landingPages?: LandingPageConfig[] } | null) => {
        if (cloudLpAuthoritative) return;
        if (data && Array.isArray(data.landingPages) && data.landingPages.length > 0) {
          persistAndEmit(data.landingPages);
        }
      })
      .catch(() => {
        // Offline fallback
      });
  }

  if (!realtimeAttached && typeof window !== 'undefined') {
    realtimeAttached = true;
    subscribeRealtimeEvent('landingPages', (payload) => {
      const data = payload as { landingPages?: LandingPageConfig[] } | null;
      if (data && Array.isArray(data.landingPages)) {
        persistAndEmit(data.landingPages);
      }
    });

    subscribeLiveStoreMetaFromFirestore((meta) => {
      if (meta.landingPagesSynced === true) {
        cloudLpSyncedFlag = true;
        if (lastCloudPages !== null) {
          cloudLpAuthoritative = true;
          persistAndEmit(lastCloudPages);
        }
      }
    });

    subscribeLiveLandingPagesFromFirestore((remotePages, hasDocs) => {
      const sorted = [...remotePages].sort(
        (a, b) => (Date.parse(b.createdAt || '') || 0) - (Date.parse(a.createdAt || '') || 0)
      );
      lastCloudPages = sorted;
      if (hasDocs || cloudLpSyncedFlag) {
        cloudLpAuthoritative = true;
        persistAndEmit(sorted);
      }
    });

    const syncLatestLp = () => {
      if (cloudLpAuthoritative) return;
      void fetch('/api/store/landing-pages', { cache: 'no-store' })
        .then((res) => (res.ok ? res.json() : null))
        .then((data: { landingPages?: LandingPageConfig[] } | null) => {
          if (cloudLpAuthoritative) return;
          if (data && Array.isArray(data.landingPages) && data.landingPages.length > 0) {
            persistAndEmit(data.landingPages);
          }
        })
        .catch(() => {});
    };
    window.addEventListener('focus', syncLatestLp);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') syncLatestLp();
    });
  }
}

export async function pushLandingPagesToServer(
  pages: LandingPageConfig[],
  authToken?: string | null
): Promise<void> {
  if (!authToken || authToken === LOCAL_ADMIN_TOKEN) return;
  try {
    await fetch('/api/admin/landing-pages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${authToken}`,
      },
      body: JSON.stringify({ landingPages: pages }),
    });
  } catch {
    // Keep local save
  }
}

export function getLandingPages(): LandingPageConfig[] {
  if (memoryPages) return memoryPages;
  try {
    const raw = localStorage.getItem(LANDING_PAGES_STORAGE_KEY);
    if (!raw) {
      memoryPages = DEFAULT_LANDING_PAGES;
      return memoryPages;
    }
    const parsed = JSON.parse(raw);
    memoryPages = Array.isArray(parsed) ? (parsed as LandingPageConfig[]) : DEFAULT_LANDING_PAGES;
    return memoryPages;
  } catch {
    memoryPages = DEFAULT_LANDING_PAGES;
    return memoryPages;
  }
}

export function saveLandingPages(
  pages: LandingPageConfig[],
  authToken?: string | null
): LandingPageConfig[] {
  const prev = getLandingPages();
  const nextIds = new Set(pages.map((p) => p.id));
  persistAndEmit(pages);
  void pushLandingPagesToServer(pages, authToken);

  // Mirror added, updated, and deleted landing pages immediately to Firestore
  let touched = false;
  pages.forEach((lp) => {
    const old = prev.find((x) => x.id === lp.id);
    if (!old || old !== lp) {
      touched = true;
      void saveLandingPageToFirestore(lp).catch(() => {});
    }
  });
  prev.forEach((old) => {
    if (!nextIds.has(old.id)) {
      touched = true;
      void deleteLandingPageFromFirestore(old.id).catch(() => {});
    }
  });
  if (touched) {
    void saveStoreMetaToFirestore({ landingPagesSynced: true }).catch(() => {});
  }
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
