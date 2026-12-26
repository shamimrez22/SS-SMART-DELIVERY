import { useEffect, useState, type FormEvent } from 'react';
import { Cloud, FileText, Lock, LogOut, ShieldCheck, User, UserPlus, X } from 'lucide-react';
import type { CustomerUser, Order } from '../../types';
import {
  saveCustomerProfileToFirestore,
  signInCustomerWithGoogle,
} from '../../utils/firebase';
import { formatBDT, formatDateBn } from '../../utils/formatters';
import { isBackendUnavailable, readJsonSafe } from '../../utils/http';
import {
  extractLocalCustomerUserId,
  isLocalCustomerToken,
  localCustomerLogin,
  localCustomerSignup,
  localCustomerUpdateProfile,
} from '../../utils/localAuth';

export const FIREBASE_CUSTOMER_TOKEN = '__firebase_customer__';

interface AccountModalProps {
  open: boolean;
  customerToken: string | null;
  customerUser: CustomerUser | null;
  customerOrders: Order[];
  onClose: () => void;
  onAuthenticated: (token: string, user: CustomerUser) => void;
  onProfileUpdated: (user: CustomerUser) => void;
  onLogout: () => void;
  onRefreshOrders: () => void;
  onOpenInvoice: (order: Order) => void;
}

type AuthTab = 'login' | 'signup';

