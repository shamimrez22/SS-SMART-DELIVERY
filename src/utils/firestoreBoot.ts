import type {
  Category,
  CouponDefinition,
  HeroSlide,
  LandingPageConfig,
  Product,
  SiteSettings,
} from '../types';
import { LIVE_SNAPSHOT } from '../defaults/liveSnapshot';
import { FIREBASE_DATABASE_ID, FIREBASE_PROJECT_ID } from './firebase';

type RestValue = {
  stringValue?: string;
  integerValue?: string;
  doubleValue?: number;
  booleanValue?: boolean;
  timestampValue?: string;
  nullValue?: null;
  arrayValue?: { values?: RestValue[] };
  mapValue?: { fields?: Record<string, RestValue> };
};

interface RestDoc {
  name?: string;
  fields?: Record<string, RestValue>;
  updateTime?: string;
}

interface RestRunQueryRow {
  document?: RestDoc;
}

interface BootStoreWindow extends Window {
  __ssBootStore?: {
    startedAt?: number;
    siteSettings?: Promise<RestDoc | null>;
    storeMeta?: Promise<RestDoc | null>;
    heroSlides?: Promise<RestRunQueryRow[] | null>;
    categories?: Promise<RestRunQueryRow[] | null>;
    products?: Promise<RestRunQueryRow[] | null>;
    coupons?: Promise<RestRunQueryRow[] | null>;
    landingPages?: Promise<RestRunQueryRow[] | null>;
    lpBySlugValue?: string;
    lpBySlug?: Promise<RestRunQueryRow[] | null>;
    productBySkuValue?: string;
    productBySku?: Promise<RestRunQueryRow[] | null>;
  };
}

const FIRESTORE_REST_BASE = `https://firestore.googleapis.com/v1/projects/${FIREBASE_PROJECT_ID}/databases/${FIREBASE_DATABASE_ID}/documents`;
const META_VERSION_STORAGE_KEY = 'ss-store-meta-version-v1';
const WAKEUP_THROTTLE_MS = 30_000;

let lastWakeCheckMs = 0;
let wakeCheckInFlight: Promise<boolean> | null = null;
let knownStoreMetaVersion = LIVE_SNAPSHOT.metaUpdateTime || '';
let knownSiteSettingsVersion = LIVE_SNAPSHOT.settingsUpdateTime || '';
const wakeRefreshListeners = new Set<() => void>();

function decodeRestValue(val: RestValue | undefined): unknown {
  if (!val) return undefined;
  if ('stringValue' in val) return val.stringValue ?? '';
  if ('booleanValue' in val) return Boolean(val.booleanValue);
  if ('integerValue' in val) return Number(val.integerValue ?? 0);
  if ('doubleValue' in val) return Number(val.doubleValue ?? 0);
  if ('timestampValue' in val) return val.timestampValue ?? '';
  if ('nullValue' in val) return null;
  if ('arrayValue' in val) {
    return Array.isArray(val.arrayValue?.values)
      ? val.arrayValue!.values!.map(decodeRestValue)
      : [];
  }
  if ('mapValue' in val) {
    return decodeRestFields(val.mapValue?.fields);
  }
  return undefined;
}

function decodeRestFields(fields?: Record<string, RestValue>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (!fields) return out;
  for (const [k, v] of Object.entries(fields)) {
    out[k] = decodeRestValue(v);
  }
  return out;
}

function docIdFromRestName(name?: string): string {
  if (!name) return '';
  const idx = name.lastIndexOf('/');
  return idx >= 0 ? name.slice(idx + 1) : name;
}

function readStoredVersions(): { meta: string; settings: string } {
  try {
    const raw = localStorage.getItem(META_VERSION_STORAGE_KEY);
    if (!raw) {
      return {
        meta: LIVE_SNAPSHOT.metaUpdateTime || '',
        settings: LIVE_SNAPSHOT.settingsUpdateTime || '',
      };
    }
    const parsed = JSON.parse(raw) as { meta?: string; settings?: string };
    return {
      meta: typeof parsed.meta === 'string' && parsed.meta ? parsed.meta : LIVE_SNAPSHOT.metaUpdateTime || '',
      settings:
        typeof parsed.settings === 'string' && parsed.settings
          ? parsed.settings
          : LIVE_SNAPSHOT.settingsUpdateTime || '',
    };
  } catch {
    return {
      meta: LIVE_SNAPSHOT.metaUpdateTime || '',
      settings: LIVE_SNAPSHOT.settingsUpdateTime || '',
    };
  }
}

