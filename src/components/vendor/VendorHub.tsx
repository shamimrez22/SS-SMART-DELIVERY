import { Suspense, lazy, useEffect, useRef, useState, type FormEvent } from 'react';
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
  fetchAdminOrdersFromFirestore,
  fetchPaymentMessagesFromFirestore,
  isVerifiedFirebaseAdmin,
  loadProductsFromFirestore,
  sendAdminPasswordReset,
  signInAdminWithEmailPassword,
  signInAdminWithGoogle,
  signOutAdminFromFirebase,
} from '../../utils/firebase';
import { isBackendUnavailable, readJsonSafe } from '../../utils/http';
import {
  applyAuthoritativeOrders,
  setOrdersCloudAuthoritative,
  syncAdminOrdersFromServer,
} from '../../utils/ordersManager';
import { applyAuthoritativePaymentMessages } from '../../utils/paymentMessagesManager';
import { applyAuthoritativeProducts } from '../../utils/productsManager';

// Separate the heavy Dashboard bundle so clicking the Logo opens the Login Popup in 0ms
const loadVendorDashboardModal = () =>
  import('./VendorDashboardModal').then((m) => ({ default: m.VendorDashboardModal }));
const VendorDashboardModal = lazy(loadVendorDashboardModal);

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
  registerBackHandler?: (handler: (() => boolean) | null) => void;
}

const ADMIN_SESSION_KEYS = [
  'ss-admin-session-token-v1',
  'ss-admin-session-name-v1',
  'ss-admin-firebase-active-v1',
  'ss-admin-active-section-v1',
  'ss-admin-panel-open-v1',
];

function clearAllAdminStorage(): void {
  try {
    for (const key of ADMIN_SESSION_KEYS) {
      sessionStorage.removeItem(key);
    }
  } catch {
    // Ignore storage errors
  }
}