export function AccountModal({
  open,
  customerToken,
  customerUser,
  customerOrders,
  onClose,
  onAuthenticated,
  onProfileUpdated,
  onLogout,
  onRefreshOrders,
  onOpenInvoice,
}: AccountModalProps) {
  const [tab, setTab] = useState<AuthTab>('login');
  const [authError, setAuthError] = useState('');
  const [authLoading, setAuthLoading] = useState(false);

  // Login form state
  const [loginIdentifier, setLoginIdentifier] = useState('');
  const [loginPassword, setLoginPassword] = useState('');

  // Sign up form state
  const [signupName, setSignupName] = useState('');
  const [signupPhone, setSignupPhone] = useState('');
  const [signupEmail, setSignupEmail] = useState('');
  const [signupPassword, setSignupPassword] = useState('');
  const [signupCity, setSignupCity] = useState('');
  const [signupAddress, setSignupAddress] = useState('');

  // Own profile editor state (only hydrated when logged in!)
  const [name, setName] = useState(customerUser?.name || '');
  const [phone, setPhone] = useState(customerUser?.phone || '');
  const [email, setEmail] = useState(customerUser?.email || '');
  const [city, setCity] = useState(customerUser?.city || '');
  const [address, setAddress] = useState(customerUser?.address || '');
  const [profileSaving, setProfileSaving] = useState(false);
  const [profileMsg, setProfileMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    if (customerUser) {
      setName(customerUser.name || '');
      setPhone(customerUser.phone || '');
      setEmail(customerUser.email || '');
      setCity(customerUser.city || '');
      setAddress(customerUser.address || '');
    } else {
      setName('');
      setPhone('');
      setEmail('');
      setCity('');
      setAddress('');
    }
  }, [customerUser]);

  useEffect(() => {
    if (open && customerToken) {
      onRefreshOrders();
    }
    if (!open) {
      setAuthError('');
      setProfileMsg(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, customerToken]);

  if (!open) return null;

  const handleGoogleCustomerAuth = async () => {
    setAuthError('');
    setAuthLoading(true);
    try {
      const { profile } = await signInCustomerWithGoogle();
      onAuthenticated(FIREBASE_CUSTOMER_TOKEN, profile);
    } catch (err) {
      setAuthError(
        err instanceof Error
          ? err.message
          : 'Google দিয়ে সাইন ইন করা যায়নি। পপআপ ব্লক বন্ধ করে আবার চেষ্টা করুন।'
      );
    } finally {
      setAuthLoading(false);
    }
  };

  const handleLogin = async (e: FormEvent) => {
    e.preventDefault();
    setAuthError('');
    setAuthLoading(true);
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          identifier: loginIdentifier.trim(),
          password: loginPassword,
        }),
      });
      const parsed = await readJsonSafe<{
        token?: string;
        user?: CustomerUser;
        error?: string;
      }>(res);
      if (isBackendUnavailable(parsed)) {
        const localRes = await localCustomerLogin(loginIdentifier.trim(), loginPassword);
        if (!localRes.ok || !localRes.token || !localRes.user) {
          throw new Error(localRes.error || 'লগইন করা যায়নি। আবার চেষ্টা করুন।');
        }
        setLoginPassword('');
        onAuthenticated(localRes.token, localRes.user);
        return;
      }
      if (!parsed.ok || !parsed.data?.token || !parsed.data?.user) {
        throw new Error(parsed.error || parsed.data?.error || 'লগইন করা যায়নি। আবার চেষ্টা করুন।');
      }
      setLoginPassword('');
      onAuthenticated(parsed.data.token, parsed.data.user);
    } catch (err) {
      if (err instanceof TypeError) {
        const localRes = await localCustomerLogin(loginIdentifier.trim(), loginPassword);
        if (localRes.ok && localRes.token && localRes.user) {
          setLoginPassword('');
          onAuthenticated(localRes.token, localRes.user);
          return;
        }
        setAuthError(localRes.error || 'লগইন করা যায়নি।');
      } else {
        setAuthError(err instanceof Error ? err.message : 'লগইন ব্যর্থ হয়েছে।');
      }
    } finally {
      setAuthLoading(false);
    }
  };

  const handleSignup = async (e: FormEvent) => {
    e.preventDefault();
    setAuthError('');
    setAuthLoading(true);
    const payload = {
      name: signupName.trim(),
      phone: signupPhone.trim(),
      email: signupEmail.trim(),
      city: signupCity.trim(),
      address: signupAddress.trim(),
      password: signupPassword,
    };
    try {
      const res = await fetch('/api/auth/signup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const parsed = await readJsonSafe<{
        token?: string;
        user?: CustomerUser;
        error?: string;
      }>(res);
      if (isBackendUnavailable(parsed)) {
        const localRes = await localCustomerSignup(payload);
        if (!localRes.ok || !localRes.token || !localRes.user) {
          throw new Error(localRes.error || 'অ্যাকাউন্ট খোলা যায়নি। আবার চেষ্টা করুন।');
        }
        setSignupPassword('');
        onAuthenticated(localRes.token, localRes.user);
        return;
      }
      if (!parsed.ok || !parsed.data?.token || !parsed.data?.user) {
        throw new Error(
          parsed.error || parsed.data?.error || 'অ্যাকাউন্ট খোলা যায়নি। আবার চেষ্টা করুন।'
        );
      }
      setSignupPassword('');
      onAuthenticated(parsed.data.token, parsed.data.user);
    } catch (err) {
      if (err instanceof TypeError) {
        const localRes = await localCustomerSignup(payload);
        if (localRes.ok && localRes.token && localRes.user) {
          setSignupPassword('');
          onAuthenticated(localRes.token, localRes.user);
          return;
        }
        setAuthError(localRes.error || 'অ্যাকাউন্ট খোলা যায়নি।');
      } else {
        setAuthError(err instanceof Error ? err.message : 'সাইন আপ ব্যর্থ হয়েছে।');
      }
    } finally {
      setAuthLoading(false);
    }
  };

  const handleSaveProfile = async (e: FormEvent) => {
    e.preventDefault();
    if (!customerToken || !customerUser) return;
    setProfileMsg(null);
    setProfileSaving(true);
    try {
      if (isLocalCustomerToken(customerToken)) {
        const uid = extractLocalCustomerUserId(customerToken);
        if (!uid) throw new Error('অ্যাকাউন্ট পাওয়া যায়নি। আবার লগইন করুন।');
        const localRes = await localCustomerUpdateProfile(uid, {
          name: name.trim(),
          phone: phone.trim(),
          email: email.trim(),
          city: city.trim(),
          address: address.trim(),
        });
        if (!localRes.ok || !localRes.user) {
          throw new Error(localRes.error || 'প্রোফাইল সেভ করা যায়নি।');
        }
        onProfileUpdated(localRes.user);
        setProfileMsg({ type: 'ok', text: 'আপনার তথ্য নিরাপদে সেভ হয়েছে!' });
        setTimeout(() => setProfileMsg(null), 2600);
        return;
      }

      if (customerToken === FIREBASE_CUSTOMER_TOKEN) {
        const updated = await saveCustomerProfileToFirestore({
          ...customerUser,
          name: name.trim(),
          phone: phone.trim(),
          email: email.trim(),
          city: city.trim(),
          address: address.trim(),
        });
        onProfileUpdated(updated);
        setProfileMsg({ type: 'ok', text: 'আপনার তথ্য ক্লাউডে নিরাপদে সেভ হয়েছে!' });
        setTimeout(() => setProfileMsg(null), 2600);
        return;
      }

      const res = await fetch('/api/auth/profile', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${customerToken}`,
        },
        body: JSON.stringify({
          name: name.trim(),
          phone: phone.trim(),
          email: email.trim(),
          city: city.trim(),
          address: address.trim(),
        }),
      });
      const parsed = await readJsonSafe<{ user?: CustomerUser; error?: string }>(res);
      if (!parsed.ok || !parsed.data?.user) {
        throw new Error(parsed.error || parsed.data?.error || 'প্রোফাইল সেভ করা যায়নি।');
      }
      onProfileUpdated(parsed.data.user);
      setProfileMsg({ type: 'ok', text: 'আপনার তথ্য নিরাপদে সেভ হয়েছে!' });
      setTimeout(() => setProfileMsg(null), 2600);
    } catch (err) {
      setProfileMsg({
        type: 'err',
        text: err instanceof Error ? err.message : 'আপডেট ব্যর্থ হয়েছে।',
      });
    } finally {
      setProfileSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-black/65 sm:backdrop-blur-xs overflow-y-auto overscroll-contain"
      role="dialog"
      aria-modal="true"
      aria-label="CUSTOMER ACCOUNT"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl max-h-[90vh] overflow-y-auto overscroll-contain bg-white border border-gray-200 rounded-md shadow-2xl my-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 bg-[#F8F9FA]/95 border-b border-gray-200 flex items-center justify-between sticky top-0 z-10">
          <div className="flex items-center gap-2 min-w-0">
            <User className="w-5 h-5 text-[#F26522] shrink-0" />
            <h2 className="text-base sm:text-lg font-extrabold text-[#0B1E40] truncate">
              {customerUser ? `MY ACCOUNT — ${customerUser.name}` : 'SIGN IN / SIGN UP'}
            </h2>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {customerUser && (
              <button
                type="button"
                onClick={onLogout}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 border border-red-300 bg-red-50 hover:bg-red-600 hover:text-white text-red-700 text-[11px] font-extrabold rounded-xs cursor-pointer transition-colors"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>SIGN OUT</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="CLOSE"
              className="w-8 h-8 border border-gray-300 rounded-xs bg-white hover:bg-[#F26522] hover:text-white flex items-center justify-center cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* LOGGED OUT: Strict Private Auth Gate */}
        {!customerUser || !customerToken ? (
          <div className="p-5 sm:p-7 space-y-5">
            <div className="flex items-start gap-2.5 px-3.5 py-2.5 bg-emerald-50 border border-emerald-200 rounded-xs text-xs font-semibold text-emerald-900">
              <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
              <span>
                প্রত্যেক গ্রাহকের অ্যাকাউন্ট, ডেলিভারি ঠিকানা ও অর্ডার সম্পূর্ণ আলাদা এবং পাসওয়ার্ড দিয়ে সুরক্ষিত — একজনের তথ্য অন্যজন দেখতে পারবেন না।
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2 p-1 bg-gray-100 rounded-xs border border-gray-200">
              <button
                type="button"
                onClick={() => {
                  setTab('login');
                  setAuthError('');
                }}
                className={`py-2 text-xs font-extrabold rounded-xs flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                  tab === 'login'
                    ? 'bg-[#0B1E40] text-white shadow-xs'
                    : 'text-gray-600 hover:text-[#0B1E40]'
                }`}
              >
                <Lock className="w-3.5 h-3.5" />
                <span>SIGN IN (লগইন)</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setTab('signup');
                  setAuthError('');
                }}
                className={`py-2 text-xs font-extrabold rounded-xs flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                  tab === 'signup'
                    ? 'bg-[#F26522] text-white shadow-xs'
                    : 'text-gray-600 hover:text-[#F26522]'
                }`}
              >
                <UserPlus className="w-3.5 h-3.5" />
                <span>SIGN UP (নতুন অ্যাকাউন্ট)</span>
              </button>
            </div>

            {authError && (
              <div className="px-3.5 py-2.5 bg-red-50 border border-red-300 rounded-xs text-xs font-bold text-red-700">
                {authError}
              </div>
            )}

            {tab === 'login' ? (
              <form onSubmit={handleLogin} className="space-y-3.5">
                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1">
                    মোবাইল নম্বর অথবা ইমেইল *
                  </label>
                  <input
                    type="text"
                    required
                    autoComplete="username"
                    value={loginIdentifier}
                    onChange={(e) => setLoginIdentifier(e.target.value)}
                    placeholder="01XXXXXXXXX অথবা email@example.com"
                    className="w-full h-10 px-3 bg-white border border-gray-300 rounded-xs text-sm normal-case focus:border-[#F26522] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1">
                    পাসওয়ার্ড *
                  </label>
                  <input
                    type="password"
                    required
                    autoComplete="current-password"
                    value={loginPassword}
                    onChange={(e) => setLoginPassword(e.target.value)}
                    placeholder="আপনার পাসওয়ার্ড লিখুন"
                    className="w-full h-10 px-3 bg-white border border-gray-300 rounded-xs text-sm focus:border-[#F26522] focus:outline-none"
                  />
                </div>
                <button
                  type="submit"
                  disabled={authLoading}
                  className="w-full py-2.5 bg-[#0B1E40] hover:bg-[#F26522] text-white rounded-xs text-xs font-extrabold disabled:opacity-60 transition-colors cursor-pointer"
                >
                  {authLoading ? 'SIGNING IN...' : 'SIGN IN TO MY ACCOUNT'}
                </button>
              </form>
            ) : (
              <form onSubmit={handleSignup} className="space-y-3.5">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-gray-700 mb-1">
                      পূর্ণ নাম *
                    </label>
                    <input
                      type="text"
                      required
                      autoComplete="name"
                      value={signupName}
                      onChange={(e) => setSignupName(e.target.value)}
                      placeholder="আপনার নাম"
                      className="w-full h-10 px-3 bg-white border border-gray-300 rounded-xs text-sm normal-case focus:border-[#F26522] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-gray-700 mb-1">
                      মোবাইল নম্বর *
                    </label>
                    <input
                      type="tel"
                      required
                      autoComplete="tel"
                      value={signupPhone}
                      onChange={(e) => setSignupPhone(e.target.value)}
                      placeholder="01XXXXXXXXX"
                      className="w-full h-10 px-3 bg-white border border-gray-300 rounded-xs text-sm font-mono focus:border-[#F26522] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-gray-700 mb-1">
                      ইমেইল (ঐচ্ছিক)
                    </label>
                    <input
                      type="email"
                      autoComplete="email"
                      value={signupEmail}
                      onChange={(e) => setSignupEmail(e.target.value)}
                      placeholder="email@example.com"
                      className="w-full h-10 px-3 bg-white border border-gray-300 rounded-xs text-sm focus:border-[#F26522] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-gray-700 mb-1">
                      পাসওয়ার্ড (কমপক্ষে ৬ অক্ষর) *
                    </label>
                    <input
                      type="password"
                      required
                      minLength={6}
                      autoComplete="new-password"
                      value={signupPassword}
                      onChange={(e) => setSignupPassword(e.target.value)}
                      placeholder="কমপক্ষে ৬ অক্ষরের পাসওয়ার্ড"
                      className="w-full h-10 px-3 bg-white border border-gray-300 rounded-xs text-sm focus:border-[#F26522] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-gray-700 mb-1">
                      শহর / জেলা
                    </label>
                    <input
                      type="text"
                      value={signupCity}
                      onChange={(e) => setSignupCity(e.target.value)}
                      placeholder="ঢাকা"
                      className="w-full h-10 px-3 bg-white border border-gray-300 rounded-xs text-sm normal-case focus:border-[#F26522] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-gray-700 mb-1">
                      সম্পূর্ণ ঠিকানা
                    </label>
                    <input
                      type="text"
                      value={signupAddress}
                      onChange={(e) => setSignupAddress(e.target.value)}
                      placeholder="বাসা, রোড, এলাকা..."
                      className="w-full h-10 px-3 bg-white border border-gray-300 rounded-xs text-sm normal-case focus:border-[#F26522] focus:outline-none"
                    />
                  </div>
                </div>
                <button
                  type="submit"
                  disabled={authLoading}
                  className="w-full py-2.5 bg-[#F26522] hover:bg-[#D95316] text-white rounded-xs text-xs font-extrabold disabled:opacity-60 transition-colors cursor-pointer"
                >
                  {authLoading ? 'CREATING ACCOUNT...' : 'CREATE MY PRIVATE ACCOUNT'}
                </button>
              </form>
            )}

            <div className="pt-2 border-t border-gray-100 text-center">
              <button
                type="button"
                disabled={authLoading}
                onClick={handleGoogleCustomerAuth}
                className="inline-flex items-center justify-center gap-1.5 text-[11px] font-bold text-gray-500 hover:text-[#0B1E40] cursor-pointer transition-colors disabled:opacity-60"
              >
                <Cloud className="w-3.5 h-3.5" />
                <span>অথবা Google দিয়ে লগইন (ঐচ্ছিক)</span>
              </button>
            </div>
          </div>
        ) : (
          /* LOGGED IN: ONLY this user's own profile & own server-verified orders */
          <div className="p-5 sm:p-7 space-y-7">
            <form onSubmit={handleSaveProfile} className="space-y-4">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <h3 className="text-base font-extrabold text-[#0B1E40]">SAVED DELIVERY DETAILS</h3>
                <span className="inline-flex items-center gap-1 text-[10.5px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-xs">
                  <ShieldCheck className="w-3 h-3" />
                  <span>PRIVATE TO YOU</span>
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1">FULL NAME</label>
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    className="w-full h-10 px-3 bg-gray-50 border border-gray-300 rounded-xs text-sm normal-case focus:border-[#F26522] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1">MOBILE NUMBER</label>
                  <input
                    type="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="01XXXXXXXXX"
                    className="w-full h-10 px-3 bg-gray-50 border border-gray-300 rounded-xs text-sm font-mono focus:border-[#F26522] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1">EMAIL</label>
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="w-full h-10 px-3 bg-gray-50 border border-gray-300 rounded-xs text-sm focus:border-[#F26522] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1">CITY</label>
                  <input
                    type="text"
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    className="w-full h-10 px-3 bg-gray-50 border border-gray-300 rounded-xs text-sm normal-case focus:border-[#F26522] focus:outline-none"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">ADDRESS</label>
                <input
                  type="text"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  className="w-full h-10 px-3 bg-gray-50 border border-gray-300 rounded-xs text-sm normal-case focus:border-[#F26522] focus:outline-none"
                />
              </div>
              <div className="flex items-center justify-between gap-3 flex-wrap">
                <button
                  type="submit"
                  disabled={profileSaving}
                  className="px-5 py-2.5 bg-[#0B1E40] text-white rounded-xs text-xs font-extrabold hover:bg-[#F26522] disabled:opacity-60 transition-colors cursor-pointer"
                >
                  {profileSaving ? 'SAVING...' : 'SAVE DETAILS'}
                </button>
                {profileMsg && (
                  <span
                    className={`text-xs font-bold ${
                      profileMsg.type === 'ok' ? 'text-emerald-700' : 'text-red-600'
                    }`}
                  >
                    {profileMsg.text}
                  </span>
                )}
              </div>
            </form>

            {/* STRICTLY THIS ACCOUNT'S OWN ORDERS */}
            <div className="pt-5 border-t border-gray-200 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-base font-extrabold text-[#0B1E40]">
                  YOUR ORDER HISTORY ({customerOrders.length})
                </h3>
                <button
                  type="button"
                  onClick={onRefreshOrders}
                  className="text-[11px] font-bold text-[#F26522] hover:underline cursor-pointer"
                >
                  REFRESH
                </button>
              </div>
              {customerOrders.length === 0 ? (
                <p className="text-xs text-gray-500">
                  এখনো আপনার এই অ্যাকাউন্ট থেকে কোনো অর্ডার করা হয়নি।
                </p>
              ) : (
                <div className="space-y-2.5">
                  {customerOrders.map((order) => (
                    <div
                      key={order.id}
                      className="flex flex-wrap items-center justify-between gap-3 bg-gray-50 border border-gray-200 rounded-xs p-3.5 text-sm"
                    >
                      <div>
                        <div className="font-mono font-extrabold text-[#F26522]">{order.id}</div>
                        <div className="text-xs font-semibold text-gray-500">
                          {formatDateBn(order.createdAt)} · {order.status}
                        </div>
                      </div>
                      <div className="flex items-center gap-3">
                        <span className="font-extrabold tabular-nums">{formatBDT(order.total)}</span>
                        <button
                          type="button"
                          onClick={() => {
                            onClose();
                            onOpenInvoice(order);
                          }}
                          className="inline-flex items-center gap-1 text-xs font-bold underline hover:text-[#F26522] cursor-pointer"
                        >
                          <FileText className="w-3.5 h-3.5" />
                          <span>INVOICE</span>
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
