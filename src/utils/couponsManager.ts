import { COUPONS } from '../data/mockData';
import type { CouponDefinition } from '../types';
import {
  deleteCouponFromFirestore,
  saveCouponToFirestore,
  saveStoreMetaToFirestore,
  subscribeLiveCouponsFromFirestore,
  subscribeLiveStoreMetaFromFirestore,
} from './firebase';

export const COUPONS_STORAGE_KEY = 'bt-coupons-v2';
export const COUPONS_UPDATED_EVENT = 'bt-coupons-updated';

const DEFAULT_COUPONS_WITH_STATUS: CouponDefinition[] = COUPONS.map((c) => ({
  ...c,
  active: true,
}));

let realtimeAttached = false;
let cloudCouponsSyncedFlag = false;
let lastCloudCoupons: CouponDefinition[] | null = null;

function persistAndEmit(next: CouponDefinition[]): void {
  try {
    localStorage.setItem(COUPONS_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota errors
  }
  window.dispatchEvent(new CustomEvent(COUPONS_UPDATED_EVENT, { detail: next }));
}

function hydrateCouponsFromCloud(): void {
  if (realtimeAttached || typeof window === 'undefined') return;
  realtimeAttached = true;

  subscribeLiveStoreMetaFromFirestore((meta) => {
    if (meta.couponsSynced === true) {
      cloudCouponsSyncedFlag = true;
      if (lastCloudCoupons !== null) {
        persistAndEmit(lastCloudCoupons);
      }
    }
  });

  subscribeLiveCouponsFromFirestore((remote) => {
    lastCloudCoupons = remote;
    if (remote.length > 0 || cloudCouponsSyncedFlag) {
      persistAndEmit(remote);
    }
  });
}

export function getCoupons(): CouponDefinition[] {
  try {
    const raw = localStorage.getItem(COUPONS_STORAGE_KEY);
    if (!raw) return DEFAULT_COUPONS_WITH_STATUS;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return DEFAULT_COUPONS_WITH_STATUS;
    return parsed.length > 0 || cloudCouponsSyncedFlag
      ? (parsed as CouponDefinition[])
      : DEFAULT_COUPONS_WITH_STATUS;
  } catch {
    return DEFAULT_COUPONS_WITH_STATUS;
  }
}

export function saveCoupons(coupons: CouponDefinition[]): CouponDefinition[] {
  const prev = getCoupons();
  const nextCodes = new Set(coupons.map((c) => c.code.toUpperCase()));
  persistAndEmit(coupons);

  coupons.forEach((cp) => {
    void saveCouponToFirestore(cp).catch(() => {});
  });
  prev.forEach((old) => {
    if (!nextCodes.has(old.code.toUpperCase())) {
      void deleteCouponFromFirestore(old.code).catch(() => {});
    }
  });
  void saveStoreMetaToFirestore({ couponsSynced: true }).catch(() => {});
  return coupons;
}

export function subscribeCoupons(callback: (coupons: CouponDefinition[]) => void): () => void {
  hydrateCouponsFromCloud();
  const handleCustom = () => callback(getCoupons());
  const handleStorage = (e: StorageEvent) => {
    if (e.key === COUPONS_STORAGE_KEY) {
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
