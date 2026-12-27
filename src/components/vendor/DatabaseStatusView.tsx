import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  Check,
  CheckCircle2,
  Copy,
  Database,
  HardDrive,
  RefreshCw,
  Server,
  UploadCloud,
  AlertTriangle,
} from 'lucide-react';
import { getAdminAuthBearerToken } from '../../utils/adminAuthToken';
import { isBackendUnavailable, readJsonSafe } from '../../utils/http';

interface TableStat {
  table: string;
  label: string;
  rows: number;
  sizeBytes: number;
  lastUpdated: string | null;
  ok: boolean;
}

interface DatabaseReport {
  configured: boolean;
  adminConfigured: boolean;
  connected: boolean;
  projectHost: string | null;
  regionLabel: string;
  latencyMs: number | null;
  lastPingAt: string | null;
  updatedRecently: boolean;
  keepAliveIntervalHours: number;
  quotaBytes: number;
  usedBytes: number;
  freeBytes: number;
  usedPercent: number;
  freePercent: number;
  sizeSource: 'exact' | 'estimated';
  totalRows: number;
  tables: TableStat[];
  checkedAt: string;
  hint?: string;
}

interface LiveStoreCounts {
  products: number;
  orders: number;
  landingPages: number;
  categories: number;
  coupons: number;
  paymentMessages: number;
}

interface DatabaseStatusViewProps {
  authToken: string;
  syncing: boolean;
  firebaseAdminConnected?: boolean;
  counts?: LiveStoreCounts;
  onSyncAll: () => Promise<void>;
  onToast: (msg: string) => void;
}

const EXACT_SIZE_SQL = `create or replace function public.get_db_size_bytes()
returns bigint
language sql
security definer
set search_path = public
as $$
  select pg_database_size(current_database())::bigint;
$$;
revoke all on function public.get_db_size_bytes() from public, anon, authenticated;
grant execute on function public.get_db_size_bytes() to service_role;`;

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  const mb = kb / 1024;
  if (mb < 1024) return `${mb.toFixed(2)} MB`;
  return `${(mb / 1024).toFixed(3)} GB`;
}

function formatGb(bytes: number): string {
  const gb = Math.max(0, bytes) / (1024 * 1024 * 1024);
  return `${gb.toFixed(3)} GB`;
}

function formatDhakaTime(iso: string | null): string {
  if (!iso) return 'এখনো রেকর্ড নেই';
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return iso;
  try {
    return new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Dhaka',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    }).format(new Date(ts));
  } catch {
    return new Date(ts).toLocaleString();
  }
}

