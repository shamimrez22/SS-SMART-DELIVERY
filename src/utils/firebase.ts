import { initializeApp, getApps } from 'firebase/app';
import {
  EmailAuthProvider,
  getAuth,
  GoogleAuthProvider,
  linkWithCredential,
  onAuthStateChanged,
  reauthenticateWithCredential,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updatePassword,
  verifyBeforeUpdateEmail,
  type User,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  getDocsFromServer,
  getFirestore,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import {
  enqueueCloudSyncItem,
  isQueueableCloudError,
  registerAdminReadyCheck,
  registerCloudSyncExecutor,
  scheduleCloudSyncFlush,
  type CloudSyncOp,
  type CloudSyncQueueItem,
  type CloudSyncResult,
} from './cloudSyncQueue';
import {
  mirrorDeleteProductFromCloudSql,
  mirrorOrderToCloudSql,
  mirrorProductToCloudSql,
  offloadImageToCloudSql,
} from './mediaUpload';
import firebaseConfig from '../../firebase-applet-config.json';
import type {
  Category,
  CouponDefinition,
  CustomerUser,
  DeliveryArea,
  HeroSlide,
  LandingPageConfig,
  Order,
  OrderStatus,
  PaymentMessage,
  PaymentMessageStatus,
  PaymentMethod,
  Product,
  SiteSettings,
  SpecialOfferSettings,
} from '../types';

export const ADMIN_FIREBASE_EMAIL = 'shamimrez22@gmail.com';

export const FIREBASE_PROJECT_ID = firebaseConfig.projectId;
export const FIREBASE_DATABASE_ID = firebaseConfig.firestoreDatabaseId;

const app = getApps().length > 0 ? getApps()[0] : initializeApp(firebaseConfig);
// Instant memory-backed Firestore avoids IndexedDB/WebLock cold-start stalls on new browsers;
// productsManager handles ultra-fast localStorage/IndexedDB caching cleanly without blocking.
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);

