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

  subscribeLiveCouponsFromFirestore((remote, serverConfirmed) => {
    lastCloudCoupons = remote;
    if (remote.length > 0 || cloudCouponsSyncedFlag || serverConfirmed) {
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
): Promise<boolean> {
  if (!authToken || authToken === LOCAL_ADMIN_TOKEN) return false;
  try {
    const res = await fetch('/api/admin/coupons', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${authToken}`,
      },
      body: JSON.stringify({ coupons }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export function getCoupons(): CouponDefinition[] {
  if (memoryCoupons) return memoryCoupons;
  try {
    const raw = localStorage.getItem(COUPONS_STORAGE_KEY);
    if (!raw) return DEFAULT_COUPONS_WITH_STATUS;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return DEFAULT_COUPONS_WITH_STATUS;
    memoryCoupons =
      parsed.length > 0 || cloudCouponsSyncedFlag
        ? (parsed as CouponDefinition[])
        : DEFAULT_COUPONS_WITH_STATUS;
    return memoryCoupons;
  } catch {
    return DEFAULT_COUPONS_WITH_STATUS;
  }
}

export async function saveCouponsAsync(
  coupons: CouponDefinition[],
  authToken?: string | null
): Promise<{ cloudSynced: boolean; serverSynced: boolean }> {
  const prev = getCoupons();
  const nextCodes = new Set(coupons.map((c) => c.code.toUpperCase()));
  const [serverSynced, savedList, deletedList, metaSynced] = await Promise.all([
    pushCouponsToServer(coupons, authToken),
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
  }

  return { cloudSynced, serverSynced: Boolean(serverSynced && cloudSynced) };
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
