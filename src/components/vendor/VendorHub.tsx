import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Cloud, Lock, ShieldCheck, User, X } from 'lucide-react';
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
} from '../../utils/firebase';
import { isBackendUnavailable, readJsonSafe } from '../../utils/http';
import {
  hasLocalAdminAccount,
  LOCAL_ADMIN_TOKEN,
  setupLocalAdminAccount,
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
  const [needsLocalSetup, setNeedsLocalSetup] = useState(false);
  const [adminUsername, setAdminUsername] = useState('');
  const [usernameInput, setUsernameInput] = useState('');
  const [passwordInput, setPasswordInput] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [googleSubmitting, setGoogleSubmitting] = useState(false);
  const tokenRef = useRef<string | null>(null);
  tokenRef.current = authToken;

  const clearAndRevokeSession = () => {
    const token = tokenRef.current;
    tokenRef.current = null;
    setAuthToken(null);
    setLocalAdminSession(false);
    setFirebaseAdminSession(false);
    setNeedsLocalSetup(false);
    setAdminUsername('');
    setUsernameInput('');
    setPasswordInput('');
    setErrorMsg('');
    if (token && token !== LOCAL_ADMIN_TOKEN) {
      fetch('/api/admin/logout', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      }).catch(() => {});
    }
  };

  // Every time the Admin Panel opens or closes, force a fresh login
  useEffect(() => {
    clearAndRevokeSession();
  }, [open]);

  if (!open) return null;

  const handleLogout = () => {
    clearAndRevokeSession();
  };

  const handleClose = () => {
    clearAndRevokeSession();
    onClose();
  };

  const handleGoogleAdminLogin = async () => {
    setErrorMsg('');
    setGoogleSubmitting(true);
    try {
      const user = await signInAdminWithGoogle();
      if (!isVerifiedFirebaseAdmin(user)) {
        setErrorMsg(
          `এই ইমেইল (${user.email || 'unknown'}) অ্যাডমিন হিসেবে অনুমোদিত নয়। অনুগ্রহ করে ${ADMIN_FIREBASE_EMAIL} দিয়ে সাইন ইন করুন।`
        );
        return;
      }
      setFirebaseAdminSession(true);
      setAdminUsername(user.displayName || user.email || 'ADMIN');
      setUsernameInput('');
      setPasswordInput('');
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Google দিয়ে সাইন ইন করা যায়নি। আবার চেষ্টা করুন।'
      );
    } finally {
      setGoogleSubmitting(false);
    }
  };

  const handleLocalFallback = async (username: string, password: string) => {
    const exists = await hasLocalAdminAccount();
    if (!exists) {
      setNeedsLocalSetup(true);
      setErrorMsg(
        'প্রথমবার এই ব্রাউজারে অ্যাডমিন প্রবেশের জন্য আপনার পছন্দের ইউজারনেম ও পাসওয়ার্ড সেট করুন — পরের বার থেকে এগুলো দিয়েই সরাসরি ঢুকতে পারবেন।'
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

    const username = usernameInput.trim();
    const password = passwordInput.trim();
    if (!username || !password) {
      setErrorMsg('অনুগ্রহ করে ইউজারনেম এবং পাসওয়ার্ড দিন।');
      return;
    }

    setSubmitting(true);
    try {
      if (needsLocalSetup) {
        const setupRes = await setupLocalAdminAccount(username, password);
        if (!setupRes.ok) {
          setErrorMsg(setupRes.error || 'সেটআপ করা যায়নি।');
          return;
        }
        setNeedsLocalSetup(false);
        setLocalAdminSession(true);
        setAdminUsername(setupRes.username || username);
        setUsernameInput('');
        setPasswordInput('');
        return;
      }

      const res = await fetch('/api/admin/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password }),
      });
      const parsed = await readJsonSafe<{ token?: string; username?: string; error?: string }>(res);
      if (isBackendUnavailable(parsed)) {
        await handleLocalFallback(username, password);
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
      // Network failure (offline / CORS / static host blocking POST) falls back cleanly to in-app PBKDF2 login
      if (!msg || err instanceof TypeError) {
        await handleLocalFallback(username, password);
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
            {needsLocalSetup ? 'Set Admin Login' : 'Admin Panel Sign In'}
          </h2>
          <p className="text-sm font-medium text-[#475569] leading-relaxed">
            {needsLocalSetup
              ? 'এই ব্রাউজারের জন্য আপনার অ্যাডমিন ইউজারনেম ও পাসওয়ার্ড সেট করুন।'
              : 'আপনার ইউজারনেম ও পাসওয়ার্ড দিয়ে অ্যাডমিন প্যানেলে প্রবেশ করুন।'}
          </p>
        </div>

        <form onSubmit={handleSubmit} autoComplete="off" className="space-y-4">
          {errorMsg && (
            <div
              className={`border rounded-xs p-3 text-xs font-semibold normal-case ${
                needsLocalSetup
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  : 'bg-red-50 border-red-200 text-red-700'
              }`}
            >
              {errorMsg}
            </div>
          )}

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
            <span>
              {submitting
                ? 'Signing in...'
                : needsLocalSetup
                  ? 'Save & Enter Dashboard'
                  : 'Sign In to Dashboard'}
            </span>
          </button>
        </form>

        <div className="mt-4 pt-3 border-t border-gray-100 text-center">
          <button
            type="button"
            onClick={handleGoogleAdminLogin}
            disabled={googleSubmitting}
            className="inline-flex items-center justify-center gap-1.5 text-[11px] font-bold text-gray-500 hover:text-[#0B1E40] cursor-pointer transition-colors disabled:opacity-60"
          >
            <Cloud className="w-3.5 h-3.5" />
            <span>
              {googleSubmitting ? 'Connecting...' : 'Optional: Sign In with Google (Cloud Sync)'}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
}
