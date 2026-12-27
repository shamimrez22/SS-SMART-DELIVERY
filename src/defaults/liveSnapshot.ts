import rawSnapshot from './liveSnapshot.json';
import type {
  Category,
  CouponDefinition,
  LandingPageConfig,
  Product,
  SiteSettings,
  SpecialOfferSettings,
} from '../types';

export interface LiveStoreSnapshot {
  metaUpdateTime: string;
  settingsUpdateTime: string;
  settings: Partial<SiteSettings>;
  offers: SpecialOfferSettings;
  categories: Category[];
  products: Product[];
  coupons: CouponDefinition[];
  landingPages: LandingPageConfig[];
}

export const LIVE_SNAPSHOT = rawSnapshot as unknown as LiveStoreSnapshot;