export function DatabaseStatusView({
  authToken,
  syncing,
  firebaseAdminConnected = false,
  counts,
  onSyncAll,
  onToast,
}: DatabaseStatusViewProps) {
  const [report, setReport] = useState<DatabaseReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [pinging, setPinging] = useState(false);
  const [staticHostMode, setStaticHostMode] = useState(false);
  const [error, setError] = useState('');
  const [copiedSql, setCopiedSql] = useState(false);

  const loadStatus = useCallback(async () => {
    setLoading(true);
    setError('');
    setStaticHostMode(false);
    try {
      const token = await getAdminAuthBearerToken(authToken);
      if (!token) {
        setError('অ্যাডমিন সেশন যাচাই হয়নি — অনুগ্রহ করে আবার লগইন করুন।');
        setLoading(false);
        return;
      }
      const res = await fetch('/api/admin/database-status', {
        headers: { Authorization: `Bearer ${token}` },
        cache: 'no-store',
      });
      const parsed = await readJsonSafe<{ report?: DatabaseReport }>(res);
      if (isBackendUnavailable(parsed)) {
        setReport(null);
        setStaticHostMode(true);
        setLoading(false);
        return;
      }
      if (!parsed.ok || !parsed.data?.report) {
        throw new Error(parsed.error || `HTTP ${res.status}`);
      }
      setReport(parsed.data.report);
    } catch {
      setError('Supabase স্ট্যাটাস লোড করা যায়নি। একটু পর আবার রিফ্রেশ করুন।');
    } finally {
      setLoading(false);
    }
  }, [authToken]);

  useEffect(() => {
    void loadStatus();
  }, [loadStatus]);

  const handlePingNow = async () => {
    setPinging(true);
    try {
      const token = await getAdminAuthBearerToken(authToken);
      if (!token) {
        onToast('আবার লগইন করে চেষ্টা করুন।');
        return;
      }
      const res = await fetch('/api/admin/database-ping', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = (await res.json()) as { ok?: boolean; report?: DatabaseReport };
      if (data.report) setReport(data.report);
      if (data.ok) {
        onToast('Supabase Keep-Alive পিং সফল হয়েছে! ডেটাবেজ সক্রিয় আছে।');
      } else {
        onToast('পিং সম্পন্ন হয়নি — Secrets ও SQL টেবিল যাচাই করুন।');
      }
    } catch {
      onToast('নেটওয়ার্ক সমস্যার কারণে পিং করা যায়নি।');
    } finally {
      setPinging(false);
    }
  };

  const handleCopySql = async () => {
    try {
      await navigator.clipboard.writeText(EXACT_SIZE_SQL);
      setCopiedSql(true);
      onToast('SQL কপি হয়েছে — Supabase SQL Editor-এ পেস্ট করে Run করুন।');
      window.setTimeout(() => setCopiedSql(false), 2500);
    } catch {
      onToast('কপি করা যায়নি — ম্যানুয়ালি সিলেক্ট করে কপি করুন।');
    }
  };

  const usedPct = report ? Math.max(0, Math.min(100, report.usedPercent)) : 0;
  const barColor =
    usedPct >= 90 ? 'bg-[#DC2626]' : usedPct >= 75 ? 'bg-[#D97706]' : 'bg-[#007562]';

  return (
    <div className="space-y-4">
      {/* Header Banner */}
      <div className="bg-white border-2 border-[#0F172A] rounded-xs p-4 flex flex-col md:flex-row md:items-center md:justify-between gap-3">
        <div className="flex items-start gap-3 min-w-0">
          <div className="w-10 h-10 bg-[#007562] text-white rounded-xs flex items-center justify-center shrink-0">
            <Database className="w-5 h-5" strokeWidth={2.4} />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-base sm:text-lg font-black text-[#0F172A] uppercase tracking-tight">
                {staticHostMode ? 'CLOUD DATABASE STATUS' : 'DATABASE MONITOR (SUPABASE)'}
              </h2>
              {report?.connected ? (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-black bg-[#E8FAF0] border border-[#007562] text-[#005C4D] rounded-xs uppercase">
                  <CheckCircle2 className="w-3 h-3" />
                  CONNECTED (সংযুক্ত)
                </span>
              ) : staticHostMode && firebaseAdminConnected ? (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-black bg-[#E8FAF0] border border-[#007562] text-[#005C4D] rounded-xs uppercase">
                  <CheckCircle2 className="w-3 h-3" />
                  FIREBASE LIVE (সংযুক্ত)
                </span>
              ) : !loading ? (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-black bg-[#FEF2F2] border border-[#DC2626] text-[#991B1B] rounded-xs uppercase">
                  <AlertTriangle className="w-3 h-3" />
                  {staticHostMode ? 'CONNECT FIREBASE' : report?.configured ? 'CHECK SETUP' : 'NOT CONNECTED'}
                </span>
              ) : null}
            </div>
            <p className="text-xs font-bold text-[#64748B] mt-0.5 truncate">
              {report?.projectHost
                ? `HOST: ${report.projectHost} · ${report.regionLabel}${
                    report.latencyMs ? ` · ${report.latencyMs}ms` : ''
                  }`
                : staticHostMode
                  ? `HOST: ${typeof window !== 'undefined' ? window.location.host : 'Static Cloud'} · Firebase Firestore লাইভ সিঙ্ক চালু আছে`
                  : 'Supabase PostgreSQL স্টোরেজ, কানেকশন ও দৈনিক আপডেট স্ট্যাটাস'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap shrink-0">
          {!staticHostMode && (
            <button
              type="button"
              onClick={() => void handlePingNow()}
              disabled={pinging || loading}
              className="inline-flex items-center gap-1.5 h-9 px-3 bg-[#007562] hover:bg-[#005C4D] disabled:opacity-60 text-white text-xs font-black rounded-xs cursor-pointer transition-colors"
            >
              <Activity className={`w-3.5 h-3.5 ${pinging ? 'animate-pulse' : ''}`} />
              <span>{pinging ? 'PINGING...' : 'PING NOW'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => void onSyncAll()}
            disabled={syncing}
            className="inline-flex items-center gap-1.5 h-9 px-3 bg-[#0F172A] hover:bg-[#1E293B] disabled:opacity-60 text-white text-xs font-black rounded-xs cursor-pointer transition-colors"
          >
            <UploadCloud className="w-3.5 h-3.5" />
            <span>{syncing ? 'SYNCING...' : 'SYNC ALL'}</span>
          </button>
          <button
            type="button"
            onClick={() => void loadStatus()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 h-9 px-3 border border-[#94A3B8] bg-[#F8FAFC] hover:border-[#007562] hover:text-[#007562] text-[#0F172A] text-xs font-black rounded-xs cursor-pointer transition-colors"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>REFRESH</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="p-3 bg-[#FEF2F2] border border-[#DC2626] rounded-xs text-xs font-bold text-[#991B1B]">
          {error}
        </div>
      )}

      {loading && !report && !staticHostMode && (
        <div className="bg-white border border-[#CBD5E1] rounded-xs p-8 text-center text-xs font-bold text-[#64748B]">
          Supabase থেকে লাইভ ডেটা ও স্টোরেজ তথ্য যাচাই হচ্ছে...
        </div>
      )}

      {staticHostMode && !loading && (
        <div className="space-y-3">
          <div className="bg-[#E8FAF0] border border-[#007562] rounded-xs p-3.5 text-xs font-bold text-[#064E3B] leading-relaxed">
            এই ডোমেইনে আপনার ওয়েবসাইটটি দ্রুতগতির স্ট্যাটিক ক্লাউডে চলছে, তাই আপনার সব প্রোডাক্ট, অর্ডার, ল্যান্ডিং পেজ, ক্যাটাগরি, কুপন, সেটিংস ও পেমেন্ট মেসেজ <strong>Firebase Firestore</strong> দিয়ে সব PC ও মোবাইলে লাইভ সিঙ্ক হচ্ছে। Supabase-এর স্টোরেজ সাইজ ও ডেইলি পিং স্ট্যাটাস দেখতে ব্যাকএন্ড সার্ভার লিংক ব্যবহার করুন।
          </div>
          {counts && (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
              {[
                { label: 'PRODUCTS', value: counts.products },
                { label: 'ORDERS', value: counts.orders },
                { label: 'LANDING PAGES', value: counts.landingPages },
                { label: 'CATEGORIES', value: counts.categories },
                { label: 'COUPONS', value: counts.coupons },
                { label: 'MESSAGES', value: counts.paymentMessages },
              ].map((item) => (
                <div
                  key={item.label}
                  className="bg-white border border-[#CBD5E1] border-t-4 border-t-[#007562] rounded-xs p-3"
                >
                  <div className="text-[10px] font-black text-[#64748B] uppercase">
                    {item.label}
                  </div>
                  <div className="mt-1 text-xl font-black text-[#0F172A] tabular-nums">
                    {item.value}
                  </div>
                  <div className="text-[10px] font-bold text-[#005C4D] mt-0.5">LIVE SYNCED</div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {report && (
        <>
          {/* 4 KPI Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {/* Free Space */}
            <div className="bg-white border border-[#CBD5E1] border-t-4 border-t-[#007562] rounded-xs p-3.5">
              <div className="flex items-center justify-between text-[11px] font-black text-[#64748B] uppercase">
                <span>ফাঁকা জায়গা (FREE)</span>
                <HardDrive className="w-4 h-4 text-[#007562]" />
              </div>
              <div className="mt-1.5 text-xl font-black text-[#0F172A] tabular-nums">
                {formatBytes(report.freeBytes)}
              </div>
              <div className="text-[11px] font-bold text-[#005C4D] mt-0.5 tabular-nums">
                {formatGb(report.freeBytes)} ফাঁকা ({report.freePercent}%)
              </div>
            </div>

            {/* Used Space */}
            <div className="bg-white border border-[#CBD5E1] border-t-4 border-t-[#0B1E40] rounded-xs p-3.5">
              <div className="flex items-center justify-between text-[11px] font-black text-[#64748B] uppercase">
                <span>ব্যবহৃত (USED)</span>
                <Server className="w-4 h-4 text-[#0B1E40]" />
              </div>
              <div className="mt-1.5 text-xl font-black text-[#0F172A] tabular-nums">
                {formatBytes(report.usedBytes)}
              </div>
              <div className="text-[11px] font-bold text-[#475569] mt-0.5 tabular-nums">
                মোট ৫০০ MB (0.488 GB) ·{' '}
                {report.sizeSource === 'exact' ? 'Exact DB Size' : 'Data Estimate'}
              </div>
            </div>

            {/* Keep-Alive / Daily Update */}
            <div
              className={`bg-white border border-[#CBD5E1] border-t-4 rounded-xs p-3.5 ${
                report.updatedRecently ? 'border-t-[#16A34A]' : 'border-t-[#D97706]'
              }`}
            >
              <div className="flex items-center justify-between text-[11px] font-black text-[#64748B] uppercase">
                <span>দৈনিক আপডেট / পিং</span>
                <Activity
                  className={`w-4 h-4 ${
                    report.updatedRecently ? 'text-[#16A34A]' : 'text-[#D97706]'
                  }`}
                />
              </div>
              <div
                className={`mt-1.5 text-sm font-black uppercase ${
                  report.updatedRecently ? 'text-[#15803D]' : 'text-[#B45309]'
                }`}
              >
                {report.updatedRecently ? 'সক্রিয় — পজ হবে না' : 'পিং চেক করুন'}
              </div>
              <div className="text-[11px] font-bold text-[#475569] mt-0.5">
                শেষ পিং: {formatDhakaTime(report.lastPingAt)}
              </div>
            </div>

            {/* Connection & Admin Write */}
            <div
              className={`bg-white border border-[#CBD5E1] border-t-4 rounded-xs p-3.5 ${
                report.connected && report.adminConfigured ? 'border-t-[#007562]' : 'border-t-[#DC2626]'
              }`}
            >
              <div className="flex items-center justify-between text-[11px] font-black text-[#64748B] uppercase">
                <span>মোট ডেটা ও কানেকশন</span>
                <Database className="w-4 h-4 text-[#007562]" />
              </div>
              <div className="mt-1.5 text-xl font-black text-[#0F172A] tabular-nums">
                {report.totalRows} <span className="text-xs font-extrabold text-[#64748B]">ROWS</span>
              </div>
              <div className="text-[11px] font-bold text-[#475569] mt-0.5">
                Admin Write:{' '}
                <span className={report.adminConfigured ? 'text-[#15803D]' : 'text-[#DC2626]'}>
                  {report.adminConfigured ? 'ON (সক্রিয়)' : 'OFF'}
                </span>{' '}
                · Auto Ping: {report.keepAliveIntervalHours}h
              </div>
            </div>
          </div>

          {/* Storage Usage Bar */}
          <div className="bg-white border border-[#CBD5E1] rounded-xs p-4 space-y-2">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <span className="text-xs font-black text-[#0F172A] uppercase">
                স্টোরেজ ব্যবহারের হার (FREE 500 MB QUOTA)
              </span>
              <span className="text-xs font-black text-[#007562] tabular-nums">
                {formatBytes(report.usedBytes)} / 500 MB ({report.usedPercent}% USED)
              </span>
            </div>
            <div className="w-full h-3.5 bg-[#E2E8F0] rounded-xs overflow-hidden border border-[#CBD5E1]">
              <div
                className={`h-full transition-all duration-300 ${barColor}`}
                style={{ width: `${Math.max(usedPct > 0 ? 1.5 : 0, usedPct)}%` }}
              />
            </div>
            <div className="flex items-center justify-between text-[11px] font-bold text-[#64748B] flex-wrap gap-2">
              <span>
                {report.sizeSource === 'exact'
                  ? 'PostgreSQL ডিস্ক থেকে সরাসরি আসল সাইজ দেখানো হচ্ছে (টেবিল + ইনডেক্সসহ)।'
                  : 'বর্তমানে সব টেবিলের লাইভ ডেটা (JSON) সাইজ দেখানো হচ্ছে। আসল ডিস্ক সাইজ দেখতে নিচের SQL একবার রান করুন।'}
              </span>
              <span>সর্বশেষ চেক: {formatDhakaTime(report.checkedAt)}</span>
            </div>
          </div>

          {/* Per-Table Breakdown */}
          <div className="bg-white border border-[#CBD5E1] rounded-xs overflow-hidden">
            <div className="px-4 py-2.5 bg-[#0F172A] text-white flex items-center justify-between gap-2">
              <span className="text-xs font-black uppercase tracking-wide">
                SUPABASE TABLE DETAILS (প্রতিটি টেবিলের তথ্য)
              </span>
              <span className="text-[10px] font-bold text-white/80 uppercase">
                {report.tables.filter((t) => t.ok).length}/{report.tables.length} TABLES LIVE
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-[#F1F5F9] border-b border-[#CBD5E1] text-[10.5px] font-black text-[#334155] uppercase">
                    <th className="py-2.5 px-4">TABLE</th>
                    <th className="py-2.5 px-3 text-center">STATUS</th>
                    <th className="py-2.5 px-3 text-right">RECORDS</th>
                    <th className="py-2.5 px-3 text-right">DATA SIZE</th>
                    <th className="py-2.5 px-4 text-right">LAST UPDATED</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E8F0]">
                  {report.tables.map((t) => (
                    <tr key={t.table} className="hover:bg-[#F8FAFC]">
                      <td className="py-2.5 px-4">
                        <div className="font-black text-[#0F172A]">{t.label}</div>
                        <div className="text-[10px] font-semibold text-[#64748B] font-mono">
                          public.{t.table}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 text-center">
                        <span
                          className={`inline-block px-2 py-0.5 text-[10px] font-black rounded-xs uppercase border ${
                            t.ok
                              ? 'bg-[#E8FAF0] text-[#005C4D] border-[#86EFAC]'
                              : 'bg-[#FEF2F2] text-[#991B1B] border-[#FECACA]'
                          }`}
                        >
                          {t.ok ? 'LIVE' : 'LOCKED'}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-right font-black text-[#0F172A] tabular-nums">
                        {t.rows}
                      </td>
                      <td className="py-2.5 px-3 text-right font-bold text-[#334155] tabular-nums">
                        {formatBytes(t.sizeBytes)}
                      </td>
                      <td className="py-2.5 px-4 text-right font-semibold text-[#475569] whitespace-nowrap">
                        {formatDhakaTime(t.lastUpdated)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Optional Exact Disk Size SQL Helper */}
          {report.sizeSource === 'estimated' && report.connected && (
            <div className="bg-[#FAF8F3] border border-[#D6D3D1] rounded-xs p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div className="space-y-1 min-w-0">
                <div className="text-xs font-black text-[#0F172A] uppercase">
                  আসল PostgreSQL ডিস্ক সাইজ দেখতে চান? (ঐচ্ছিক)
                </div>
                <p className="text-[11px] font-semibold text-[#475569]">
                  পাশের বাটন থেকে SQL কপি করে Supabase <b>SQL Editor</b>-এ একবার <b>Run</b> করলেই
                  ইনডেক্সসহ হুবহু আসল ব্যবহৃত ও ফাঁকা জায়গা দেখা যাবে।
                </p>
              </div>
              <button
                type="button"
                onClick={() => void handleCopySql()}
                className="inline-flex items-center gap-1.5 h-9 px-3.5 bg-[#007562] hover:bg-[#005C4D] text-white text-xs font-black rounded-xs shrink-0 cursor-pointer"
              >
                {copiedSql ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedSql ? 'COPIED!' : 'COPY EXACT SIZE SQL'}</span>
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
