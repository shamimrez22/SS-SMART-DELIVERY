import { DEFAULT_SITE_SETTINGS } from '../defaults/mockData';
import { LIVE_SNAPSHOT } from '../defaults/liveSnapshot';
import type { SiteSettings } from '../types';
import {
  saveSiteSettingsToFirestore,
  subscribeLiveSiteSettingsFromFirestore,
} from './firebase';
import {
  attachStoreWakeupSync,
  bumpLocalKnownVersionsNow,
  checkBootMetaChanged,
  consumeBootSiteSettings,
  fetchFreshSiteSettingsFromRest,
  onStoreVersionWakeChange,
} from './firestoreBoot';

export const SITE_SETTINGS_STORAGE_KEY = 'ss-site-settings-v3';
export const SITE_SETTINGS_EVENT = 'site-settings-changed';

let hydratedFromBoot = false;
let realtimeAttached = false;
let cloudSettingsAuthoritative = false;
let memorySettings: SiteSettings | null = null;

const BLANK_INITIAL_SITE_SETTINGS: SiteSettings = {
  siteName: 'SS SMART DELIVERY',
  siteNameEn: 'SS SMART DELIVERY',
  logoUrl: '',
  faviconUrl: '',
  tagline: '',
  ownerName: '',
  phone: '',
  whatsapp: '',
  email: '',
  address: '',
  description: '',
  dhakaDeliveryCharge: 0,
  outsideDeliveryCharge: 0,
  freeDeliveryThreshold: 0,
  noticeBarText: '',
  showNoticeBar: false,
  showCategoryStrip: false,
  announcementBadge: 'ANNOUNCEMENT',
  announcementTopEnabled: false,
  announcementTopText: '',
  announcementMiddleEnabled: false,
  announcementMiddleText: '',
  announcementBottomEnabled: false,
  announcementBottomText: '',
  facebookUrl: '',
  instagramUrl: '',
  youtubeUrl: '',
  tiktokUrl: '',
  messengerUrl: '',
  websiteUrl: '',
  privacyUrl: '',
  termsUrl: '',
  refundPolicyUrl: '',
  shippingPolicyUrl: '',
  metaPixelEnabled: false,
  metaPixelId: '',
  gridCols: 5,
  showLiveSupport: false,
  seoTitle: DEFAULT_SITE_SETTINGS.seoTitle,
  seoKeywords: DEFAULT_SITE_SETTINGS.seoKeywords,
  seoDescription: DEFAULT_SITE_SETTINGS.seoDescription,
};

function normalizeSettings(parsed: Partial<SiteSettings>): SiteSettings {
  return {
    ...BLANK_INITIAL_SITE_SETTINGS,
    ...parsed,
    siteName:
      typeof parsed.siteName === 'string' && parsed.siteName.trim()
        ? parsed.siteName
        : BLANK_INITIAL_SITE_SETTINGS.siteName,
    logoUrl: typeof parsed.logoUrl === 'string' ? parsed.logoUrl.trim() : '',
    faviconUrl: typeof parsed.faviconUrl === 'string' ? parsed.faviconUrl.trim() : '',
    dhakaDeliveryCharge: Number.isFinite(Number(parsed.dhakaDeliveryCharge))
      ? Number(parsed.dhakaDeliveryCharge)
      : 0,
    outsideDeliveryCharge: Number.isFinite(Number(parsed.outsideDeliveryCharge))
      ? Number(parsed.outsideDeliveryCharge)
      : 0,
    freeDeliveryThreshold: Number.isFinite(Number(parsed.freeDeliveryThreshold))
      ? Number(parsed.freeDeliveryThreshold)
      : 0,
    metaPixelEnabled: Boolean(parsed.metaPixelEnabled),
    metaPixelId: String(parsed.metaPixelId || '').replace(/[^\d]/g, '').slice(0, 80),
    seoTitle:
      typeof parsed.seoTitle === 'string' && parsed.seoTitle.trim()
        ? parsed.seoTitle
        : BLANK_INITIAL_SITE_SETTINGS.seoTitle,
    seoKeywords:
      typeof parsed.seoKeywords === 'string' && parsed.seoKeywords.trim()
        ? parsed.seoKeywords
        : BLANK_INITIAL_SITE_SETTINGS.seoKeywords,
    seoDescription:
      typeof parsed.seoDescription === 'string' && parsed.seoDescription.trim()
        ? parsed.seoDescription
        : BLANK_INITIAL_SITE_SETTINGS.seoDescription,
  };
}

