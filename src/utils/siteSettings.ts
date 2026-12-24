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

function applyIncomingSettings(incoming: Partial<SiteSettings>): void {
  const merged = normalizeSettings(incoming);
  try {
    localStorage.setItem(SITE_SETTINGS_STORAGE_KEY, JSON.stringify(merged));
  } catch {
    // Ignore storage quota errors
  }
  window.dispatchEvent(new CustomEvent(SITE_SETTINGS_EVENT, { detail: merged }));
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
  let cloudError: string | undefined;
  const [serverWriteCompleted, cloudSynced] = await Promise.all([
    pushSiteSettingsToServer(next, authToken),
    saveSiteSettingsToFirestore(next).catch((err) => {
      cloudError = err instanceof Error ? err.message : String(err);
      console.error('saveSiteSettingsToFirestore failed:', cloudError);
      return false;
    }),
  ]);

  // A browser-local update is not a successful publish. Only commit the new
  // settings to this browser after Firestore confirms the shared cloud write.
  if (!cloudSynced) {
    cloudError ??=
      'Firebase Cloud did not confirm this save. The change was not published to other devices. Check the Firebase admin sign-in and Firestore rules.';
    return { cloudSynced: false, serverSynced: false, error: cloudError };
  }

  try {
    localStorage.setItem(SITE_SETTINGS_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Firestore is authoritative; local storage is only a cache.
  }
  window.dispatchEvent(new CustomEvent(SITE_SETTINGS_EVENT, { detail: next }));
  cloudSettingsAuthoritative = true;

  // The Express/SSE endpoint is an optional same-process fallback, not proof
  // of cross-device persistence. Report it only alongside a confirmed cloud write.
  return {
    cloudSynced: true,
    serverSynced: Boolean(serverWriteCompleted && cloudSynced),
  };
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