function saveStoredVersions(meta: string, settings: string): void {
  if (meta) knownStoreMetaVersion = meta;
  if (settings) knownSiteSettingsVersion = settings;
  try {
    localStorage.setItem(
      META_VERSION_STORAGE_KEY,
      JSON.stringify({ meta: knownStoreMetaVersion, settings: knownSiteSettingsVersion })
    );
  } catch {
    // ignore storage errors
  }
}

if (typeof window !== 'undefined') {
  const stored = readStoredVersions();
  knownStoreMetaVersion = stored.meta;
  knownSiteSettingsVersion = stored.settings;
}

let bootMetaPromise: Promise<{ metaChanged: boolean; settingsChanged: boolean }> | null = null;
export function checkBootMetaChanged(): Promise<{ metaChanged: boolean; settingsChanged: boolean }> {
  if (bootMetaPromise) return bootMetaPromise;
  bootMetaPromise = (async () => {
    const boot = getBootStore();
    const metaP = boot?.storeMeta;
    const setP = boot?.siteSettings;
    const [metaDoc, settingsDoc] = await Promise.all([
      metaP ?? fetchRestDoc('storeMeta/global'),
      setP ?? fetchRestDoc('siteSettings/global'),
    ]);
    const nextMeta = metaDoc?.updateTime || '';
    const nextSettings = settingsDoc?.updateTime || '';
    const metaChanged = Boolean(nextMeta && nextMeta !== knownStoreMetaVersion);
    const settingsChanged = Boolean(nextSettings && nextSettings !== knownSiteSettingsVersion);
    if (nextMeta || nextSettings) {
      saveStoredVersions(nextMeta, nextSettings);
    }
    return { metaChanged, settingsChanged };
  })();
  return bootMetaPromise;
}

function getBootStore() {
  if (typeof window === 'undefined') return undefined;
  return (window as BootStoreWindow).__ssBootStore;
}

function mapRawToProduct(data: Record<string, unknown>, fallbackId: string): Product {
  return {
    id: String(data.id || fallbackId),
    sku: String(data.sku || ''),
    postId: typeof data.postId === 'string' && data.postId.trim() ? data.postId.trim() : undefined,
    name: String(data.name || ''),
    nameEn: String(data.nameEn || data.name || ''),
    category: String(data.category || ''),
    subcategory:
      typeof data.subcategory === 'string' && data.subcategory.trim()
        ? data.subcategory.trim()
        : undefined,
    price: Number(data.price) || 0,
    discountPercent: typeof data.discountPercent === 'number' ? data.discountPercent : undefined,
    salePrice:
      typeof data.salePrice === 'number' && Number.isFinite(data.salePrice) && data.salePrice > 0
        ? data.salePrice
        : undefined,
    dhakaDeliveryCharge:
      typeof data.dhakaDeliveryCharge === 'number' ? data.dhakaDeliveryCharge : undefined,
    outsideDeliveryCharge:
      typeof data.outsideDeliveryCharge === 'number' ? data.outsideDeliveryCharge : undefined,
    stock: Number(data.stock) || 0,
    unit: typeof data.unit === 'string' ? data.unit : undefined,
    material: typeof data.material === 'string' ? data.material : undefined,
    origin: typeof data.origin === 'string' ? data.origin : undefined,
    description: String(data.description || ''),
    descriptionEn: typeof data.descriptionEn === 'string' ? data.descriptionEn : undefined,
    careInstructions: typeof data.careInstructions === 'string' ? data.careInstructions : undefined,
    image: String(data.image || ''),
    gallery: Array.isArray(data.gallery) ? data.gallery.map(String) : undefined,
    variants: Array.isArray(data.variants) ? data.variants.map(String) : undefined,
    tags: Array.isArray(data.tags) ? data.tags.map(String) : undefined,
    featured: Boolean(data.featured),
    directToLanding: Boolean(data.directToLanding),
    rating: typeof data.rating === 'number' ? data.rating : 5,
    reviews: [],
    vendorId: typeof data.vendorId === 'string' ? data.vendorId : 'v-rupgonj',
    createdAt: typeof data.createdAt === 'string' ? data.createdAt : new Date().toISOString(),
  };
}

