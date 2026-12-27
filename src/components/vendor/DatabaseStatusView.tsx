import { useCallback, useEffect, useMemo, useState } from 'react';
import { doc, getDocFromServer } from 'firebase/firestore';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Database,
  Download,
  ExternalLink,
  HardDrive,
  RefreshCw,
  ShieldCheck,
  UploadCloud,
} from 'lucide-react';
import type {
  Category,
  CouponDefinition,
  LandingPageConfig,
  Order,
  PaymentMessage,
  Product,
  SiteSettings,
  SpecialOfferSettings,
} from '../../types';
import { exportFullStoreBackup } from '../../utils/backupManager';
import {
  ADMIN_FIREBASE_EMAIL,
  db,
  FIREBASE_DATABASE_ID,
  FIREBASE_PROJECT_ID,
} from '../../utils/firebase';

const FIRESTORE_FREE_QUOTA_BYTES = 1024 * 1024 * 1024; // 1 GiB Spark free storage

interface CollectionRow {
  id: string;
  label: string;
  count: number;
  sizeBytes: number;
  adminOnly: boolean;
}

interface DatabaseStatusViewProps {
  syncing: boolean;
  firebaseAdminConnected: boolean;
  adminEmail?: string;
  products: Product[];
  orders: Order[];
  landingPages: LandingPageConfig[];
  categories: Category[];
  coupons: CouponDefinition[];
  paymentMessages: PaymentMessage[];
  settings: SiteSettings;
  offers: SpecialOfferSettings;
  onSyncAll: () => Promise<void>;
  onToast: (msg: string) => void;
}

function measureJsonBytes(value: unknown): number {
  try {
    const str = JSON.stringify(value) || '';
    return new TextEncoder().encode(str).length;
  } catch {
    return 0;
  }
}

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
  const gb = Math.max(0, bytes) / FIRESTORE_FREE_QUOTA_BYTES;
  return `${gb.toFixed(3)} GB`;
}