async function enqueueOnTransientError(
  error: unknown,
  item: { key: string; op: CloudSyncOp; payload: unknown; requiresAdmin: boolean }
): Promise<boolean> {
  if (!isQueueableCloudError(error)) return false;
  await enqueueCloudSyncItem(item);
  return true;
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export function formatFirestoreErrorForToast(raw?: string): string {
  if (!raw) return 'Unknown cloud sync error.';
  try {
    const parsed = JSON.parse(raw) as Partial<FirestoreErrorInfo>;
    if (parsed && typeof parsed.error === 'string') {
      const target = [parsed.path, parsed.operationType].filter(Boolean).join(' ');
      return target ? `${target}: ${parsed.error}` : parsed.error;
    }
  } catch {
    // Plain error string
  }
  return raw.slice(0, 140);
}

let connectionTested = false;
export async function testFirestoreConnection(): Promise<void> {
  if (connectionTested) return;
  connectionTested = true;
  try {
    await getDocFromServer(doc(db, 'siteSettings', 'global'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

export function sanitizeFirestoreId(raw: string): string {
  const cleaned = String(raw || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 128);
  return cleaned || `doc-${Date.now()}`;
}

const utf8Encoder = typeof TextEncoder !== 'undefined' ? new TextEncoder() : null;

function clampString(val: unknown, maxLen: number): string {
  const trimmed = String(val ?? '').trim();
  if (!trimmed) return '';
  if (!utf8Encoder || trimmed.length * 3 <= maxLen) {
    return trimmed.slice(0, maxLen);
  }
  let out = '';
  let bytes = 0;
  for (const ch of trimmed) {
    const chBytes = utf8Encoder.encode(ch).length;
    if (bytes + chBytes > maxLen || out.length + ch.length > maxLen) break;
    out += ch;
    bytes += chBytes;
  }
  return out;
}

function sanitizeImageForFirestore(raw: unknown): string {
  const str = String(raw ?? '').trim();
  // Keep URLs and reasonably sized compressed data URLs strictly under Firestore 1MB doc limit
  if (str.length <= 580000) return str;
  return '';
}

function sanitizeStringList(arr: unknown, maxItems: number, maxLen = 200): string[] {
  if (!Array.isArray(arr)) return [];
  return arr
    .map((x) => String(x ?? '').trim().slice(0, maxLen))
    .filter(Boolean)
    .slice(0, maxItems);
}

export function isVerifiedFirebaseAdmin(user: User | null): boolean {
  if (!user) return false;
  return Boolean(
    user.emailVerified &&
      user.email &&
      user.email.toLowerCase() === ADMIN_FIREBASE_EMAIL.toLowerCase()
  );
}

export function hasFirebasePasswordProvider(user: User | null): boolean {
  if (!user) return false;
  return user.providerData.some((p) => p.providerId === 'password');
}

function getFirebaseAuthErrorCode(err: unknown): string {
  if (err && typeof err === 'object' && 'code' in err) {
    return String((err as { code?: unknown }).code || '');
  }
  const msg = err instanceof Error ? err.message : '';
  const match = msg.match(/auth\/[a-z0-9-]+/i);
  return match ? match[0].toLowerCase() : '';
}

function formatAdminAuthError(err: unknown): string {
  const code = getFirebaseAuthErrorCode(err);
  switch (code) {
    case 'auth/operation-not-allowed':
      return 'Firebase Console → Authentication → Sign-in method থেকে Email/Password চালু করা হয়নি।';
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Gmail অথবা পাসওয়ার্ড সঠিক নয়।';
    case 'auth/invalid-email':
      return 'সঠিক Gmail ঠিকানা লিখুন।';
    case 'auth/weak-password':
      return 'পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে।';
    case 'auth/email-already-in-use':
      return 'এই Gmail দিয়ে আগে থেকেই অন্য অ্যাকাউন্ট রয়েছে।';
    case 'auth/too-many-requests':
      return 'অনেকবার ভুল চেষ্টা করা হয়েছে। কিছুক্ষণ পর আবার চেষ্টা করুন।';
    case 'auth/requires-recent-login':
      return 'নিরাপত্তার জন্য আবার লগইন করে তারপর পাসওয়ার্ড পরিবর্তন করুন।';
    case 'auth/unauthorized-domain': {
      const host = typeof window !== 'undefined' ? window.location.hostname : '';
      return `এই ডোমেইনটি (${host}) Firebase Authorized Domains-এ যোগ করা নেই।`;
    }
    case 'auth/popup-closed-by-user':
      return 'Google সাইন-ইন পপ-আপটি বন্ধ হয়ে গেছে। আবার বাটনে ক্লিক করে আপনার অ্যাকাউন্ট সিলেক্ট করুন।';
    case 'auth/cancelled-popup-request':
      return 'আগের সাইন-ইন পপ-আপটি বাতিল হয়েছে। আবার চেষ্টা করুন।';
    case 'auth/popup-blocked':
      return 'ব্রাউজার পপ-আপ ব্লক করেছে। পপ-আপ অনুমোদন করে আবার চেষ্টা করুন।';
    default:
      return err instanceof Error ? err.message : 'সাইন ইন করা যায়নি। আবার চেষ্টা করুন।';
  }
}

export const ADMIN_USERNAME_ALIAS = 'shamim';

function resolveAdminEmailInput(rawInput: string): string {
  const cleaned = rawInput.trim().toLowerCase();
  if (cleaned === ADMIN_USERNAME_ALIAS) {
    return ADMIN_FIREBASE_EMAIL.toLowerCase();
  }
  return cleaned;
}

export async function signInAdminWithEmailPassword(
  usernameOrEmail: string,
  password: string
): Promise<User> {
  const cleanEmail = resolveAdminEmailInput(usernameOrEmail);
  const cleanPassword = password;
  if (!cleanEmail || !cleanPassword) {
    throw new Error('অনুগ্রহ করে Username / Gmail এবং পাসওয়ার্ড লিখুন।');
  }
  if (cleanEmail !== ADMIN_FIREBASE_EMAIL.toLowerCase()) {
    throw new Error('অ্যাক্সেস অনুমোদিত নয়। সঠিক অ্যাডমিন Username / Gmail ও পাসওয়ার্ড দিন।');
  }
  try {
    const cred = await signInWithEmailAndPassword(auth, cleanEmail, cleanPassword);
    if (!cred.user.email || cred.user.email.toLowerCase() !== ADMIN_FIREBASE_EMAIL.toLowerCase()) {
      await signOut(auth).catch(() => {});
      throw new Error('অ্যাক্সেস অনুমোদিত নয়। সঠিক অ্যাডমিন Username / Gmail ও পাসওয়ার্ড দিন।');
    }
    if (!cred.user.emailVerified) {
      await sendEmailVerification(cred.user).catch(() => {});
      await signOut(auth).catch(() => {});
      throw new Error(
        `আপনার Gmail (${ADMIN_FIREBASE_EMAIL})-এ একটি ভেরিফিকেশন লিংক পাঠানো হয়েছে। ইনবক্স/স্প্যাম থেকে লিংকটি কনফার্ম করে আবার লগইন করুন।`
      );
    }
    return cred.user;
  } catch (err) {
    const code = getFirebaseAuthErrorCode(err);
    if (code) {
      throw new Error(formatAdminAuthError(err));
    }
    throw err;
  }
}

export async function sendAdminPasswordReset(usernameOrEmail: string): Promise<void> {
  const cleanEmail = resolveAdminEmailInput(usernameOrEmail);
  if (!cleanEmail || cleanEmail !== ADMIN_FIREBASE_EMAIL.toLowerCase()) {
    throw new Error('সঠিক অ্যাডমিন Username / Gmail দিন।');
  }
  try {
    await sendPasswordResetEmail(auth, cleanEmail);
  } catch (err) {
    throw new Error(formatAdminAuthError(err));
  }
}

export async function updateAdminFirebaseCredentials(input: {
  currentPassword: string;
  newEmail?: string;
  newPassword?: string;
}): Promise<{ message: string; emailVerificationSent?: boolean }> {
  const user = auth.currentUser;
  if (!user || !isVerifiedFirebaseAdmin(user) || !user.email) {
    throw new Error('আগে অনুমোদিত অ্যাডমিন Gmail দিয়ে লগইন করুন।');
  }

  const nextEmail = (input.newEmail || '').trim().toLowerCase();
  const nextPassword = (input.newPassword || '').trim();
  const currentPassword = input.currentPassword;
  const emailChanged = Boolean(nextEmail && nextEmail !== user.email.toLowerCase());
  const passwordChanged = Boolean(nextPassword);

  if (!emailChanged && !passwordChanged) {
    throw new Error('নতুন পাসওয়ার্ড অথবা নতুন Gmail লিখুন।');
  }
  if (passwordChanged && nextPassword.length < 6) {
    throw new Error('নতুন পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে।');
  }

  const hasPassword = hasFirebasePasswordProvider(user);

  try {
    if (!hasPassword) {
      if (!passwordChanged) {
        throw new Error('প্রথমে কমপক্ষে ৬ অক্ষরের একটি নতুন পাসওয়ার্ড সেট করুন।');
      }
      const cred = EmailAuthProvider.credential(user.email, nextPassword);
      await linkWithCredential(user, cred);
      if (emailChanged) {
        await verifyBeforeUpdateEmail(user, nextEmail);
        return {
          message:
            'পাসওয়ার্ড সেট হয়েছে এবং নতুন Gmail-এ ভেরিফিকেশন লিংক পাঠানো হয়েছে।',
          emailVerificationSent: true,
        };
      }
      return {
        message: 'পাসওয়ার্ড সফলভাবে সেট হয়েছে! এখন থেকে যেকোনো ডিভাইস থেকে Gmail ও পাসওয়ার্ড দিয়েই লগইন করতে পারবেন।',
      };
    }

    if (!currentPassword) {
      throw new Error('বর্তমান পাসওয়ার্ড লিখুন।');
    }

    const existingCred = EmailAuthProvider.credential(user.email, currentPassword);
    await reauthenticateWithCredential(user, existingCred);

    if (passwordChanged) {
      await updatePassword(user, nextPassword);
    }

    if (emailChanged) {
      await verifyBeforeUpdateEmail(user, nextEmail);
      return {
        message: passwordChanged
          ? 'পাসওয়ার্ড আপডেট হয়েছে এবং নতুন Gmail-এ ভেরিফিকেশন লিংক পাঠানো হয়েছে। (নতুন Gmail-এ ডাটাবেস অনুমতি আপডেট করা লাগতে পারে।)'
          : 'নতুন Gmail-এ ভেরিফিকেশন লিংক পাঠানো হয়েছে। কনফার্ম করার পর নতুন Gmail কার্যকর হবে।',
        emailVerificationSent: true,
      };
    }

    return {
      message: 'পাসওয়ার্ড সফলভাবে আপডেট হয়েছে!',
    };
  } catch (err) {
    throw new Error(formatAdminAuthError(err));
  }
}

export async function signInAdminWithGoogle(): Promise<User> {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  try {
    const cred = await signInWithPopup(auth, provider);
    return cred.user;
  } catch (err) {
    throw new Error(formatAdminAuthError(err));
  }
}

export async function signOutAdminFromFirebase(): Promise<void> {
  await signOut(auth);
}

export function subscribeFirebaseAuth(callback: (user: User | null) => void): Unsubscribe {
  return onAuthStateChanged(auth, callback);
}

export function getCurrentFirebaseUser(): User | null {
  return auth.currentUser;
}

export async function saveProductToFirestore(product: Product): Promise<boolean> {
  if (!isVerifiedFirebaseAdmin(auth.currentUser)) return false;
  const docId = sanitizeFirestoreId(product.id);
  const path = `products/${docId}`;
  const offloadedMainImage = await offloadImageToCloudSql(product.image, 'product', auth.currentUser);
  const payload: Record<string, unknown> = {
    id: docId,
    sku: clampString(product.sku || `SS-${docId.slice(-4)}`, 80) || 'SS-ITEM',
    name: clampString(product.name, 240) || 'PRODUCT',
    category: clampString(product.category, 100) || 'GENERAL',
    price: Math.max(0, Math.min(100000000, Number(product.price) || 0)),
    stock: Math.max(0, Math.min(10000000, Number(product.stock) || 0)),
    image: sanitizeImageForFirestore(offloadedMainImage),
    updatedAt: serverTimestamp(),
  };

  if (product.postId && product.postId.trim()) {
    payload.postId = clampString(product.postId, 80);
  }
  if (product.subcategory && product.subcategory.trim()) {
    payload.subcategory = clampString(product.subcategory, 100);
  }
  if (product.nameEn) payload.nameEn = clampString(product.nameEn, 240);
  if (typeof product.discountPercent === 'number') {
    payload.discountPercent = Math.max(0, Math.min(99, product.discountPercent));
  }
  if (
    typeof product.salePrice === 'number' &&
    Number.isFinite(product.salePrice) &&
    product.salePrice > 0 &&
    product.salePrice < Number(payload.price)
  ) {
    payload.salePrice = Math.max(0, Math.min(100000000, Math.round(product.salePrice)));
  }
  if (typeof product.dhakaDeliveryCharge === 'number') {
    payload.dhakaDeliveryCharge = Math.max(0, Math.min(100000, Math.round(product.dhakaDeliveryCharge)));
  }
  if (typeof product.outsideDeliveryCharge === 'number') {
    payload.outsideDeliveryCharge = Math.max(0, Math.min(100000, Math.round(product.outsideDeliveryCharge)));
  }
  if (product.unit) payload.unit = clampString(product.unit, 60);
  if (product.material) payload.material = clampString(product.material, 200);
  if (product.origin) payload.origin = clampString(product.origin, 160);
  if (product.description) payload.description = clampString(product.description, 4000);
  if (product.descriptionEn) payload.descriptionEn = clampString(product.descriptionEn, 4000);
  if (product.careInstructions) payload.careInstructions = clampString(product.careInstructions, 1000);
  if (product.gallery?.length) {
    const mainImgStr = String(payload.image || '');
    const mainImgLen = mainImgStr.length;
    const remainingBudget = Math.max(0, 580000 - mainImgLen);
    const safeGallery: string[] = [];
    const seen = new Set<string>(mainImgStr ? [mainImgStr] : []);
    let used = 0;
    for (const rawUrl of product.gallery.slice(0, 8)) {
      if (rawUrl && rawUrl === product.image) continue;
      const offloadedUrl = await offloadImageToCloudSql(rawUrl, 'product', auth.currentUser);
      const cleaned = sanitizeImageForFirestore(offloadedUrl);
      if (!cleaned || seen.has(cleaned)) continue;
      if (used + cleaned.length > remainingBudget) break;
      seen.add(cleaned);
      safeGallery.push(cleaned);
      used += cleaned.length;
    }
    if (safeGallery.length > 0) {
      payload.gallery = safeGallery;
    }
  }
  if (product.variants?.length) payload.variants = sanitizeStringList(product.variants, 24, 80);
  if (product.tags?.length) payload.tags = sanitizeStringList(product.tags, 20, 60);
  if (typeof product.featured === 'boolean') payload.featured = product.featured;
  if (typeof product.directToLanding === 'boolean') payload.directToLanding = product.directToLanding;
  if (typeof product.rating === 'number') {
    payload.rating = Math.max(0, Math.min(5, product.rating));
  }
  if (product.vendorId) payload.vendorId = clampString(product.vendorId, 80);
  if (product.createdAt) payload.createdAt = clampString(product.createdAt, 60);

  try {
    const ref = doc(db, 'products', docId);
    const existingSnap = await getDoc(ref);
    if (existingSnap.exists()) {
      const existingData = existingSnap.data() as Record<string, unknown>;
      if (typeof existingData.createdAt === 'string') {
        payload.createdAt = existingData.createdAt;
      } else {
        delete payload.createdAt;
      }
    }
    await setDoc(ref, payload, { merge: false });
    void mirrorProductToCloudSql(
      {
        ...product,
        id: docId,
        image: String(payload.image || product.image || ''),
        gallery: Array.isArray(payload.gallery)
          ? (payload.gallery as string[])
          : product.gallery,
      },
      auth.currentUser
    );
    return true;
  } catch (error) {
    if (
      await enqueueOnTransientError(error, {
        key: `product:${docId}`,
        op: 'product:save',
        payload: { ...product, id: docId },
        requiresAdmin: true,
      })
    ) {
      return true;
    }
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteProductFromFirestore(productId: string): Promise<boolean> {
  if (!isVerifiedFirebaseAdmin(auth.currentUser)) return false;
  const docId = sanitizeFirestoreId(productId);
  const path = `products/${docId}`;
  try {
    await deleteDoc(doc(db, 'products', docId));
    void mirrorDeleteProductFromCloudSql(docId, auth.currentUser);
    return true;
  } catch (error) {
    if (
      await enqueueOnTransientError(error, {
        key: `product:${docId}`,
        op: 'product:delete',
        payload: { productId: docId },
        requiresAdmin: true,
      })
    ) {
      return true;
    }
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

function sanitizeHexColor(val: unknown): string | undefined {
  if (typeof val !== 'string') return undefined;
  const trimmed = val.trim();
  if (!trimmed) return undefined;
  return /^#[0-9a-fA-F]{3,8}$/.test(trimmed) ? trimmed : undefined;
}

export async function saveLandingPageToFirestore(lp: LandingPageConfig): Promise<boolean> {
  if (!isVerifiedFirebaseAdmin(auth.currentUser)) return false;
  const docId = sanitizeFirestoreId(lp.id);
  const cleanSlug =
    String(lp.slug || '')
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 100) || `offer-${Date.now()}`;
  const path = `landingPages/${docId}`;

  const payload: Record<string, unknown> = {
    id: docId,
    slug: cleanSlug,
    headline: clampString(lp.headline, 260) || 'SPECIAL OFFER',
    productId: clampString(lp.productId || 'general', 128),
    offerPrice: Math.max(0, Math.min(100000000, Number(lp.offerPrice) || 0)),
    regularPrice: Math.max(0, Math.min(100000000, Number(lp.regularPrice) || 0)),
    active: lp.active !== false,
    updatedAt: serverTimestamp(),
  };

  if (lp.subheadline) payload.subheadline = clampString(lp.subheadline, 4000);
  if (lp.mainImage) {
    const offloadedLpImg = await offloadImageToCloudSql(lp.mainImage, 'landing', auth.currentUser);
    const safeImg = sanitizeImageForFirestore(offloadedLpImg);
    if (safeImg) payload.mainImage = safeImg;
  }
  if (lp.relatedCategory) payload.relatedCategory = clampString(lp.relatedCategory, 100);
  if (lp.relatedProductIds?.length) {
    payload.relatedProductIds = sanitizeStringList(lp.relatedProductIds, 8, 128);
  }
  if (lp.badgeText) payload.badgeText = clampString(lp.badgeText, 120);
  if (lp.highlights?.length) payload.highlights = sanitizeStringList(lp.highlights, 16, 200);
  if (lp.ctaText) payload.ctaText = clampString(lp.ctaText, 120);
  if (lp.customVariants?.length) {
    payload.customVariants = sanitizeStringList(lp.customVariants, 24, 80);
  }
  const colorFields = [
    'headerBgColor',
    'headerTextColor',
    'topBarBgColor',
    'topBarTextColor',
    'pageBgColor',
    'cardBgColor',
    'cardBorderColor',
    'formBgColor',
    'formBorderColor',
    'buttonBgColor',
    'buttonTextColor',
    'accentColor',
  ] as const;
  for (const field of colorFields) {
    const safe = sanitizeHexColor(lp[field]);
    if (safe) payload[field] = safe;
  }
  if (lp.createdAt) payload.createdAt = clampString(lp.createdAt, 60);

  try {
    const ref = doc(db, 'landingPages', docId);
    const existingSnap = await getDoc(ref);
    if (existingSnap.exists()) {
      const existingData = existingSnap.data() as Record<string, unknown>;
      if (typeof existingData.createdAt === 'string') {
        payload.createdAt = existingData.createdAt;
      } else {
        delete payload.createdAt;
      }
    }
    await setDoc(ref, payload, { merge: false });
    return true;
  } catch (error) {
    if (
      await enqueueOnTransientError(error, {
        key: `landing:${docId}`,
        op: 'landing:save',
        payload: { ...lp, id: docId },
        requiresAdmin: true,
      })
    ) {
      return true;
    }
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteLandingPageFromFirestore(landingPageId: string): Promise<boolean> {
  if (!isVerifiedFirebaseAdmin(auth.currentUser)) return false;
  const docId = sanitizeFirestoreId(landingPageId);
  const path = `landingPages/${docId}`;
  try {
    await deleteDoc(doc(db, 'landingPages', docId));
    return true;
  } catch (error) {
    if (
      await enqueueOnTransientError(error, {
        key: `landing:${docId}`,
        op: 'landing:delete',
        payload: { landingPageId: docId },
        requiresAdmin: true,
      })
    ) {
      return true;
    }
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function saveSiteSettingsToFirestore(
  settings: SiteSettings,
  skipQueue = false
): Promise<boolean> {
  if (!isVerifiedFirebaseAdmin(auth.currentUser)) {
    console.warn('saveSiteSettingsToFirestore skipped: verified Firebase admin not signed in.');
    return false;
  }
  const path = 'siteSettings/global';
  const safeBrandImg = (val: unknown, maxLen: number): string => {
    const s = typeof val === 'string' ? val.trim() : '';
    if (!s || s.length > maxLen) return '';
    if (
      /^https?:\/\//i.test(s) ||
      /^\/[^/]/.test(s) ||
      /^data:image\/(jpeg|jpg|png|webp|gif);base64,/i.test(s)
    ) {
      return s;
    }
    return '';
  };

  const safeRuleUrl = (val: unknown, maxLen: number): string => {
    const s = clampString(val, maxLen);
    if (!s) return '';
    if (
      /^https?:\/\//i.test(s) ||
      /^\/[^/]/.test(s) ||
      /^[a-zA-Z0-9][a-zA-Z0-9.-]*\.[a-zA-Z]{2,}(\/.*)?$/.test(s)
    ) {
      return s;
    }
    return '';
  };

  const safeRuleHex = (val: unknown, maxLen: number): string => {
    const s = clampString(val, maxLen);
    if (!s) return '';
    return /^#[0-9a-fA-F]{3,8}$/.test(s) ? s : '';
  };

  const payload: Record<string, unknown> = {
    siteName: clampString(settings.siteName, 120) || 'SS SMART DELIVERY',
    siteNameEn: clampString(settings.siteNameEn, 120),
    logoUrl: safeBrandImg(settings.logoUrl, 250000),
    faviconUrl: safeBrandImg(settings.faviconUrl, 120000),
    tagline: clampString(settings.tagline, 200),
    ownerName: clampString(settings.ownerName, 120),
    phone: clampString(settings.phone, 40),
    whatsapp: clampString(settings.whatsapp, 40),
    email: clampString(settings.email, 160),
    address: clampString(settings.address, 300),
    description: clampString(settings.description, 1000),
    noticeBarText: clampString(settings.noticeBarText, 600),
    showNoticeBar: Boolean(settings.showNoticeBar),
    announcementBadge: clampString(settings.announcementBadge, 40),
    announcementTopEnabled: Boolean(settings.announcementTopEnabled),
    announcementTopText: clampString(settings.announcementTopText, 600),
    announcementMiddleEnabled: Boolean(settings.announcementMiddleEnabled),
    announcementMiddleText: clampString(settings.announcementMiddleText, 600),
    announcementBottomEnabled: Boolean(settings.announcementBottomEnabled),
    announcementBottomText: clampString(settings.announcementBottomText, 600),
    facebookUrl: safeRuleUrl(settings.facebookUrl, 300),
    instagramUrl: safeRuleUrl(settings.instagramUrl, 300),
    youtubeUrl: safeRuleUrl(settings.youtubeUrl, 300),
    tiktokUrl: safeRuleUrl(settings.tiktokUrl, 300),
    messengerUrl: safeRuleUrl(settings.messengerUrl, 300),
    websiteUrl: safeRuleUrl(settings.websiteUrl, 300),
    privacyUrl: safeRuleUrl(settings.privacyUrl, 300),
    termsUrl: safeRuleUrl(settings.termsUrl, 300),
    refundPolicyUrl: safeRuleUrl(settings.refundPolicyUrl, 300),
    shippingPolicyUrl: safeRuleUrl(settings.shippingPolicyUrl, 300),
    bkashNumber: clampString(settings.bkashNumber, 40),
    nagadNumber: clampString(settings.nagadNumber, 40),
    metaPixelEnabled: Boolean(settings.metaPixelEnabled),
    metaPixelId: clampString(String(settings.metaPixelId || '').replace(/[^\d]/g, ''), 80),
    orderEmailEnabled: Boolean(settings.orderEmailEnabled),
    orderNotificationEmail: clampString(settings.orderNotificationEmail, 160),
    seoTitle: clampString(settings.seoTitle, 160),
    seoKeywords: clampString(settings.seoKeywords, 600),
    seoDescription: clampString(settings.seoDescription, 500),
    primaryColor: safeRuleHex(settings.primaryColor, 30),
    gridCols: Math.max(2, Math.min(6, Math.round(Number(settings.gridCols) || 6))),
    showLiveSupport: settings.showLiveSupport !== false,
    showCategoryStrip: settings.showCategoryStrip !== false,
    courierName: clampString(settings.courierName, 80),
    freeDeliveryThreshold: Math.max(0, Math.min(10000000, Math.round(Number(settings.freeDeliveryThreshold) || 0))),
    dhakaDeliveryCharge: Math.max(0, Math.min(100000, Math.round(Number(settings.dhakaDeliveryCharge) || 0))),
    outsideDeliveryCharge: Math.max(0, Math.min(100000, Math.round(Number(settings.outsideDeliveryCharge) || 0))),
    updatedAt: serverTimestamp(),
  };

  const settingsRef = doc(db, 'siteSettings', 'global');
  try {
    await setDoc(settingsRef, payload, { merge: false });
    return true;
  } catch (error) {
    const code = error && typeof error === 'object' && 'code' in error
      ? String((error as { code?: unknown }).code || '')
      : '';
    if (code === 'permission-denied' && auth.currentUser) {
      try {
        await auth.currentUser.getIdToken(true);
        await setDoc(settingsRef, payload, { merge: false });
        return true;
      } catch (retryError) {
        error = retryError;
      }
    }
    if (skipQueue) {
      throw error;
    }
    if (
      await enqueueOnTransientError(error, {
        key: 'siteSettings:global',
        op: 'settings:save',
        payload: settings,
        requiresAdmin: true,
      })
    ) {
      return true;
    }
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function checkSiteSettingsDocExists(): Promise<boolean> {
  try {
    const snap = await getDoc(doc(db, 'siteSettings', 'global'));
    return snap.exists();
  } catch {
    return true; // Assume exists on error so we never overwrite cloud data blindly
  }
}

export interface StoreMetaData {
  productsSynced?: boolean;
  landingPagesSynced?: boolean;
  categoriesSynced?: boolean;
  couponsSynced?: boolean;
  offersSynced?: boolean;
  popupEnabled?: boolean;
  popupTitle?: string;
  popupSubtitle?: string;
  popupCouponCode?: string;
  popupDiscountText?: string;
  promoBannerTitle?: string;
  promoBannerText?: string;
  updatedAtMs?: number;
}

export async function saveStoreMetaToFirestore(patch: StoreMetaData): Promise<boolean> {
  if (!isVerifiedFirebaseAdmin(auth.currentUser)) return false;
  const path = 'storeMeta/global';
  const payload: Record<string, unknown> = { updatedAt: serverTimestamp() };
  if (typeof patch.productsSynced === 'boolean') payload.productsSynced = patch.productsSynced;
  if (typeof patch.landingPagesSynced === 'boolean') payload.landingPagesSynced = patch.landingPagesSynced;
  if (typeof patch.categoriesSynced === 'boolean') payload.categoriesSynced = patch.categoriesSynced;
  if (typeof patch.couponsSynced === 'boolean') payload.couponsSynced = patch.couponsSynced;
  if (typeof patch.offersSynced === 'boolean') payload.offersSynced = patch.offersSynced;
  if (typeof patch.popupEnabled === 'boolean') payload.popupEnabled = patch.popupEnabled;
  if (typeof patch.popupTitle === 'string') payload.popupTitle = clampString(patch.popupTitle, 200);
  if (typeof patch.popupSubtitle === 'string') payload.popupSubtitle = clampString(patch.popupSubtitle, 500);
  if (typeof patch.popupCouponCode === 'string') payload.popupCouponCode = clampString(patch.popupCouponCode, 60);
  if (typeof patch.popupDiscountText === 'string') payload.popupDiscountText = clampString(patch.popupDiscountText, 120);
  if (typeof patch.promoBannerTitle === 'string') payload.promoBannerTitle = clampString(patch.promoBannerTitle, 200);
  if (typeof patch.promoBannerText === 'string') payload.promoBannerText = clampString(patch.promoBannerText, 500);
  try {
    await setDoc(doc(db, 'storeMeta', 'global'), payload, { merge: true });
    return true;
  } catch (error) {
    if (
      await enqueueOnTransientError(error, {
        key: 'storeMeta:global',
        op: 'storeMeta:save',
        payload: patch,
        requiresAdmin: true,
      })
    ) {
      return true;
    }
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

const storeMetaSubscribers = new Set<(meta: StoreMetaData) => void>();
let sharedStoreMetaUnsub: Unsubscribe | null = null;
let cachedStoreMeta: StoreMetaData | null = null;

export function subscribeLiveStoreMetaFromFirestore(
  onUpdate: (meta: StoreMetaData) => void
): Unsubscribe {
  storeMetaSubscribers.add(onUpdate);
  if (cachedStoreMeta) {
    onUpdate(cachedStoreMeta);
  }
  if (!sharedStoreMetaUnsub) {
    sharedStoreMetaUnsub = onSnapshot(
      doc(db, 'storeMeta', 'global'),
      (snap) => {
        if (!snap.exists()) return;
        const raw = snap.data() as Record<string, unknown>;
        const parsed: StoreMetaData = {
          productsSynced: typeof raw.productsSynced === 'boolean' ? raw.productsSynced : undefined,
          landingPagesSynced:
            typeof raw.landingPagesSynced === 'boolean' ? raw.landingPagesSynced : undefined,
          categoriesSynced:
            typeof raw.categoriesSynced === 'boolean' ? raw.categoriesSynced : undefined,
          couponsSynced: typeof raw.couponsSynced === 'boolean' ? raw.couponsSynced : undefined,
          offersSynced: typeof raw.offersSynced === 'boolean' ? raw.offersSynced : undefined,
          popupEnabled: typeof raw.popupEnabled === 'boolean' ? raw.popupEnabled : undefined,
          popupTitle: typeof raw.popupTitle === 'string' ? raw.popupTitle : undefined,
          popupSubtitle: typeof raw.popupSubtitle === 'string' ? raw.popupSubtitle : undefined,
          popupCouponCode:
            typeof raw.popupCouponCode === 'string' ? raw.popupCouponCode : undefined,
          popupDiscountText:
            typeof raw.popupDiscountText === 'string' ? raw.popupDiscountText : undefined,
          promoBannerTitle:
            typeof raw.promoBannerTitle === 'string' ? raw.promoBannerTitle : undefined,
          promoBannerText:
            typeof raw.promoBannerText === 'string' ? raw.promoBannerText : undefined,
          updatedAtMs:
            raw.updatedAt && typeof (raw.updatedAt as { toMillis?: () => number }).toMillis === 'function'
              ? (raw.updatedAt as { toMillis: () => number }).toMillis()
              : undefined,
        };
        cachedStoreMeta = parsed;
        storeMetaSubscribers.forEach((fn) => fn(parsed));
      },
      (error) => {
        console.warn('Firestore storeMeta live listener skipped:', error.message);
      }
    );
  }
  return () => {
    storeMetaSubscribers.delete(onUpdate);
  };
}

export async function saveCategoryToFirestore(
  cat: Category,
  sortOrder = 0
): Promise<boolean> {
  if (!isVerifiedFirebaseAdmin(auth.currentUser)) return false;
  const docId = sanitizeFirestoreId(cat.id || cat.slug);
  const path = `categories/${docId}`;
  const payload: Record<string, unknown> = {
    id: docId,
    slug: clampString(cat.slug || docId, 128),
    name: clampString(cat.name, 160) || 'CATEGORY',
    nameEn: clampString(cat.nameEn || cat.name, 160),
    subtitle: clampString(cat.subtitle, 300),
    image: sanitizeImageForFirestore(
      await offloadImageToCloudSql(cat.image, 'category', auth.currentUser)
    ),
    sortOrder: Math.max(0, Math.min(10000, Math.floor(sortOrder))),
    updatedAt: serverTimestamp(),
  };
  if (cat.promoBanner) {
    const safePromo = sanitizeImageForFirestore(
      await offloadImageToCloudSql(cat.promoBanner, 'category', auth.currentUser)
    );
    if (safePromo) payload.promoBanner = safePromo;
  }
  payload.subcategories = sanitizeStringList(cat.subcategories || [], 30, 80);
  try {
    await setDoc(doc(db, 'categories', docId), payload, { merge: false });
    return true;
  } catch (error) {
    if (
      await enqueueOnTransientError(error, {
        key: `category:${docId}`,
        op: 'category:save',
        payload: { cat: { ...cat, id: docId }, sortOrder },
        requiresAdmin: true,
      })
    ) {
      return true;
    }
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteCategoryFromFirestore(categoryId: string): Promise<boolean> {
  if (!isVerifiedFirebaseAdmin(auth.currentUser)) return false;
  const docId = sanitizeFirestoreId(categoryId);
  try {
    await deleteDoc(doc(db, 'categories', docId));
    return true;
  } catch (error) {
    if (
      await enqueueOnTransientError(error, {
        key: `category:${docId}`,
        op: 'category:delete',
        payload: { categoryId: docId },
        requiresAdmin: true,
      })
    ) {
      return true;
    }
    handleFirestoreError(error, OperationType.DELETE, `categories/${docId}`);
  }
}

export function subscribeLiveCategoriesFromFirestore(
  onUpdate: (categories: Category[], serverConfirmed: boolean) => void
): Unsubscribe {
  const q = query(collection(db, 'categories'), where('id', '!=', ''), limit(100));
  return onSnapshot(
    q,
    { includeMetadataChanges: true },
    (snap) => {
      const list = snap.docs
        .map((d) => {
          const data = d.data() as Record<string, unknown>;
          return {
            sortOrder: typeof data.sortOrder === 'number' ? data.sortOrder : 999,
            cat: {
              id: String(data.id || d.id),
              slug: String(data.slug || data.id || d.id),
              name: String(data.name || ''),
              nameEn: String(data.nameEn || data.name || ''),
              subtitle: String(data.subtitle || ''),
              image: String(data.image || ''),
              promoBanner: typeof data.promoBanner === 'string' ? data.promoBanner : undefined,
              subcategories: Array.isArray(data.subcategories)
                ? data.subcategories.map(String)
                : undefined,
            } as Category,
          };
        })
        .sort((a, b) => a.sortOrder - b.sortOrder)
        .map((x) => x.cat);
      onUpdate(list, !snap.metadata.fromCache);
    },
    (error) => {
      console.error('Firestore categories live listener failed:', error.code, error.message);
    }
  );
}

export async function saveCouponToFirestore(coupon: CouponDefinition): Promise<boolean> {
  if (!isVerifiedFirebaseAdmin(auth.currentUser)) return false;
  const docId = sanitizeFirestoreId(coupon.code.toUpperCase());
  const path = `coupons/${docId}`;
  const payload: Record<string, unknown> = {
    id: docId,
    code: clampString(coupon.code.toUpperCase(), 60),
    label: clampString(coupon.label, 160),
    type: coupon.type === 'free_shipping' ? 'free_shipping' : 'percent',
    value: Math.max(0, Math.min(10000000, Number(coupon.value) || 0)),
    minOrder: Math.max(0, Math.min(10000000, Number(coupon.minOrder) || 0)),
    active: coupon.active !== false,
    updatedAt: serverTimestamp(),
  };
  try {
    await setDoc(doc(db, 'coupons', docId), payload, { merge: false });
    return true;
  } catch (error) {
    if (
      await enqueueOnTransientError(error, {
        key: `coupon:${docId}`,
        op: 'coupon:save',
        payload: coupon,
        requiresAdmin: true,
      })
    ) {
      return true;
    }
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteCouponFromFirestore(code: string): Promise<boolean> {
  if (!isVerifiedFirebaseAdmin(auth.currentUser)) return false;
  const docId = sanitizeFirestoreId(code.toUpperCase());
  try {
    await deleteDoc(doc(db, 'coupons', docId));
    return true;
  } catch (error) {
    if (
      await enqueueOnTransientError(error, {
        key: `coupon:${docId}`,
        op: 'coupon:delete',
        payload: { code: docId },
        requiresAdmin: true,
      })
    ) {
      return true;
    }
    handleFirestoreError(error, OperationType.DELETE, `coupons/${docId}`);
  }
}

export function subscribeLiveCouponsFromFirestore(
  onUpdate: (coupons: CouponDefinition[], serverConfirmed: boolean) => void
): Unsubscribe {
  const q = query(collection(db, 'coupons'), where('id', '!=', ''), limit(100));
  return onSnapshot(
    q,
    { includeMetadataChanges: true },
    (snap) => {
      const list: CouponDefinition[] = snap.docs.map((d) => {
        const data = d.data() as Record<string, unknown>;
        return {
          code: String(data.code || ''),
          label: String(data.label || ''),
          type: data.type === 'free_shipping' ? 'free_shipping' : 'percent',
          value: Number(data.value) || 0,
          minOrder: Number(data.minOrder) || 0,
          active: data.active !== false,
        };
      });
      onUpdate(list, !snap.metadata.fromCache);
    },
    (error) => {
      console.error('Firestore coupons live listener failed:', error.code, error.message);
    }
  );
}

export async function saveHeroSlideToFirestore(
  slide: HeroSlide,
  sortOrder = 0
): Promise<boolean> {
  if (!isVerifiedFirebaseAdmin(auth.currentUser)) return false;
  const docId = sanitizeFirestoreId(slide.id);
  const path = `heroSlides/${docId}`;
  const payload: Record<string, unknown> = {
    id: docId,
    kicker: clampString(slide.kicker, 120),
    title: clampString(slide.title, 240),
    subtitle: clampString(slide.subtitle, 600),
    ctaLabel: clampString(slide.ctaLabel, 80),
    ctaCategory: clampString(slide.ctaCategory, 120),
    image: sanitizeImageForFirestore(
      await offloadImageToCloudSql(slide.image, 'slide', auth.currentUser)
    ),
    fullBanner: Boolean(slide.fullBanner),
    gradient: clampString(slide.gradient, 200),
    sortOrder: Math.max(0, Math.min(10000, Math.floor(sortOrder))),
    updatedAt: serverTimestamp(),
  };
  try {
    await setDoc(doc(db, 'heroSlides', docId), payload, { merge: false });
    return true;
  } catch (error) {
    if (
      await enqueueOnTransientError(error, {
        key: `heroSlide:${docId}`,
        op: 'heroSlide:save',
        payload: { slide: { ...slide, id: docId }, sortOrder },
        requiresAdmin: true,
      })
    ) {
      return true;
    }
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteHeroSlideFromFirestore(slideId: string): Promise<boolean> {
  if (!isVerifiedFirebaseAdmin(auth.currentUser)) return false;
  const docId = sanitizeFirestoreId(slideId);
  try {
    await deleteDoc(doc(db, 'heroSlides', docId));
    return true;
  } catch (error) {
    if (
      await enqueueOnTransientError(error, {
        key: `heroSlide:${docId}`,
        op: 'heroSlide:delete',
        payload: { slideId: docId },
        requiresAdmin: true,
      })
    ) {
      return true;
    }
    handleFirestoreError(error, OperationType.DELETE, `heroSlides/${docId}`);
  }
}

export function subscribeLiveHeroSlidesFromFirestore(
  onUpdate: (slides: HeroSlide[], serverConfirmed: boolean) => void
): Unsubscribe {
  const q = query(collection(db, 'heroSlides'), where('id', '!=', ''), limit(40));
  return onSnapshot(
    q,
    { includeMetadataChanges: true },
    (snap) => {
      const list = snap.docs
        .map((d) => {
          const data = d.data() as Record<string, unknown>;
          return {
            sortOrder: typeof data.sortOrder === 'number' ? data.sortOrder : 999,
            slide: {
              id: String(data.id || d.id),
              kicker: String(data.kicker || ''),
              title: String(data.title || ''),
              subtitle: String(data.subtitle || ''),
              ctaLabel: String(data.ctaLabel || 'ORDER NOW'),
              ctaCategory:
                typeof data.ctaCategory === 'string' && data.ctaCategory
                  ? data.ctaCategory
                  : undefined,
              image: String(data.image || ''),
              fullBanner: Boolean(data.fullBanner),
              gradient: typeof data.gradient === 'string' ? data.gradient : undefined,
            } as HeroSlide,
          };
        })
        .sort((a, b) => a.sortOrder - b.sortOrder)
        .map((x) => x.slide);
      onUpdate(list, !snap.metadata.fromCache);
    },
    (error) => {
      console.error('Firestore heroSlides live listener failed:', error.code, error.message);
    }
  );
}

export async function syncAllStoreDataToFirestore(input: {
  products: Product[];
  landingPages: LandingPageConfig[];
  settings: SiteSettings;
  categories: Category[];
  coupons: CouponDefinition[];
  offers: SpecialOfferSettings;
}): Promise<{
  products: number;
  landingPages: number;
  categories: number;
  coupons: number;
  slides: number;
}> {
  if (!isVerifiedFirebaseAdmin(auth.currentUser)) {
    throw new Error('Verified admin Google account required to sync to live cloud.');
  }

  if (!(await saveSiteSettingsToFirestore(input.settings))) {
    throw new Error('Store settings could not be saved to Firestore. No full sync was reported.');
  }

  // Products: upsert all current & delete cloud docs removed locally
  const keepProductIds = new Set(input.products.map((p) => sanitizeFirestoreId(p.id)));
  let pCount = 0;
  for (const p of input.products) {
    if (await saveProductToFirestore(p)) pCount += 1;
  }
  if (pCount !== input.products.length) {
    throw new Error(`Product sync incomplete: ${pCount}/${input.products.length} saved.`);
  }
  const existingProdSnap = await getDocs(
    query(collection(db, 'products'), where('id', '!=', ''), limit(250))
  );
  for (const d of existingProdSnap.docs) {
    if (!keepProductIds.has(d.id)) {
      await deleteDoc(d.ref);
    }
  }

  // Landing pages: upsert all current & delete cloud docs removed locally
  const keepLpIds = new Set(input.landingPages.map((lp) => sanitizeFirestoreId(lp.id)));
  let lpCount = 0;
  for (const lp of input.landingPages) {
    if (await saveLandingPageToFirestore(lp)) lpCount += 1;
  }
  if (lpCount !== input.landingPages.length) {
    throw new Error(`Landing-page sync incomplete: ${lpCount}/${input.landingPages.length} saved.`);
  }
  const existingLpSnap = await getDocs(
    query(collection(db, 'landingPages'), where('id', '!=', ''), limit(100))
  );
  for (const d of existingLpSnap.docs) {
    if (!keepLpIds.has(d.id)) {
      await deleteDoc(d.ref);
    }
  }

  // Categories
  const keepCatIds = new Set(
    input.categories.map((c) => sanitizeFirestoreId(c.id || c.slug))
  );
  let cCount = 0;
  for (let i = 0; i < input.categories.length; i += 1) {
    if (await saveCategoryToFirestore(input.categories[i], i)) cCount += 1;
  }
  if (cCount !== input.categories.length) {
    throw new Error(`Category sync incomplete: ${cCount}/${input.categories.length} saved.`);
  }
  const existingCatSnap = await getDocs(
    query(collection(db, 'categories'), where('id', '!=', ''), limit(100))
  );
  for (const d of existingCatSnap.docs) {
    if (!keepCatIds.has(d.id)) {
      await deleteDoc(d.ref);
    }
  }

  // Coupons
  const keepCouponIds = new Set(
    input.coupons.map((c) => sanitizeFirestoreId(c.code.toUpperCase()))
  );
  let cpCount = 0;
  for (const cp of input.coupons) {
    if (await saveCouponToFirestore(cp)) cpCount += 1;
  }
  if (cpCount !== input.coupons.length) {
    throw new Error(`Coupon sync incomplete: ${cpCount}/${input.coupons.length} saved.`);
  }
  const existingCouponSnap = await getDocs(
    query(collection(db, 'coupons'), where('id', '!=', ''), limit(100))
  );
  for (const d of existingCouponSnap.docs) {
    if (!keepCouponIds.has(d.id)) {
      await deleteDoc(d.ref);
    }
  }

  // Hero slides + Offer popup/promo meta
  const keepSlideIds = new Set(input.offers.heroSlides.map((s) => sanitizeFirestoreId(s.id)));
  let sCount = 0;
  for (let i = 0; i < input.offers.heroSlides.length; i += 1) {
    if (await saveHeroSlideToFirestore(input.offers.heroSlides[i], i)) sCount += 1;
  }
  if (sCount !== input.offers.heroSlides.length) {
    throw new Error(`Banner sync incomplete: ${sCount}/${input.offers.heroSlides.length} saved.`);
  }
  const existingSlideSnap = await getDocs(
    query(collection(db, 'heroSlides'), where('id', '!=', ''), limit(40))
  );
  for (const d of existingSlideSnap.docs) {
    if (!keepSlideIds.has(d.id)) {
      await deleteDoc(d.ref);
    }
  }

  const metaSaved = await saveStoreMetaToFirestore({
    productsSynced: true,
    landingPagesSynced: true,
    categoriesSynced: true,
    couponsSynced: true,
    offersSynced: true,
    popupEnabled: Boolean(input.offers.popupEnabled),
    popupTitle: input.offers.popupTitle,
    popupSubtitle: input.offers.popupSubtitle,
    popupCouponCode: input.offers.popupCouponCode,
    popupDiscountText: input.offers.popupDiscountText,
    promoBannerTitle: input.offers.promoBannerTitle,
    promoBannerText: input.offers.promoBannerText,
  });
  if (!metaSaved) {
    throw new Error('Cloud sync metadata could not be saved. The full sync was not confirmed.');
  }

  return {
    products: pCount,
    landingPages: lpCount,
    categories: cCount,
    coupons: cpCount,
    slides: sCount,
  };
}

function mapDocToProduct(data: Record<string, unknown>): Product {
  return {
    id: String(data.id || ''),
    sku: String(data.sku || ''),
    postId: typeof data.postId === 'string' && data.postId.trim() ? data.postId.trim() : undefined,
    name: String(data.name || ''),
    nameEn: String(data.nameEn || data.name || ''),
    category: String(data.category || ''),
    subcategory:
      typeof data.subcategory === 'string' && data.subcategory.trim()
        ? data.subcategory.trim()
        : undefined,
    price: Number(data.price) || 0,
    discountPercent: typeof data.discountPercent === 'number' ? data.discountPercent : undefined,
    salePrice:
      typeof data.salePrice === 'number' && Number.isFinite(data.salePrice) && data.salePrice > 0
        ? data.salePrice
        : undefined,
    dhakaDeliveryCharge:
      typeof data.dhakaDeliveryCharge === 'number' ? data.dhakaDeliveryCharge : undefined,
    outsideDeliveryCharge:
      typeof data.outsideDeliveryCharge === 'number' ? data.outsideDeliveryCharge : undefined,
    stock: Number(data.stock) || 0,
    unit: typeof data.unit === 'string' ? data.unit : undefined,
    material: typeof data.material === 'string' ? data.material : undefined,
    origin: typeof data.origin === 'string' ? data.origin : undefined,
    description: String(data.description || ''),
    descriptionEn: typeof data.descriptionEn === 'string' ? data.descriptionEn : undefined,
    careInstructions: typeof data.careInstructions === 'string' ? data.careInstructions : undefined,
    image: String(data.image || ''),
    gallery: Array.isArray(data.gallery) ? data.gallery.map(String) : undefined,
    variants: Array.isArray(data.variants) ? data.variants.map(String) : undefined,
    tags: Array.isArray(data.tags) ? data.tags.map(String) : undefined,
    featured: Boolean(data.featured),
    directToLanding: Boolean(data.directToLanding),
    rating: typeof data.rating === 'number' ? data.rating : 5,
    reviews: [],
    vendorId: typeof data.vendorId === 'string' ? data.vendorId : 'v-rupgonj',
    createdAt: typeof data.createdAt === 'string' ? data.createdAt : new Date().toISOString(),
  };
}

function mapDocToLandingPage(data: Record<string, unknown>): LandingPageConfig {
  return {
    id: String(data.id || ''),
    slug: String(data.slug || ''),
    headline: String(data.headline || ''),
    subheadline: String(data.subheadline || ''),
    productId: String(data.productId || ''),
    mainImage: typeof data.mainImage === 'string' ? data.mainImage : undefined,
    relatedCategory: typeof data.relatedCategory === 'string' ? data.relatedCategory : undefined,
    relatedProductIds: Array.isArray(data.relatedProductIds)
      ? data.relatedProductIds.map(String)
      : undefined,
    offerPrice: Number(data.offerPrice) || 0,
    regularPrice: Number(data.regularPrice) || 0,
    badgeText: String(data.badgeText || 'SPECIAL OFFER'),
    highlights: Array.isArray(data.highlights) ? data.highlights.map(String) : [],
    ctaText: String(data.ctaText || 'ORDER NOW'),
    active: data.active !== false,
    createdAt: typeof data.createdAt === 'string' ? data.createdAt : new Date().toISOString(),
    customVariants: Array.isArray(data.customVariants)
      ? data.customVariants.map(String).filter(Boolean)
      : undefined,
    headerBgColor: sanitizeHexColor(data.headerBgColor),
    headerTextColor: sanitizeHexColor(data.headerTextColor),
    topBarBgColor: sanitizeHexColor(data.topBarBgColor),
    topBarTextColor: sanitizeHexColor(data.topBarTextColor),
    pageBgColor: sanitizeHexColor(data.pageBgColor),
    cardBgColor: sanitizeHexColor(data.cardBgColor),
    cardBorderColor: sanitizeHexColor(data.cardBorderColor),
    formBgColor: sanitizeHexColor(data.formBgColor),
    formBorderColor: sanitizeHexColor(data.formBorderColor),
    buttonBgColor: sanitizeHexColor(data.buttonBgColor),
    buttonTextColor: sanitizeHexColor(data.buttonTextColor),
    accentColor: sanitizeHexColor(data.accentColor),
  };
}

export async function loadProductsFromFirestore(): Promise<Product[]> {
  const path = 'products';
  try {
    const q = query(collection(db, path), where('id', '!=', ''), limit(250));
    const snap = await getDocsFromServer(q).catch(() => getDocs(q));
    return snap.docs.map((d) => mapDocToProduct(d.data() as Record<string, unknown>));
  } catch {
    return [];
  }
}

export function subscribeLiveProductsFromFirestore(
  onUpdate: (products: Product[], hasDocs: boolean, serverConfirmed: boolean) => void,
  onError?: (error: unknown) => void,
  maxItems = 500
): Unsubscribe {
  const path = 'products';
  const q = query(collection(db, path), where('id', '!=', ''), limit(maxItems));
  return onSnapshot(
    q,
    { includeMetadataChanges: true },
    (snap) => {
      onUpdate(
        snap.docs
          .map((d) => mapDocToProduct(d.data() as Record<string, unknown>))
          .filter((product) => Boolean(product.id)),
        !snap.empty,
        !snap.metadata.fromCache
      );
    },
    (error) => {
      console.error('Firestore products live listener failed:', error.code, error.message);
      onError?.(error);
    }
  );
}

export function subscribeLiveLandingPagesFromFirestore(
  onUpdate: (pages: LandingPageConfig[], hasDocs: boolean, serverConfirmed: boolean) => void
): Unsubscribe {
  const path = 'landingPages';
  const q = query(collection(db, path), where('id', '!=', ''), limit(100));
  return onSnapshot(
    q,
    { includeMetadataChanges: true },
    (snap) => {
      onUpdate(
        snap.docs
          .map((d) => mapDocToLandingPage(d.data() as Record<string, unknown>))
          .filter((page) => Boolean(page.id)),
        !snap.empty,
        !snap.metadata.fromCache
      );
    },
    (error) => {
      console.error('Firestore landingPages live listener failed:', error.code, error.message);
    }
  );
}

export function subscribeLiveSiteSettingsFromFirestore(
  onUpdate: (settings: Partial<SiteSettings>) => void
): Unsubscribe {
  return onSnapshot(
    doc(db, 'siteSettings', 'global'),
    (snap) => {
      if (!snap.exists()) return;
      const raw = snap.data() as Record<string, unknown>;
      const cleaned: Partial<SiteSettings> = { ...raw } as Partial<SiteSettings>;
      delete (cleaned as Record<string, unknown>).updatedAt;
      onUpdate(cleaned);
    },
    (error) => {
      console.warn('Firestore siteSettings live listener skipped:', error.message);
    }
  );
}

// --- Customer Google Sign-In & Strictly Isolated Profiles ---
export async function signInCustomerWithGoogle(): Promise<{ user: User; profile: CustomerUser }> {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  const cred = await signInWithPopup(auth, provider);
  const fbUser = cred.user;
  const profile = await loadOrCreateCustomerProfile(fbUser);
  return { user: fbUser, profile };
}

export async function loadOrCreateCustomerProfile(fbUser: User): Promise<CustomerUser> {
  const uid = sanitizeFirestoreId(fbUser.uid);
  const ref = doc(db, 'customerProfiles', uid);
  const path = `customerProfiles/${uid}`;
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      const data = snap.data() as Record<string, unknown>;
      return {
        id: uid,
        name: String(data.name || fbUser.displayName || 'Customer'),
        phone: String(data.phone || ''),
        email: String(data.email || fbUser.email || ''),
        city: String(data.city || ''),
        address: String(data.address || ''),
        createdAt: typeof data.createdAt === 'string' ? data.createdAt : new Date().toISOString(),
      };
    }
    const now = new Date().toISOString();
    const initial: CustomerUser = {
      id: uid,
      name: clampString(fbUser.displayName || fbUser.email?.split('@')[0] || 'Customer', 120),
      phone: clampString(fbUser.phoneNumber || '', 40),
      email: clampString(fbUser.email || '', 160),
      city: '',
      address: '',
      createdAt: now,
    };
    await setDoc(ref, {
      uid,
      name: initial.name,
      phone: initial.phone,
      email: initial.email,
      city: initial.city,
      address: initial.address,
      createdAt: now,
      updatedAt: serverTimestamp(),
    });
    return initial;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function saveCustomerProfileToFirestore(
  profile: CustomerUser
): Promise<CustomerUser> {
  const fbUser = auth.currentUser;
  if (!fbUser) {
    throw new Error('অনুগ্রহ করে আবার সাইন ইন করুন।');
  }
  const uid = sanitizeFirestoreId(fbUser.uid);
  const path = `customerProfiles/${uid}`;
  const cleaned: CustomerUser = {
    id: uid,
    name: clampString(profile.name, 120) || 'Customer',
    phone: clampString(profile.phone, 40),
    email: clampString(profile.email || fbUser.email || '', 160),
    city: clampString(profile.city, 80),
    address: clampString(profile.address, 300),
    createdAt: clampString(profile.createdAt || new Date().toISOString(), 60),
  };
  try {
    await setDoc(
      doc(db, 'customerProfiles', uid),
      {
        uid,
        name: cleaned.name,
        phone: cleaned.phone,
        email: cleaned.email,
        city: cleaned.city,
        address: cleaned.address,
        createdAt: cleaned.createdAt,
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
    return cleaned;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

function toIsoTimestamp(value: unknown, fallback: string): string {
  if (typeof value === 'string' && value.trim()) return value;
  if (value && typeof value === 'object' && 'toDate' in value && typeof (value as { toDate?: unknown }).toDate === 'function') {
    try {
      const dt = (value as { toDate: () => Date }).toDate();
      if (dt instanceof Date && !Number.isNaN(dt.getTime())) return dt.toISOString();
    } catch {
      // fallback below
    }
  }
  return fallback;
}

function sanitizeOrderItemImageForFirestore(raw: unknown, _itemCount: number): string {
  const str = String(raw ?? '').trim();
  if (!str) return '';
  if (!str.startsWith('data:')) {
    return str.length <= 2000 ? str : '';
  }
  // Omit large embedded base64 photos from Firestore order docs so every order stays ~1–2 KB
  // (enabling 6,000–10,000+ orders/day on the free tier while photos live in Cloud SQL / URLs).
  return str.length <= 8000 ? str : '';
}

// --- Firestore Orders (Live Cross-Device Sync + Strict Per-User Isolation) ---
function mapDocToOrder(data: Record<string, unknown>): Order {
  const rawItems = Array.isArray(data.items) ? data.items : [];
  const items = rawItems.slice(0, 40).map((it) => {
    const o = (it && typeof it === 'object' ? it : {}) as Record<string, unknown>;
    return {
      productId: String(o.productId || 'item'),
      sku: String(o.sku || 'SKU'),
      name: String(o.name || 'PRODUCT'),
      variant: typeof o.variant === 'string' ? o.variant : undefined,
      price: Number(o.price) || 0,
      quantity: Math.max(1, Math.floor(Number(o.quantity) || 1)),
      image: typeof o.image === 'string' ? o.image : '',
    };
  });
  const deliveryArea: DeliveryArea = data.deliveryArea === 'outside' ? 'outside' : 'dhaka';
  const paymentRaw = String(data.paymentMethod || 'cod');
  const paymentMethod: PaymentMethod =
    paymentRaw === 'bkash' || paymentRaw === 'nagad' || paymentRaw === 'card' ? paymentRaw : 'cod';
  const statusRaw = String(data.status || 'Pending');
  const status: OrderStatus =
    statusRaw === 'Processing' || statusRaw === 'Delivered' || statusRaw === 'Canceled'
      ? statusRaw
      : 'Pending';
  const createdAt = toIsoTimestamp(data.createdAt, new Date().toISOString());
  const updatedAt = toIsoTimestamp(data.updatedAt, createdAt);
  return {
    id: String(data.id || ''),
    customerName: String(data.customerName || ''),
    customerPhone: String(data.customerPhone || ''),
    customerEmail: typeof data.customerEmail === 'string' ? data.customerEmail : undefined,
    address: String(data.address || ''),
    city: String(data.city || ''),
    deliveryArea,
    paymentMethod,
    paymentSenderNumber:
      typeof data.paymentSenderNumber === 'string' && data.paymentSenderNumber.trim()
        ? data.paymentSenderNumber
        : undefined,
    transactionId: typeof data.transactionId === 'string' ? data.transactionId : undefined,
    couponCode: typeof data.couponCode === 'string' ? data.couponCode : undefined,
    discountAmount: Number(data.discountAmount) || 0,
    subtotal: Number(data.subtotal) || 0,
    deliveryCharge: Number(data.deliveryCharge) || 0,
    total: Number(data.total) || 0,
    status,
    items,
    note: typeof data.note === 'string' ? data.note : undefined,
    userId: typeof data.userId === 'string' ? data.userId : undefined,
    createdAt,
    updatedAt,
  };
}

function serializeOrderForFirestore(order: Order, includeOwnerUid: boolean): Record<string, unknown> {
  const docId = sanitizeFirestoreId(order.id);
  const slicedItems = (order.items || []).slice(0, 40);
  const safeItems = slicedItems.map((item) => {
    const entry: Record<string, unknown> = {
      productId: clampString(item.productId || 'item', 80),
      sku: clampString(item.sku || 'SKU', 80),
      name: clampString(item.name || 'PRODUCT', 220),
      price: Math.max(0, Math.min(100000000, Number(item.price) || 0)),
      quantity: Math.max(1, Math.min(999, Math.floor(Number(item.quantity) || 1))),
      image: sanitizeOrderItemImageForFirestore(item.image, slicedItems.length),
    };
    if (item.variant) entry.variant = clampString(item.variant, 80);
    return entry;
  });

  const payload: Record<string, unknown> = {
    id: docId,
    customerName: clampString(order.customerName, 140) || 'Customer',
    customerPhone: clampString(order.customerPhone, 40) || '0000000000',
    address: clampString(order.address, 400) || 'Bangladesh',
    city: clampString(order.city || (order.deliveryArea === 'dhaka' ? 'DHAKA' : 'BANGLADESH'), 80),
    deliveryArea: order.deliveryArea === 'outside' ? 'outside' : 'dhaka',
    paymentMethod:
      order.paymentMethod === 'bkash' ||
      order.paymentMethod === 'nagad' ||
      order.paymentMethod === 'card'
        ? order.paymentMethod
        : 'cod',
    discountAmount: Math.max(0, Math.min(100000000, Number(order.discountAmount) || 0)),
    subtotal: Math.max(0, Math.min(100000000, Number(order.subtotal) || 0)),
    deliveryCharge: Math.max(0, Math.min(100000, Number(order.deliveryCharge) || 0)),
    total: Math.max(0, Math.min(100000000, Number(order.total) || 0)),
    status: order.status || 'Pending',
    items: safeItems,
    createdAt: clampString(order.createdAt || new Date().toISOString(), 60),
    updatedAt: serverTimestamp(),
  };

  if (order.customerEmail) payload.customerEmail = clampString(order.customerEmail, 160);
  if (order.paymentSenderNumber) {
    payload.paymentSenderNumber = clampString(order.paymentSenderNumber, 40);
  }
  if (order.transactionId) payload.transactionId = clampString(order.transactionId, 80);
  if (order.couponCode) payload.couponCode = clampString(order.couponCode, 40);
  if (order.note) payload.note = clampString(order.note, 500);
  if (includeOwnerUid && auth.currentUser?.uid) {
    payload.userId = sanitizeFirestoreId(auth.currentUser.uid);
  }
  return payload;
}

export async function createOrderInFirestore(order: Order): Promise<boolean> {
  const docId = sanitizeFirestoreId(order.id);
  const path = `orders/${docId}`;
  try {
    const payload = serializeOrderForFirestore({ ...order, id: docId, status: 'Pending' }, true);
    await setDoc(doc(db, 'orders', docId), payload, { merge: false });
    void mirrorOrderToCloudSql({ ...order, id: docId, status: 'Pending' }, auth.currentUser);
    return true;
  } catch (error) {
    if (
      await enqueueOnTransientError(error, {
        key: `order:${docId}`,
        op: 'order:create',
        payload: { ...order, id: docId, status: 'Pending' },
        requiresAdmin: false,
      })
    ) {
      return true;
    }
    console.warn('Firestore order save skipped:', path, error instanceof Error ? error.message : error);
    return false;
  }
}

export async function loadMyOrdersFromFirestore(): Promise<Order[]> {
  const fbUser = auth.currentUser;
  if (!fbUser) return [];
  const uid = sanitizeFirestoreId(fbUser.uid);
  try {
    const q = query(collection(db, 'orders'), where('userId', '==', uid), limit(100));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => mapDocToOrder(d.data() as Record<string, unknown>))
      .sort((a, b) => (Date.parse(b.createdAt) || 0) - (Date.parse(a.createdAt) || 0));
  } catch (error) {
    console.warn('Firestore my orders load skipped:', error instanceof Error ? error.message : error);
    return [];
  }
}

export async function fetchAdminOrdersFromFirestore(): Promise<Order[]> {
  const q = query(collection(db, 'orders'), where('id', '!=', ''), limit(250));
  const snap = await getDocsFromServer(q).catch(() => getDocs(q));
  return snap.docs
    .map((d) => mapDocToOrder(d.data() as Record<string, unknown>))
    .sort((a, b) => (Date.parse(b.createdAt) || 0) - (Date.parse(a.createdAt) || 0));
}

export function subscribeAdminOrdersFromFirestore(
  onUpdate: (orders: Order[], serverConfirmed: boolean) => void,
  onError?: (error: Error) => void
): Unsubscribe {
  const q = query(collection(db, 'orders'), where('id', '!=', ''), limit(250));
  return onSnapshot(
    q,
    { includeMetadataChanges: true },
    (snap) => {
      const list = snap.docs
        .map((d) => mapDocToOrder(d.data() as Record<string, unknown>))
        .sort((a, b) => (Date.parse(b.createdAt) || 0) - (Date.parse(a.createdAt) || 0));
      onUpdate(list, !snap.metadata.fromCache);
    },
    (error) => {
      console.warn('Firestore admin orders listener error:', error.message);
      onError?.(error);
    }
  );
}

export async function updateOrderInFirestore(order: Order): Promise<boolean> {
  if (!isVerifiedFirebaseAdmin(auth.currentUser)) return false;
  const docId = sanitizeFirestoreId(order.id);
  const path = `orders/${docId}`;
  try {
    const payload = serializeOrderForFirestore({ ...order, id: docId }, false);
    // Preserve immutable fields (id, createdAt, userId) enforced by security rules
    delete payload.id;
    delete payload.userId;
    delete payload.createdAt;
    await updateDoc(doc(db, 'orders', docId), payload);
    return true;
  } catch (error) {
    if (
      await enqueueOnTransientError(error, {
        key: `order:${docId}`,
        op: 'order:update',
        payload: { ...order, id: docId },
        requiresAdmin: true,
      })
    ) {
      return true;
    }
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteOrderFromFirestore(orderId: string): Promise<boolean> {
  if (!isVerifiedFirebaseAdmin(auth.currentUser)) return false;
  const docId = sanitizeFirestoreId(orderId);
  const path = `orders/${docId}`;
  try {
    await deleteDoc(doc(db, 'orders', docId));
    return true;
  } catch (error) {
    if (
      await enqueueOnTransientError(error, {
        key: `order:${docId}`,
        op: 'order:delete',
        payload: { orderId: docId },
        requiresAdmin: true,
      })
    ) {
      return true;
    }
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// --- Firestore Payment Messages (bKash/Nagad verification submissions -> Admin MESSAGE tab) ---
function mapDocToPaymentMessage(data: Record<string, unknown>, fallbackId: string): PaymentMessage {
  const status: PaymentMessageStatus = data.status === 'Verified' ? 'Verified' : 'Unread';
  const method = data.method === 'nagad' ? 'nagad' : 'bkash';
  const createdAt = toIsoTimestamp(data.createdAt, new Date().toISOString());
  const updatedAt = toIsoTimestamp(data.updatedAt, createdAt);
  return {
    id: String(data.id || fallbackId),
    method,
    senderNumber: String(data.senderNumber || ''),
    transactionId: String(data.transactionId || ''),
    amount: typeof data.amount === 'number' && Number.isFinite(data.amount) ? data.amount : undefined,
    customerName: typeof data.customerName === 'string' && data.customerName.trim() ? data.customerName : undefined,
    orderId: typeof data.orderId === 'string' && data.orderId.trim() ? data.orderId : undefined,
    note: typeof data.note === 'string' && data.note.trim() ? data.note : undefined,
    status,
    createdAt,
    updatedAt,
  };
}

export async function savePaymentMessageToFirestore(msg: PaymentMessage): Promise<boolean> {
  const docId = sanitizeFirestoreId(msg.id);
  const path = `paymentMessages/${docId}`;
  const payload: Record<string, unknown> = {
    id: docId,
    method: msg.method === 'nagad' ? 'nagad' : 'bkash',
    senderNumber: clampString(msg.senderNumber, 40),
    transactionId: clampString(msg.transactionId, 80),
    status: 'Unread',
    createdAt: clampString(msg.createdAt || new Date().toISOString(), 60),
    updatedAt: serverTimestamp(),
  };
  if (!payload.senderNumber || !payload.transactionId) {
    throw new Error('বিকাশ নম্বর এবং ট্রানজেকশন আইডি (TrxID) আবশ্যক।');
  }
  if (typeof msg.amount === 'number' && Number.isFinite(msg.amount) && msg.amount >= 0) {
    payload.amount = Math.min(100000000, Math.round(msg.amount));
  }
  if (msg.customerName && msg.customerName.trim()) {
    payload.customerName = clampString(msg.customerName, 140);
  }
  if (msg.orderId && msg.orderId.trim()) {
    payload.orderId = clampString(msg.orderId, 80);
  }
  if (msg.note && msg.note.trim()) {
    payload.note = clampString(msg.note, 500);
  }
  try {
    await setDoc(doc(db, 'paymentMessages', docId), payload, { merge: false });
    return true;
  } catch (error) {
    if (
      await enqueueOnTransientError(error, {
        key: `paymentMessage:${docId}`,
        op: 'paymentMessage:create',
        payload: { ...msg, id: docId, status: 'Unread' },
        requiresAdmin: false,
      })
    ) {
      return true;
    }
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function fetchPaymentMessagesFromFirestore(): Promise<PaymentMessage[]> {
  if (!isVerifiedFirebaseAdmin(auth.currentUser)) return [];
  const q = query(collection(db, 'paymentMessages'), limit(60));
  const snap = await getDocs(q);
  return snap.docs
    .map((d) => mapDocToPaymentMessage(d.data() as Record<string, unknown>, d.id))
    .sort((a, b) => (Date.parse(b.createdAt) || 0) - (Date.parse(a.createdAt) || 0));
}

export function subscribePaymentMessagesFromFirestore(
  onUpdate: (messages: PaymentMessage[], serverConfirmed: boolean) => void,
  onError?: (error: Error) => void
): Unsubscribe {
  const q = query(collection(db, 'paymentMessages'), limit(60));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => mapDocToPaymentMessage(d.data() as Record<string, unknown>, d.id))
        .sort((a, b) => (Date.parse(b.createdAt) || 0) - (Date.parse(a.createdAt) || 0));
      onUpdate(list, !snap.metadata.fromCache);
    },
    (error) => {
      console.warn('Firestore paymentMessages listener error:', error.message);
      onError?.(error);
    }
  );
}

export async function updatePaymentMessageStatusInFirestore(
  messageId: string,
  status: PaymentMessageStatus
): Promise<boolean> {
  if (!isVerifiedFirebaseAdmin(auth.currentUser)) return false;
  const docId = sanitizeFirestoreId(messageId);
  const path = `paymentMessages/${docId}`;
  try {
    await updateDoc(doc(db, 'paymentMessages', docId), {
      status: status === 'Verified' ? 'Verified' : 'Unread',
      updatedAt: serverTimestamp(),
    });
    return true;
  } catch (error) {
    if (
      await enqueueOnTransientError(error, {
        key: `paymentMessage:${docId}`,
        op: 'paymentMessage:status',
        payload: { messageId: docId, status },
        requiresAdmin: true,
      })
    ) {
      return true;
    }
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deletePaymentMessageFromFirestore(messageId: string): Promise<boolean> {
  if (!isVerifiedFirebaseAdmin(auth.currentUser)) return false;
  const docId = sanitizeFirestoreId(messageId);
  const path = `paymentMessages/${docId}`;
  try {
    await deleteDoc(doc(db, 'paymentMessages', docId));
    return true;
  } catch (error) {
    if (
      await enqueueOnTransientError(error, {
        key: `paymentMessage:${docId}`,
        op: 'paymentMessage:delete',
        payload: { messageId: docId },
        requiresAdmin: true,
      })
    ) {
      return true;
    }
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// --- Silent Background Auto-Sync Replay (runs automatically when quota resets or online) ---
async function executeQueuedCloudItem(item: CloudSyncQueueItem): Promise<CloudSyncResult> {
  if (item.requiresAdmin && !isVerifiedFirebaseAdmin(auth.currentUser)) {
    return 'skip-auth';
  }
  try {
    switch (item.op) {
      case 'product:save':
        await setDoc(
          doc(db, 'products', sanitizeFirestoreId((item.payload as Product).id)),
          (() => {
            const p = item.payload as Product;
            const docId = sanitizeFirestoreId(p.id);
            const payload: Record<string, unknown> = {
              id: docId,
              sku: clampString(p.sku || `SS-${docId.slice(-4)}`, 80) || 'SS-ITEM',
              name: clampString(p.name, 240) || 'PRODUCT',
              category: clampString(p.category, 100) || 'GENERAL',
              price: Math.max(0, Math.min(100000000, Number(p.price) || 0)),
              stock: Math.max(0, Math.min(10000000, Number(p.stock) || 0)),
              image: sanitizeImageForFirestore(p.image),
              updatedAt: serverTimestamp(),
            };
            if (p.postId?.trim()) payload.postId = clampString(p.postId, 80);
            if (p.subcategory?.trim()) payload.subcategory = clampString(p.subcategory, 100);
            if (p.nameEn) payload.nameEn = clampString(p.nameEn, 240);
            if (typeof p.discountPercent === 'number') {
              payload.discountPercent = Math.max(0, Math.min(99, p.discountPercent));
            }
            if (typeof p.dhakaDeliveryCharge === 'number') {
              payload.dhakaDeliveryCharge = Math.max(0, Math.min(100000, Math.round(p.dhakaDeliveryCharge)));
            }
            if (typeof p.outsideDeliveryCharge === 'number') {
              payload.outsideDeliveryCharge = Math.max(0, Math.min(100000, Math.round(p.outsideDeliveryCharge)));
            }
            if (p.unit) payload.unit = clampString(p.unit, 60);
            if (p.material) payload.material = clampString(p.material, 200);
            if (p.origin) payload.origin = clampString(p.origin, 160);
            if (p.description) payload.description = clampString(p.description, 4000);
            if (p.descriptionEn) payload.descriptionEn = clampString(p.descriptionEn, 4000);
            if (p.careInstructions) payload.careInstructions = clampString(p.careInstructions, 1000);
            if (p.gallery?.length) {
              const mainImgLen = String(payload.image || '').length;
              const remainingBudget = Math.max(0, 580000 - mainImgLen);
              const safeGallery: string[] = [];
              let used = 0;
              for (const rawUrl of p.gallery.slice(0, 8)) {
                const cleaned = sanitizeImageForFirestore(rawUrl);
                if (!cleaned) continue;
                if (used + cleaned.length > remainingBudget) break;
                safeGallery.push(cleaned);
                used += cleaned.length;
              }
              if (safeGallery.length > 0) {
                payload.gallery = safeGallery;
              }
            }
            if (p.variants?.length) payload.variants = sanitizeStringList(p.variants, 24, 80);
            if (p.tags?.length) payload.tags = sanitizeStringList(p.tags, 20, 60);
            if (typeof p.featured === 'boolean') payload.featured = p.featured;
            if (typeof p.directToLanding === 'boolean') payload.directToLanding = p.directToLanding;
            if (typeof p.rating === 'number') payload.rating = Math.max(0, Math.min(5, p.rating));
            if (p.vendorId) payload.vendorId = clampString(p.vendorId, 100);
            if (p.createdAt) payload.createdAt = clampString(p.createdAt, 60);
            return payload;
          })(),
          { merge: true }
        );
        return 'ok';
      case 'product:delete':
        await deleteDoc(doc(db, 'products', sanitizeFirestoreId((item.payload as { productId: string }).productId)));
        return 'ok';
      case 'landing:save': {
        const lp = item.payload as LandingPageConfig;
        const docId = sanitizeFirestoreId(lp.id);
        const cleanSlug =
          String(lp.slug || '')
            .toLowerCase()
            .replace(/[^a-z0-9-]+/g, '-')
            .replace(/^-+|-+$/g, '')
            .slice(0, 100) || `offer-${Date.now()}`;
        const payload: Record<string, unknown> = {
          id: docId,
          slug: cleanSlug,
          headline: clampString(lp.headline, 260) || 'SPECIAL OFFER',
          productId: clampString(lp.productId || 'general', 128),
          offerPrice: Math.max(0, Math.min(100000000, Number(lp.offerPrice) || 0)),
          regularPrice: Math.max(0, Math.min(100000000, Number(lp.regularPrice) || 0)),
          active: lp.active !== false,
          updatedAt: serverTimestamp(),
        };
        if (lp.subheadline) payload.subheadline = clampString(lp.subheadline, 4000);
        if (lp.mainImage) {
          const safeImg = sanitizeImageForFirestore(lp.mainImage);
          if (safeImg) payload.mainImage = safeImg;
        }
        if (lp.relatedCategory) payload.relatedCategory = clampString(lp.relatedCategory, 100);
        if (lp.relatedProductIds?.length) {
          payload.relatedProductIds = sanitizeStringList(lp.relatedProductIds, 8, 128);
        }
        if (lp.badgeText) payload.badgeText = clampString(lp.badgeText, 120);
        if (lp.highlights?.length) payload.highlights = sanitizeStringList(lp.highlights, 16, 200);
        if (lp.ctaText) payload.ctaText = clampString(lp.ctaText, 120);
        if (lp.createdAt) payload.createdAt = clampString(lp.createdAt, 60);
        await setDoc(doc(db, 'landingPages', docId), payload, { merge: true });
        return 'ok';
      }
      case 'landing:delete':
        await deleteDoc(
          doc(db, 'landingPages', sanitizeFirestoreId((item.payload as { landingPageId: string }).landingPageId))
        );
        return 'ok';
      case 'settings:save':
        await saveSiteSettingsToFirestore(item.payload as SiteSettings, true);
        return 'ok';
      case 'storeMeta:save':
        await setDoc(
          doc(db, 'storeMeta', 'global'),
          { ...(item.payload as Record<string, unknown>), updatedAt: serverTimestamp() },
          { merge: true }
        );
        return 'ok';
      case 'category:save': {
        const { cat, sortOrder } = item.payload as { cat: Category; sortOrder: number };
        const docId = sanitizeFirestoreId(cat.id || cat.slug);
        const payload: Record<string, unknown> = {
          id: docId,
          slug: clampString(cat.slug || docId, 128),
          name: clampString(cat.name, 160) || 'CATEGORY',
          nameEn: clampString(cat.nameEn || cat.name, 160),
          subtitle: clampString(cat.subtitle, 300),
          image: sanitizeImageForFirestore(cat.image),
          sortOrder: Math.max(0, Math.min(10000, Math.floor(sortOrder || 0))),
          subcategories: sanitizeStringList(cat.subcategories || [], 30, 80),
          updatedAt: serverTimestamp(),
        };
        if (cat.promoBanner) {
          const safePromo = sanitizeImageForFirestore(cat.promoBanner);
          if (safePromo) payload.promoBanner = safePromo;
        }
        await setDoc(doc(db, 'categories', docId), payload, { merge: false });
        return 'ok';
      }
      case 'category:delete':
        await deleteDoc(
          doc(db, 'categories', sanitizeFirestoreId((item.payload as { categoryId: string }).categoryId))
        );
        return 'ok';
      case 'coupon:save': {
        const coupon = item.payload as CouponDefinition;
        const docId = sanitizeFirestoreId(coupon.code.toUpperCase());
        await setDoc(
          doc(db, 'coupons', docId),
          {
            id: docId,
            code: clampString(coupon.code.toUpperCase(), 60),
            label: clampString(coupon.label, 160),
            type: coupon.type === 'free_shipping' ? 'free_shipping' : 'percent',
            value: Math.max(0, Math.min(10000000, Number(coupon.value) || 0)),
            minOrder: Math.max(0, Math.min(10000000, Number(coupon.minOrder) || 0)),
            active: coupon.active !== false,
            updatedAt: serverTimestamp(),
          },
          { merge: false }
        );
        return 'ok';
      }
      case 'coupon:delete':
        await deleteDoc(
          doc(db, 'coupons', sanitizeFirestoreId((item.payload as { code: string }).code.toUpperCase()))
        );
        return 'ok';
      case 'heroSlide:save': {
        const { slide, sortOrder } = item.payload as { slide: HeroSlide; sortOrder: number };
        const docId = sanitizeFirestoreId(slide.id);
        await setDoc(
          doc(db, 'heroSlides', docId),
          {
            id: docId,
            kicker: clampString(slide.kicker, 120),
            title: clampString(slide.title, 240),
            subtitle: clampString(slide.subtitle, 600),
            ctaLabel: clampString(slide.ctaLabel, 80),
            ctaCategory: clampString(slide.ctaCategory, 120),
            image: sanitizeImageForFirestore(slide.image),
            fullBanner: Boolean(slide.fullBanner),
            gradient: clampString(slide.gradient, 200),
            sortOrder: Math.max(0, Math.min(10000, Math.floor(sortOrder || 0))),
            updatedAt: serverTimestamp(),
          },
          { merge: false }
        );
        return 'ok';
      }
      case 'heroSlide:delete':
        await deleteDoc(
          doc(db, 'heroSlides', sanitizeFirestoreId((item.payload as { slideId: string }).slideId))
        );
        return 'ok';
      case 'order:create': {
        const ord = item.payload as Order;
        const docId = sanitizeFirestoreId(ord.id);
        const payload = serializeOrderForFirestore({ ...ord, id: docId, status: 'Pending' }, true);
        await setDoc(doc(db, 'orders', docId), payload, { merge: false });
        return 'ok';
      }
      case 'order:update': {
        const ord = item.payload as Order;
        const docId = sanitizeFirestoreId(ord.id);
        const payload = serializeOrderForFirestore({ ...ord, id: docId }, false);
        delete payload.id;
        delete payload.userId;
        delete payload.createdAt;
        await updateDoc(doc(db, 'orders', docId), payload);
        return 'ok';
      }
      case 'order:delete':
        await deleteDoc(doc(db, 'orders', sanitizeFirestoreId((item.payload as { orderId: string }).orderId)));
        return 'ok';
      case 'paymentMessage:create': {
        const msg = item.payload as PaymentMessage;
        const docId = sanitizeFirestoreId(msg.id);
        const payload: Record<string, unknown> = {
          id: docId,
          method: msg.method === 'nagad' ? 'nagad' : 'bkash',
          senderNumber: clampString(msg.senderNumber, 40),
          transactionId: clampString(msg.transactionId, 80),
          status: 'Unread',
          createdAt: clampString(msg.createdAt || new Date().toISOString(), 60),
          updatedAt: serverTimestamp(),
        };
        if (typeof msg.amount === 'number' && Number.isFinite(msg.amount) && msg.amount >= 0) {
          payload.amount = Math.min(100000000, Math.round(msg.amount));
        }
        if (msg.customerName?.trim()) payload.customerName = clampString(msg.customerName, 140);
        if (msg.orderId?.trim()) payload.orderId = clampString(msg.orderId, 80);
        if (msg.note?.trim()) payload.note = clampString(msg.note, 500);
        await setDoc(doc(db, 'paymentMessages', docId), payload, { merge: false });
        return 'ok';
      }
      case 'paymentMessage:status': {
        const { messageId, status } = item.payload as {
          messageId: string;
          status: PaymentMessageStatus;
        };
        await updateDoc(doc(db, 'paymentMessages', sanitizeFirestoreId(messageId)), {
          status: status === 'Verified' ? 'Verified' : 'Unread',
          updatedAt: serverTimestamp(),
        });
        return 'ok';
      }
      case 'paymentMessage:delete':
        await deleteDoc(
          doc(db, 'paymentMessages', sanitizeFirestoreId((item.payload as { messageId: string }).messageId))
        );
        return 'ok';
      default:
        return 'ok';
    }
  } catch (error) {
    return isQueueableCloudError(error) ? 'retry' : 'ok';
  }
}

registerAdminReadyCheck(() => isVerifiedFirebaseAdmin(auth.currentUser));
registerCloudSyncExecutor(executeQueuedCloudItem);
onAuthStateChanged(auth, (user) => {
  if (isVerifiedFirebaseAdmin(user)) {
    scheduleCloudSyncFlush(1200);
  }
});

