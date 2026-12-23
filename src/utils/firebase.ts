import { initializeApp, getApps } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  getFirestore,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import type {
  CustomerUser,
  DeliveryArea,
  LandingPageConfig,
  Order,
  OrderStatus,
  PaymentMethod,
  Product,
  SiteSettings,
} from '../types';

export const ADMIN_FIREBASE_EMAIL = 'shamimrez22@gmail.com';

const app = getApps().length > 0 ? getApps()[0] : initializeApp(firebaseConfig);
// Pass explicit firestoreDatabaseId so the app talks to the provisioned Enterprise database
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);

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

let connectionTested = false;
export async function testFirestoreConnection(): Promise<void> {
  if (connectionTested) return;
  connectionTested = true;
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

// Kick off connectivity check once at boot
if (typeof window !== 'undefined') {
  void testFirestoreConnection();
}

export function sanitizeFirestoreId(raw: string): string {
  const cleaned = String(raw || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 128);
  return cleaned || `doc-${Date.now()}`;
}

function clampString(val: unknown, maxLen: number): string {
  return String(val ?? '').trim().slice(0, maxLen);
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

export async function signInAdminWithGoogle(): Promise<User> {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  const cred = await signInWithPopup(auth, provider);
  return cred.user;
}

export async function signOutAdminFromFirebase(): Promise<void> {
  await signOut(auth);
}

export function subscribeFirebaseAuth(callback: (user: User | null) => void): Unsubscribe {
  return onAuthStateChanged(auth, callback);
}

export async function saveProductToFirestore(product: Product): Promise<boolean> {
  if (!isVerifiedFirebaseAdmin(auth.currentUser)) return false;
  const docId = sanitizeFirestoreId(product.id);
  const path = `products/${docId}`;
  const payload: Record<string, unknown> = {
    id: docId,
    sku: clampString(product.sku || `SS-${docId.slice(-4)}`, 80) || 'SS-ITEM',
    name: clampString(product.name, 240) || 'PRODUCT',
    category: clampString(product.category, 100) || 'GENERAL',
    price: Math.max(0, Math.min(100000000, Number(product.price) || 0)),
    stock: Math.max(0, Math.min(10000000, Number(product.stock) || 0)),
    image: sanitizeImageForFirestore(product.image),
    updatedAt: serverTimestamp(),
  };

  if (product.postId && product.postId.trim()) {
    payload.postId = clampString(product.postId, 80);
  }
  if (product.nameEn) payload.nameEn = clampString(product.nameEn, 240);
  if (typeof product.discountPercent === 'number') {
    payload.discountPercent = Math.max(0, Math.min(99, product.discountPercent));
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
    const safeGallery = product.gallery
      .map((u) => sanitizeImageForFirestore(u))
      .filter(Boolean)
      .slice(0, 8);
    if (safeGallery.length > 0 && safeGallery.join('').length <= 580000) {
      payload.gallery = safeGallery;
    }
  }
  if (product.variants?.length) payload.variants = sanitizeStringList(product.variants, 24, 80);
  if (product.tags?.length) payload.tags = sanitizeStringList(product.tags, 20, 60);
  if (typeof product.featured === 'boolean') payload.featured = product.featured;
  if (typeof product.rating === 'number') {
    payload.rating = Math.max(0, Math.min(5, product.rating));
  }
  if (product.vendorId) payload.vendorId = clampString(product.vendorId, 80);
  if (product.createdAt) payload.createdAt = clampString(product.createdAt, 60);

  try {
    await setDoc(doc(db, 'products', docId), payload, { merge: false });
    return true;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteProductFromFirestore(productId: string): Promise<boolean> {
  if (!isVerifiedFirebaseAdmin(auth.currentUser)) return false;
  const docId = sanitizeFirestoreId(productId);
  const path = `products/${docId}`;
  try {
    await deleteDoc(doc(db, 'products', docId));
    return true;
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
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

  if (lp.subheadline) payload.subheadline = clampString(lp.subheadline, 600);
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

  try {
    await setDoc(doc(db, 'landingPages', docId), payload, { merge: false });
    return true;
  } catch (error) {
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
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function saveSiteSettingsToFirestore(settings: SiteSettings): Promise<boolean> {
  if (!isVerifiedFirebaseAdmin(auth.currentUser)) return false;
  const path = 'siteSettings/global';
  const payload: Record<string, unknown> = {
    siteName: clampString(settings.siteName, 120) || 'SS SMART DELIVERY',
    siteNameEn: clampString(settings.siteNameEn, 120),
    tagline: clampString(settings.tagline, 200),
    phone: clampString(settings.phone, 40),
    whatsapp: clampString(settings.whatsapp, 40),
    email: clampString(settings.email, 160),
    address: clampString(settings.address, 300),
    showNoticeBar: Boolean(settings.showNoticeBar),
    announcementBadge: clampString(settings.announcementBadge, 40),
    announcementTopEnabled: Boolean(settings.announcementTopEnabled),
    announcementTopText: clampString(settings.announcementTopText, 600),
    announcementMiddleEnabled: Boolean(settings.announcementMiddleEnabled),
    announcementMiddleText: clampString(settings.announcementMiddleText, 600),
    announcementBottomEnabled: Boolean(settings.announcementBottomEnabled),
    announcementBottomText: clampString(settings.announcementBottomText, 600),
    primaryColor: clampString(settings.primaryColor, 30),
    gridCols: Math.max(2, Math.min(6, Number(settings.gridCols) || 6)),
    freeDeliveryThreshold: Math.max(0, Number(settings.freeDeliveryThreshold) || 0),
    dhakaDeliveryCharge: Math.max(0, Number(settings.dhakaDeliveryCharge) || 0),
    outsideDeliveryCharge: Math.max(0, Number(settings.outsideDeliveryCharge) || 0),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'siteSettings', 'global'), payload, { merge: false });
    return true;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

function mapDocToProduct(data: Record<string, unknown>): Product {
  return {
    id: String(data.id || ''),
    sku: String(data.sku || ''),
    postId: typeof data.postId === 'string' && data.postId.trim() ? data.postId.trim() : undefined,
    name: String(data.name || ''),
    nameEn: String(data.nameEn || data.name || ''),
    category: String(data.category || ''),
    price: Number(data.price) || 0,
    discountPercent: typeof data.discountPercent === 'number' ? data.discountPercent : undefined,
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
  };
}

export async function loadProductsFromFirestore(): Promise<Product[]> {
  const path = 'products';
  try {
    const q = query(collection(db, path), where('id', '!=', ''), limit(250));
    const snap = await getDocs(q);
    return snap.docs.map((d) => mapDocToProduct(d.data() as Record<string, unknown>));
  } catch {
    return [];
  }
}

export function subscribeLiveProductsFromFirestore(
  onUpdate: (products: Product[]) => void
): Unsubscribe {
  const path = 'products';
  const q = query(collection(db, path), where('id', '!=', ''), limit(250));
  return onSnapshot(
    q,
    (snap) => {
      if (snap.empty) return;
      onUpdate(snap.docs.map((d) => mapDocToProduct(d.data() as Record<string, unknown>)));
    },
    (error) => {
      console.warn('Firestore products live listener skipped:', error.message);
    }
  );
}

export function subscribeLiveLandingPagesFromFirestore(
  onUpdate: (pages: LandingPageConfig[]) => void
): Unsubscribe {
  const path = 'landingPages';
  const q = query(collection(db, path), where('id', '!=', ''), limit(100));
  return onSnapshot(
    q,
    (snap) => {
      if (snap.empty) return;
      onUpdate(snap.docs.map((d) => mapDocToLandingPage(d.data() as Record<string, unknown>)));
    },
    (error) => {
      console.warn('Firestore landingPages live listener skipped:', error.message);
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
  const createdAt = typeof data.createdAt === 'string' ? data.createdAt : new Date().toISOString();
  return {
    id: String(data.id || ''),
    customerName: String(data.customerName || ''),
    customerPhone: String(data.customerPhone || ''),
    customerEmail: typeof data.customerEmail === 'string' ? data.customerEmail : undefined,
    address: String(data.address || ''),
    city: String(data.city || ''),
    deliveryArea,
    paymentMethod,
    transactionId: typeof data.transactionId === 'string' ? data.transactionId : undefined,
    couponCode: typeof data.couponCode === 'string' ? data.couponCode : undefined,
    discountAmount: Number(data.discountAmount) || 0,
    subtotal: Number(data.subtotal) || 0,
    deliveryCharge: Number(data.deliveryCharge) || 0,
    total: Number(data.total) || 0,
    status,
    items,
    note: typeof data.note === 'string' ? data.note : undefined,
    createdAt,
    updatedAt: typeof data.updatedAt === 'string' ? data.updatedAt : createdAt,
  };
}

function serializeOrderForFirestore(order: Order, includeOwnerUid: boolean): Record<string, unknown> {
  const docId = sanitizeFirestoreId(order.id);
  const safeItems = (order.items || []).slice(0, 40).map((item) => {
    const entry: Record<string, unknown> = {
      productId: clampString(item.productId || 'item', 80),
      sku: clampString(item.sku || 'SKU', 80),
      name: clampString(item.name || 'PRODUCT', 220),
      price: Math.max(0, Math.min(100000000, Number(item.price) || 0)),
      quantity: Math.max(1, Math.min(999, Math.floor(Number(item.quantity) || 1))),
      image: sanitizeImageForFirestore(item.image),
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
    return true;
  } catch (error) {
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

export function subscribeAdminOrdersFromFirestore(
  onUpdate: (orders: Order[]) => void
): Unsubscribe {
  const q = query(collection(db, 'orders'), where('id', '!=', ''), limit(250));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => mapDocToOrder(d.data() as Record<string, unknown>))
        .sort((a, b) => (Date.parse(b.createdAt) || 0) - (Date.parse(a.createdAt) || 0));
      onUpdate(list);
    },
    (error) => {
      console.warn('Firestore admin orders listener skipped:', error.message);
    }
  );
}

export async function updateOrderInFirestore(order: Order): Promise<boolean> {
  if (!isVerifiedFirebaseAdmin(auth.currentUser)) return false;
  const docId = sanitizeFirestoreId(order.id);
  const path = `orders/${docId}`;
  try {
    const payload = serializeOrderForFirestore({ ...order, id: docId }, false);
    delete payload.userId;
    await setDoc(doc(db, 'orders', docId), payload, { merge: true });
    return true;
  } catch (error) {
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
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
