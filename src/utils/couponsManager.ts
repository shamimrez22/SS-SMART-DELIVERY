import { COUPONS } from '../data/mockData';
import type { CouponDefinition } from '../types';
import {
  deleteCouponFromFirestore,
  saveCouponToFirestore,
  saveStoreMetaToFirestore,
  subscribeLiveCouponsFromFirestore,
  subscribeLiveStoreMetaFromFirestore,
} from './firebase';
import { LOCAL_ADMIN_TOKEN } from './localAuth';
import { subscribeRealtimeEvent } from './realtimeSync';

export const COUPONS_STORAGE_KEY = 'bt-coupons-v2';
export const COUPONS_UPDATED_EVENT = 'bt-coupons-updated';

const DEFAULT_COUPONS_WITH_STATUS: CouponDefinition[] = COUPONS.map((c) => ({
  ...c,
  active: true,
}));

let realtimeAttached = false;
let hydratedFromServer = false;
let cloudCouponsAuthoritative = false;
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

function hydrateCoupons(): void {
  if (typeof window === 'undefined') return;
  if (!hydratedFromServer) {
    hydratedFromServer = true;
    void fetch('/api/store/coupons', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { coupons?: CouponDefinition[] } | null) => {
        if (cloudCouponsAuthoritative) return;
        if (data && Array.isArray(data.coupons) && data.coupons.length > 0) {
          persistAndEmit(data.coupons);
        }
      })
      .catch(() => {});
  }

  if (realtimeAttached) return;
  realtimeAttached = true;

  subscribeRealtimeEvent('coupons', (payload) => {
    const data = payload as { coupons?: CouponDefinition[] } | null;
    if (data && Array.isArray(data.coupons)) {
      persistAndEmit(data.coupons);
    }
  });

  subscribeLiveStoreMetaFromFirestore((meta) => {
    if (meta.couponsSynced === true) {
      cloudCouponsSyncedFlag = true;
      if (lastCloudCoupons !== null) {
        cloudCouponsAuthoritative = true;
        persistAndEmit(lastCloudCoupons);
      }
    }
  });

  subscribeLiveCouponsFromFirestore((remote) => {
    lastCloudCoupons = remote;
    if (remote.length > 0 || cloudCouponsSyncedFlag) {
      cloudCouponsAuthoritative = true;
      persistAndEmit(remote);
    }
  });

  const syncLatest = () => {
    if (cloudCouponsAuthoritative) return;
    void fetch('/api/store/coupons', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { coupons?: CouponDefinition[] } | null) => {
        if (cloudCouponsAuthoritative) return;
        if (data && Array.isArray(data.coupons) && data.coupons.length > 0) {
          persistAndEmit(data.coupons);
        }
      })
      .catch(() => {});
  };
  window.addEventListener('focus', syncLatest);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') syncLatest();
  });
}

async function pushCouponsToServer(
  coupons: CouponDefinition[],
  authToken?: string | null
): Promise<void> {
  if (!authToken || authToken === LOCAL_ADMIN_TOKEN) return;
  try {
    await fetch('/api/admin/coupons', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${authToken}`,
      },
      body: JSON.stringify({ coupons }),
    });
  } catch {
    // Keep local save
  }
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

export function saveCoupons(
  coupons: CouponDefinition[],
  authToken?: string | null
): CouponDefinition[] {
  const prev = getCoupons();
  const nextCodes = new Set(coupons.map((c) => c.code.toUpperCase()));
  persistAndEmit(coupons);
  void pushCouponsToServer(coupons, authToken);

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
  hydrateCoupons();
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
