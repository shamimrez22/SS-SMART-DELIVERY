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
    setFirebaseAdminSession(false);
    setAdminUsername('');
    setUsernameInput('');
    setPasswordInput('');
    setErrorMsg('');
    if (token) {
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
          : 'Google দিয়ে সাইন ইন করা যায়নি। পপআপ ব্লক বন্ধ করে আবার চেষ্টা করুন।'
      );
    } finally {
      setGoogleSubmitting(false);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg('');

    if (!usernameInput.trim() || !passwordInput.trim()) {
      setErrorMsg('Please enter both username and password.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch('/api/admin/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: usernameInput.trim(),
          password: passwordInput.trim(),
        }),
      });
      const parsed = await readJsonSafe<{ token?: string; username?: string; error?: string }>(res);
      if (isBackendUnavailable(parsed)) {
        throw new Error(
          'লাইভ সার্ভারে ইউজারনেম/পাসওয়ার্ড API চালু নেই। নিচের "Sign In with Google (Admin)" বাটন দিয়ে সাথে সাথে অ্যাডমিন প্যানেলে প্রবেশ করুন।'
        );
      }
      if (!parsed.ok || !parsed.data?.token) {
        throw new Error(parsed.error || parsed.data?.error || 'Invalid username or password.');
      }
      setAuthToken(parsed.data.token);
      setAdminUsername(parsed.data.username || usernameInput.trim());
      setUsernameInput('');
      setPasswordInput('');
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'সার্ভারের সাথে সংযোগ হয়নি। নিচের "Sign In with Google (Admin)" ব্যবহার করুন।'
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
            Google Admin অ্যাকাউন্ট অথবা আপনার ইউজারনেম ও পাসওয়ার্ড দিয়ে অ্যাডমিন প্যানেলে প্রবেশ করুন।
          </p>
        </div>

        {errorMsg && (
          <div className="mb-4 bg-red-50 border border-red-200 rounded-xs p-3 text-xs font-semibold text-red-700 normal-case">
            {errorMsg}
          </div>
        )}

        <button
          type="button"
          onClick={handleGoogleAdminLogin}
          disabled={googleSubmitting}
          className="w-full h-10 mb-4 bg-[#0B1E40] hover:bg-[#F26522] text-white rounded-xs font-bold text-xs inline-flex items-center justify-center gap-2 cursor-pointer transition-colors disabled:opacity-60"
        >
          <Cloud className="w-4 h-4" />
          <span>
            {googleSubmitting ? 'Google যাচাই হচ্ছে...' : 'Sign In with Google (Admin)'}
          </span>
        </button>

        <div className="relative flex items-center gap-2 my-3">
          <div className="flex-1 h-px bg-gray-200" />
          <span className="text-[10.5px] font-bold text-gray-400">অথবা ইউজারনেম ও পাসওয়ার্ড</span>
          <div className="flex-1 h-px bg-gray-200" />
        </div>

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
      </div>
    </div>
  );
}