function mapRawToSlide(data: Record<string, unknown>, fallbackId: string): { sortOrder: number; slide: HeroSlide } {
  return {
    sortOrder: typeof data.sortOrder === 'number' ? data.sortOrder : 999,
    slide: {
      id: String(data.id || fallbackId),
      kicker: String(data.kicker || ''),
      title: String(data.title || ''),
      subtitle: String(data.subtitle || ''),
      ctaLabel: String(data.ctaLabel || 'ORDER NOW'),
      ctaCategory:
        typeof data.ctaCategory === 'string' && data.ctaCategory ? data.ctaCategory : undefined,
      image: String(data.image || ''),
      fullBanner: Boolean(data.fullBanner),
      gradient: typeof data.gradient === 'string' ? data.gradient : undefined,
    },
  };
}

function mapRawToCategory(data: Record<string, unknown>, fallbackId: string): { sortOrder: number; cat: Category } {
  return {
    sortOrder: typeof data.sortOrder === 'number' ? data.sortOrder : 999,
    cat: {
      id: String(data.id || fallbackId),
      slug: String(data.slug || data.id || fallbackId),
      name: String(data.name || ''),
      nameEn: String(data.nameEn || data.name || ''),
      subtitle: String(data.subtitle || ''),
      image: String(data.image || ''),
      promoBanner: typeof data.promoBanner === 'string' ? data.promoBanner : undefined,
      subcategories: Array.isArray(data.subcategories) ? data.subcategories.map(String) : undefined,
    },
  };
}

function mapRawToCoupon(data: Record<string, unknown>): CouponDefinition {
  return {
    code: String(data.code || ''),
    label: String(data.label || ''),
    type: data.type === 'free_shipping' ? 'free_shipping' : 'percent',
    value: Number(data.value) || 0,
    minOrder: Number(data.minOrder) || 0,
    active: data.active !== false,
  };
}

function sanitizeBootHexColor(val: unknown): string | undefined {
  if (typeof val !== 'string') return undefined;
  const trimmed = val.trim();
  if (!trimmed) return undefined;
  return /^#[0-9a-fA-F]{3,8}$/.test(trimmed) ? trimmed : undefined;
}

function mapRawToLandingPage(data: Record<string, unknown>, fallbackId: string): LandingPageConfig {
  return {
    id: String(data.id || fallbackId),
    slug: String(data.slug || ''),
    headline: String(data.headline || ''),
    subheadline: String(data.subheadline || ''),
    productId: String(data.productId || ''),
    mainImage: typeof data.mainImage === 'string' ? data.mainImage : undefined,
    relatedCategory: typeof data.relatedCategory === 'string' ? data.relatedCategory : undefined,
    relatedProductIds: Array.isArray(data.relatedProductIds)
      ? data.relatedProductIds.map(String)
      : undefined,
    offerPrice: Number(data.offerPrice) || 0,
    regularPrice: Number(data.regularPrice) || 0,
    badgeText: String(data.badgeText || 'SPECIAL OFFER'),
    highlights: Array.isArray(data.highlights) ? data.highlights.map(String) : [],
    ctaText: String(data.ctaText || 'ORDER NOW'),
    active: data.active !== false,
    createdAt: typeof data.createdAt === 'string' ? data.createdAt : new Date().toISOString(),
    customVariants: Array.isArray(data.customVariants)
      ? data.customVariants.map(String).filter(Boolean)
      : undefined,
    headerBgColor: sanitizeBootHexColor(data.headerBgColor),
    headerTextColor: sanitizeBootHexColor(data.headerTextColor),
    topBarBgColor: sanitizeBootHexColor(data.topBarBgColor),
    topBarTextColor: sanitizeBootHexColor(data.topBarTextColor),
    pageBgColor: sanitizeBootHexColor(data.pageBgColor),
    cardBgColor: sanitizeBootHexColor(data.cardBgColor),
    cardBorderColor: sanitizeBootHexColor(data.cardBorderColor),
    formBgColor: sanitizeBootHexColor(data.formBgColor),
    formBorderColor: sanitizeBootHexColor(data.formBorderColor),
    buttonBgColor: sanitizeBootHexColor(data.buttonBgColor),
    buttonTextColor: sanitizeBootHexColor(data.buttonTextColor),
    accentColor: sanitizeBootHexColor(data.accentColor),
  };
}