function formatDhakaTime(iso: string | null): string {
  if (!iso) return 'এখনো যাচাই হয়নি';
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

function downloadJsonFile(filename: string, payload: unknown): void {
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function DatabaseStatusView({
  syncing,
  firebaseAdminConnected,
  adminEmail,
  products,
  orders,
  landingPages,
  categories,
  coupons,
  paymentMessages,
  settings,
  offers,
  onSyncAll,
  onToast,
}: DatabaseStatusViewProps) {
  const [checking, setChecking] = useState(false);
  const [liveConnected, setLiveConnected] = useState<boolean | null>(null);
  const [latencyMs, setLatencyMs] = useState<number | null>(null);
  const [lastCheckedAt, setLastCheckedAt] = useState<string | null>(null);
  const [checkError, setCheckError] = useState('');

  // Single lightweight read (1 document) — respects Firebase free-tier daily quota!
  const checkFirebaseConnection = useCallback(
    async (showSuccessToast = false) => {
      setChecking(true);
      setCheckError('');
      const started = performance.now();
      try {
        await getDocFromServer(doc(db, 'siteSettings', 'global'));
        const ms = Math.max(1, Math.round(performance.now() - started));
        setLiveConnected(true);
        setLatencyMs(ms);
        setLastCheckedAt(new Date().toISOString());
        if (showSuccessToast) {
          onToast(`Firebase Firestore লাইভ কানেক্টেড আছে! (${ms}ms)`);
        }
      } catch (err) {
        setLiveConnected(false);
        setLatencyMs(null);
        setLastCheckedAt(new Date().toISOString());
        const msg = err instanceof Error ? err.message : '';
        if (/quota|resource[-_ ]exhausted/i.test(msg)) {
          setCheckError(
            'আজকের Firebase ফ্রি লিমিট শেষ হয়েছে — আগামীকাল রিসেট হবে। ব্রাউজার ক্যাশ ও GitHub ডিফল্ট ফাইল থেকে সাইট চালু থাকবে।'
          );
        } else {
          setCheckError(
            'Firebase সার্ভারে কানেক্ট করা যায়নি — ইন্টারনেট বা Authorized Domains যাচাই করুন।'
          );
        }
      } finally {
        setChecking(false);
      }
    },
    [onToast]
  );

  useEffect(() => {
    void checkFirebaseConnection(false);
  }, [checkFirebaseConnection]);

  const rows = useMemo<CollectionRow[]>(() => {
    const heroSlidesCount = Array.isArray(offers.heroSlides) ? offers.heroSlides.length : 0;
    return [
      {
        id: 'products',
        label: 'Products (প্রোডাক্ট)',
        count: products.length,
        sizeBytes: measureJsonBytes(products),
        adminOnly: false,
      },
      {
        id: 'orders',
        label: 'Orders (অর্ডার)',
        count: orders.length,
        sizeBytes: measureJsonBytes(orders),
        adminOnly: true,
      },
      {
        id: 'landingPages',
        label: 'Landing Pages (ল্যান্ডিং পেজ)',
        count: landingPages.length,
        sizeBytes: measureJsonBytes(landingPages),
        adminOnly: false,
      },
      {
        id: 'categories',
        label: 'Categories (ক্যাটাগরি)',
        count: categories.length,
        sizeBytes: measureJsonBytes(categories),
        adminOnly: false,
      },
      {
        id: 'coupons',
        label: 'Coupons (কুপন)',
        count: coupons.length,
        sizeBytes: measureJsonBytes(coupons),
        adminOnly: false,
      },
      {
        id: 'paymentMessages',
        label: 'Payment Messages (পেমেন্ট মেসেজ)',
        count: paymentMessages.length,
        sizeBytes: measureJsonBytes(paymentMessages),
        adminOnly: true,
      },
      {
        id: 'siteSettings',
        label: 'Site Settings (ওয়েবসাইট সেটিংস)',
        count: 1,
        sizeBytes: measureJsonBytes(settings),
        adminOnly: false,
      },
      {
        id: 'heroSlides',
        label: 'Hero Slides & Offers (ব্যানার ও অফার)',
        count: heroSlidesCount + 1,
        sizeBytes: measureJsonBytes(offers),
        adminOnly: false,
      },
    ];
  }, [products, orders, landingPages, categories, coupons, paymentMessages, settings, offers]);

  const totalDocs = rows.reduce((sum, r) => sum + r.count, 0);
  const usedBytes = rows.reduce((sum, r) => sum + r.sizeBytes, 0);
  const freeBytes = Math.max(0, FIRESTORE_FREE_QUOTA_BYTES - usedBytes);
  const usedPct = Math.min(100, (usedBytes / FIRESTORE_FREE_QUOTA_BYTES) * 100);
  const freePct = Math.max(0, 100 - usedPct);
  const barColor =
    usedPct >= 85 ? 'bg-[#DC2626]' : usedPct >= 65 ? 'bg-[#D97706]' : 'bg-[#007562]';

  const handleExportCatalogForGithub = () => {
    const safeSnapshot = {
      version: 1,
      exportedAt: new Date().toISOString(),
      source: 'firebase-catalog-snapshot',
      settings,
      products,
      categories,
      coupons,
      offers,
      landingPages,
    };
    const dateStamp = new Date().toISOString().slice(0, 10);
    downloadJsonFile(`catalog-backup-${dateStamp}.json`, safeSnapshot);
    onToast('ক্যাটালগ ব্যাকআপ ডাউনলোড হয়েছে (অর্ডার/ফোন নম্বর বাদ দেওয়া আছে — GitHub-এ রাখার জন্য নিরাপদ)।');
  };

  const handleExportPrivateFullBackup = () => {
    exportFullStoreBackup();
    onToast('সম্পূর্ণ প্রাইভেট ব্যাকআপ ডাউনলোড হয়েছে — এটি শুধু নিজের কম্পিউটারে নিরাপদে রাখুন।');
  };

  const firebaseConsoleDataUrl = `https://console.firebase.google.com/project/${FIREBASE_PROJECT_ID}/firestore/databases/${FIREBASE_DATABASE_ID}/data`;
  const firebaseConsoleUsageUrl = `https://console.firebase.google.com/project/${FIREBASE_PROJECT_ID}/firestore/databases/${FIREBASE_DATABASE_ID}/usage`;

  const isHealthy = liveConnected === true || (liveConnected === null && firebaseAdminConnected);

  return (
    <div className="space-y-3">
      {/* Header Banner */}
      <div className="bg-white border-2 border-[#0F172A] rounded-xs p-3.5 flex flex-col md:flex-row md:items-center md:justify-between gap-3">
        <div className="flex items-start gap-3 min-w-0">
          <div className="w-10 h-10 bg-[#007562] text-white rounded-xs flex items-center justify-center shrink-0">
            <Database className="w-5 h-5" strokeWidth={2.4} />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-sm sm:text-base font-black text-[#0F172A] uppercase tracking-tight">
                FIREBASE DATABASE MONITOR
              </h2>
              {isHealthy ? (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-black bg-[#E8FAF0] border border-[#007562] text-[#005C4D] rounded-xs uppercase">
                  <CheckCircle2 className="w-3 h-3" />
                  CONNECTED (সংযুক্ত)
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-black bg-[#FEF2F2] border border-[#DC2626] text-[#991B1B] rounded-xs uppercase">
                  <AlertTriangle className="w-3 h-3" />
                  CHECK CONNECTION
                </span>
              )}
            </div>
            <p className="text-[11px] font-bold text-[#64748B] mt-0.5 truncate normal-case">
              Project: <strong className="text-[#0F172A]">{FIREBASE_PROJECT_ID}</strong>
              {latencyMs !== null ? ` · ${latencyMs}ms` : ''} · Admin:{' '}
              <span className="text-[#0F172A]">{adminEmail || ADMIN_FIREBASE_EMAIL}</span>
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap shrink-0">
          <button
            type="button"
            onClick={() => void checkFirebaseConnection(true)}
            disabled={checking}
            className="inline-flex items-center gap-1.5 h-8 px-3 bg-[#007562] hover:bg-[#005C4D] disabled:opacity-60 text-white text-[11px] font-black rounded-xs cursor-pointer transition-colors"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${checking ? 'animate-spin' : ''}`} />
            <span>{checking ? 'CHECKING...' : 'CHECK LIVE'}</span>
          </button>
          <button
            type="button"
            onClick={() => void onSyncAll()}
            disabled={syncing}
            className="inline-flex items-center gap-1.5 h-8 px-3 bg-[#0F172A] hover:bg-[#1E293B] disabled:opacity-60 text-white text-[11px] font-black rounded-xs cursor-pointer transition-colors"
          >
            <UploadCloud className="w-3.5 h-3.5" />
            <span>{syncing ? 'SYNCING...' : 'SYNC ALL'}</span>
          </button>
          <a
            href={firebaseConsoleDataUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 h-8 px-3 border border-[#94A3B8] bg-[#F8FAFC] hover:border-[#007562] hover:text-[#007562] text-[#0F172A] text-[11px] font-black rounded-xs transition-colors"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            <span>OPEN CONSOLE</span>
          </a>
        </div>
      </div>

      {checkError && (
        <div className="p-3 bg-[#FEF2F2] border border-[#DC2626] rounded-xs text-xs font-bold text-[#991B1B] normal-case">
          {checkError}
        </div>
      )}

      {/* 4 KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
        <div className="bg-white border border-[#CBD5E1] border-t-4 border-t-[#007562] rounded-xs p-3">
          <div className="flex items-center justify-between text-[10.5px] font-black text-[#64748B] uppercase">
            <span>ফাঁকা জায়গা (FREE)</span>
            <HardDrive className="w-4 h-4 text-[#007562]" />
          </div>
          <div className="mt-1 text-xl font-black text-[#0F172A] tabular-nums">
            {formatBytes(freeBytes)}
          </div>
          <div className="text-[11px] font-bold text-[#005C4D] mt-0.5 tabular-nums normal-case">
            {formatGb(freeBytes)} ফাঁকা ({freePct.toFixed(2)}%)
          </div>
        </div>

        <div className="bg-white border border-[#CBD5E1] border-t-4 border-t-[#0B1E40] rounded-xs p-3">
          <div className="flex items-center justify-between text-[10.5px] font-black text-[#64748B] uppercase">
            <span>ব্যবহৃত ডেটা (USED)</span>
            <Database className="w-4 h-4 text-[#0B1E40]" />
          </div>
          <div className="mt-1 text-xl font-black text-[#0F172A] tabular-nums">
            {formatBytes(usedBytes)}
          </div>
          <div className="text-[11px] font-bold text-[#475569] mt-0.5 tabular-nums normal-case">
            {totalDocs} টি ডকুমেন্ট · মোট ১ GB ফ্রি
          </div>
        </div>

        <div className="bg-white border border-[#CBD5E1] border-t-4 border-t-[#16A34A] rounded-xs p-3">
          <div className="flex items-center justify-between text-[10.5px] font-black text-[#64748B] uppercase">
            <span>দৈনিক ফ্রি লিমিট (QUOTA)</span>
            <Activity className="w-4 h-4 text-[#16A34A]" />
          </div>
          <div className="mt-1 text-sm font-black text-[#15803D] uppercase">
            50K READS / 40K WRITES
          </div>
          <div className="text-[11px] font-bold text-[#475569] mt-0.5 normal-case">
            ব্রাউজার ক্যাশ চালু — লিমিট বাঁচায়
          </div>
        </div>

        <div className="bg-white border border-[#CBD5E1] border-t-4 border-t-[#0284C7] rounded-xs p-3">
          <div className="flex items-center justify-between text-[10.5px] font-black text-[#64748B] uppercase">
            <span>শেষ যাচাই ও সুরক্ষা</span>
            <ShieldCheck className="w-4 h-4 text-[#0284C7]" />
          </div>
          <div className="mt-1 text-sm font-black text-[#0F172A] uppercase">
            {firebaseAdminConnected ? 'GMAIL VERIFIED' : 'SIGN IN NEEDED'}
          </div>
          <div className="text-[11px] font-bold text-[#475569] mt-0.5 normal-case">
            {formatDhakaTime(lastCheckedAt)}
          </div>
        </div>
      </div>

      {/* Storage Usage Bar */}
      <div className="bg-white border border-[#CBD5E1] rounded-xs p-3.5">
        <div className="flex items-center justify-between gap-2 text-xs font-black text-[#0F172A] mb-2">
          <span className="uppercase">FIRESTORE ফ্রি স্টোরেজ ব্যবহার (মোট 1 GB)</span>
          <span className="tabular-nums text-[#005C4D]">{usedPct.toFixed(3)}% ব্যবহৃত</span>
        </div>
        <div className="w-full h-3 bg-[#E2E8F0] rounded-xs overflow-hidden border border-[#CBD5E1]">
          <div
            className={`h-full transition-all duration-300 ${barColor}`}
            style={{ width: `${Math.max(usedBytes > 0 ? 1 : 0, usedPct)}%` }}
          />
        </div>
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] font-bold text-[#64748B] normal-case">
          <span>
            সর্বোচ্চ ফ্রি ডেইলি ক্যাপ প্রতিদিন রিসেট হয় (50k read · 40k write · 50k real-time update)।
          </span>
          <a
            href={firebaseConsoleUsageUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="text-[#007562] hover:underline font-extrabold inline-flex items-center gap-1"
          >
            <span>লাইভ Usage গ্রাফ দেখুন</span>
            <ExternalLink className="w-3 h-3" />
          </a>
        </div>
      </div>

      {/* Per-Collection Live Table */}
      <div className="bg-white border border-[#CBD5E1] rounded-xs overflow-hidden">
        <div className="px-3.5 py-2.5 bg-[#0F172A] text-white flex items-center justify-between gap-2">
          <span className="text-xs font-black uppercase tracking-wide">
            Firebase কালেকশন বিস্তারিত (সব PC ও মোবাইলে লাইভ)
          </span>
          <span className="text-[10.5px] font-bold text-white/80 tabular-nums">
            {rows.length} Collections · {totalDocs} Docs
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-[#F1F5F9] border-b border-[#CBD5E1] text-[10.5px] font-black text-[#334155] uppercase">
                <th className="py-2 px-3">কালেকশন</th>
                <th className="py-2 px-3">নাম (Firestore)</th>
                <th className="py-2 px-3 text-right">ডকুমেন্ট সংখ্যা</th>
                <th className="py-2 px-3 text-right">ডেটা সাইজ</th>
                <th className="py-2 px-3 text-center">নিরাপত্তা</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr
                  key={row.id}
                  className="border-b border-[#E2E8F0] hover:bg-[#F8FAFC] font-bold text-[#0F172A]"
                >
                  <td className="py-2 px-3 normal-case">{row.label}</td>
                  <td className="py-2 px-3 font-mono text-[11px] text-[#475569] normal-case">
                    /{row.id}
                  </td>
                  <td className="py-2 px-3 text-right tabular-nums">{row.count}</td>
                  <td className="py-2 px-3 text-right tabular-nums text-[#005C4D]">
                    {formatBytes(row.sizeBytes)}
                  </td>
                  <td className="py-2 px-3 text-center">
                    {row.adminOnly ? (
                      <span className="inline-block px-1.5 py-0.5 text-[10px] font-black bg-[#FEF3C7] border border-[#F59E0B] text-[#92400E] rounded-xs">
                        ADMIN ONLY
                      </span>
                    ) : (
                      <span className="inline-block px-1.5 py-0.5 text-[10px] font-black bg-[#E8FAF0] border border-[#007562] text-[#005C4D] rounded-xs">
                        LIVE SYNC
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* GitHub & Offline Safe Backup Box */}
      <div className="bg-white border border-[#CBD5E1] rounded-xs p-3.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-xs font-black text-[#0F172A] uppercase">
            GitHub ও অফলাইন ব্যাকআপ (লিমিটের ঝামেলা এড়াতে)
          </h3>
          <p className="text-[11px] font-semibold text-[#475569] mt-0.5 normal-case leading-relaxed">
            ওয়েবসাইটের ডিফল্ট ডিজাইন ও ছবি আগে থেকেই GitHub-এ (<span className="font-mono text-[#0F172A]">src/defaults</span> ও <span className="font-mono text-[#0F172A]">public/</span>) রাখা আছে। নিচের বাটনে ক্লিক করে যেকোনো সময় আপনার প্রোডাক্ট/ক্যাটাগরি/ল্যান্ডিং পেজের নিরাপদ ক্যাটালগ ব্যাকআপ ডাউনলোড করে GitHub-এ রাখতে পারেন <span className="text-[#005C4D] font-bold">(কাস্টমারের অর্ডার ও ফোন নম্বর বাদ দেওয়া থাকে)</span>।
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap shrink-0">
          <button
            type="button"
            onClick={handleExportCatalogForGithub}
            className="inline-flex items-center gap-1.5 h-8 px-3 bg-[#007562] hover:bg-[#005C4D] text-white text-[11px] font-black rounded-xs cursor-pointer transition-colors"
          >
            <Download className="w-3.5 h-3.5" />
            <span>CATALOG JSON (GITHUB)</span>
          </button>
          <button
            type="button"
            onClick={handleExportPrivateFullBackup}
            className="inline-flex items-center gap-1.5 h-8 px-3 border border-[#0F172A] bg-white hover:bg-[#F1F5F9] text-[#0F172A] text-[11px] font-black rounded-xs cursor-pointer transition-colors"
          >
            <Download className="w-3.5 h-3.5" />
            <span>FULL BACKUP (PC)</span>
          </button>
        </div>
      </div>
    </div>
  );
}
