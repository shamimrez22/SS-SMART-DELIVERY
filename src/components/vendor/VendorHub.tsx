import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Lock, ShieldCheck, User, X } from 'lucide-react';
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
  sendAdminPasswordReset,
  signInAdminWithEmailPassword,
  signOutAdminFromFirebase,
} from '../../utils/firebase';
import { isBackendUnavailable, readJsonSafe } from '../../utils/http';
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
  const [firebaseAdminSession, setFirebaseAdminSession] = useState(false);
  const [adminUsername, setAdminUsername] = useState('');
  const [emailInput, setEmailInput] = useState('');
  const [passwordInput, setPasswordInput] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [infoMsg, setInfoMsg] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [resetting, setResetting] = useState(false);
  const tokenRef = useRef<string | null>(null);
  const pendingSignOutRef = useRef<Promise<void> | null>(null);
  const hasOpenedRef = useRef(false);
  tokenRef.current = authToken;

  const clearAndRevokeSession = () => {
    const token = tokenRef.current;
    tokenRef.current = null;
    setAuthToken(null);
    setFirebaseAdminSession(false);
    setAdminUsername('');
    setEmailInput('');
    setPasswordInput('');
    setErrorMsg('');
    setInfoMsg('');
    if (token) {
      fetch('/api/admin/logout', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      }).catch(() => {});
    }
    const p = signOutAdminFromFirebase()
      .catch(() => {})
      .finally(() => {
        if (pendingSignOutRef.current === p) pendingSignOutRef.current = null;
      });
    pendingSignOutRef.current = p;
  };

  // Every time the Admin Panel opens or closes (not on initial storefront boot), force a fresh login
  useEffect(() => {
    if (open) {
      hasOpenedRef.current = true;
      clearAndRevokeSession();
    } else if (hasOpenedRef.current) {
      clearAndRevokeSession();
    }
  }, [open]);

  if (!open) return null;

  const handleLogout = () => {
    clearAndRevokeSession();
  };

  const handleClose = () => {
    clearAndRevokeSession();
    onClose();
  };

  const handlePasswordReset = async () => {
    setErrorMsg('');
    setInfoMsg('');
    const target = emailInput.trim() || ADMIN_FIREBASE_EMAIL;
    setResetting(true);
    try {
      await sendAdminPasswordReset(target);
      setInfoMsg(
        `পাসওয়ার্ড সেট/রিসেট করার লিংক আপনার অ্যাডমিন Gmail (${ADMIN_FIREBASE_EMAIL})-এ পাঠানো হয়েছে। ইনবক্স বা স্প্যাম ফোল্ডার চেক করুন।`
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'রিসেট লিংক পাঠানো যায়নি। আবার চেষ্টা করুন।'
      );
    } finally {
      setResetting(false);
    }
  };

  const signInViaFirebaseFallback = async (identifier: string, password: string) => {
    if (pendingSignOutRef.current) {
      await pendingSignOutRef.current;
    }
    const user = await signInAdminWithEmailPassword(identifier, password);
    setFirebaseAdminSession(true);
    setAdminUsername(user.email || ADMIN_FIREBASE_EMAIL);
    setEmailInput('');
    setPasswordInput('');
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setInfoMsg('');

    const identifier = emailInput.trim();
    const password = passwordInput;
    if (!identifier || !password) {
      setErrorMsg('অনুগ্রহ করে Username এবং পাসওয়ার্ড দিন।');
      return;
    }

    setSubmitting(true);
    try {
      // 1. Server-backed login (SHAMIM / 321 — works from any device with zero Gmail needed)
      const res = await fetch('/api/admin/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: identifier, password }),
      });
      const parsed = await readJsonSafe<{ token?: string; username?: string; error?: string }>(res);
      if (isBackendUnavailable(parsed)) {
        // 2. Static hosting (e.g. workers.dev): verify securely via Firebase Auth
        await signInViaFirebaseFallback(identifier, password);
        return;
      }
      if (!parsed.ok || !parsed.data?.token) {
        // If user entered their Firebase Gmail/password on a server-backed link, try Firebase too
        if (identifier.includes('@')) {
          await signInViaFirebaseFallback(identifier, password);
          return;
        }
        throw new Error('Username অথবা পাসওয়ার্ড সঠিক নয়।');
      }
      setAuthToken(parsed.data.token);
      setAdminUsername(parsed.data.username || identifier);
      setEmailInput('');
      setPasswordInput('');
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Username অথবা পাসওয়ার্ড সঠিক নয়।'
      );
    } finally {
      setSubmitting(false);
    }
  };

  if (authToken || firebaseAdminSession) {
    return (
      <VendorDashboardModal
        authToken={authToken || ''}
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
            শুধুমাত্র অনুমোদিত অ্যাডমিন Username ও পাসওয়ার্ড দিয়ে প্রবেশ করতে পারবেন।
          </p>
        </div>

        {errorMsg && (
          <div className="mb-4 bg-red-50 border border-red-200 rounded-xs p-3 text-xs font-semibold text-red-700 normal-case leading-relaxed">
            {errorMsg}
          </div>
        )}

        {infoMsg && (
          <div className="mb-4 bg-[#ECFDF5] border border-[#A7F3D0] rounded-xs p-3 text-xs font-semibold text-[#065F46] normal-case leading-relaxed">
            {infoMsg}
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
                autoComplete="username"
                value={emailInput}
                onChange={(e) => setEmailInput(e.target.value)}
                placeholder="SHAMIM"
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
                autoComplete="current-password"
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

        <div className="mt-4 text-center">
          <button
            type="button"
            onClick={() => void handlePasswordReset()}
            disabled={resetting}
            className="text-xs font-bold text-[#007562] hover:text-[#005C4D] disabled:opacity-60 cursor-pointer"
          >
            {resetting ? 'লিংক পাঠানো হচ্ছে...' : 'পাসওয়ার্ড ভুলে গেছেন / সেট করুন?'}
          </button>
        </div>
      </div>
    </div>
  );
}