async function fetchRestDoc(path: string): Promise<RestDoc | null> {
  try {
    const res = await fetch(`${FIRESTORE_REST_BASE}/${path}`, { cache: 'no-store' });
    if (!res.ok) return null;
    return (await res.json()) as RestDoc;
  } catch {
    return null;
  }
}

async function fetchRestCollection(col: string, max: number, selectFields?: string[]): Promise<RestRunQueryRow[] | null> {
  try {
    const sq: Record<string, unknown> = {
      from: [{ collectionId: col }],
      where: {
        fieldFilter: {
          field: { fieldPath: 'id' },
          op: 'NOT_EQUAL',
          value: { stringValue: '' },
        },
      },
      limit: max,
    };
    if (selectFields?.length) {
      sq.select = { fields: selectFields.map((fieldPath) => ({ fieldPath })) };
    }
    const res = await fetch(`${FIRESTORE_REST_BASE}:runQuery`, {
      method: 'POST',
      cache: 'no-store',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ structuredQuery: sq }),
    });
    if (!res.ok) return null;
    const json = (await res.json()) as RestRunQueryRow[];
    return Array.isArray(json) ? json : null;
  } catch {
    return null;
  }
}

export async function consumeBootSiteSettings(): Promise<Partial<SiteSettings> | null> {
  const boot = getBootStore();
  const promise = boot?.siteSettings;
  if (boot) boot.siteSettings = undefined;
  const doc = promise ? await promise : await fetchRestDoc('siteSettings/global');
  if (!doc?.fields) return null;
  if (doc.updateTime) saveStoredVersions('', doc.updateTime);
  const decoded = decodeRestFields(doc.fields) as Partial<SiteSettings>;
  delete (decoded as Record<string, unknown>).updatedAt;
  return decoded;
}

export async function consumeBootStoreMeta(): Promise<Record<string, unknown> | null> {
  const boot = getBootStore();
  const promise = boot?.storeMeta;
  if (boot) boot.storeMeta = undefined;
  const doc = promise ? await promise : await fetchRestDoc('storeMeta/global');
  if (!doc?.fields) return null;
  if (doc.updateTime) saveStoredVersions(doc.updateTime, '');
  return decodeRestFields(doc.fields);
}

export async function consumeBootHeroSlides(): Promise<HeroSlide[] | null> {
  const boot = getBootStore();
  const promise = boot?.heroSlides;
  if (boot) boot.heroSlides = undefined;
  const rows = promise ? await promise : await fetchRestCollection('heroSlides', 20);
  if (!rows) return null;
  return rows
    .filter((r) => r?.document?.fields)
    .map((r) => mapRawToSlide(decodeRestFields(r.document!.fields), docIdFromRestName(r.document!.name)))
    .filter((x) => Boolean(x.slide.id))
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map((x) => x.slide);
}

export async function consumeBootCategories(): Promise<Category[] | null> {
  const boot = getBootStore();
  const promise = boot?.categories;
  if (boot) boot.categories = undefined;
  const rows = promise ? await promise : await fetchRestCollection('categories', 40);
  if (!rows) return null;
  return rows
    .filter((r) => r?.document?.fields)
    .map((r) => mapRawToCategory(decodeRestFields(r.document!.fields), docIdFromRestName(r.document!.name)))
    .filter((x) => Boolean(x.cat.id))
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map((x) => x.cat);
}

const HOME_CARD_SELECT_FIELDS = [
  'id',
  'sku',
  'postId',
  'name',
  'nameEn',
  'category',
  'subcategory',
  'price',
  'discountPercent',
  'salePrice',
  'dhakaDeliveryCharge',
  'outsideDeliveryCharge',
  'stock',
  'image',
  'variants',
  'featured',
  'directToLanding',
  'rating',
  'vendorId',
  'createdAt',
];

