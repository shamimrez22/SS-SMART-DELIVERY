import { readJsonSafe } from './http';
import { LOCAL_ADMIN_TOKEN } from './localAuth';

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

function readLocalTracking(): TrackingSummary {
  try {
    const raw = localStorage.getItem(LOCAL_TRACKING_KEY);
    if (!raw) return { perPage: {}, recentEvents: [] };
    const parsed = JSON.parse(raw) as Partial<TrackingSummary>;
    return {
      perPage: parsed.perPage && typeof parsed.perPage === 'object' ? parsed.perPage : {},
      recentEvents: Array.isArray(parsed.recentEvents) ? parsed.recentEvents : [],
    };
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
    const existing: LandingPageStat = data.perPage[payload.slug] || {
      slug: payload.slug,
      headline: payload.headline || payload.slug,
      visits: 0,
      orders: 0,
      exits: 0,
      revenue: 0,
      lastActivity: now,
    };
    if (payload.headline) existing.headline = payload.headline;
    if (payload.type === 'visit') existing.visits += 1;
    if (payload.type === 'order') {
      existing.orders += 1;
      existing.revenue += Math.max(0, Number(payload.amount) || 0);
    }
    if (payload.type === 'exit') existing.exits += 1;
    existing.lastActivity = now;

    data.perPage[payload.slug] = existing;
    data.recentEvents.unshift({
      id: `evt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      slug: payload.slug,
      headline: existing.headline,
      type: payload.type,
      amount: payload.type === 'order' ? Number(payload.amount) || 0 : undefined,
      createdAt: now,
    });
    data.recentEvents = data.recentEvents.slice(0, 60);
    localStorage.setItem(LOCAL_TRACKING_KEY, JSON.stringify(data));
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
  }).catch(() => {});
}

export async function fetchAdminTrackingStats(authToken?: string): Promise<TrackingSummary> {
  if (authToken && authToken !== LOCAL_ADMIN_TOKEN) {
    try {
      const res = await fetch('/api/admin/tracking', {
        headers: { Authorization: `Bearer ${authToken}` },
      });
      const parsed = await readJsonSafe<{ tracking?: TrackingSummary }>(res);
      if (parsed.ok && parsed.data?.tracking) {
        return parsed.data.tracking;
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
  if (!authToken || authToken === LOCAL_ADMIN_TOKEN) return true;
  try {
    const res = await fetch('/api/admin/tracking/reset', {
      method: 'POST',
      headers: { Authorization: `Bearer ${authToken}` },
    });
    return res.ok;
  } catch {
    return false;
  }
}