// Non-blocking background hydration so the Admin Dashboard renders IMMEDIATELY upon sign-in
function hydrateCloudDataInBackground(): void {
  setOrdersCloudAuthoritative(true);
  void fetchAdminOrdersFromFirestore()
    .then((latestOrders) => {
      applyAuthoritativeOrders(latestOrders);
    })
    .catch(() => {
      // Live listener retries if transiently offline
    });
  void loadProductsFromFirestore()
    .then((latestProducts) => {
      applyAuthoritativeProducts(latestProducts);
    })
    .catch(() => {
      // Live listener retries if transiently offline
    });
  void fetchPaymentMessagesFromFirestore()
    .then((latestMessages) => {
      applyAuthoritativePaymentMessages(latestMessages);
    })
    .catch(() => {
      // Live listener retries if transiently offline
    });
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
  registerBackHandler,
}: VendorHubProps) {
  const [authToken, setAuthToken] = useState<string | null>(null);
  const [firebaseAdminSession, setFirebaseAdminSession] = useState(false);
  const [adminUsername, setAdminUsername] = useState('');
  const [emailInput, setEmailInput] = useState('');
  const [passwordInput, setPasswordInput] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [infoMsg, setInfoMsg] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [googleSubmitting, setGoogleSubmitting] = useState(false);
  const [resetting, setResetting] = useState(false);
  const tokenRef = useRef<string | null>(null);
  const pendingSignOutRef = useRef<Promise<void> | null>(null);
  const prevOpenRef = useRef<boolean>(false);
  tokenRef.current = authToken;

  const clearAndRevokeSession = () => {
    const token = tokenRef.current;
    tokenRef.current = null;
    clearAllAdminStorage();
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
    setOrdersCloudAuthoritative(false);
  };

  // Every single time the Admin Panel opens (mobile or PC), require fresh Gmail + Password login
  // AND preload the Dashboard chunk silently in the background so entering is instantaneous!
  useEffect(() => {
    if (open && !prevOpenRef.current) {
      clearAllAdminStorage();
      setAuthToken(null);
      setFirebaseAdminSession(false);
      setAdminUsername('');
      setEmailInput('');
      setPasswordInput('');
      setErrorMsg('');
      setInfoMsg('');
      void loadVendorDashboardModal();
      const p = signOutAdminFromFirebase()
        .catch(() => {})
        .finally(() => {
          if (pendingSignOutRef.current === p) pendingSignOutRef.current = null;
        });
      pendingSignOutRef.current = p;
      setOrdersCloudAuthoritative(false);
    }
    if (!open && prevOpenRef.current) {
      clearAndRevokeSession();
    }
    prevOpenRef.current = open;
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
        'পাসওয়ার্ড সেট/রিসেট করার লিংক আপনার অ্যাডমিন Gmail-এ পাঠানো হয়েছে। ইনবক্স বা স্প্যাম ফোল্ডার চেক করুন।'
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'রিসেট লিংক পাঠানো যায়নি। আবার চেষ্টা করুন।'
      );
    } finally {
      setResetting(false);
    }
  };

  const offerDevicePasswordSave = (identifier: string, password: string) => {
    try {
      const CredentialCtor = (
        window as unknown as {
          PasswordCredential?: new (data: { id: string; password: string; name?: string }) => Credential;
        }
      ).PasswordCredential;
      if (CredentialCtor && navigator.credentials?.store && identifier && password) {
        const cred = new CredentialCtor({
          id: identifier,
          password,
          name: identifier,
        });
        void navigator.credentials.store(cred).catch(() => {});
      }
    } catch {
      // Ignore unsupported browsers/iframes gracefully
    }
  };

  const signInViaFirebaseFallback = async (identifier: string, password: string) => {
    if (pendingSignOutRef.current) {
      await pendingSignOutRef.current;
    }
    const user = await signInAdminWithEmailPassword(identifier, password);
    const resolvedName = user.email || ADMIN_FIREBASE_EMAIL;
    offerDevicePasswordSave(identifier, password);
    // Open Dashboard IMMEDIATELY, sync live cloud records in background
    setFirebaseAdminSession(true);
    setAdminUsername(resolvedName);
    setEmailInput('');
    setPasswordInput('');
    hydrateCloudDataInBackground();
  };

  const handleGoogleAdminSignIn = async () => {
    setErrorMsg('');
    setInfoMsg('');
    setGoogleSubmitting(true);
    try {
      // Call signInAdminWithGoogle directly inside the user click gesture so
      // mobile/Safari/Chrome popup blockers don't dismiss or block the window.
      // Firebase automatically replaces the active session on successful sign-in.
      const user = await signInAdminWithGoogle();
      if (!isVerifiedFirebaseAdmin(user)) {
        await signOutAdminFromFirebase().catch(() => {});
        throw new Error(
          'শুধুমাত্র অনুমোদিত অ্যাডমিন Gmail দিয়ে প্রবেশ করা যাবে।'
        );
      }
      const resolvedName = user.email || ADMIN_FIREBASE_EMAIL;
      setFirebaseAdminSession(true);
      setAdminUsername(resolvedName);
      setEmailInput('');
      setPasswordInput('');
      hydrateCloudDataInBackground();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Google দিয়ে লগইন সম্পন্ন হয়নি। আবার চেষ্টা করুন।'
      );
    } finally {
      setGoogleSubmitting(false);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setInfoMsg('');

    const identifier = emailInput.trim();
    const password = passwordInput;
    if (!identifier || !password) {
      setErrorMsg('অনুগ্রহ করে Gmail / Username এবং পাসওয়ার্ড দিন।');
      return;
    }

    setSubmitting(true);
    try {
      // 1. Fast path: if user entered an email address, verify directly via Firebase Auth
      if (identifier.includes('@')) {
        await signInViaFirebaseFallback(identifier, password);
        return;
      }
      // 2. Server-backed username login
      const res = await fetch('/api/admin/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: identifier, password }),
      });
      const parsed = await readJsonSafe<{ token?: string; username?: string; error?: string }>(res);
      if (isBackendUnavailable(parsed)) {
        await signInViaFirebaseFallback(identifier, password);
        return;
      }
      if (!parsed.ok || !parsed.data?.token) {
        throw new Error('Gmail / Username অথবা পাসওয়ার্ড সঠিক নয়।');
      }
      const token = parsed.data.token;
      const resolvedName = parsed.data.username || identifier;
      offerDevicePasswordSave(identifier, password);
      // Open Dashboard IMMEDIATELY and refresh orders/products in the background
      setAuthToken(token);
      setAdminUsername(resolvedName);
      setEmailInput('');
      setPasswordInput('');
      void syncAdminOrdersFromServer(token, true).catch(() => {});
      void loadProductsFromFirestore()
        .then((latestProducts) => {
          applyAuthoritativeProducts(latestProducts);
        })
        .catch(() => {});
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Gmail / Username অথবা পাসওয়ার্ড সঠিক নয়।'
      );
    } finally {
      setSubmitting(false);
    }
  };

  if (authToken || firebaseAdminSession) {
    return (
      <Suspense fallback={null}>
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
          registerBackHandler={registerBackHandler}
        />
      </Suspense>
    );
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/55 sm:backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label="Admin Login"
      onClick={handleClose}
    >
      <div
        className="w-full max-w-md bg-white border border-gray-200 rounded-md shadow-2xl p-5 sm:p-8 relative"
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

        <div className="mb-4 space-y-1.5">
          <div className="w-10 h-10 rounded-md bg-[#007562] text-white flex items-center justify-center">
            <Lock className="w-5 h-5" />
          </div>
          <h2 className="text-xl sm:text-2xl font-extrabold text-[#0F172A] pt-1">
            Admin Panel Sign In
          </h2>
          <p className="text-xs sm:text-sm font-medium text-[#475569] leading-relaxed normal-case">
            প্রতিবার প্রবেশ করতে আপনার অনুমোদিত Gmail ও পাসওয়ার্ড দিন।
          </p>
        </div>

        {errorMsg && (
          <div className="mb-3.5 bg-red-50 border border-red-200 rounded-xs p-2.5 text-xs font-semibold text-red-700 normal-case leading-relaxed">
            {errorMsg}
          </div>
        )}

        {infoMsg && (
          <div className="mb-3.5 bg-[#ECFDF5] border border-[#A7F3D0] rounded-xs p-2.5 text-xs font-semibold text-[#065F46] normal-case leading-relaxed">
            {infoMsg}
          </div>
        )}

        <form onSubmit={handleSubmit} method="post" autoComplete="on" className="space-y-3.5">
          <div>
            <label
              htmlFor="admin-login-email"
              className="block text-xs font-bold text-gray-700 mb-1 normal-case"
            >
              Gmail / Username
            </label>
            <div className="relative">
              <User className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                id="admin-login-email"
                type="text"
                inputMode="email"
                name="username"
                required
                autoFocus
                autoComplete="username"
                autoCorrect="off"
                autoCapitalize="off"
                spellCheck={false}
                value={emailInput}
                onChange={(e) => setEmailInput(e.target.value)}
                placeholder="আপনার Gmail অথবা Username লিখুন"
                className="normal-case w-full h-10 pl-9 pr-3 border border-gray-300 rounded-xs text-sm font-semibold focus:border-[#007562] focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="admin-login-password"
              className="block text-xs font-bold text-gray-700 mb-1 normal-case"
            >
              Password
            </label>
            <div className="relative">
              <Lock className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                id="admin-login-password"
                type="password"
                name="password"
                required
                autoComplete="current-password"
                value={passwordInput}
                onChange={(e) => setPasswordInput(e.target.value)}
                placeholder="পাসওয়ার্ড লিখুন"
                className="normal-case w-full h-10 pl-9 pr-3 border border-gray-300 rounded-xs text-sm font-semibold focus:border-[#007562] focus:outline-none"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={submitting || googleSubmitting}
            className="w-full h-10 bg-[#007562] hover:bg-[#005C4D] text-white rounded-xs font-bold text-sm disabled:opacity-60 inline-flex items-center justify-center gap-2 cursor-pointer transition-colors"
          >
            <ShieldCheck className="w-4 h-4" />
            <span>{submitting ? 'ড্যাশবোর্ড ওপেন হচ্ছে...' : 'Sign In to Dashboard'}</span>
          </button>
        </form>

        <div className="relative my-3.5">
          <div className="absolute inset-0 flex items-center">
            <div className="w-full border-t border-gray-200" />
          </div>
          <div className="relative flex justify-center text-[11px] font-bold">
            <span className="bg-white px-2.5 text-gray-400 normal-case">অথবা</span>
          </div>
        </div>

        <button
          type="button"
          onClick={() => void handleGoogleAdminSignIn()}
          disabled={googleSubmitting || submitting}
          className="w-full h-10 bg-white hover:bg-[#F8FAFC] border border-[#007562] text-[#0F172A] rounded-xs font-extrabold text-xs sm:text-sm disabled:opacity-60 inline-flex items-center justify-center gap-2 cursor-pointer transition-colors normal-case"
        >
          <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
            <path
              fill="#4285F4"
              d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
            />
            <path
              fill="#34A853"
              d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
            />
            <path
              fill="#FBBC05"
              d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
            />
            <path
              fill="#EA4335"
              d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
            />
          </svg>
          <span>
            {googleSubmitting ? 'ড্যাশবোর্ড ওপেন হচ্ছে...' : 'Continue with Admin Gmail'}
          </span>
        </button>

        <div className="mt-3.5 text-center">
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