/**
 * Ultra-fast Stage 1 fetch for Home Page products (up to 50 items):
 * fetches ONLY card fields + main image (omits heavy gallery & long descriptions)
 * so ALL Home Page products paint immediately even before GitHub snapshot sync finishes.
 */
export async function consumeBootHomeProductsFast(max = 50): Promise<Product[] | null> {
  const boot = getBootStore();
  const promise = boot?.products;
  if (boot && promise) boot.products = undefined;
  const rows = promise ? await promise : await fetchRestCollection('products', max, HOME_CARD_SELECT_FIELDS);
  if (!rows) return null;
  return rows
    .filter((r) => r?.document?.fields)
    .map((r) => mapRawToProduct(decodeRestFields(r.document!.fields), docIdFromRestName(r.document!.name)))
    .filter((p) => Boolean(p.id))
    .sort((a, b) => (Date.parse(b.createdAt || '') || 0) - (Date.parse(a.createdAt || '') || 0));
}

export async function consumeBootProductBySku(sku: string): Promise<Product | null> {
  const clean = (sku || '').trim();
  if (!clean) return null;
  const boot = getBootStore();
  let rows: RestRunQueryRow[] | null = null;
  if (boot?.productBySku && boot.productBySkuValue === clean.toLowerCase()) {
    const promise = boot.productBySku;
    boot.productBySku = undefined;
    rows = await promise;
  } else {
    try {
      const res = await fetch(`${FIRESTORE_REST_BASE}:runQuery`, {
        method: 'POST',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          structuredQuery: {
            from: [{ collectionId: 'products' }],
            where: {
              fieldFilter: {
                field: { fieldPath: 'sku' },
                op: 'EQUAL',
                value: { stringValue: clean },
              },
            },
            limit: 2,
          },
        }),
      });
      if (res.ok) rows = (await res.json()) as RestRunQueryRow[];
    } catch {
      rows = null;
    }
  }
  const hit = Array.isArray(rows) ? rows.find((r) => r?.document?.fields) : undefined;
  if (!hit?.document?.fields) return null;
  return mapRawToProduct(decodeRestFields(hit.document.fields), docIdFromRestName(hit.document.name));
}

export async function consumeBootLandingPageBySlug(slug: string): Promise<LandingPageConfig | null> {
  const clean = (slug || '').trim();
  if (!clean) return null;
  const boot = getBootStore();
  let rows: RestRunQueryRow[] | null = null;
  if (boot?.lpBySlug && boot.lpBySlugValue === clean.toLowerCase()) {
    const promise = boot.lpBySlug;
    boot.lpBySlug = undefined;
    rows = await promise;
  } else {
    try {
      const res = await fetch(`${FIRESTORE_REST_BASE}:runQuery`, {
        method: 'POST',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          structuredQuery: {
            from: [{ collectionId: 'landingPages' }],
            where: {
              fieldFilter: {
                field: { fieldPath: 'slug' },
                op: 'EQUAL',
                value: { stringValue: clean },
              },
            },
            limit: 2,
          },
        }),
      });
      if (res.ok) rows = (await res.json()) as RestRunQueryRow[];
    } catch {
      rows = null;
    }
  }
  const hit = Array.isArray(rows) ? rows.find((r) => r?.document?.fields) : undefined;
  if (!hit?.document?.fields) return null;
  return mapRawToLandingPage(decodeRestFields(hit.document.fields), docIdFromRestName(hit.document.name));
}

export async function consumeBootProducts(): Promise<Product[] | null> {
  const boot = getBootStore();
  const promise = boot?.products;
  if (boot) boot.products = undefined;
  const rows = promise
    ? await promise
    : await fetchRestCollection('products', 60, [
        'id',
        'sku',
        'postId',
        'name',
        'nameEn',
        'category',
        'subcategory',
        'price',
        'discountPercent',
        'salePrice',
        'dhakaDeliveryCharge',
        'outsideDeliveryCharge',
        'stock',
        'unit',
        'material',
        'origin',
        'description',
        'descriptionEn',
        'careInstructions',
        'image',
        'gallery',
        'variants',
        'tags',
        'featured',
        'directToLanding',
        'rating',
        'vendorId',
        'createdAt',
      ]);
  if (!rows) return null;
  return rows
    .filter((r) => r?.document?.fields)
    .map((r) => mapRawToProduct(decodeRestFields(r.document!.fields), docIdFromRestName(r.document!.name)))
    .filter((p) => Boolean(p.id))
    .sort((a, b) => (Date.parse(b.createdAt || '') || 0) - (Date.parse(a.createdAt || '') || 0));
}

