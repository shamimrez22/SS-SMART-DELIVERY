import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  Eye,
  LogOut,
  RefreshCw,
  ShoppingBag,
  Trash2,
  TrendingUp,
} from 'lucide-react';
import type { LandingPageConfig } from '../../types';
import { formatBDT } from '../../utils/formatters';
import {
  MAIN_WEBSITE_TRACKING_HEADLINE,
  MAIN_WEBSITE_TRACKING_SLUG,
  fetchAdminTrackingStats,
  resetAdminTrackingStats,
  type LandingPageStat,
  type TrackingSummary,
} from '../../utils/trackingManager';
import { WpMetaBox } from './WpMetaBox';

interface TrackingDashboardViewProps {
  authToken?: string;
  landingPages: LandingPageConfig[];
  onToast: (msg: string) => void;
}

function formatTime(iso: string): string {
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return d.toLocaleString('en-GB', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    });
  } catch {
    return iso;
  }
}

export function TrackingDashboardView({
  authToken,
  landingPages,
  onToast,
}: TrackingDashboardViewProps) {
  const [summary, setSummary] = useState<TrackingSummary>({ perPage: {}, recentEvents: [] });
  const [loading, setLoading] = useState(false);
  const [sourceFilter, setSourceFilter] = useState<'all' | 'website' | 'landing'>('all');

  const loadStats = useCallback(async () => {
    setLoading(true);
    try {
      const data = await fetchAdminTrackingStats(authToken);
      setSummary(data);
    } finally {
      setLoading(false);
    }
  }, [authToken]);

  useEffect(() => {
    void loadStats();
    const handleAutoRefresh = () => {
      void loadStats();
    };
    window.addEventListener('bt-admin-auto-refresh', handleAutoRefresh);
    const timer = window.setInterval(() => {
      void loadStats();
    }, 6000);
    return () => {
      window.removeEventListener('bt-admin-auto-refresh', handleAutoRefresh);
      window.clearInterval(timer);
    };
  }, [loadStats]);

  const rows: LandingPageStat[] = useMemo(() => {
    const map = new Map<string, LandingPageStat>();
    // Always include Main Website row
    map.set(MAIN_WEBSITE_TRACKING_SLUG, {
      slug: MAIN_WEBSITE_TRACKING_SLUG,
      headline: MAIN_WEBSITE_TRACKING_HEADLINE,
      visits: 0,
      orders: 0,
      exits: 0,
      revenue: 0,
      lastActivity: '',
    });
    // Ensure every configured landing page appears in the table even with 0 visits yet
    landingPages.forEach((lp) => {
      map.set(lp.slug, {
        slug: lp.slug,
        headline: lp.headline,
        visits: 0,
        orders: 0,
        exits: 0,
        revenue: 0,
        lastActivity: '',
      });
    });
    Object.values(summary.perPage).forEach((stat) => {
      map.set(stat.slug, stat);
    });
    const all = Array.from(map.values()).sort((a, b) => {
      if (a.slug === MAIN_WEBSITE_TRACKING_SLUG) return -1;
      if (b.slug === MAIN_WEBSITE_TRACKING_SLUG) return 1;
      return b.visits - a.visits || b.orders - a.orders;
    });
    if (sourceFilter === 'website') {
      return all.filter((r) => r.slug === MAIN_WEBSITE_TRACKING_SLUG);
    }
    if (sourceFilter === 'landing') {
      return all.filter((r) => r.slug !== MAIN_WEBSITE_TRACKING_SLUG);
    }
    return all;
  }, [landingPages, summary.perPage, sourceFilter]);

  const filteredEvents = useMemo(() => {
    if (sourceFilter === 'website') {
      return summary.recentEvents.filter((evt) => evt.slug === MAIN_WEBSITE_TRACKING_SLUG);
    }
    if (sourceFilter === 'landing') {
      return summary.recentEvents.filter((evt) => evt.slug !== MAIN_WEBSITE_TRACKING_SLUG);
    }
    return summary.recentEvents;
  }, [summary.recentEvents, sourceFilter]);

  const totals = useMemo(() => {
    return rows.reduce(
      (acc, r) => ({
        visits: acc.visits + r.visits,
        orders: acc.orders + r.orders,
        exits: acc.exits + r.exits,
        revenue: acc.revenue + r.revenue,
      }),
      { visits: 0, orders: 0, exits: 0, revenue: 0 }
    );
  }, [rows]);

  const overallConversion =
    totals.visits > 0 ? Math.min(100, Math.round((totals.orders / totals.visits) * 100)) : 0;

  const handleReset = async () => {
    const ok = await resetAdminTrackingStats(authToken);
    if (ok) {
      setSummary({ perPage: {}, recentEvents: [] });
      onToast('WEBSITE & LANDING PAGE TRACKING RESET.');
    }
  };

  return (
    <div className="space-y-4">
      {/* Top Toolbar */}
      <div className="bg-white border border-[#CBD5E1] rounded-xs px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base sm:text-lg font-black text-[#0F172A] flex items-center gap-2">
            <Activity className="w-5 h-5 text-[#007562]" strokeWidth={2.5} />
            <span>WEBSITE &amp; LANDING PAGE TRACKING (ভিজিটর, অর্ডার ও ফেরত হিসাব)</span>
          </h2>
          <p className="text-[11px] font-bold text-[#64748B] mt-0.5">
            REAL-TIME TRACKING FOR BOTH MAIN WEBSITE &amp; ALL LANDING PAGES. (২৪ ঘণ্টা পর ডাটা অটো ডিলিট হয়ে যাবে)
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex border border-[#CBD5E1] rounded-xs overflow-hidden bg-[#F8FAFC]">
            {(
              [
                { id: 'all', label: 'ALL' },
                { id: 'website', label: 'WEBSITE' },
                { id: 'landing', label: 'LANDING PAGES' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSourceFilter(tab.id)}
                className={`h-9 px-3 text-[11px] font-black cursor-pointer transition-colors ${
                  sourceFilter === tab.id
                    ? 'bg-[#007562] text-white'
                    : 'bg-white text-[#334155] hover:bg-[#F1F5F9]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => void loadStats()}
            disabled={loading}
            className="h-9 px-3 border border-[#007562] bg-white hover:bg-[#007562] text-[#007562] hover:text-white rounded-xs text-xs font-black inline-flex items-center gap-1.5 cursor-pointer transition-colors disabled:opacity-60"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>{loading ? 'REFRESHING' : 'REFRESH'}</span>
          </button>
          <button
            type="button"
            onClick={() => void handleReset()}
            className="h-9 px-3 border border-[#EF4444] bg-[#FEF2F2] hover:bg-[#DC2626] text-[#B91C1C] hover:text-white rounded-xs text-xs font-black inline-flex items-center gap-1.5 cursor-pointer transition-colors"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>RESET</span>
          </button>
        </div>
      </div>

      {/* 4 Big KPI Summary Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="bg-white border-2 border-[#3B82F6] rounded-xs p-4 flex items-center justify-between gap-2">
          <div>
            <div className="text-[11px] font-black text-[#1E40AF]">TOTAL VISITS (মোট এসেছে)</div>
            <div className="text-3xl font-black text-[#0F172A] tabular-nums mt-1">{totals.visits}</div>
          </div>
          <span className="w-11 h-11 rounded-md bg-blue-100 text-blue-700 flex items-center justify-center shrink-0">
            <Eye className="w-5 h-5" strokeWidth={2.5} />
          </span>
        </div>

        <div className="bg-white border-2 border-[#10B981] rounded-xs p-4 flex items-center justify-between gap-2">
          <div>
            <div className="text-[11px] font-black text-[#065F46]">TOTAL ORDERS (অর্ডার করেছে)</div>
            <div className="text-3xl font-black text-[#047857] tabular-nums mt-1">{totals.orders}</div>
            <div className="text-[10px] font-extrabold text-[#065F46] tabular-nums">
              {formatBDT(totals.revenue)}
            </div>
          </div>
          <span className="w-11 h-11 rounded-md bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
            <ShoppingBag className="w-5 h-5" strokeWidth={2.5} />
          </span>
        </div>

        <div className="bg-white border-2 border-[#EF4444] rounded-xs p-4 flex items-center justify-between gap-2">
          <div>
            <div className="text-[11px] font-black text-[#991B1B]">EXITS / LEFT (ফেরত গেছে)</div>
            <div className="text-3xl font-black text-[#B91C1C] tabular-nums mt-1">{totals.exits}</div>
          </div>
          <span className="w-11 h-11 rounded-md bg-red-100 text-red-700 flex items-center justify-center shrink-0">
            <LogOut className="w-5 h-5" strokeWidth={2.5} />
          </span>
        </div>

        <div className="bg-white border-2 border-[#F59E0B] rounded-xs p-4 flex items-center justify-between gap-2">
          <div>
            <div className="text-[11px] font-black text-[#92400E]">CONVERSION RATE</div>
            <div className="text-3xl font-black text-[#B45309] tabular-nums mt-1">
              {overallConversion}%
            </div>
          </div>
          <span className="w-11 h-11 rounded-md bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
            <TrendingUp className="w-5 h-5" strokeWidth={2.5} />
          </span>
        </div>
      </div>

      {/* Per-Source Breakdown Table */}
      <WpMetaBox title="WEBSITE & LANDING PAGE PERFORMANCE" noPadding>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] text-left border-collapse">
            <thead>
              <tr className="bg-[#F1F5F9] border-b border-[#94A3B8] text-[11px] font-black text-[#0F172A]">
                <th className="py-2.5 px-4">PAGE / SOURCE</th>
                <th className="py-2.5 px-3 text-center">VISITS (এসেছে)</th>
                <th className="py-2.5 px-3 text-center">ORDERS (অর্ডার)</th>
                <th className="py-2.5 px-3 text-center">EXITS (ফেরত)</th>
                <th className="py-2.5 px-3 text-right">REVENUE</th>
                <th className="py-2.5 px-4 w-44">CONVERSION</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#CBD5E1] text-xs font-bold">
              {rows.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-[#64748B]">
                    NO TRACKING DATA YET.
                  </td>
                </tr>
              ) : (
                rows.map((row) => {
                  const isMainSite = row.slug === MAIN_WEBSITE_TRACKING_SLUG;
                  const rate =
                    row.visits > 0 ? Math.min(100, Math.round((row.orders / row.visits) * 100)) : 0;
                  return (
                    <tr
                      key={row.slug}
                      className={isMainSite ? 'bg-[#EFF6FF]/50 hover:bg-[#EFF6FF]' : 'hover:bg-[#F8FAFC]'}
                    >
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-2">
                          <span
                            className={`px-1.5 py-0.5 rounded-xs text-[9.5px] font-black border shrink-0 ${
                              isMainSite
                                ? 'bg-blue-100 text-blue-800 border-blue-300'
                                : 'bg-emerald-100 text-emerald-800 border-emerald-300'
                            }`}
                          >
                            {isMainSite ? 'WEBSITE' : 'LANDING'}
                          </span>
                          <div className="font-black text-[#0F172A] truncate max-w-[260px]">
                            {row.headline}
                          </div>
                        </div>
                        <div className="font-mono text-[10px] text-[#007562] normal-case mt-0.5">
                          {isMainSite ? '/' : `/?lp=${row.slug}`}
                        </div>
                      </td>
                      <td className="py-3 px-3 text-center font-black text-[#1E40AF] tabular-nums">
                        {row.visits}
                      </td>
                      <td className="py-3 px-3 text-center font-black text-[#047857] tabular-nums">
                        {row.orders}
                      </td>
                      <td className="py-3 px-3 text-center font-black text-[#B91C1C] tabular-nums">
                        {row.exits}
                      </td>
                      <td className="py-3 px-3 text-right font-black text-[#EA580C] tabular-nums">
                        {formatBDT(row.revenue)}
                      </td>
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-2">
                          <div className="flex-1 h-2.5 bg-[#E2E8F0] rounded-xs overflow-hidden">
                            <div
                              className="h-full bg-[#007562]"
                              style={{ width: `${rate}%` }}
                            />
                          </div>
                          <span className="font-mono text-[11px] font-black text-[#0F172A] w-9 text-right tabular-nums">
                            {rate}%
                          </span>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </WpMetaBox>

      {/* Live Recent Activity Feed */}
      <WpMetaBox title={`RECENT VISITOR ACTIVITY (${filteredEvents.length})`}>
        {filteredEvents.length === 0 ? (
          <p className="text-xs font-bold text-[#64748B]">
            NO ACTIVITY RECORDED YET. OPEN THE WEBSITE OR ANY LANDING PAGE TO START LIVE TRACKING.
          </p>
        ) : (
          <div className="divide-y divide-[#E2E8F0] max-h-72 overflow-y-auto">
            {filteredEvents.slice(0, 25).map((evt) => {
              const isMainSiteEvt = evt.slug === MAIN_WEBSITE_TRACKING_SLUG;
              const badge =
                evt.type === 'order'
                  ? { label: 'অর্ডার করেছে', cls: 'bg-emerald-100 text-emerald-800 border-emerald-300' }
                  : evt.type === 'exit'
                    ? { label: 'ফেরত গেছে', cls: 'bg-red-100 text-red-800 border-red-300' }
                    : { label: 'ভিজিট করেছে', cls: 'bg-blue-100 text-blue-800 border-blue-300' };
              return (
                <div
                  key={evt.id}
                  className="py-2 flex flex-wrap items-center justify-between gap-2 text-xs"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span className={`px-2 py-0.5 rounded-xs border text-[10px] font-black shrink-0 ${badge.cls}`}>
                      {badge.label}
                    </span>
                    <span
                      className={`px-1.5 py-0.5 rounded-xs border text-[9px] font-black shrink-0 ${
                        isMainSiteEvt
                          ? 'bg-blue-50 text-blue-700 border-blue-200'
                          : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                      }`}
                    >
                      {isMainSiteEvt ? 'WEBSITE' : 'LANDING'}
                    </span>
                    <span className="font-extrabold text-[#0F172A] truncate max-w-[260px]">
                      {evt.headline || evt.slug}
                    </span>
                    {evt.type === 'order' && evt.amount ? (
                      <span className="font-black text-[#EA580C] tabular-nums">
                        {formatBDT(evt.amount)}
                      </span>
                    ) : null}
                  </div>
                  <span className="font-mono text-[10px] font-bold text-[#64748B] shrink-0">
                    {formatTime(evt.createdAt)}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </WpMetaBox>
    </div>
  );
}
