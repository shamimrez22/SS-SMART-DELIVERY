import { LIVE_SNAPSHOT } from '../defaults/liveSnapshot';
import { idbSet } from './scaledStore';

const SNAP_APPLIED_KEY = 'ss-snap-meta-applied-v1';
const COLLECTION_CACHE_KEYS = [
  'bt-products-v2',
  'bt-products-top-v1',
  'bt-categories-v2',
  'bt-special-offers-v2',
  'bt-coupons-v2',
  'bt-landing-pages-v2',
];

let cachePrunedForCurrentSnapshot = false;
let prunedStaleCachesThisBoot = false;

export function getSnapshotMetaMs(): number {
  const parsed = Date.parse(LIVE_SNAPSHOT.metaUpdateTime || '');
  return Number.isFinite(parsed) ? parsed : 0;
}

export function didPruneStaleCachesThisBoot(): boolean {
  return prunedStaleCachesThisBoot;
}

/**
 * Returns true when Firestore's storeMeta/global timestamp is strictly newer than the
 * GitHub/Cloudflare LIVE_SNAPSHOT baked into this bundle (with a 250ms server write skew tolerance).
 * When false, all catalog assets are already up-to-date on Cloudflare Edge CDN (0ms, 0 extra reads).
 */
export function isFirestoreNewerThanSnapshot(metaUpdatedAtMs: number | undefined): boolean {
  const snapMs = getSnapshotMetaMs();
  if (!snapMs) return true;
  if (!metaUpdatedAtMs || !Number.isFinite(metaUpdatedAtMs)) return false;
  return metaUpdatedAtMs > snapMs + 250;
}

/**
 * If a visitor's browser holds stale localStorage/IndexedDB caches from before this GitHub snapshot,
 * drop them immediately on first boot so deleted products/banners never flash on screen.
 */
export function ensureFreshLocalCacheForSnapshot(): void {
  if (typeof window === 'undefined' || cachePrunedForCurrentSnapshot) return;
  cachePrunedForCurrentSnapshot = true;

  const snapMs = getSnapshotMetaMs();
  if (!snapMs) return;

  try {
    const rawApplied = window.localStorage.getItem(SNAP_APPLIED_KEY) || '';
    const appliedMs = Date.parse(rawApplied) || 0;
    if (appliedMs < snapMs) {
      prunedStaleCachesThisBoot = true;
      for (const key of COLLECTION_CACHE_KEYS) {
        window.localStorage.removeItem(key);
      }
      void idbSet('bt-products-v2', []);
      void idbSet('bt-landing-pages-v2', []);
      window.localStorage.setItem(SNAP_APPLIED_KEY, LIVE_SNAPSHOT.metaUpdateTime);
    }
  } catch {
    // Ignore localStorage restrictions
  }
}