export async function consumeBootCoupons(): Promise<CouponDefinition[] | null> {
  const boot = getBootStore();
  const promise = boot?.coupons;
  if (boot) boot.coupons = undefined;
  const rows = promise ? await promise : await fetchRestCollection('coupons', 40);
  if (!rows) return null;
  return rows
    .filter((r) => r?.document?.fields)
    .map((r) => mapRawToCoupon(decodeRestFields(r.document!.fields)))
    .filter((c) => Boolean(c.code));
}

export async function consumeBootLandingPages(): Promise<LandingPageConfig[] | null> {
  const boot = getBootStore();
  const promise = boot?.landingPages;
  if (boot) boot.landingPages = undefined;
  const rows = promise ? await promise : await fetchRestCollection('landingPages', 40);
  if (!rows) return null;
  return rows
    .filter((r) => r?.document?.fields)
    .map((r) => mapRawToLandingPage(decodeRestFields(r.document!.fields), docIdFromRestName(r.document!.name)))
    .filter((lp) => Boolean(lp.id))
    .sort((a, b) => (Date.parse(b.createdAt || '') || 0) - (Date.parse(a.createdAt || '') || 0));
}

export async function fetchFreshSiteSettingsFromRest(): Promise<Partial<SiteSettings> | null> {
  const doc = await fetchRestDoc('siteSettings/global');
  if (!doc?.fields) return null;
  if (doc.updateTime) saveStoredVersions('', doc.updateTime);
  const decoded = decodeRestFields(doc.fields) as Partial<SiteSettings>;
  delete (decoded as Record<string, unknown>).updatedAt;
  return decoded;
}

export function onStoreVersionWakeChange(callback: () => void): () => void {
  wakeRefreshListeners.add(callback);
  return () => {
    wakeRefreshListeners.delete(callback);
  };
}

let wakeEventsAttached = false;

/**
 * Lightweight wake-up version check (mobile Safari/Chrome suspend WebSockets in background tabs).
 * Reads only the tiny 1KB storeMeta/global & siteSettings/global updateTime timestamps at most once / 30s.
 * If any version changed on another device, triggers listeners to refresh straight from Firestore.
 */
export function attachStoreWakeupSync(): void {
  if (typeof window === 'undefined' || wakeEventsAttached) return;
  wakeEventsAttached = true;

  const checkVersions = async (): Promise<boolean> => {
    const now = Date.now();
    if (now - lastWakeCheckMs < WAKEUP_THROTTLE_MS) return false;
    if (wakeCheckInFlight) return wakeCheckInFlight;
    lastWakeCheckMs = now;

    wakeCheckInFlight = (async () => {
      try {
        const [metaDoc, settingsDoc] = await Promise.all([
          fetchRestDoc('storeMeta/global'),
          fetchRestDoc('siteSettings/global'),
        ]);
        const nextMeta = metaDoc?.updateTime || '';
        const nextSettings = settingsDoc?.updateTime || '';
        const metaChanged = Boolean(nextMeta && nextMeta !== knownStoreMetaVersion);
        const settingsChanged = Boolean(nextSettings && nextSettings !== knownSiteSettingsVersion);
        if (metaChanged || settingsChanged) {
          saveStoredVersions(nextMeta || knownStoreMetaVersion, nextSettings || knownSiteSettingsVersion);
          wakeRefreshListeners.forEach((fn) => fn());
          return true;
        }
        return false;
      } finally {
        wakeCheckInFlight = null;
      }
    })();

    return wakeCheckInFlight;
  };

  window.addEventListener('focus', () => {
    void checkVersions();
  });
  window.addEventListener('online', () => {
    lastWakeCheckMs = 0;
    void checkVersions();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      void checkVersions();
    }
  });
}

export function bumpLocalKnownVersionsNow(): void {
  lastWakeCheckMs = Date.now();
}