function applyIncomingSettings(incoming: Partial<SiteSettings>): void {
  const merged = normalizeSettings(incoming);
  memorySettings = merged;
  try {
    localStorage.setItem(SITE_SETTINGS_STORAGE_KEY, JSON.stringify(merged));
  } catch {
    // Ignore storage quota errors — memorySettings holds the authoritative live state
  }
  window.dispatchEvent(new CustomEvent(SITE_SETTINGS_EVENT, { detail: merged }));
}

export function getSiteSettings(): SiteSettings {
  if (memorySettings) return memorySettings;
  try {
    const raw = localStorage.getItem(SITE_SETTINGS_STORAGE_KEY);
    if (!raw) {
      memorySettings = normalizeSettings(LIVE_SNAPSHOT.settings || BLANK_INITIAL_SITE_SETTINGS);
      return memorySettings;
    }
    memorySettings = normalizeSettings(JSON.parse(raw) as Partial<SiteSettings>);
    return memorySettings;
  } catch {
    return normalizeSettings(LIVE_SNAPSHOT.settings || BLANK_INITIAL_SITE_SETTINGS);
  }
}

export function hydrateSiteSettingsFromServer(): void {
  if (typeof window === 'undefined') return;
  if (!hydratedFromBoot) {
    hydratedFromBoot = true;
    void checkBootMetaChanged().then(({ settingsChanged }) => {
      if (!settingsChanged || cloudSettingsAuthoritative) return;
      return consumeBootSiteSettings().then((bootSettings) => {
        if (!bootSettings || cloudSettingsAuthoritative) return;
        applyIncomingSettings(bootSettings);
      });
    });
  }

  if (!realtimeAttached) {
    realtimeAttached = true;
    attachStoreWakeupSync();

    // Real-time push from Firestore cloud across ALL browsers
    subscribeLiveSiteSettingsFromFirestore((remoteSettings) => {
      cloudSettingsAuthoritative = true;
      applyIncomingSettings(remoteSettings);
    });

    onStoreVersionWakeChange(() => {
      void fetchFreshSiteSettingsFromRest().then((fresh) => {
        if (fresh) applyIncomingSettings(fresh);
      });
    });
  }
}

export async function pushSiteSettingsToServer(
  _next: SiteSettings,
  _authToken?: string | null
): Promise<boolean> {
  return true;
}

export async function saveSiteSettingsAsync(
  next: SiteSettings,
  _authToken?: string | null
): Promise<{ cloudSynced: boolean; serverSynced: boolean; error?: string }> {
  const normalized = normalizeSettings(next);
  memorySettings = normalized;
  try {
    localStorage.setItem(SITE_SETTINGS_STORAGE_KEY, JSON.stringify(normalized));
  } catch {
    // Ignore storage quota errors — memorySettings holds the authoritative live state
  }
  window.dispatchEvent(new CustomEvent(SITE_SETTINGS_EVENT, { detail: normalized }));

  let cloudError: string | undefined;
  const cloudSynced = await saveSiteSettingsToFirestore(normalized).catch((err) => {
    cloudError = err instanceof Error ? err.message : String(err);
    console.error('saveSiteSettingsToFirestore failed:', cloudError);
    return false;
  });

  if (cloudSynced) {
    cloudSettingsAuthoritative = true;
    bumpLocalKnownVersionsNow();
  }

  return { cloudSynced: Boolean(cloudSynced), serverSynced: Boolean(cloudSynced), error: cloudSynced ? undefined : cloudError };
}

export function saveSiteSettings(next: SiteSettings, authToken?: string | null): SiteSettings {
  void saveSiteSettingsAsync(next, authToken);
  return next;
}

export function resetSiteSettings(authToken?: string | null): SiteSettings {
  return saveSiteSettings(DEFAULT_SITE_SETTINGS, authToken);
}

export function subscribeSiteSettings(callback: (settings: SiteSettings) => void): () => void {
  hydrateSiteSettingsFromServer();
  const handleCustom = (e: Event) => {
    const detail = (e as CustomEvent<SiteSettings>).detail;
    callback(detail ?? getSiteSettings());
  };
  const handleStorage = (e: StorageEvent) => {
    if (e.key === SITE_SETTINGS_STORAGE_KEY) {
      memorySettings = null;
      callback(getSiteSettings());
    }
  };
  window.addEventListener(SITE_SETTINGS_EVENT, handleCustom);
  window.addEventListener('storage', handleStorage);
  return () => {
    window.removeEventListener(SITE_SETTINGS_EVENT, handleCustom);
    window.removeEventListener('storage', handleStorage);
  };
}
