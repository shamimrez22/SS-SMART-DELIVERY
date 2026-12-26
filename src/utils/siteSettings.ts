import { DEFAULT_SITE_SETTINGS } from '../data/mockData';
import type { SiteSettings } from '../types';
import {
  saveSiteSettingsToFirestore,
  subscribeLiveSiteSettingsFromFirestore,
} from './firebase';
import { LOCAL_ADMIN_TOKEN } from './localAuth';
import { subscribeRealtimeEvent } from './realtimeSync';

export const SITE_SETTINGS_STORAGE_KEY = 'ss-site-settings-v3';
export const SITE_SETTINGS_EVENT = 'site-settings-changed';

let hydratedFromServer = false;
let realtimeAttached = false;
let cloudSettingsAuthoritative = false;
let memorySettings: SiteSettings | null = null;

function normalizeSettings(parsed: Partial<SiteSettings>): SiteSettings {
  return {
    ...DEFAULT_SITE_SETTINGS,
    ...parsed,
    logoUrl: typeof parsed.logoUrl === 'string' ? parsed.logoUrl.trim() : '',
    faviconUrl: typeof parsed.faviconUrl === 'string' ? parsed.faviconUrl.trim() : '',
    dhakaDeliveryCharge: Number.isFinite(Number(parsed.dhakaDeliveryCharge))
      ? Number(parsed.dhakaDeliveryCharge)
      : DEFAULT_SITE_SETTINGS.dhakaDeliveryCharge,
    outsideDeliveryCharge: Number.isFinite(Number(parsed.outsideDeliveryCharge))
      ? Number(parsed.outsideDeliveryCharge)
      : DEFAULT_SITE_SETTINGS.outsideDeliveryCharge,
    freeDeliveryThreshold: Number.isFinite(Number(parsed.freeDeliveryThreshold))
      ? Number(parsed.freeDeliveryThreshold)
      : DEFAULT_SITE_SETTINGS.freeDeliveryThreshold,
    metaPixelEnabled: Boolean(parsed.metaPixelEnabled),
    seoTitle:
      typeof parsed.seoTitle === 'string' && parsed.seoTitle.trim()
        ? parsed.seoTitle
        : DEFAULT_SITE_SETTINGS.seoTitle,
    seoKeywords:
      typeof parsed.seoKeywords === 'string' && parsed.seoKeywords.trim()
        ? parsed.seoKeywords
        : DEFAULT_SITE_SETTINGS.seoKeywords,
    seoDescription:
      typeof parsed.seoDescription === 'string' && parsed.seoDescription.trim()
        ? parsed.seoDescription
        : DEFAULT_SITE_SETTINGS.seoDescription,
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
    if (!raw) return DEFAULT_SITE_SETTINGS;
    memorySettings = normalizeSettings(JSON.parse(raw) as Partial<SiteSettings>);
    return memorySettings;
  } catch {
    return DEFAULT_SITE_SETTINGS;
  }
}

export function hydrateSiteSettingsFromServer(): void {
  if (typeof window === 'undefined') return;
  if (!hydratedFromServer) {
    hydratedFromServer = true;
    void fetch('/api/store/settings', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { settings?: Partial<SiteSettings> | null } | null) => {
        if (cloudSettingsAuthoritative) return;
        if (data?.settings && typeof data.settings === 'object') {
          applyIncomingSettings(data.settings);
        }
      })
      .catch(() => {
        // Offline fallback
      });
  }

  if (!realtimeAttached) {
    realtimeAttached = true;
    subscribeRealtimeEvent('settings', (payload) => {
      const data = payload as { settings?: Partial<SiteSettings> } | null;
      if (data?.settings && typeof data.settings === 'object') {
        applyIncomingSettings(data.settings);
      }
    });
    // Real-time push from Firestore cloud
    subscribeLiveSiteSettingsFromFirestore((remoteSettings) => {
      cloudSettingsAuthoritative = true;
      applyIncomingSettings(remoteSettings);
    });
    const syncLatestSettings = () => {
      if (cloudSettingsAuthoritative) return;
      void fetch('/api/store/settings', { cache: 'no-store' })
        .then((res) => (res.ok ? res.json() : null))
        .then((data: { settings?: Partial<SiteSettings> | null } | null) => {
          if (cloudSettingsAuthoritative) return;
          if (data?.settings && typeof data.settings === 'object') {
            applyIncomingSettings(data.settings);
          }
        })
        .catch(() => {});
    };
    window.addEventListener('focus', syncLatestSettings);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') syncLatestSettings();
    });
  }
}

export async function pushSiteSettingsToServer(
  next: SiteSettings,
  authToken?: string | null
): Promise<boolean> {
  if (!authToken || authToken === LOCAL_ADMIN_TOKEN) return false;
  try {
    const res = await fetch('/api/admin/settings', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${authToken}`,
      },
      body: JSON.stringify({ settings: next }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function saveSiteSettingsAsync(
  next: SiteSettings,
  authToken?: string | null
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
  const [serverSynced, cloudSynced] = await Promise.all([
    pushSiteSettingsToServer(normalized, authToken),
    saveSiteSettingsToFirestore(normalized).catch((err) => {
      cloudError = err instanceof Error ? err.message : String(err);
      console.error('saveSiteSettingsToFirestore failed:', cloudError);
      return false;
    }),
  ]);

  if (cloudSynced) {
    cloudSettingsAuthoritative = true;
  }

  return { cloudSynced, serverSynced, error: cloudError };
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
