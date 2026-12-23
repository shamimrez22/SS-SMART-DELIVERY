import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Check, Cloud, Copy, Lock, ShieldCheck, User, X } from 'lucide-react';
import type {
  Category,
  CouponDefinition,
  LandingPageConfig,
  Order,
  Product,
  SiteSettings,
  SpecialOfferSettings,
} from '../../types';
import {
  ADMIN_FIREBASE_EMAIL,
  isVerifiedFirebaseAdmin,
  signInAdminWithGoogle,
  signOutAdminFromFirebase,
} from '../../utils/firebase';
import { isBackendUnavailable, readJsonSafe } from '../../utils/http';
import {
  hasLocalAdminAccount,
  LOCAL_ADMIN_TOKEN,
  syncLocalAdminFromServerLogin,
  verifyLocalAdminAccount,
} from '../../utils/localAuth';
import { VendorDashboardModal } from './VendorDashboardModal';

interface VendorHubProps {
  open: boolean;
  orders: Order[];
  products: Product[];
  categories: Category[];
  coupons: CouponDefinition[];
  landingPages: LandingPageConfig[];
  settings: SiteSettings;
  offers: SpecialOfferSettings;
  onClose: () => void;
  onOpenInvoice: (order: Order) => void;
  onPreviewLandingPage: (pageId: string) => void;
}

