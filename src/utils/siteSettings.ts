import { DEFAULT_SITE_SETTINGS } from '../data/mockData';
import type { SiteSettings } from '../types';

export const SITE_SETTINGS_STORAGE_KEY = 'ss-site-settings-v3';
export const SITE_SETTINGS_EVENT = 'site-settings-changed';

let hydratedFromServer = false;

function normalizeSettings(parsed: Partial<SiteSettings>): SiteSettings {
  return {
    ...DEFAULT_SITE_SETTINGS,
    ...parsed,
    dhakaDeliveryCharge: Number.isFinite(Number(parsed.dhakaDeliveryCharge))
      ? Number(parsed.dhakaDeliveryCharge)
      : DEFAULT_SITE_SETTINGS.dhakaDeliveryCharge,
    outsideDeliveryCharge: Number.isFinite(Number(parsed.outsideDeliveryCharge))
      ? Number(parsed.outsideDeliveryCharge)
      : DEFAULT_SITE_SETTINGS.outsideDeliveryCharge,
    freeDeliveryThreshold: Number.isFinite(Number(parsed.freeDeliveryThreshold))
      ? Number(parsed.freeDeliveryThreshold)
      : DEFAULT_SITE_SETTINGS.freeDeliveryThreshold,
  };
}

export function getSiteSettings(): SiteSettings {
  try {
    const raw = localStorage.getItem(SITE_SETTINGS_STORAGE_KEY);
    if (!raw) return DEFAULT_SITE_SETTINGS;
    return normalizeSettings(JSON.parse(raw) as Partial<SiteSettings>);
  } catch {
    return DEFAULT_SITE_SETTINGS;
  }
}

export function hydrateSiteSettingsFromServer(): void {
  if (hydratedFromServer || typeof window === 'undefined') return;
  hydratedFromServer = true;
  void fetch('/api/store/settings', { cache: 'no-store' })
    .then((res) => (res.ok ? res.json() : null))
    .then((data: { settings?: Partial<SiteSettings> | null } | null) => {
      if (data?.settings && typeof data.settings === 'object') {
        const merged = normalizeSettings(data.settings);
        localStorage.setItem(SITE_SETTINGS_STORAGE_KEY, JSON.stringify(merged));
        window.dispatchEvent(new CustomEvent(SITE_SETTINGS_EVENT, { detail: merged }));
      }
    })
    .catch(() => {
      // Offline fallback
    });
}

export async function pushSiteSettingsToServer(
  next: SiteSettings,
  authToken?: string | null
): Promise<void> {
  if (!authToken) return;
  try {
    await fetch('/api/admin/settings', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${authToken}`,
      },
      body: JSON.stringify({ settings: next }),
    });
  } catch {
    // Keep local save
  }
}

export function saveSiteSettings(next: SiteSettings, authToken?: string | null): SiteSettings {
  localStorage.setItem(SITE_SETTINGS_STORAGE_KEY, JSON.stringify(next));
  void pushSiteSettingsToServer(next, authToken);
  window.dispatchEvent(new CustomEvent(SITE_SETTINGS_EVENT, { detail: next }));
  return next;
}

export function resetSiteSettings(authToken?: string | null): SiteSettings {
  return saveSiteSettings(DEFAULT_SITE_SETTINGS, authToken);
}

export function subscribeSiteSettings(callback: (settings: SiteSettings) => void): () => void {
  hydrateSiteSettingsFromServer();
  const handleCustom = () => callback(getSiteSettings());
  const handleStorage = (e: StorageEvent) => {
    if (e.key === SITE_SETTINGS_STORAGE_KEY) {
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
