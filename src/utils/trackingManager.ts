import { getAdminAuthBearerToken } from './adminAuthToken';
import { readJsonSafe } from './http';
import { isBackendApiUnavailable, markBackendApiUnavailable } from './mediaUpload';

export type TrackingEventType = 'visit' | 'order' | 'exit';

export interface LandingPageStat {
  slug: string;
  headline: string;
  visits: number;
  orders: number;
  exits: number;
  revenue: number;
  lastActivity: string;
}

export interface TrackingEventLog {
  id: string;
  slug: string;
  headline: string;
  type: TrackingEventType;
  amount?: number;
  createdAt: string;
}

export interface TrackingSummary {
  perPage: Record<string, LandingPageStat>;
  recentEvents: TrackingEventLog[];
}

const LOCAL_TRACKING_KEY = 'ss-lp-tracking-v1';
export const TRACKING_RETENTION_MS = 24 * 60 * 60 * 1000;
export const MAIN_WEBSITE_TRACKING_SLUG = '__website__';
export const MAIN_WEBSITE_TRACKING_HEADLINE = 'MAIN WEBSITE (মূল ওয়েবসাইট)';
const MAX_TRACKING_EVENTS = 500;

export function pruneTrackingSummary(input: TrackingSummary): {
  summary: TrackingSummary;
  changed: boolean;
} {
  const cutoff = Date.now() - TRACKING_RETENTION_MS;
  const rawEvents = Array.isArray(input.recentEvents) ? input.recentEvents : [];
  const keptEvents = rawEvents.filter((evt) => {
    const ts = Date.parse(evt.createdAt);
    return Number.isFinite(ts) && ts >= cutoff;
  });

  const rebuilt: Record<string, LandingPageStat> = {};
  // Walk oldest-to-newest so latest headline/lastActivity wins cleanly
  for (let i = keptEvents.length - 1; i >= 0; i -= 1) {
    const evt = keptEvents[i];
    if (!evt.slug) continue;
    const stat: LandingPageStat = rebuilt[evt.slug] || {
      slug: evt.slug,
      headline: evt.headline || evt.slug,
      visits: 0,
      orders: 0,
      exits: 0,
      revenue: 0,
      lastActivity: evt.createdAt,
    };
    if (evt.headline) stat.headline = evt.headline;
    if (evt.type === 'visit') stat.visits += 1;
    if (evt.type === 'order') {
      stat.orders += 1;
      stat.revenue += Math.max(0, Number(evt.amount) || 0);
    }
    if (evt.type === 'exit') stat.exits += 1;
    stat.lastActivity = evt.createdAt;
    rebuilt[evt.slug] = stat;
  }

  const prevPageCount = input.perPage ? Object.keys(input.perPage).length : 0;
  const nextPageCount = Object.keys(rebuilt).length;
  const changed =
    keptEvents.length !== rawEvents.length || prevPageCount !== nextPageCount;

  return {
    summary: { perPage: rebuilt, recentEvents: keptEvents.slice(0, MAX_TRACKING_EVENTS) },
    changed,
  };
}

function readLocalTracking(): TrackingSummary {
  try {
    const raw = localStorage.getItem(LOCAL_TRACKING_KEY);
    if (!raw) return { perPage: {}, recentEvents: [] };
    const parsed = JSON.parse(raw) as Partial<TrackingSummary>;
    const rawSummary: TrackingSummary = {
      perPage: parsed.perPage && typeof parsed.perPage === 'object' ? parsed.perPage : {},
      recentEvents: Array.isArray(parsed.recentEvents) ? parsed.recentEvents : [],
    };
    const { summary, changed } = pruneTrackingSummary(rawSummary);
    if (changed) {
      try {
        localStorage.setItem(LOCAL_TRACKING_KEY, JSON.stringify(summary));
      } catch {
        // ignore quota errors
      }
    }
    return summary;
  } catch {
    return { perPage: {}, recentEvents: [] };
  }
}

function recordLocalEvent(payload: {
  slug: string;
  headline: string;
  type: TrackingEventType;
  amount?: number;
}): void {
  try {
    const data = readLocalTracking();
    const now = new Date().toISOString();
    const nextEvents: TrackingEventLog[] = [
      {
        id: `evt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        slug: payload.slug,
        headline: payload.headline || payload.slug,
        type: payload.type,
        amount: payload.type === 'order' ? Math.max(0, Number(payload.amount) || 0) : undefined,
        createdAt: now,
      },
      ...data.recentEvents,
    ].slice(0, MAX_TRACKING_EVENTS);
    const { summary } = pruneTrackingSummary({ perPage: data.perPage, recentEvents: nextEvents });
    localStorage.setItem(LOCAL_TRACKING_KEY, JSON.stringify(summary));
  } catch {
    // ignore local quota errors
  }
}

export function trackLandingEvent(payload: {
  slug: string;
  headline: string;
  type: TrackingEventType;
  amount?: number;
  sessionId?: string;
}): void {
  if (!payload.slug) return;
  recordLocalEvent(payload);

  const body = JSON.stringify({
    slug: payload.slug,
    headline: payload.headline,
    type: payload.type,
    amount: payload.amount,
    sessionId: payload.sessionId,
  });

  if (isBackendApiUnavailable()) return;

  // Use sendBeacon on exits so tab close / navigation still delivers the event
  if (payload.type === 'exit' && typeof navigator !== 'undefined' && navigator.sendBeacon) {
    try {
      const blob = new Blob([body], { type: 'text/plain;charset=UTF-8' });
      if (navigator.sendBeacon('/api/tracking/event', blob)) {
        return;
      }
    } catch {
      // fallback to fetch below
    }
  }

  fetch('/api/tracking/event', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body,
    keepalive: payload.type === 'exit',
  })
    .then((res) => {
      const ct = (res.headers.get('content-type') || '').toLowerCase();
      if (res.status === 404 || res.status === 405 || res.status === 503 || ct.includes('text/html')) {
        markBackendApiUnavailable();
      }
    })
    .catch(() => {});
}

export async function fetchAdminTrackingStats(authToken?: string): Promise<TrackingSummary> {
  if (isBackendApiUnavailable()) return readLocalTracking();
  const token = await getAdminAuthBearerToken(authToken);
  if (token) {
    try {
      const res = await fetch('/api/admin/tracking', {
        headers: { Authorization: `Bearer ${token}` },
        cache: 'no-store',
      });
      const ct = (res.headers.get('content-type') || '').toLowerCase();
      if (res.status === 404 || res.status === 405 || res.status === 503 || ct.includes('text/html')) {
        markBackendApiUnavailable();
        return readLocalTracking();
      }
      const parsed = await readJsonSafe<{ tracking?: TrackingSummary }>(res);
      if (parsed.ok && parsed.data?.tracking) {
        return pruneTrackingSummary(parsed.data.tracking).summary;
      }
    } catch {
      // fall through to local snapshot
    }
  }
  return readLocalTracking();
}

export async function resetAdminTrackingStats(authToken?: string): Promise<boolean> {
  try {
    localStorage.removeItem(LOCAL_TRACKING_KEY);
  } catch {
    // ignore
  }
  if (isBackendApiUnavailable()) return false;
  const token = await getAdminAuthBearerToken(authToken);
  if (!token) return false;
  try {
    const res = await fetch('/api/admin/tracking/reset', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    });
    return res.ok;
  } catch {
    return false;
  }
}
