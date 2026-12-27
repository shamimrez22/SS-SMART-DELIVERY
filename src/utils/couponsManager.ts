import type { CouponDefinition } from '../types';
import { LIVE_SNAPSHOT } from '../defaults/liveSnapshot';
import {
  deleteCouponFromFirestore,
  saveCouponToFirestore,
  saveStoreMetaToFirestore,
  subscribeLiveCouponsFromFirestore,
  subscribeLiveStoreMetaFromFirestore,
} from './firebase';
import {
  attachStoreWakeupSync,
  bumpLocalKnownVersionsNow,
  checkBootMetaChanged,
  consumeBootCoupons,
  onStoreVersionWakeChange,
} from './firestoreBoot';

export const COUPONS_STORAGE_KEY = 'bt-coupons-v2';
export const COUPONS_UPDATED_EVENT = 'bt-coupons-updated';

let realtimeAttached = false;
let hydratedFromBoot = false;
let cloudCouponsAuthoritative = false;
let cloudCouponsSyncedFlag = false;
let lastCloudCoupons: CouponDefinition[] | null = null;
let memoryCoupons: CouponDefinition[] | null = null;

function persistAndEmit(next: CouponDefinition[]): void {
  memoryCoupons = next;
  try {
    localStorage.setItem(COUPONS_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota errors — memoryCoupons holds the live state
  }
  window.dispatchEvent(new CustomEvent(COUPONS_UPDATED_EVENT, { detail: next }));
}

function hydrateCoupons(): void {
  if (typeof window === 'undefined') return;
  if (!hydratedFromBoot) {
    hydratedFromBoot = true;
    void checkBootMetaChanged().then(({ metaChanged }) => {
      if (!metaChanged || cloudCouponsAuthoritative) return;
      return consumeBootCoupons().then((bootCoupons) => {
        if (bootCoupons === null || cloudCouponsAuthoritative) return;
        persistAndEmit(bootCoupons);
      });
    });
  }

  if (realtimeAttached) return;
  realtimeAttached = true;
  attachStoreWakeupSync();

  subscribeLiveStoreMetaFromFirestore((meta) => {
    if (meta.couponsSynced === true) {
      cloudCouponsSyncedFlag = true;
      if (lastCloudCoupons !== null) {
        cloudCouponsAuthoritative = true;
        persistAndEmit(lastCloudCoupons);
      }
    }
  });

  subscribeLiveCouponsFromFirestore((remote, serverConfirmed) => {
    lastCloudCoupons = remote;
    if (remote.length > 0 || cloudCouponsSyncedFlag || serverConfirmed) {
      cloudCouponsAuthoritative = true;
      persistAndEmit(remote);
    }
  });

  onStoreVersionWakeChange(() => {
    void consumeBootCoupons().then((fresh) => {
      if (fresh !== null) persistAndEmit(fresh);
    });
  });
}

export function getCoupons(): CouponDefinition[] {
  if (memoryCoupons) return memoryCoupons;
  try {
    const raw = localStorage.getItem(COUPONS_STORAGE_KEY);
    if (raw === null) {
      memoryCoupons = LIVE_SNAPSHOT.coupons;
      return memoryCoupons;
    }
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    memoryCoupons = parsed as CouponDefinition[];
    return memoryCoupons;
  } catch {
    return LIVE_SNAPSHOT.coupons;
  }
}

export async function saveCouponsAsync(
  coupons: CouponDefinition[],
  _authToken?: string | null
): Promise<{ cloudSynced: boolean; serverSynced: boolean }> {
  const prev = getCoupons();
  const nextCodes = new Set(coupons.map((c) => c.code.toUpperCase()));
  const [savedList, deletedList, metaSynced] = await Promise.all([
    Promise.all(coupons.map((cp) => saveCouponToFirestore(cp).catch(() => false))),
    Promise.all(
      prev
        .filter((old) => !nextCodes.has(old.code.toUpperCase()))
        .map((old) => deleteCouponFromFirestore(old.code).catch(() => false))
    ),
    saveStoreMetaToFirestore({ couponsSynced: true }).catch(() => false),
  ]);

  const allSaved = savedList.length === 0 || savedList.every(Boolean);
  const allDeleted = deletedList.length === 0 || deletedList.every(Boolean);
  const cloudSynced = Boolean(metaSynced && allSaved && allDeleted);
  if (cloudSynced) {
    cloudCouponsAuthoritative = true;
    cloudCouponsSyncedFlag = true;
    persistAndEmit(coupons);
    bumpLocalKnownVersionsNow();
  }

  return { cloudSynced, serverSynced: cloudSynced };
}

export function saveCoupons(
  coupons: CouponDefinition[],
  authToken?: string | null
): CouponDefinition[] {
  void saveCouponsAsync(coupons, authToken);
  return coupons;
}

export function subscribeCoupons(callback: (coupons: CouponDefinition[]) => void): () => void {
  hydrateCoupons();
  const handleCustom = (e: Event) => {
    const detail = (e as CustomEvent<CouponDefinition[]>).detail;
    callback(Array.isArray(detail) ? detail : getCoupons());
  };
  const handleStorage = (e: StorageEvent) => {
    if (e.key === COUPONS_STORAGE_KEY) {
      memoryCoupons = null;
      callback(getCoupons());
    }
  };
  window.addEventListener(COUPONS_UPDATED_EVENT, handleCustom);
  window.addEventListener('storage', handleStorage);
  return () => {
    window.removeEventListener(COUPONS_UPDATED_EVENT, handleCustom);
    window.removeEventListener('storage', handleStorage);
  };
}