export function VendorHub({
  open,
  orders,
  products,
  categories,
  coupons,
  landingPages,
  settings,
  offers,
  onClose,
  onOpenInvoice,
  onPreviewLandingPage,
}: VendorHubProps) {
  const [authToken, setAuthToken] = useState<string | null>(null);
  const [localAdminSession, setLocalAdminSession] = useState(false);
  const [firebaseAdminSession, setFirebaseAdminSession] = useState(false);
  const [adminUsername, setAdminUsername] = useState('');
  const [usernameInput, setUsernameInput] = useState('');
  const [passwordInput, setPasswordInput] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [unauthorizedHost, setUnauthorizedHost] = useState<string | null>(null);
  const [copiedHost, setCopiedHost] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [googleSubmitting, setGoogleSubmitting] = useState(false);
  const [serverReachable, setServerReachable] = useState<boolean | null>(null);
  const tokenRef = useRef<string | null>(null);
  tokenRef.current = authToken;

  const clearAndRevokeSession = () => {
    const token = tokenRef.current;
    tokenRef.current = null;
    setAuthToken(null);
    setLocalAdminSession(false);
    setFirebaseAdminSession(false);
    setAdminUsername('');
    setUsernameInput('');
    setPasswordInput('');
    setErrorMsg('');
    setUnauthorizedHost(null);
    setCopiedHost(false);
    if (token && token !== LOCAL_ADMIN_TOKEN) {
      fetch('/api/admin/logout', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      }).catch(() => {});
    }
  };

  // Every time the Admin Panel opens or closes, force a fresh login and detect live backend availability
  useEffect(() => {
    clearAndRevokeSession();
    if (!open) {
      setServerReachable(null);
      return;
    }
    let cancelled = false;
    fetch('/api/health', { cache: 'no-store' })
      .then((res) => readJsonSafe<{ ok?: boolean }>(res))
      .then((parsed) => {
        if (!cancelled) {
          setServerReachable(Boolean(parsed.ok && parsed.data?.ok));
        }
      })
      .catch(() => {
        if (!cancelled) setServerReachable(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open]);

  if (!open) return null;

  const handleLogout = () => {
    clearAndRevokeSession();
  };

  const handleClose = () => {
    clearAndRevokeSession();
    onClose();
  };

  const handleCopyHost = async () => {
    if (!unauthorizedHost) return;
    try {
      await navigator.clipboard.writeText(unauthorizedHost);
      setCopiedHost(true);
      setTimeout(() => setCopiedHost(false), 1800);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = unauthorizedHost;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      try {
        document.execCommand('copy');
        setCopiedHost(true);
        setTimeout(() => setCopiedHost(false), 1800);
      } catch {
        // Ignore clipboard failure
      }
      document.body.removeChild(ta);
    }
  };

  const handleGoogleAdminLogin = async () => {
    setErrorMsg('');
    setUnauthorizedHost(null);
    setGoogleSubmitting(true);
    try {
      const user = await signInAdminWithGoogle();
      if (!isVerifiedFirebaseAdmin(user)) {
        await signOutAdminFromFirebase().catch(() => {});
        setErrorMsg(
          `অ্যাক্সেস অনুমোদিত নয়। শুধুমাত্র নির্ধারিত অ্যাডমিন (${ADMIN_FIREBASE_EMAIL}) প্রবেশ করতে পারবেন।`
        );
        return;
      }
      setFirebaseAdminSession(true);
      setAdminUsername(user.displayName || user.email || 'ADMIN');
      setUsernameInput('');
      setPasswordInput('');
    } catch (err) {
      const code =
        err && typeof err === 'object' && 'code' in err
          ? String((err as { code?: unknown }).code || '')
          : '';
      const rawMsg = err instanceof Error ? err.message : '';
      if (code === 'auth/unauthorized-domain' || rawMsg.includes('auth/unauthorized-domain')) {
        const host = typeof window !== 'undefined' ? window.location.hostname : '';
        setUnauthorizedHost(host || null);
        setErrorMsg(
          'এই ডোমেইনটি Firebase Authentication-এ Authorized Domains তালিকায় যোগ করা নেই। Firebase Console → Authentication → Settings → Authorized domains-এ নিচের ডোমেইনটি যোগ করুন।'
        );
      } else if (code === 'auth/popup-closed-by-user' || rawMsg.includes('popup-closed-by-user')) {
        setErrorMsg('সাইন-ইন উইন্ডো বন্ধ করা হয়েছে। আবার চেষ্টা করুন।');
      } else if (code === 'auth/popup-blocked' || rawMsg.includes('popup-blocked')) {
        setErrorMsg('ব্রাউজার পপ-আপ ব্লক করেছে। পপ-আপ অনুমোদন করে আবার চেষ্টা করুন।');
      } else {
        setErrorMsg(rawMsg || 'সাইন ইন করা যায়নি। আবার চেষ্টা করুন।');
      }
    } finally {
      setGoogleSubmitting(false);
    }
  };

  const handleVerifiedLocalFallback = async (username: string, password: string) => {
    setServerReachable(false);
    // Strictly deny access if no verified admin credential exists on this browser.
    // On static hosting without the Express backend, never hardcode passwords in client JS.
    const exists = await hasLocalAdminAccount();
    if (!exists) {
      setErrorMsg(
        'এই লিংকে ব্যাকএন্ড সার্ভার চালু নেই, তাই এখান থেকে সরাসরি ইউজারনেম ও পাসওয়ার্ড যাচাই করা সম্ভব নয়। শুধু ইউজারনেম-পাসওয়ার্ড দিয়ে যেকোনো ডিভাইস থেকে ঢুকতে ফুল-স্ট্যাক (সার্ভারসহ) লাইভ লিংকটি ব্যবহার করুন।'
      );
      return;
    }
    const result = await verifyLocalAdminAccount(username, password);
    if (!result.ok) {
      setErrorMsg(result.error || 'ইউজারনেম অথবা পাসওয়ার্ড সঠিক নয়।');
      return;
    }
    setLocalAdminSession(true);
    setAdminUsername(result.username || username);
    setUsernameInput('');
    setPasswordInput('');
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setUnauthorizedHost(null);

    const username = usernameInput.trim();
    const password = passwordInput.trim();
    if (!username || !password) {
      setErrorMsg('অনুগ্রহ করে ইউজারনেম এবং পাসওয়ার্ড দিন।');
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch('/api/admin/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password }),
      });
      const parsed = await readJsonSafe<{ token?: string; username?: string; error?: string }>(res);
      if (isBackendUnavailable(parsed)) {
        await handleVerifiedLocalFallback(username, password);
        return;
      }
      if (!parsed.ok || !parsed.data?.token) {
        throw new Error(parsed.error || parsed.data?.error || 'ইউজারনেম অথবা পাসওয়ার্ড সঠিক নয়।');
      }
      void syncLocalAdminFromServerLogin(parsed.data.username || username, password);
      setAuthToken(parsed.data.token);
      setAdminUsername(parsed.data.username || username);
      setUsernameInput('');
      setPasswordInput('');
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (!msg || err instanceof TypeError) {
        await handleVerifiedLocalFallback(username, password);
      } else {
        setErrorMsg(msg);
      }
    } finally {
      setSubmitting(false);
    }
  };

  if (authToken || localAdminSession || firebaseAdminSession) {
    return (
      <VendorDashboardModal
        authToken={authToken || (localAdminSession ? LOCAL_ADMIN_TOKEN : '')}
        adminUsername={adminUsername}
        onAdminUsernameChange={setAdminUsername}
        orders={orders}
        products={products}
        categories={categories}
        coupons={coupons}
        landingPages={landingPages}
        settings={settings}
        offers={offers}
        onClose={handleClose}
        onLogout={handleLogout}
        onOpenInvoice={onOpenInvoice}
        onPreviewLandingPage={onPreviewLandingPage}
      />
    );
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/55 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label="Admin Login"
      onClick={handleClose}
    >
      <div
        className="w-full max-w-md bg-white border border-gray-200 rounded-md shadow-2xl p-6 sm:p-8 relative"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={handleClose}
          aria-label="Close"
          className="absolute top-4 right-4 w-8 h-8 rounded-xs border border-gray-200 hover:bg-gray-100 flex items-center justify-center cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>

        <div className="mb-5 space-y-2">
          <div className="w-11 h-11 rounded-md bg-[#007562] text-white flex items-center justify-center">
            <Lock className="w-5 h-5" />
          </div>
          <h2 className="text-2xl font-extrabold text-[#0F172A] pt-1">
            Admin Panel Sign In
          </h2>
          <p className="text-sm font-medium text-[#475569] leading-relaxed">
            শুধুমাত্র অনুমোদিত অ্যাডমিন ইউজারনেম ও পাসওয়ার্ড দিয়ে প্রবেশ করতে পারবেন।
          </p>
        </div>

        {errorMsg && (
          <div className="mb-4 bg-red-50 border border-red-200 rounded-xs p-3 text-xs font-semibold text-red-700 normal-case leading-relaxed space-y-2">
            <div>{errorMsg}</div>
            {unauthorizedHost && (
              <div className="flex items-center justify-between gap-2 bg-white border border-red-200 rounded-xs px-2.5 py-1.5 text-[11px] font-mono text-[#0F172A]">
                <span className="truncate">{unauthorizedHost}</span>
                <button
                  type="button"
                  onClick={() => void handleCopyHost()}
                  className="shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-xs bg-red-600 hover:bg-red-700 text-white font-sans font-bold cursor-pointer"
                >
                  {copiedHost ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                  <span>{copiedHost ? 'Copied' : 'Copy'}</span>
                </button>
              </div>
            )}
          </div>
        )}

        <form onSubmit={handleSubmit} autoComplete="off" className="space-y-4">
          <div>
            <label className="block text-xs font-bold text-gray-700 mb-1">
              Username
            </label>
            <div className="relative">
              <User className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                name="admin-login-user"
                required
                autoFocus
                autoComplete="off"
                value={usernameInput}
                onChange={(e) => setUsernameInput(e.target.value)}
                placeholder="Enter username"
                className="normal-case w-full h-10 pl-9 pr-3 border border-gray-300 rounded-xs text-sm font-semibold focus:border-[#007562] focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-gray-700 mb-1">
              Password
            </label>
            <div className="relative">
              <Lock className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="password"
                name="admin-login-pass"
                required
                autoComplete="new-password"
                value={passwordInput}
                onChange={(e) => setPasswordInput(e.target.value)}
                placeholder="Enter password"
                className="normal-case w-full h-10 pl-9 pr-3 border border-gray-300 rounded-xs text-sm font-semibold focus:border-[#007562] focus:outline-none"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="w-full h-10 bg-[#007562] hover:bg-[#005C4D] text-white rounded-xs font-bold text-sm disabled:opacity-60 inline-flex items-center justify-center gap-2 cursor-pointer transition-colors"
          >
            <ShieldCheck className="w-4 h-4" />
            <span>{submitting ? 'Signing in...' : 'Sign In to Dashboard'}</span>
          </button>
        </form>

        <div className="mt-4 pt-3 border-t border-gray-100 text-center space-y-1.5">
          <button
            type="button"
            onClick={handleGoogleAdminLogin}
            disabled={googleSubmitting}
            className={`inline-flex items-center justify-center gap-1.5 text-[11px] font-bold cursor-pointer transition-colors disabled:opacity-60 ${
              serverReachable === false
                ? 'w-full h-9 rounded-xs border border-[#007562]/40 text-[#007562] hover:bg-[#ECFDF5]'
                : 'text-gray-500 hover:text-[#0B1E40]'
            }`}
          >
            <Cloud className="w-3.5 h-3.5" />
            <span>
              {googleSubmitting ? 'Verifying...' : 'Verified Owner Sign In (Google)'}
            </span>
          </button>
          {serverReachable === false && (
            <p className="text-[10px] font-medium text-gray-500 normal-case">
              এই স্ট্যাটিক লিংকে Google ব্যবহার করতে হলে ডোমেইনটি Firebase Authorized Domains-এ যোগ থাকতে হবে।
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
