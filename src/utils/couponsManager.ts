import { COUPONS } from '../data/mockData';
import type { CouponDefinition } from '../types';

export const COUPONS_STORAGE_KEY = 'bt-coupons-v2';
export const COUPONS_UPDATED_EVENT = 'bt-coupons-updated';

const DEFAULT_COUPONS_WITH_STATUS: CouponDefinition[] = COUPONS.map((c) => ({
  ...c,
  active: true,
}));

export function getCoupons(): CouponDefinition[] {
  try {
    const raw = localStorage.getItem(COUPONS_STORAGE_KEY);
    if (!raw) return DEFAULT_COUPONS_WITH_STATUS;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) && parsed.length > 0
      ? (parsed as CouponDefinition[])
      : DEFAULT_COUPONS_WITH_STATUS;
  } catch {
    return DEFAULT_COUPONS_WITH_STATUS;
  }
}

export function saveCoupons(coupons: CouponDefinition[]): CouponDefinition[] {
  localStorage.setItem(COUPONS_STORAGE_KEY, JSON.stringify(coupons));
  window.dispatchEvent(new CustomEvent(COUPONS_UPDATED_EVENT, { detail: coupons }));
  return coupons;
}

export function subscribeCoupons(callback: (coupons: CouponDefinition[]) => void): () => void {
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
