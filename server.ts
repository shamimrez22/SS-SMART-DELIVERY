import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';
import express from 'express';
import { GoogleGenAI } from '@google/genai';
import {
  bulkSupabaseOrders,
  deleteSupabaseOrder,
  deleteSupabasePaymentMessage,
  deleteSupabaseProduct,
  getSupabaseDatabaseReport,
  getSupabaseOffers,
  getSupabaseSettings,
  insertPublicSupabaseOrder,
  insertPublicSupabasePaymentMessage,
  isSupabaseAdminConfigured,
  isSupabaseConfigured,
  listSupabaseCategories,
  listSupabaseCoupons,
  listSupabaseLandingPages,
  listSupabaseOrders,
  listSupabasePaymentMessages,
  listSupabaseProducts,
  pingSupabaseKeepAlive,
  replaceSupabaseCategories,
  replaceSupabaseCoupons,
  replaceSupabaseLandingPages,
  replaceSupabaseProducts,
  saveSupabaseOffers,
  saveSupabaseSettings,
  upsertSupabaseOrder,
  upsertSupabasePaymentMessage,
  upsertSupabaseProduct,
} from './src/lib/supabaseDb.ts';
import { isCloudSqlConfigured } from './src/db/index.ts';
import {
  deleteProductFromCloudSql,
  getCloudSqlSummary,
  getMediaAssetById,
  listOrdersFromCloudSql,
  listProductsFromCloudSql,
  saveMediaAssetFromDataUrl,
  upsertOrderInCloudSql,
  upsertProductInCloudSql,
  upsertUserFromFirebase,
} from './src/db/storeRepo.ts';
import { isDecodedFirebaseAdmin, tryVerifyFirebaseToken } from './src/middleware/auth.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

// Persistent server-side JSON store for cross-browser orders, landing pages, products & settings.
// Admin credentials are stored separately in admin-auth.json using salted scrypt hashes.
const DATA_DIR = path.resolve(__dirname, 'data');
const STORE_DB_FILE = path.join(DATA_DIR, 'store-db.json');
const ADMIN_AUTH_FILE = path.join(DATA_DIR, 'admin-auth.json');

type OrderStatus = 'Pending' | 'Processing' | 'Delivered' | 'Canceled';
type DeliveryArea = 'dhaka' | 'outside';
type PaymentMethod = 'cod' | 'bkash' | 'nagad' | 'card';

interface StoredOrderItem {
  productId: string;
  sku: string;
  name: string;
  variant?: string;
  price: number;
  quantity: number;
  image: string;
}

interface StoredOrder {
  id: string;
  customerName: string;
  customerPhone: string;
  customerEmail?: string;
  address: string;
  city: string;
  deliveryArea: DeliveryArea;
  paymentMethod: PaymentMethod;
  paymentSenderNumber?: string;
  transactionId?: string;
  couponCode?: string;
  discountAmount: number;
  subtotal: number;
  deliveryCharge: number;
  total: number;
  status: OrderStatus;
  items: StoredOrderItem[];
  note?: string;
  userId?: string;
  createdAt: string;
  updatedAt: string;
}

interface StoredCustomerUser {
  id: string;
  name: string;
  phone: string;
  phoneKey: string;
  email: string;
  emailKey: string;
  city: string;
  address: string;
  passwordHash: string;
  createdAt: string;
  updatedAt: string;
}

interface StoredLandingPage {
  id: string;
  slug: string;
  headline: string;
  subheadline: string;
  productId: string;
  mainImage?: string;
  relatedCategory?: string;
  relatedProductIds?: string[];
  offerPrice: number;
  regularPrice: number;
  badgeText: string;
  highlights: string[];
  ctaText: string;
  active: boolean;
  createdAt: string;
}

interface StoredTrackingStat {
  slug: string;
  headline: string;
  visits: number;
  orders: number;
  exits: number;
  revenue: number;
  lastActivity: string;
}

interface StoredTrackingEvent {
  id: string;
  slug: string;
  headline: string;
  type: 'visit' | 'order' | 'exit';
  amount?: number;
  createdAt: string;
}

interface StoredTrackingSummary {
  perPage: Record<string, StoredTrackingStat>;
  recentEvents: StoredTrackingEvent[];
}

interface ServerStoreDB {
  orders: StoredOrder[];
  landingPages: StoredLandingPage[];
  products: Record<string, unknown>[];
  categories?: Record<string, unknown>[];
  coupons?: Record<string, unknown>[];
  offers?: Record<string, unknown> | null;
  settings?: Record<string, unknown> | null;
  tracking?: StoredTrackingSummary;
}

const CUSTOMER_USERS_FILE = path.join(DATA_DIR, 'customer-users.json');

const VALID_STATUSES = new Set<OrderStatus>(['Pending', 'Processing', 'Delivered', 'Canceled']);
const VALID_AREAS = new Set<DeliveryArea>(['dhaka', 'outside']);
const VALID_PAYMENTS = new Set<PaymentMethod>(['cod', 'bkash', 'nagad', 'card']);

function isSafeImageSrc(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (
    /^\/(?!\/)/.test(trimmed) ||
    trimmed.startsWith('https://') ||
    trimmed.startsWith('http://') ||
    /^data:image\/(jpeg|jpg|png|webp|gif);base64,/i.test(trimmed)
  ) {
    return trimmed.slice(0, 2_000_000);
  }
  return '';
}

function sanitizeOrderItem(raw: unknown): StoredOrderItem | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  const qty = Math.min(999, Math.max(1, Math.floor(Number(o.quantity) || 1)));
  const price = Math.max(0, Number.isFinite(Number(o.price)) ? Number(o.price) : 0);
  return {
    productId: String(o.productId || 'item').slice(0, 80),
    sku: String(o.sku || 'SKU').slice(0, 80),
    name: String(o.name || 'PRODUCT').slice(0, 220),
    variant: o.variant ? String(o.variant).slice(0, 80) : undefined,
    price,
    quantity: qty,
    image: isSafeImageSrc(o.image),
  };
}

function generateServerOrderId(): string {
  const year = new Date().getFullYear();
  const num = Math.floor(1000 + crypto.randomInt(0, 9000));
  return `BT-${year}-${num}`;
}

function sanitizeIncomingOrder(raw: unknown, forcePending = true): StoredOrder | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  const customerName = String(o.customerName || '').trim().slice(0, 140);
  const customerPhone = String(o.customerPhone || '').trim().slice(0, 40);
  const address = String(o.address || '').trim().slice(0, 400);
  if (!customerName || !customerPhone || !address) return null;

  const rawItems = Array.isArray(o.items) ? o.items.slice(0, 60) : [];
  const items = rawItems.map(sanitizeOrderItem).filter((x): x is StoredOrderItem => x !== null);
  if (items.length === 0) return null;

  const computedSubtotal = items.reduce((sum, i) => sum + i.price * i.quantity, 0);
  const subtotal = Math.max(0, Number.isFinite(Number(o.subtotal)) ? Number(o.subtotal) : computedSubtotal);
  const discountAmount = Math.max(0, Number.isFinite(Number(o.discountAmount)) ? Number(o.discountAmount) : 0);
  const deliveryCharge = Math.max(0, Number.isFinite(Number(o.deliveryCharge)) ? Number(o.deliveryCharge) : 0);
  const rawTotal = Number(o.total);
  const discountedTotal = Math.max(0, subtotal - discountAmount + deliveryCharge);
  const preDiscountedTotal = Math.max(0, subtotal + deliveryCharge);
  const total =
    Number.isFinite(rawTotal) && Math.abs(rawTotal - preDiscountedTotal) < 0.01
      ? preDiscountedTotal
      : discountedTotal;

  const area = VALID_AREAS.has(o.deliveryArea as DeliveryArea) ? (o.deliveryArea as DeliveryArea) : 'dhaka';
  const payment = VALID_PAYMENTS.has(o.paymentMethod as PaymentMethod)
    ? (o.paymentMethod as PaymentMethod)
    : 'cod';
  const status =
    !forcePending && VALID_STATUSES.has(o.status as OrderStatus)
      ? (o.status as OrderStatus)
      : 'Pending';

  const rawId = typeof o.id === 'string' ? o.id.trim().replace(/[^a-zA-Z0-9-_]/g, '').slice(0, 40) : '';
  const now = new Date().toISOString();

  return {
    id: rawId || generateServerOrderId(),
    customerName,
    customerPhone,
    customerEmail: o.customerEmail ? String(o.customerEmail).trim().slice(0, 160) : undefined,
    address,
    city: String(o.city || (area === 'dhaka' ? 'DHAKA' : 'BANGLADESH')).trim().slice(0, 80),
    deliveryArea: area,
    paymentMethod: payment,
    paymentSenderNumber: o.paymentSenderNumber
      ? String(o.paymentSenderNumber).trim().slice(0, 40)
      : undefined,
    transactionId: o.transactionId ? String(o.transactionId).trim().slice(0, 80) : undefined,
    couponCode: o.couponCode ? String(o.couponCode).trim().slice(0, 40) : undefined,
    discountAmount,
    subtotal,
    deliveryCharge,
    total,
    status,
    items,
    note: o.note ? String(o.note).trim().slice(0, 500) : undefined,
    createdAt: typeof o.createdAt === 'string' && !Number.isNaN(Date.parse(o.createdAt)) ? o.createdAt : now,
    updatedAt: now,
  };
}

function sanitizeLandingPage(raw: unknown): StoredLandingPage | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  const headline = String(o.headline || '').trim().slice(0, 260);
  const slug = String(o.slug || '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
  if (!headline || !slug) return null;
  const highlights = Array.isArray(o.highlights)
    ? o.highlights.slice(0, 16).map((h) => String(h).trim().slice(0, 200)).filter(Boolean)
    : [];
  const relatedProductIds = Array.isArray(o.relatedProductIds)
    ? o.relatedProductIds.slice(0, 8).map((id) => String(id).trim().slice(0, 120)).filter(Boolean)
    : undefined;
  return {
    id: String(o.id || `lp-${Date.now()}`).slice(0, 80),
    slug,
    headline,
    subheadline: String(o.subheadline || '').trim().slice(0, 1300),
    productId: String(o.productId || '').slice(0, 80),
    mainImage:
      typeof o.mainImage === 'string' && o.mainImage.trim()
        ? isSafeImageSrc(o.mainImage.trim()) || undefined
        : undefined,
    relatedCategory:
      typeof o.relatedCategory === 'string' && o.relatedCategory.trim()
        ? o.relatedCategory.trim().slice(0, 100)
        : undefined,
    relatedProductIds: relatedProductIds && relatedProductIds.length > 0 ? relatedProductIds : undefined,
    offerPrice: Math.max(0, Number.isFinite(Number(o.offerPrice)) ? Number(o.offerPrice) : 0),
    regularPrice: Math.max(0, Number.isFinite(Number(o.regularPrice)) ? Number(o.regularPrice) : 0),
    badgeText: String(o.badgeText || 'SPECIAL OFFER').trim().slice(0, 120),
    highlights,
    ctaText: String(o.ctaText || 'ORDER NOW').trim().slice(0, 120),
    active: o.active !== false,
    createdAt: typeof o.createdAt === 'string' ? o.createdAt : new Date().toISOString(),
  };
}

function loadStoreDB(): ServerStoreDB {
  try {
    if (!fs.existsSync(STORE_DB_FILE)) {
      return {
        orders: [],
        landingPages: [],
        products: [],
        categories: [],
        coupons: [],
        offers: null,
        settings: null,
      };
    }
    const raw = fs.readFileSync(STORE_DB_FILE, 'utf8');
    const parsed = JSON.parse(raw) as Partial<ServerStoreDB>;
    return {
      orders: Array.isArray(parsed.orders) ? parsed.orders : [],
      landingPages: Array.isArray(parsed.landingPages) ? parsed.landingPages : [],
      products: Array.isArray(parsed.products) ? parsed.products : [],
      categories: Array.isArray(parsed.categories) ? parsed.categories : [],
      coupons: Array.isArray(parsed.coupons) ? parsed.coupons : [],
      offers: parsed.offers && typeof parsed.offers === 'object' ? parsed.offers : null,
      settings: parsed.settings && typeof parsed.settings === 'object' ? parsed.settings : null,
      tracking: parsed.tracking,
    };
  } catch {
    return {
      orders: [],
      landingPages: [],
      products: [],
      categories: [],
      coupons: [],
      offers: null,
      settings: null,
    };
  }
}

let storeDB: ServerStoreDB = loadStoreDB();
let persistTimer: ReturnType<typeof setTimeout> | null = null;
let persistInFlight = false;
let persistPending = false;

async function flushStoreDB(): Promise<void> {
  if (persistInFlight) {
    persistPending = true;
    return;
  }
  persistInFlight = true;
  try {
    await fs.promises.mkdir(DATA_DIR, { recursive: true });
    const tmpFile = `${STORE_DB_FILE}.tmp`;
    await fs.promises.writeFile(tmpFile, JSON.stringify(storeDB), 'utf8');
    await fs.promises.rename(tmpFile, STORE_DB_FILE);
  } catch (err) {
    console.error('Failed to persist store DB:', err);
  } finally {
    persistInFlight = false;
    if (persistPending) {
      persistPending = false;
      void flushStoreDB();
    }
  }
}

function persistStoreDB(): void {
  if (persistTimer) return;
  persistTimer = setTimeout(() => {
    persistTimer = null;
    void flushStoreDB();
  }, 20);
}

// Shared server-side Gemini client (never exposed to browser)
function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error('GEMINI_API_KEY_MISSING');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

// Server-side admin username/password & session management (salted scrypt + in-memory Bearer tokens)
interface AdminAuthRecord {
  username: string;
  passwordHash: string;
  updatedAt: string;
}

const activeSessions = new Map<string, number>();
const SESSION_TTL_MS = 12 * 60 * 60 * 1000;

function hashPasscode(passcode: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(passcode, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPasscodeHash(passcode: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  const derived = crypto.scryptSync(passcode, salt, 64);
  const keyBuf = Buffer.from(keyHex, 'hex');
  if (derived.length !== keyBuf.length) return false;
  return crypto.timingSafeEqual(derived, keyBuf);
}

function safeCompareStrings(a: string, b: string): boolean {
  const bufA = crypto.createHash('sha256').update(a).digest();
  const bufB = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(bufA, bufB);
}

function persistAdminAuth(record: AdminAuthRecord): void {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const tmpFile = `${ADMIN_AUTH_FILE}.tmp`;
    fs.writeFileSync(tmpFile, JSON.stringify(record), 'utf8');
    fs.renameSync(tmpFile, ADMIN_AUTH_FILE);
  } catch (err) {
    console.error('Failed to persist admin auth:', err);
  }
}

function loadAdminAuth(): AdminAuthRecord {
  try {
    if (fs.existsSync(ADMIN_AUTH_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(ADMIN_AUTH_FILE, 'utf8')) as Partial<AdminAuthRecord>;
      if (parsed.username && parsed.passwordHash) {
        return {
          username: String(parsed.username).trim(),
          passwordHash: String(parsed.passwordHash),
          updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : new Date().toISOString(),
        };
      }
    }
  } catch {
    // Re-bootstrap safely below
  }
  const envPassword = (process.env.ADMIN_PASSWORD || process.env.ADMIN_PASSCODE || '').trim();
  const envUsername = (process.env.ADMIN_USERNAME || '').trim();
  if (envPassword && envUsername) {
    const record: AdminAuthRecord = {
      username: envUsername,
      passwordHash: hashPasscode(envPassword),
      updatedAt: new Date().toISOString(),
    };
    persistAdminAuth(record);
    return record;
  }
  // Never bootstrap a weak hardcoded fallback password (e.g. 'SHAMIM' / '321').
  // Without explicit ADMIN_USERNAME + ADMIN_PASSWORD env vars, admin access requires
  // cryptographically verified Admin Gmail (shamimrez22@gmail.com) Firebase ID tokens.
  return {
    username: '',
    passwordHash: '',
    updatedAt: '',
  };
}

let adminAuthRecord: AdminAuthRecord = loadAdminAuth();

function getEnvPasscode(): string {
  return (process.env.ADMIN_PASSWORD || process.env.ADMIN_PASSCODE || '').trim();
}

function createSessionToken(): string {
  const token = crypto.randomBytes(32).toString('hex');
  activeSessions.set(token, Date.now() + SESSION_TTL_MS);
  return token;
}

function pruneExpiredSessions(): void {
  const now = Date.now();
  for (const [token, expiresAt] of activeSessions.entries()) {
    if (expiresAt <= now) {
      activeSessions.delete(token);
    }
  }
}

function extractBearerToken(req: express.Request): string | null {
  const auth = req.headers.authorization;
  if (!auth || !auth.startsWith('Bearer ')) return null;
  const token = auth.slice(7).trim();
  return token.length > 0 ? token : null;
}

async function requireAdminAuth(
  req: express.Request,
  res: express.Response,
  next: express.NextFunction
): Promise<void> {
  pruneExpiredSessions();
  const token = extractBearerToken(req);
  if (!token) {
    res.status(401).json({ error: 'ADMIN AUTHORIZATION REQUIRED. PLEASE SIGN IN AGAIN.' });
    return;
  }
  const expiresAt = activeSessions.get(token);
  if (expiresAt && expiresAt > Date.now()) {
    next();
    return;
  }
  if (expiresAt && expiresAt <= Date.now()) {
    activeSessions.delete(token);
  }
  const decoded = await tryVerifyFirebaseToken(token);
  if (decoded && isDecodedFirebaseAdmin(decoded)) {
    next();
    return;
  }
  res.status(401).json({ error: 'SESSION EXPIRED. PLEASE SIGN IN AGAIN.' });
}

// --- Customer Account Auth & Strict Per-User Isolation ---
const customerSessions = new Map<string, { userId: string; expiresAt: number }>();

function normalizePhoneKey(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  if (digits.length >= 10) return digits.slice(-10);
  return digits;
}

function normalizeEmailKey(email: string): string {
  return email.trim().toLowerCase();
}

function toPublicCustomer(u: StoredCustomerUser) {
  return {
    id: u.id,
    name: u.name,
    phone: u.phone,
    email: u.email,
    city: u.city,
    address: u.address,
    createdAt: u.createdAt,
  };
}

function loadCustomerUsers(): StoredCustomerUser[] {
  try {
    if (!fs.existsSync(CUSTOMER_USERS_FILE)) return [];
    const parsed = JSON.parse(fs.readFileSync(CUSTOMER_USERS_FILE, 'utf8'));
    return Array.isArray(parsed) ? (parsed as StoredCustomerUser[]) : [];
  } catch {
    return [];
  }
}

let customerUsers: StoredCustomerUser[] = loadCustomerUsers();
let customerPersistTimer: ReturnType<typeof setTimeout> | null = null;
let customerPersistInFlight = false;
let customerPersistPending = false;

async function flushCustomerUsers(): Promise<void> {
  if (customerPersistInFlight) {
    customerPersistPending = true;
    return;
  }
  customerPersistInFlight = true;
  try {
    await fs.promises.mkdir(DATA_DIR, { recursive: true });
    const tmpFile = `${CUSTOMER_USERS_FILE}.tmp`;
    await fs.promises.writeFile(tmpFile, JSON.stringify(customerUsers), 'utf8');
    await fs.promises.rename(tmpFile, CUSTOMER_USERS_FILE);
  } catch (err) {
    console.error('Failed to persist customer users:', err);
  } finally {
    customerPersistInFlight = false;
    if (customerPersistPending) {
      customerPersistPending = false;
      void flushCustomerUsers();
    }
  }
}

function persistCustomerUsers(): void {
  if (customerPersistTimer) return;
  customerPersistTimer = setTimeout(() => {
    customerPersistTimer = null;
    void flushCustomerUsers();
  }, 100);
}

function createCustomerSession(userId: string): string {
  const token = crypto.randomBytes(32).toString('hex');
  customerSessions.set(token, { userId, expiresAt: Date.now() + SESSION_TTL_MS });
  return token;
}

function getAuthenticatedCustomer(req: express.Request): StoredCustomerUser | null {
  const now = Date.now();
  for (const [tok, sess] of customerSessions.entries()) {
    if (sess.expiresAt <= now) customerSessions.delete(tok);
  }
  const token = extractBearerToken(req);
  if (!token) return null;
  const sess = customerSessions.get(token);
  if (!sess || sess.expiresAt <= now) {
    customerSessions.delete(token);
    return null;
  }
  return customerUsers.find((u) => u.id === sess.userId) || null;
}

function requireCustomerAuth(
  req: express.Request,
  res: express.Response,
  next: express.NextFunction
): void {
  const user = getAuthenticatedCustomer(req);
  if (!user) {
    res.status(401).json({ error: 'PLEASE SIGN IN TO ACCESS YOUR ACCOUNT.' });
    return;
  }
  (req as express.Request & { customerUser?: StoredCustomerUser }).customerUser = user;
  next();
}

function formatGeminiError(err: unknown): { status: number; message: string } {
  const raw = err instanceof Error ? err.message : String(err);
  if (raw === 'GEMINI_API_KEY_MISSING' || raw.includes('API_KEY_INVALID') || raw.includes('401')) {
    return {
      status: 503,
      message: 'SET GEMINI_API_KEY IN SETTINGS > SECRETS TO ENABLE SMART SEARCH AND SUPPORT.',
    };
  }
  if (raw.includes('RESOURCE_EXHAUSTED') || raw.includes('429')) {
    return {
      status: 429,
      message: 'USAGE LIMIT TEMPORARILY REACHED. PLEASE TRY AGAIN SHORTLY.',
    };
  }
  return {
    status: 502,
    message: 'SERVICE CONNECTION ERROR. PLEASE TRY AGAIN.',
  };
}

interface CatalogSummaryItem {
  id: string;
  sku: string;
  name: string;
  nameEn: string;
  category: string;
  price: number;
  discountPercent?: number;
  description: string;
  stock: number;
}

function sanitizeCatalog(raw: unknown): CatalogSummaryItem[] {
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, 40).map((item) => {
    const obj = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
    return {
      id: String(obj.id || '').slice(0, 64),
      sku: String(obj.sku || '').slice(0, 64),
      name: String(obj.name || '').slice(0, 140),
      nameEn: String(obj.nameEn || '').slice(0, 140),
      category: String(obj.category || '').slice(0, 80),
      price: Number.isFinite(Number(obj.price)) ? Number(obj.price) : 0,
      discountPercent: Number.isFinite(Number(obj.discountPercent)) ? Number(obj.discountPercent) : 0,
      description: String(obj.description || '').slice(0, 260),
      stock: Number.isFinite(Number(obj.stock)) ? Number(obj.stock) : 0,
    };
  });
}

function createRateLimiter(maxRequests: number, windowMs: number) {
  const hits = new Map<string, { count: number; resetAt: number }>();
  return (req: express.Request, res: express.Response, next: express.NextFunction): void => {
    const now = Date.now();
    if (hits.size > 5000) {
      for (const [key, entry] of hits.entries()) {
        if (entry.resetAt <= now) hits.delete(key);
      }
    }
    const forwarded = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
    const ip = forwarded || req.socket.remoteAddress || 'unknown';
    const current = hits.get(ip);
    if (!current || current.resetAt <= now) {
      hits.set(ip, { count: 1, resetAt: now + windowMs });
      next();
      return;
    }
    if (current.count >= maxRequests) {
      res.status(429).json({ error: 'অনেকবার চেষ্টা করা হয়েছে। অনুগ্রহ করে কিছুক্ষণ পর আবার চেষ্টা করুন।' });
      return;
    }
    current.count += 1;
    next();
  };
}

async function createServer(): Promise<void> {
  const app = express();
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    next();
  });
  const loginLimiter = createRateLimiter(15, 10 * 60 * 1000);
  const customerAuthLimiter = createRateLimiter(25, 10 * 60 * 1000);
  const orderSubmitLimiter = createRateLimiter(30, 5 * 60 * 1000);
  const trackOrderLimiter = createRateLimiter(30, 5 * 60 * 1000);
  const standardJson = express.json({ limit: '2mb' });
  const largeJson = express.json({ limit: '25mb' });

  // 1. Health check
  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      service: 'ss-smart-delivery',
      aiConfigured: Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY'),
      adminEnvConfigured: getEnvPasscode().length > 0,
      supabaseConfigured: isSupabaseConfigured(),
      supabaseAdminConfigured: isSupabaseAdminConfigured(),
      ordersCount: storeDB.orders.length,
      landingPagesCount: storeDB.landingPages.length,
      timestamp: new Date().toISOString(),
    });
  });

  // 1B. Supabase 7-day auto-pause keep-alive system
  // Automatically pings Supabase: (1) on server boot, (2) every 48h while running,
  // (3) lazily in the background on incoming traffic if >=48h passed since last ping.
  // Optional external monitor URL: GET /api/supabase/keepalive every 3 days.
  const KEEP_ALIVE_MIN_INTERVAL_MS = 48 * 60 * 60 * 1000;
  let lastKeepAliveAtMs = 0;
  let keepAliveInFlight = false;

  const runManagedSupabaseKeepAlive = async (force = false) => {
    if (!isSupabaseConfigured()) {
      return { ok: false, configured: false, skipped: false, lastPingAt: lastKeepAliveAtMs ? new Date(lastKeepAliveAtMs).toISOString() : null };
    }
    const now = Date.now();
    if (!force && (keepAliveInFlight || (lastKeepAliveAtMs > 0 && now - lastKeepAliveAtMs < KEEP_ALIVE_MIN_INTERVAL_MS))) {
      return {
        ok: true,
        configured: true,
        skipped: true,
        lastPingAt: lastKeepAliveAtMs ? new Date(lastKeepAliveAtMs).toISOString() : null,
      };
    }
    keepAliveInFlight = true;
    try {
      const result = await pingSupabaseKeepAlive();
      if (result.ok) {
        lastKeepAliveAtMs = Date.now();
      }
      return {
        ...result,
        skipped: false,
        lastPingAt: lastKeepAliveAtMs ? new Date(lastKeepAliveAtMs).toISOString() : null,
      };
    } finally {
      keepAliveInFlight = false;
    }
  };

  app.use((req, _res, next) => {
    if (
      isSupabaseConfigured() &&
      !keepAliveInFlight &&
      (lastKeepAliveAtMs === 0 || Date.now() - lastKeepAliveAtMs >= KEEP_ALIVE_MIN_INTERVAL_MS) &&
      req.path.startsWith('/api/store/')
    ) {
      void runManagedSupabaseKeepAlive(false);
    }
    next();
  });

  app.get('/api/supabase/keepalive', async (_req, res) => {
    const result = await runManagedSupabaseKeepAlive(true);
    res.status(result.ok || !result.configured ? 200 : 502).json({
      ...result,
      intervalHours: 48,
      timestamp: new Date().toISOString(),
    });
  });

  // 2. Public Storefront Sync Routes (backed by Supabase PostgreSQL with instant SSE broadcasts)
  app.get('/api/store/landing-pages', async (_req, res) => {
    const cached = getCachedStore<unknown[]>('landingPages');
    if (cached !== undefined) {
      res.json({ landingPages: cached });
      return;
    }
    try {
      if (isSupabaseConfigured()) {
        const rows = await listSupabaseLandingPages();
        if (rows.length > 0 || storeDB.landingPages.length === 0) {
          setCachedStore('landingPages', rows);
          res.json({ landingPages: rows });
          return;
        }
      }
      setCachedStore('landingPages', storeDB.landingPages);
      res.json({ landingPages: storeDB.landingPages });
    } catch (err) {
      console.error('GET /api/store/landing-pages error:', err);
      res.json({ landingPages: storeDB.landingPages });
    }
  });

  app.get('/api/store/landing-pages/:slug', async (req, res) => {
    const slug = String(req.params.slug || '').toLowerCase().trim();
    try {
      if (isSupabaseConfigured()) {
        const rows = await listSupabaseLandingPages();
        const foundSupa = rows.find((lp) => String(lp.slug || '').toLowerCase() === slug);
        if (foundSupa) {
          res.json({ landingPage: foundSupa });
          return;
        }
      }
      const found = storeDB.landingPages.find((lp) => lp.slug.toLowerCase() === slug);
      if (!found) {
        res.status(404).json({ error: 'LANDING PAGE NOT FOUND.' });
        return;
      }
      res.json({ landingPage: found });
    } catch (err) {
      console.error('GET /api/store/landing-pages/:slug error:', err);
      res.status(500).json({ error: 'DATABASE QUERY FAILED.' });
    }
  });

  // Short-lived in-memory cache (15s) for instant storefront loads on any PC/browser;
  // immediately invalidated whenever any admin update broadcasts via SSE.
  const STORE_CACHE_TTL_MS = 15_000;
  const storeReadCache = new Map<string, { value: unknown; expiresAt: number }>();
  const getCachedStore = <T>(key: string): T | undefined => {
    const entry = storeReadCache.get(key);
    if (!entry) return undefined;
    if (entry.expiresAt <= Date.now()) {
      storeReadCache.delete(key);
      return undefined;
    }
    return entry.value as T;
  };
  const setCachedStore = (key: string, value: unknown): void => {
    storeReadCache.set(key, { value, expiresAt: Date.now() + STORE_CACHE_TTL_MS });
  };
  const clearAllStoreCaches = (): void => {
    storeReadCache.clear();
  };

  // Real-time SSE client pool for instant cross-device updates across all storefront data
  const sseClients = new Set<express.Response>();
  const broadcastStoreEvent = (
    event:
      | 'settings'
      | 'products'
      | 'landingPages'
      | 'categories'
      | 'coupons'
      | 'offers'
      | 'ordersPing'
      | 'messagesPing',
    payload: unknown
  ) => {
    if (event !== 'ordersPing' && event !== 'messagesPing') {
      storeReadCache.delete(event);
    }
    if (sseClients.size === 0) return;
    const frame = `event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`;
    for (const client of sseClients) {
      try {
        client.write(frame);
      } catch {
        sseClients.delete(client);
      }
    }
  };

  app.get('/api/store/events', (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();
    res.write(': connected\n\n');
    sseClients.add(res);
    const keepAlive = setInterval(() => {
      try {
        res.write(': ping\n\n');
      } catch {
        clearInterval(keepAlive);
        sseClients.delete(res);
      }
    }, 25000);
    req.on('close', () => {
      clearInterval(keepAlive);
      sseClients.delete(res);
    });
  });

  app.get('/api/store/products', async (_req, res) => {
    const cached = getCachedStore<unknown[]>('products');
    if (cached !== undefined) {
      res.json({ products: cached });
      return;
    }
    try {
      if (isSupabaseConfigured()) {
        const rows = await listSupabaseProducts();
        if (rows.length > 0 || storeDB.products.length === 0) {
          setCachedStore('products', rows);
          res.json({ products: rows });
          return;
        }
      }
      setCachedStore('products', storeDB.products);
      res.json({ products: storeDB.products });
    } catch (err) {
      console.error('GET /api/store/products error:', err);
      res.json({ products: storeDB.products });
    }
  });

  app.get('/api/store/settings', async (_req, res) => {
    const cached = getCachedStore<Record<string, unknown> | null>('settings');
    if (cached !== undefined) {
      res.json({ settings: cached });
      return;
    }
    try {
      if (isSupabaseConfigured()) {
        const row = await getSupabaseSettings();
        if (row) {
          setCachedStore('settings', row);
          res.json({ settings: row });
          return;
        }
      }
      const fallback = storeDB.settings || null;
      setCachedStore('settings', fallback);
      res.json({ settings: fallback });
    } catch (err) {
      console.error('GET /api/store/settings error:', err);
      res.json({ settings: storeDB.settings || null });
    }
  });

  app.get('/api/store/categories', async (_req, res) => {
    const cached = getCachedStore<unknown[]>('categories');
    if (cached !== undefined) {
      res.json({ categories: cached });
      return;
    }
    try {
      if (isSupabaseConfigured()) {
        const rows = await listSupabaseCategories();
        if (rows.length > 0 || (storeDB.categories || []).length === 0) {
          setCachedStore('categories', rows);
          res.json({ categories: rows });
          return;
        }
      }
      const fallback = Array.isArray(storeDB.categories) ? storeDB.categories : [];
      setCachedStore('categories', fallback);
      res.json({ categories: fallback });
    } catch (err) {
      console.error('GET /api/store/categories error:', err);
      res.json({ categories: Array.isArray(storeDB.categories) ? storeDB.categories : [] });
    }
  });

  app.get('/api/store/coupons', async (_req, res) => {
    const cached = getCachedStore<unknown[]>('coupons');
    if (cached !== undefined) {
      res.json({ coupons: cached });
      return;
    }
    try {
      if (isSupabaseConfigured()) {
        const rows = await listSupabaseCoupons();
        if (rows.length > 0 || (storeDB.coupons || []).length === 0) {
          setCachedStore('coupons', rows);
          res.json({ coupons: rows });
          return;
        }
      }
      const fallback = Array.isArray(storeDB.coupons) ? storeDB.coupons : [];
      setCachedStore('coupons', fallback);
      res.json({ coupons: fallback });
    } catch (err) {
      console.error('GET /api/store/coupons error:', err);
      res.json({ coupons: Array.isArray(storeDB.coupons) ? storeDB.coupons : [] });
    }
  });

  app.get('/api/store/offers', async (_req, res) => {
    const cached = getCachedStore<Record<string, unknown> | null>('offers');
    if (cached !== undefined) {
      res.json({ offers: cached });
      return;
    }
    try {
      if (isSupabaseConfigured()) {
        const row = await getSupabaseOffers();
        if (row) {
          setCachedStore('offers', row);
          res.json({ offers: row });
          return;
        }
      }
      const fallback = storeDB.offers || null;
      setCachedStore('offers', fallback);
      res.json({ offers: fallback });
    } catch (err) {
      console.error('GET /api/store/offers error:', err);
      res.json({ offers: storeDB.offers || null });
    }
  });

  // Public payment verification submission (bKash / Nagad)
  app.post('/api/payment-messages', orderSubmitLimiter, standardJson, async (req, res) => {
    const raw = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    const senderNumber = String(raw.senderNumber || '').trim().slice(0, 40);
    const transactionId = String(raw.transactionId || '').trim().slice(0, 80);
    if (!senderNumber || !transactionId) {
      res.status(400).json({ error: 'SENDER NUMBER AND TRANSACTION ID ARE REQUIRED.' });
      return;
    }
    const now = new Date().toISOString();
    const clean = {
      id:
        typeof raw.id === 'string' && raw.id.trim()
          ? raw.id.trim().replace(/[^a-zA-Z0-9-_]/g, '').slice(0, 60)
          : `pm-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
      method: raw.method === 'nagad' ? 'nagad' : 'bkash',
      senderNumber,
      transactionId,
      ...(Number.isFinite(Number(raw.amount)) ? { amount: Math.max(0, Number(raw.amount)) } : {}),
      ...(typeof raw.customerName === 'string' && raw.customerName.trim()
        ? { customerName: raw.customerName.trim().slice(0, 140) }
        : {}),
      ...(typeof raw.orderId === 'string' && raw.orderId.trim()
        ? { orderId: raw.orderId.trim().slice(0, 80) }
        : {}),
      ...(typeof raw.note === 'string' && raw.note.trim() ? { note: raw.note.trim().slice(0, 500) } : {}),
      status: 'Unread',
      createdAt: typeof raw.createdAt === 'string' && raw.createdAt ? raw.createdAt : now,
      updatedAt: now,
    };
    try {
      if (isSupabaseConfigured()) {
        await insertPublicSupabasePaymentMessage(clean);
      }
      broadcastStoreEvent('messagesPing', { ts: Date.now() });
      res.status(201).json({ ok: true, message: clean });
    } catch (err) {
      console.error('POST /api/payment-messages error:', err);
      res.status(500).json({ error: 'FAILED TO SAVE PAYMENT MESSAGE.' });
    }
  });

  // 2B. Isolated Customer Account Auth (Sign Up, Sign In, Sign Out, Own Profile & Own Orders)
  app.post('/api/auth/signup', customerAuthLimiter, standardJson, (req, res) => {
    const name = typeof req.body?.name === 'string' ? req.body.name.trim().slice(0, 120) : '';
    const phone = typeof req.body?.phone === 'string' ? req.body.phone.trim().slice(0, 40) : '';
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().slice(0, 160) : '';
    const city = typeof req.body?.city === 'string' ? req.body.city.trim().slice(0, 80) : '';
    const address = typeof req.body?.address === 'string' ? req.body.address.trim().slice(0, 300) : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    if (!name) {
      res.status(400).json({ error: 'আপনার পূর্ণ নাম লিখুন।' });
      return;
    }
    const phoneKey = normalizePhoneKey(phone);
    const emailKey = normalizeEmailKey(email);
    if (phoneKey.length < 10 && !emailKey) {
      res.status(400).json({ error: 'সঠিক মোবাইল নম্বর বা ইমেইল দিন।' });
      return;
    }
    if (password.length < 6) {
      res.status(400).json({ error: 'পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে।' });
      return;
    }

    const dupPhone = phoneKey.length >= 10 && customerUsers.some((u) => u.phoneKey === phoneKey);
    if (dupPhone) {
      res.status(409).json({ error: 'এই মোবাইল নম্বর দিয়ে আগেই অ্যাকাউন্ট খোলা আছে। অনুগ্রহ করে লগইন করুন।' });
      return;
    }
    const dupEmail = Boolean(emailKey) && customerUsers.some((u) => u.emailKey && u.emailKey === emailKey);
    if (dupEmail) {
      res.status(409).json({ error: 'এই ইমেইল দিয়ে আগেই অ্যাকাউন্ট খোলা আছে। অনুগ্রহ করে লগইন করুন।' });
      return;
    }

    const now = new Date().toISOString();
    const user: StoredCustomerUser = {
      id: `usr-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`,
      name,
      phone,
      phoneKey,
      email,
      emailKey,
      city,
      address,
      passwordHash: hashPasscode(password),
      createdAt: now,
      updatedAt: now,
    };
    customerUsers.push(user);
    persistCustomerUsers();

    const token = createCustomerSession(user.id);
    res.status(201).json({ ok: true, token, user: toPublicCustomer(user) });
  });

  app.post('/api/auth/login', customerAuthLimiter, standardJson, (req, res) => {
    const identifier = typeof req.body?.identifier === 'string' ? req.body.identifier.trim() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    if (!identifier || !password) {
      res.status(400).json({ error: 'মোবাইল নম্বর/ইমেইল ও পাসওয়ার্ড লিখুন।' });
      return;
    }
    const phoneKey = normalizePhoneKey(identifier);
    const emailKey = normalizeEmailKey(identifier);
    const user = customerUsers.find(
      (u) =>
        (emailKey && u.emailKey && u.emailKey === emailKey) ||
        (phoneKey.length >= 10 && u.phoneKey && u.phoneKey === phoneKey)
    );
    if (!user || !verifyPasscodeHash(password, user.passwordHash)) {
      res.status(401).json({ error: 'মোবাইল/ইমেইল অথবা পাসওয়ার্ড সঠিক নয়।' });
      return;
    }
    const token = createCustomerSession(user.id);
    res.json({ ok: true, token, user: toPublicCustomer(user) });
  });

  app.post('/api/auth/logout', (req, res) => {
    const token = extractBearerToken(req);
    if (token) customerSessions.delete(token);
    res.json({ ok: true });
  });

  app.get('/api/auth/me', requireCustomerAuth, (req, res) => {
    const user = (req as express.Request & { customerUser: StoredCustomerUser }).customerUser;
    res.json({ ok: true, user: toPublicCustomer(user) });
  });

  app.put('/api/auth/profile', requireCustomerAuth, standardJson, (req, res) => {
    const user = (req as express.Request & { customerUser: StoredCustomerUser }).customerUser;
    const name = typeof req.body?.name === 'string' ? req.body.name.trim().slice(0, 120) : user.name;
    const phone = typeof req.body?.phone === 'string' ? req.body.phone.trim().slice(0, 40) : user.phone;
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().slice(0, 160) : user.email;
    const city = typeof req.body?.city === 'string' ? req.body.city.trim().slice(0, 80) : user.city;
    const address = typeof req.body?.address === 'string' ? req.body.address.trim().slice(0, 300) : user.address;

    const phoneKey = normalizePhoneKey(phone);
    const emailKey = normalizeEmailKey(email);
    if (
      phoneKey.length >= 10 &&
      customerUsers.some((u) => u.id !== user.id && u.phoneKey === phoneKey)
    ) {
      res.status(409).json({ error: 'এই মোবাইল নম্বরটি অন্য অ্যাকাউন্টে ব্যবহৃত হচ্ছে।' });
      return;
    }
    if (
      emailKey &&
      customerUsers.some((u) => u.id !== user.id && u.emailKey && u.emailKey === emailKey)
    ) {
      res.status(409).json({ error: 'এই ইমেইলটি অন্য অ্যাকাউন্টে ব্যবহৃত হচ্ছে।' });
      return;
    }

    user.name = name || user.name;
    user.phone = phone;
    user.phoneKey = phoneKey;
    user.email = email;
    user.emailKey = emailKey;
    user.city = city;
    user.address = address;
    user.updatedAt = new Date().toISOString();
    persistCustomerUsers();
    res.json({ ok: true, user: toPublicCustomer(user) });
  });

  app.get('/api/auth/my-orders', requireCustomerAuth, (req, res) => {
    const user = (req as express.Request & { customerUser: StoredCustomerUser }).customerUser;
    // Strict ownership filter: ONLY return orders created by this exact account
    const ownOrders = storeDB.orders.filter((o) => o.userId === user.id);
    res.json({ ok: true, orders: ownOrders });
  });

  // 3. Public Order Submission Route (Checkout & Landing Pages from ANY browser/phone)
  app.post('/api/orders', orderSubmitLimiter, standardJson, async (req, res) => {
    const sanitized = sanitizeIncomingOrder(req.body, true);
    if (!sanitized) {
      res.status(400).json({ error: 'PLEASE PROVIDE VALID NAME, PHONE, ADDRESS AND ITEMS.' });
      return;
    }
    // Always stamp userId server-side from verified session token (never trust client body)
    const authedUser = getAuthenticatedCustomer(req);
    if (authedUser) {
      sanitized.userId = authedUser.id;
    }
    // Avoid duplicate ID collision if client retried the same order
    const existingIdx = storeDB.orders.findIndex((o) => o.id === sanitized.id);
    if (existingIdx >= 0) {
      res.status(200).json({ ok: true, order: storeDB.orders[existingIdx] });
      return;
    }
    storeDB.orders.unshift(sanitized);
    persistStoreDB();
    try {
      if (isSupabaseConfigured()) {
        await insertPublicSupabaseOrder(sanitized as unknown as Record<string, unknown>);
      }
    } catch (err) {
      console.error('POST /api/orders Supabase persist error:', err);
    }
    // Contentless ping only — zero customer PII exposed publicly
    broadcastStoreEvent('ordersPing', { ts: Date.now() });
    res.status(201).json({ ok: true, order: sanitized });
  });

  // 3b. Meta Conversions API (CAPI) Server-Side Event Route
  // Receives website events with matching event_id for deduplication against Browser Pixel.
  // Secret token stays strictly in process.env.META_CAPI_ACCESS_TOKEN (never exposed to browsers).
  const capiEventLimiter = createRateLimiter(60, 60 * 1000);
  const CAPI_ALLOWED_EVENTS = new Set([
    'PageView',
    'ViewContent',
    'AddToCart',
    'InitiateCheckout',
    'Purchase',
    'Search',
    'Contact',
  ]);
  const isDisallowedCapiSourceHost = (urlStr: string): boolean => {
    try {
      const parsed = new URL(urlStr);
      if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return true;
      const host = parsed.hostname.toLowerCase();
      return (
        !host ||
        host === 'localhost' ||
        host === '127.0.0.1' ||
        host === '0.0.0.0' ||
        host === '[::1]' ||
        host.endsWith('.run.app') ||
        host.endsWith('.googleusercontent.com') ||
        host.endsWith('.local') ||
        host.startsWith('ais-dev-') ||
        host.startsWith('ais-pre-')
      );
    } catch {
      return true;
    }
  };
  const sha256Hex = (value: string): string =>
    crypto.createHash('sha256').update(value, 'utf8').digest('hex');

  app.post('/api/meta-capi/event', capiEventLimiter, standardJson, async (req, res) => {
    const pixelId = String(process.env.META_PIXEL_ID || '').replace(/\D/g, '');
    const accessToken = String(process.env.META_CAPI_ACCESS_TOKEN || '').trim();
    if (!/^\d{5,25}$/.test(pixelId) || !accessToken) {
      res.status(503).json({ ok: false, configured: false });
      return;
    }

    const reqOrigin = String(req.headers.origin || '').replace(/\/+$/, '');
    const hostHeader = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
    const extraAllowed = String(process.env.META_CAPI_ALLOWED_ORIGINS || '')
      .split(',')
      .map((s) => s.trim().replace(/\/+$/, ''))
      .filter(Boolean);
    const allowedSet = new Set([
      ...(hostHeader ? [`https://${hostHeader}`, `http://${hostHeader}`] : []),
      ...extraAllowed,
    ]);
    if (reqOrigin && !allowedSet.has(reqOrigin)) {
      res.status(403).json({ ok: false, error: 'Origin not allowed' });
      return;
    }

    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const eventName = String((body as Record<string, unknown>).event_name || '').trim();
    const eventId = String((body as Record<string, unknown>).event_id || '').trim().slice(0, 120);
    const sourceUrl = String((body as Record<string, unknown>).event_source_url || '').trim().slice(0, 1000);
    if (!CAPI_ALLOWED_EVENTS.has(eventName) || !eventId || !sourceUrl || isDisallowedCapiSourceHost(sourceUrl)) {
      res.status(400).json({ ok: false, error: 'Invalid event payload' });
      return;
    }

    const rawCustom =
      (body as Record<string, unknown>).custom_data && typeof (body as Record<string, unknown>).custom_data === 'object'
        ? ((body as Record<string, unknown>).custom_data as Record<string, unknown>)
        : {};
    const customData: Record<string, unknown> = {};
    if (
      eventName === 'Purchase' ||
      eventName === 'InitiateCheckout' ||
      eventName === 'AddToCart' ||
      eventName === 'ViewContent'
    ) {
      const value = Math.round(Number(rawCustom.value || 0));
      if (!Number.isFinite(value) || value <= 0 || value > 50_000_000) {
        res.status(400).json({ ok: false, error: 'Invalid value' });
        return;
      }
      customData.value = value;
      customData.currency = 'BDT';
      customData.content_type = 'product';
      if (Array.isArray(rawCustom.content_ids)) {
        const ids = rawCustom.content_ids
          .map((x) => String(x || '').trim().slice(0, 80))
          .filter(Boolean)
          .slice(0, 50);
        if (ids.length) customData.content_ids = ids;
      }
      if (Array.isArray(rawCustom.contents)) {
        const contents = rawCustom.contents
          .slice(0, 50)
          .map((item) => {
            const rec = item && typeof item === 'object' ? (item as Record<string, unknown>) : {};
            const id = String(rec.id || '').trim().slice(0, 80);
            const qty = Math.max(1, Math.min(999, Math.round(Number(rec.quantity || 1))));
            const price = rec.item_price !== undefined ? Math.max(0, Math.round(Number(rec.item_price || 0))) : undefined;
            if (!id) return null;
            return price !== undefined ? { id, quantity: qty, item_price: price } : { id, quantity: qty };
          })
          .filter(Boolean);
        if (contents.length) customData.contents = contents;
      }
      if (eventName === 'Purchase') {
        if (!Array.isArray(customData.content_ids) || customData.content_ids.length === 0) {
          res.status(400).json({ ok: false, error: 'Missing order items' });
          return;
        }
        customData.order_id = String(rawCustom.order_id || eventId).trim().slice(0, 120);
      }
      if (typeof rawCustom.num_items === 'number' && Number.isFinite(rawCustom.num_items)) {
        customData.num_items = Math.max(1, Math.min(999, Math.round(rawCustom.num_items)));
      }
      if (typeof rawCustom.content_name === 'string' && rawCustom.content_name.trim()) {
        customData.content_name = rawCustom.content_name.trim().slice(0, 180);
      }
      if (typeof rawCustom.content_category === 'string' && rawCustom.content_category.trim()) {
        customData.content_category = rawCustom.content_category.trim().slice(0, 120);
      }
    } else if (eventName === 'Search' && typeof rawCustom.search_string === 'string') {
      customData.search_string = rawCustom.search_string.trim().slice(0, 120);
    } else if (typeof rawCustom.content_name === 'string' && rawCustom.content_name.trim()) {
      customData.content_name = rawCustom.content_name.trim().slice(0, 120);
    }

    const rawUser =
      (body as Record<string, unknown>).user_data && typeof (body as Record<string, unknown>).user_data === 'object'
        ? ((body as Record<string, unknown>).user_data as Record<string, unknown>)
        : {};
    const userData: Record<string, unknown> = {};
    const clientIp =
      String(req.headers['cf-connecting-ip'] || '').trim() ||
      String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() ||
      req.socket.remoteAddress ||
      '';
    if (clientIp) userData.client_ip_address = clientIp;
    const ua = String(req.headers['user-agent'] || '').slice(0, 500);
    if (ua) userData.client_user_agent = ua;
    if (typeof rawUser.fbp === 'string' && /^fb\.\d+\.\d+\.[A-Za-z0-9._-]+$/.test(rawUser.fbp.trim())) {
      userData.fbp = rawUser.fbp.trim().slice(0, 200);
    }
    if (typeof rawUser.fbc === 'string' && /^fb\.\d+\.\d+\.[A-Za-z0-9._-]+$/.test(rawUser.fbc.trim())) {
      userData.fbc = rawUser.fbc.trim().slice(0, 250);
    }
    const bnMap: Record<string, string> = { '০': '0', '১': '1', '২': '2', '৩': '3', '৪': '4', '৫': '5', '৬': '6', '৭': '7', '৮': '8', '৯': '9' };
    const phoneDigits = String(rawUser.phone || '')
      .replace(/[০-৯]/g, (c) => bnMap[c] || c)
      .replace(/\D/g, '');
    const localPhone =
      phoneDigits.startsWith('8801') && phoneDigits.length === 13
        ? phoneDigits.slice(2)
        : phoneDigits.startsWith('008801') && phoneDigits.length === 15
          ? phoneDigits.slice(4)
          : phoneDigits;
    if (/^01[3-9]\d{8}$/.test(localPhone) && !/^(\d)\1{7}$/.test(localPhone.slice(3))) {
      userData.ph = [sha256Hex(`88${localPhone}`)];
    }
    const emailNorm = String(rawUser.email || '').trim().toLowerCase();
    if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailNorm)) {
      userData.em = [sha256Hex(emailNorm)];
    }
    const fullName = String(rawUser.name || '').trim().toLowerCase().replace(/\s+/g, ' ');
    if (fullName) {
      const parts = fullName.split(' ');
      if (parts[0]) userData.fn = [sha256Hex(parts[0])];
      if (parts.length > 1) userData.ln = [sha256Hex(parts.slice(1).join(' '))];
    }
    const cityNorm = String(rawUser.city || '').trim().toLowerCase().replace(/[^a-z\u0980-\u09ff]/g, '');
    if (cityNorm) userData.ct = [sha256Hex(cityNorm)];
    userData.country = [sha256Hex('bd')];

    const metaBody: Record<string, unknown> = {
      data: [
        {
          event_name: eventName,
          event_time: Math.floor(Date.now() / 1000),
          event_id: eventId,
          event_source_url: sourceUrl,
          action_source: 'website',
          user_data: userData,
          custom_data: customData,
        },
      ],
    };
    const testCode = String(process.env.META_CAPI_TEST_EVENT_CODE || '').trim();
    if (testCode) metaBody.test_event_code = testCode;

    try {
      const endpoint = `https://graph.facebook.com/v21.0/${pixelId}/events?access_token=${encodeURIComponent(accessToken)}`;
      const metaRes = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(metaBody),
      });
      if (!metaRes.ok) {
        res.status(502).json({ ok: false, status: metaRes.status });
        return;
      }
      const metaJson = (await metaRes.json().catch(() => ({}))) as { events_received?: number };
      res.status(200).json({ ok: true, events_received: metaJson.events_received ?? 1 });
    } catch {
      res.status(502).json({ ok: false, error: 'Upstream error' });
    }
  });

  // Customer self-tracking route (strict exact ID or full 10-digit phone match)
  app.post('/api/orders/track', trackOrderLimiter, standardJson, (req, res) => {
    const raw = typeof req.body?.query === 'string' ? req.body.query.trim() : '';
    if (!raw || raw.length < 6) {
      res.json({ orders: [] });
      return;
    }
    const qLower = raw.toLowerCase();
    const digits = raw.replace(/\D/g, '');
    const matched = storeDB.orders
      .filter((o) => {
        if (o.id.toLowerCase() === qLower) return true;
        if (digits.length >= 10) {
          return o.customerPhone.replace(/\D/g, '').endsWith(digits.slice(-10));
        }
        return false;
      })
      .map((o) => ({
        id: o.id,
        customerName: o.customerName,
        city: o.city,
        status: o.status,
        total: o.total,
        subtotal: o.subtotal,
        discountAmount: o.discountAmount,
        deliveryCharge: o.deliveryCharge,
        paymentMethod: o.paymentMethod,
        items: o.items,
        createdAt: o.createdAt,
        updatedAt: o.updatedAt,
      }));
    res.json({ orders: matched });
  });

  // 4. Admin Auth Routes (Username + Password, editable live inside Admin Panel)
  app.get('/api/admin/status', (_req, res) => {
    const envEnabled = Boolean(getEnvPasscode() && adminAuthRecord.username && adminAuthRecord.passwordHash);
    res.json({
      configured: true,
      source: envEnabled ? 'credentials' : 'firebase-gmail',
    });
  });

  app.post('/api/admin/login', loginLimiter, standardJson, (req, res) => {
    const envEnabled = Boolean(getEnvPasscode() && adminAuthRecord.username && adminAuthRecord.passwordHash);
    if (!envEnabled) {
      res.status(403).json({
        error: 'PLEASE SIGN IN WITH YOUR AUTHORIZED ADMIN GMAIL AND PASSWORD.',
      });
      return;
    }

    const username = typeof req.body?.username === 'string' ? req.body.username.trim() : '';
    const password =
      typeof req.body?.password === 'string'
        ? req.body.password.trim()
        : typeof req.body?.passcode === 'string'
          ? req.body.passcode.trim()
          : '';

    if (!password) {
      res.status(400).json({ error: 'PLEASE ENTER YOUR USERNAME AND PASSWORD.' });
      return;
    }

    const userMatches = username
      ? safeCompareStrings(username.toLowerCase(), adminAuthRecord.username.toLowerCase())
      : false;
    const passMatches = verifyPasscodeHash(password, adminAuthRecord.passwordHash);

    if (!userMatches || !passMatches) {
      res.status(401).json({ error: 'INVALID USERNAME OR PASSWORD. PLEASE TRY AGAIN.' });
      return;
    }
    const token = createSessionToken();
    res.json({ ok: true, token, username: adminAuthRecord.username });
  });

  app.get('/api/admin/me', requireAdminAuth, (_req, res) => {
    res.json({ ok: true, username: adminAuthRecord.username });
  });

  app.post('/api/admin/credentials', requireAdminAuth, standardJson, (req, res) => {
    const currentPassword =
      typeof req.body?.currentPassword === 'string' ? req.body.currentPassword.trim() : '';
    const newUsername =
      typeof req.body?.newUsername === 'string' ? req.body.newUsername.trim() : '';
    const newPassword =
      typeof req.body?.newPassword === 'string' ? req.body.newPassword.trim() : '';

    if (!currentPassword || !verifyPasscodeHash(currentPassword, adminAuthRecord.passwordHash)) {
      res.status(401).json({ error: 'CURRENT PASSWORD IS INCORRECT.' });
      return;
    }
    if (newUsername && (newUsername.length < 3 || newUsername.length > 48)) {
      res.status(400).json({ error: 'USERNAME MUST BE 3 TO 48 CHARACTERS.' });
      return;
    }
    if (newPassword && (newPassword.length < 3 || newPassword.length > 128)) {
      res.status(400).json({ error: 'NEW PASSWORD MUST BE AT LEAST 3 CHARACTERS.' });
      return;
    }
    if (!newUsername && !newPassword) {
      res.status(400).json({ error: 'ENTER A NEW USERNAME OR PASSWORD TO UPDATE.' });
      return;
    }

    adminAuthRecord = {
      username: newUsername || adminAuthRecord.username,
      passwordHash: newPassword ? hashPasscode(newPassword) : adminAuthRecord.passwordHash,
      updatedAt: new Date().toISOString(),
    };
    persistAdminAuth(adminAuthRecord);
    res.json({ ok: true, username: adminAuthRecord.username });
  });

  app.post('/api/admin/settings', requireAdminAuth, standardJson, async (req, res) => {
    const raw = req.body?.settings;
    if (!raw || typeof raw !== 'object') {
      res.status(400).json({ error: 'INVALID SETTINGS PAYLOAD.' });
      return;
    }
    storeDB.settings = raw as Record<string, unknown>;
    persistStoreDB();
    try {
      if (isSupabaseAdminConfigured()) {
        await saveSupabaseSettings(storeDB.settings);
      }
      broadcastStoreEvent('settings', { settings: storeDB.settings });
      res.json({ ok: true, settings: storeDB.settings });
    } catch (err) {
      console.error('POST /api/admin/settings Supabase error:', err);
      res.status(500).json({ error: 'DATABASE SAVE FAILED.' });
    }
  });

  app.post('/api/admin/categories', requireAdminAuth, largeJson, async (req, res) => {
    const rawList = req.body?.categories;
    if (!Array.isArray(rawList)) {
      res.status(400).json({ error: 'INVALID CATEGORIES PAYLOAD.' });
      return;
    }
    storeDB.categories = rawList
      .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object')
      .map((item) => ({
        ...item,
        image: isSafeImageSrc(item.image),
        ...(item.promoBanner ? { promoBanner: isSafeImageSrc(item.promoBanner) } : {}),
      }));
    persistStoreDB();
    try {
      if (isSupabaseAdminConfigured()) {
        await replaceSupabaseCategories(storeDB.categories);
      }
      broadcastStoreEvent('categories', { categories: storeDB.categories });
      res.json({ ok: true, count: storeDB.categories.length });
    } catch (err) {
      console.error('POST /api/admin/categories Supabase error:', err);
      res.status(500).json({ error: 'DATABASE SAVE FAILED.' });
    }
  });

  app.post('/api/admin/coupons', requireAdminAuth, standardJson, async (req, res) => {
    const rawList = req.body?.coupons;
    if (!Array.isArray(rawList)) {
      res.status(400).json({ error: 'INVALID COUPONS PAYLOAD.' });
      return;
    }
    storeDB.coupons = rawList.filter(
      (item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object'
    );
    persistStoreDB();
    try {
      if (isSupabaseAdminConfigured()) {
        await replaceSupabaseCoupons(storeDB.coupons);
      }
      broadcastStoreEvent('coupons', { coupons: storeDB.coupons });
      res.json({ ok: true, count: storeDB.coupons.length });
    } catch (err) {
      console.error('POST /api/admin/coupons Supabase error:', err);
      res.status(500).json({ error: 'DATABASE SAVE FAILED.' });
    }
  });

  app.post('/api/admin/offers', requireAdminAuth, largeJson, async (req, res) => {
    const raw = req.body?.offers;
    if (!raw || typeof raw !== 'object') {
      res.status(400).json({ error: 'INVALID OFFERS PAYLOAD.' });
      return;
    }
    const obj = raw as Record<string, unknown>;
    const heroSlides = Array.isArray(obj.heroSlides)
      ? obj.heroSlides
          .filter((s): s is Record<string, unknown> => Boolean(s) && typeof s === 'object')
          .map((s) => ({ ...s, image: isSafeImageSrc(s.image) }))
      : [];
    storeDB.offers = { ...obj, heroSlides };
    persistStoreDB();
    try {
      if (isSupabaseAdminConfigured()) {
        await saveSupabaseOffers(storeDB.offers);
      }
      broadcastStoreEvent('offers', { offers: storeDB.offers });
      res.json({ ok: true, offers: storeDB.offers });
    } catch (err) {
      console.error('POST /api/admin/offers Supabase error:', err);
      res.status(500).json({ error: 'DATABASE SAVE FAILED.' });
    }
  });

  const TRACKING_RETENTION_MS = 24 * 60 * 60 * 1000;
  const MAX_TRACKING_EVENTS = 500;

  function pruneServerTracking(): boolean {
    const current = storeDB.tracking || { perPage: {}, recentEvents: [] };
    const cutoff = Date.now() - TRACKING_RETENTION_MS;
    const rawEvents = Array.isArray(current.recentEvents) ? current.recentEvents : [];
    const keptEvents = rawEvents.filter((evt) => {
      const ts = Date.parse(evt.createdAt);
      return Number.isFinite(ts) && ts >= cutoff;
    });

    const rebuilt: Record<string, StoredTrackingStat> = {};
    for (let i = keptEvents.length - 1; i >= 0; i -= 1) {
      const evt = keptEvents[i];
      if (!evt.slug) continue;
      const stat: StoredTrackingStat = rebuilt[evt.slug] || {
        slug: evt.slug,
        headline: evt.headline || evt.slug,
        visits: 0,
        orders: 0,
        exits: 0,
        revenue: 0,
        lastActivity: evt.createdAt,
      };
      if (evt.headline) stat.headline = evt.headline;
      if (evt.type === 'visit') stat.visits += 1;
      if (evt.type === 'order') {
        stat.orders += 1;
        stat.revenue += Math.max(0, Number(evt.amount) || 0);
      }
      if (evt.type === 'exit') stat.exits += 1;
      stat.lastActivity = evt.createdAt;
      rebuilt[evt.slug] = stat;
    }

    const prevPageCount = current.perPage ? Object.keys(current.perPage).length : 0;
    const changed =
      keptEvents.length !== rawEvents.length ||
      prevPageCount !== Object.keys(rebuilt).length;

    storeDB.tracking = {
      perPage: rebuilt,
      recentEvents: keptEvents.slice(0, MAX_TRACKING_EVENTS),
    };
    return changed;
  }

  // Landing page visitor / order / exit tracking (supports sendBeacon text/plain)
  app.post(
    '/api/tracking/event',
    express.text({ type: 'text/plain', limit: '4kb' }),
    standardJson,
    (req, res) => {
      let body: Record<string, unknown> = {};
      if (typeof req.body === 'string') {
        try {
          body = JSON.parse(req.body) as Record<string, unknown>;
        } catch {
          body = {};
        }
      } else if (req.body && typeof req.body === 'object') {
        body = req.body as Record<string, unknown>;
      }

      const slug = typeof body.slug === 'string' ? body.slug.trim().slice(0, 120) : '';
      const headline = typeof body.headline === 'string' ? body.headline.trim().slice(0, 200) : slug;
      const type = body.type;
      if (!slug || (type !== 'visit' && type !== 'order' && type !== 'exit')) {
        res.status(400).json({ error: 'INVALID TRACKING EVENT.' });
        return;
      }

      if (!storeDB.tracking) {
        storeDB.tracking = { perPage: {}, recentEvents: [] };
      }

      const now = new Date().toISOString();
      const amount = type === 'order' ? Math.max(0, Number(body.amount) || 0) : 0;
      storeDB.tracking.recentEvents.unshift({
        id: `evt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        slug,
        headline: headline || slug,
        type,
        amount: type === 'order' ? amount : undefined,
        createdAt: now,
      });
      pruneServerTracking();
      persistStoreDB();
      res.json({ ok: true });
    }
  );

  app.get('/api/admin/tracking', requireAdminAuth, (_req, res) => {
    if (pruneServerTracking()) {
      persistStoreDB();
    }
    res.json({ tracking: storeDB.tracking || { perPage: {}, recentEvents: [] } });
  });

  app.post('/api/admin/tracking/reset', requireAdminAuth, (_req, res) => {
    storeDB.tracking = { perPage: {}, recentEvents: [] };
    persistStoreDB();
    res.json({ ok: true });
  });

  app.get('/api/admin/verify', requireAdminAuth, (_req, res) => {
    res.json({ ok: true, username: adminAuthRecord.username });
  });

  app.post('/api/admin/logout', (req, res) => {
    const token = extractBearerToken(req);
    if (token) {
      activeSessions.delete(token);
    }
    res.json({ ok: true });
  });

  // 5. Admin Protected Orders / Payment Messages / Landing Pages / Products Sync Routes
  app.get('/api/admin/payment-messages', requireAdminAuth, async (_req, res) => {
    try {
      const messages = isSupabaseAdminConfigured() ? await listSupabasePaymentMessages() : [];
      res.json({ messages });
    } catch (err) {
      console.error('GET /api/admin/payment-messages error:', err);
      res.status(500).json({ error: 'DATABASE QUERY FAILED.' });
    }
  });

  app.put('/api/admin/payment-messages/:id', requireAdminAuth, standardJson, async (req, res) => {
    const id = String(req.params.id || '').trim();
    const status = req.body?.status === 'Verified' ? 'Verified' : 'Unread';
    try {
      if (isSupabaseAdminConfigured()) {
        const list = await listSupabasePaymentMessages();
        const found = list.find((m) => String(m.id) === id);
        if (found) {
          await upsertSupabasePaymentMessage({ ...found, status });
        }
      }
      broadcastStoreEvent('messagesPing', { ts: Date.now() });
      res.json({ ok: true });
    } catch (err) {
      console.error('PUT /api/admin/payment-messages/:id error:', err);
      res.status(500).json({ error: 'DATABASE SAVE FAILED.' });
    }
  });

  app.delete('/api/admin/payment-messages/:id', requireAdminAuth, async (req, res) => {
    const id = String(req.params.id || '').trim();
    try {
      if (isSupabaseAdminConfigured()) {
        await deleteSupabasePaymentMessage(id);
      }
      broadcastStoreEvent('messagesPing', { ts: Date.now() });
      res.json({ ok: true });
    } catch (err) {
      console.error('DELETE /api/admin/payment-messages/:id error:', err);
      res.status(500).json({ error: 'DATABASE DELETE FAILED.' });
    }
  });

  app.get('/api/admin/orders', requireAdminAuth, async (_req, res) => {
    try {
      if (isSupabaseAdminConfigured()) {
        const rows = await listSupabaseOrders();
        if (rows.length > 0 || storeDB.orders.length === 0) {
          res.json({ orders: rows });
          return;
        }
      }
      res.json({ orders: storeDB.orders });
    } catch (err) {
      console.error('GET /api/admin/orders error:', err);
      res.json({ orders: storeDB.orders });
    }
  });

  app.put('/api/admin/orders/:id', requireAdminAuth, standardJson, async (req, res) => {
    const orderId = String(req.params.id || '').trim();
    const patch = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    try {
      let current: Record<string, unknown> | undefined = storeDB.orders.find(
        (o) => o.id === orderId
      ) as unknown as Record<string, unknown> | undefined;
      if (isSupabaseAdminConfigured()) {
        const supaRows = await listSupabaseOrders();
        const supaMatch = supaRows.find((o) => String(o.id) === orderId);
        if (supaMatch) current = supaMatch;
      }
      if (!current) {
        res.status(404).json({ error: 'ORDER NOT FOUND.' });
        return;
      }
      const nextStatus = VALID_STATUSES.has(patch.status as OrderStatus)
        ? (patch.status as OrderStatus)
        : (current.status as OrderStatus);
      const deliveryCharge = Number.isFinite(Number(patch.deliveryCharge))
        ? Math.max(0, Number(patch.deliveryCharge))
        : Number(current.deliveryCharge) || 0;
      const discountAmount = Number.isFinite(Number(patch.discountAmount))
        ? Math.max(0, Number(patch.discountAmount))
        : Number(current.discountAmount) || 0;
      const subtotal = Number(current.subtotal) || 0;
      const total = Number.isFinite(Number(patch.total))
        ? Math.max(0, Number(patch.total))
        : Math.max(0, subtotal - discountAmount + deliveryCharge);

      const updated: StoredOrder = {
        ...(current as unknown as StoredOrder),
        customerName:
          typeof patch.customerName === 'string' && patch.customerName.trim()
            ? patch.customerName.trim().slice(0, 140)
            : String(current.customerName || ''),
        customerPhone:
          typeof patch.customerPhone === 'string' && patch.customerPhone.trim()
            ? patch.customerPhone.trim().slice(0, 40)
            : String(current.customerPhone || ''),
        city: typeof patch.city === 'string' ? patch.city.trim().slice(0, 80) : String(current.city || ''),
        address:
          typeof patch.address === 'string'
            ? patch.address.trim().slice(0, 400)
            : String(current.address || ''),
        note: typeof patch.note === 'string' ? patch.note.trim().slice(0, 500) : (current.note as string | undefined),
        deliveryCharge,
        discountAmount,
        total,
        status: nextStatus,
        updatedAt: new Date().toISOString(),
      };
      const idx = storeDB.orders.findIndex((o) => o.id === orderId);
      if (idx >= 0) storeDB.orders[idx] = updated;
      else storeDB.orders.unshift(updated);
      persistStoreDB();
      if (isSupabaseAdminConfigured()) {
        await upsertSupabaseOrder(updated as unknown as Record<string, unknown>);
      }
      broadcastStoreEvent('ordersPing', { ts: Date.now() });
      res.json({ ok: true, order: updated });
    } catch (err) {
      console.error('PUT /api/admin/orders/:id error:', err);
      res.status(500).json({ error: 'DATABASE SAVE FAILED.' });
    }
  });

  app.delete('/api/admin/orders/:id', requireAdminAuth, async (req, res) => {
    const orderId = String(req.params.id || '').trim();
    storeDB.orders = storeDB.orders.filter((o) => o.id !== orderId);
    persistStoreDB();
    try {
      if (isSupabaseAdminConfigured()) {
        await deleteSupabaseOrder(orderId);
      }
      broadcastStoreEvent('ordersPing', { ts: Date.now() });
      res.json({ ok: true });
    } catch (err) {
      console.error('DELETE /api/admin/orders/:id error:', err);
      res.status(500).json({ error: 'DATABASE DELETE FAILED.' });
    }
  });

  app.post('/api/admin/orders/bulk', requireAdminAuth, standardJson, async (req, res) => {
    const ids = Array.isArray(req.body?.ids)
      ? req.body.ids.map((x: unknown) => String(x)).slice(0, 500)
      : [];
    const action = typeof req.body?.action === 'string' ? req.body.action : '';
    const idSet = new Set(ids);
    if (idSet.size === 0) {
      res.status(400).json({ error: 'NO ORDERS SELECTED.' });
      return;
    }
    if (action === 'delete') {
      storeDB.orders = storeDB.orders.filter((o) => !idSet.has(o.id));
    } else if (action === 'status' && VALID_STATUSES.has(req.body?.status as OrderStatus)) {
      const nextStatus = req.body.status as OrderStatus;
      const now = new Date().toISOString();
      storeDB.orders = storeDB.orders.map((o) =>
        idSet.has(o.id) ? { ...o, status: nextStatus, updatedAt: now } : o
      );
    } else {
      res.status(400).json({ error: 'INVALID BULK ACTION.' });
      return;
    }
    persistStoreDB();
    try {
      if (isSupabaseAdminConfigured()) {
        await bulkSupabaseOrders(ids, action as 'status' | 'delete', req.body?.status as string | undefined);
      }
      broadcastStoreEvent('ordersPing', { ts: Date.now() });
      res.json({ ok: true, orders: isSupabaseAdminConfigured() ? await listSupabaseOrders() : storeDB.orders });
    } catch (err) {
      console.error('POST /api/admin/orders/bulk error:', err);
      res.status(500).json({ error: 'DATABASE SAVE FAILED.' });
    }
  });

  app.post('/api/admin/landing-pages', requireAdminAuth, largeJson, async (req, res) => {
    const rawList: unknown[] | null = Array.isArray(req.body?.landingPages)
      ? (req.body.landingPages as unknown[])
      : null;
    if (!rawList) {
      res.status(400).json({ error: 'INVALID LANDING PAGES PAYLOAD.' });
      return;
    }
    storeDB.landingPages = rawList
      .map(sanitizeLandingPage)
      .filter((x: StoredLandingPage | null): x is StoredLandingPage => x !== null);
    persistStoreDB();
    try {
      if (isSupabaseAdminConfigured()) {
        await replaceSupabaseLandingPages(storeDB.landingPages as unknown as Record<string, unknown>[]);
      }
      broadcastStoreEvent('landingPages', { landingPages: storeDB.landingPages });
      res.json({ ok: true, count: storeDB.landingPages.length });
    } catch (err) {
      console.error('POST /api/admin/landing-pages Supabase error:', err);
      res.status(500).json({ error: 'DATABASE SAVE FAILED.' });
    }
  });

  app.post('/api/admin/products', requireAdminAuth, largeJson, async (req, res) => {
    const rawList: unknown[] | null = Array.isArray(req.body?.products)
      ? (req.body.products as unknown[])
      : null;
    if (!rawList) {
      res.status(400).json({ error: 'INVALID PRODUCTS PAYLOAD.' });
      return;
    }
    storeDB.products = rawList
      .filter(
        (item: unknown): item is Record<string, unknown> =>
          Boolean(item) && typeof item === 'object'
      )
      .map((item: Record<string, unknown>) => ({
        ...item,
        image: isSafeImageSrc(item.image),
      }));
    persistStoreDB();
    try {
      if (isSupabaseAdminConfigured()) {
        await replaceSupabaseProducts(storeDB.products);
      }
      broadcastStoreEvent('products', { action: 'sync', count: storeDB.products.length });
      res.json({ ok: true, count: storeDB.products.length });
    } catch (err) {
      console.error('POST /api/admin/products Supabase error:', err);
      res.status(500).json({ error: 'DATABASE SAVE FAILED.' });
    }
  });

  // Fast O(1)-payload single product upsert/delete for massive catalogs
  app.post('/api/admin/products/upsert', requireAdminAuth, standardJson, async (req, res) => {
    const raw = req.body?.product as Record<string, unknown> | undefined;
    if (!raw || typeof raw !== 'object' || typeof raw.id !== 'string' || !raw.id.trim()) {
      res.status(400).json({ error: 'INVALID PRODUCT PAYLOAD.' });
      return;
    }
    const clean: Record<string, unknown> = {
      ...raw,
      id: raw.id.trim(),
      image: isSafeImageSrc(raw.image),
    };
    const idx = storeDB.products.findIndex((p) => String(p.id) === String(clean.id));
    if (idx >= 0) {
      storeDB.products[idx] = clean;
    } else {
      storeDB.products.unshift(clean);
    }
    persistStoreDB();
    try {
      if (isSupabaseAdminConfigured()) {
        await upsertSupabaseProduct(clean);
      }
      broadcastStoreEvent('products', { action: 'upsert', product: clean });
      res.json({ ok: true, count: storeDB.products.length });
    } catch (err) {
      console.error('POST /api/admin/products/upsert Supabase error:', err);
      res.status(500).json({ error: 'DATABASE SAVE FAILED.' });
    }
  });

  app.delete('/api/admin/products/:id', requireAdminAuth, async (req, res) => {
    const id = String(req.params.id || '').trim();
    if (!id) {
      res.status(400).json({ error: 'MISSING PRODUCT ID.' });
      return;
    }
    storeDB.products = storeDB.products.filter((p) => String(p.id) !== id);
    persistStoreDB();
    try {
      if (isSupabaseAdminConfigured()) {
        await deleteSupabaseProduct(id);
      }
      broadcastStoreEvent('products', { action: 'delete', id });
      res.json({ ok: true, count: storeDB.products.length });
    } catch (err) {
      console.error('DELETE /api/admin/products/:id Supabase error:', err);
      res.status(500).json({ error: 'DATABASE DELETE FAILED.' });
    }
  });

  // Admin-only batch mirror from client cache/Firestore into Supabase PostgreSQL
  app.post('/api/admin/supabase-sync', requireAdminAuth, largeJson, async (req, res) => {
    if (!isSupabaseAdminConfigured()) {
      res.json({ ok: true, synced: false });
      return;
    }
    try {
      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
      if (Array.isArray(body.products) && body.products.length > 0) {
        await replaceSupabaseProducts(body.products as Record<string, unknown>[]);
      }
      if (Array.isArray(body.categories) && body.categories.length > 0) {
        await replaceSupabaseCategories(body.categories as Record<string, unknown>[]);
      }
      if (Array.isArray(body.coupons) && body.coupons.length > 0) {
        await replaceSupabaseCoupons(body.coupons as Record<string, unknown>[]);
      }
      if (Array.isArray(body.landingPages) && body.landingPages.length > 0) {
        await replaceSupabaseLandingPages(body.landingPages as Record<string, unknown>[]);
      }
      if (body.offers && typeof body.offers === 'object') {
        await saveSupabaseOffers(body.offers as Record<string, unknown>);
      }
      if (body.settings && typeof body.settings === 'object') {
        await saveSupabaseSettings(body.settings as Record<string, unknown>);
      }
      if (Array.isArray(body.orders) && body.orders.length > 0) {
        for (const o of body.orders as Record<string, unknown>[]) {
          await upsertSupabaseOrder(o);
        }
      }
      clearAllStoreCaches();
      broadcastStoreEvent('products', { action: 'sync', ts: Date.now() });
      res.json({ ok: true, synced: true });
    } catch (err) {
      console.error('POST /api/admin/supabase-sync error:', err);
      res.status(500).json({ error: 'DATABASE SYNC FAILED.' });
    }
  });

  // Admin-only live Supabase storage, connection, row counts & keep-alive status
  app.get('/api/admin/database-status', requireAdminAuth, async (_req, res) => {
    try {
      const report = await getSupabaseDatabaseReport();
      res.json({ ok: true, report });
    } catch (err) {
      console.error('GET /api/admin/database-status error:', err);
      res.status(500).json({ error: 'FAILED TO READ DATABASE STATUS.' });
    }
  });

  app.post('/api/admin/database-ping', requireAdminAuth, async (_req, res) => {
    try {
      const ping = await runManagedSupabaseKeepAlive(true);
      const report = await getSupabaseDatabaseReport();
      res.json({ ok: ping.ok, ping, report });
    } catch (err) {
      console.error('POST /api/admin/database-ping error:', err);
      res.status(500).json({ error: 'FAILED TO PING DATABASE.' });
    }
  });

  // 6. AI Smart Search
  app.post('/api/ai-search', standardJson, async (req, res) => {
    const query = typeof req.body?.query === 'string' ? req.body.query.trim().slice(0, 300) : '';
    if (!query) {
      res.status(400).json({ error: 'PLEASE ENTER A SEARCH QUERY.' });
      return;
    }
    const catalog = sanitizeCatalog(req.body?.catalog);
    if (catalog.length === 0) {
      res.json({ productIds: [], summary: 'NO PRODUCTS FOUND IN CATALOG.' });
      return;
    }

    try {
      const ai = getGeminiClient();
      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        store: false,
        system_instruction:
          'You are the smart search engine for "BANGLAR TAAT", a Bangladeshi artisan e-commerce store. Given a customer query and the product catalog JSON, pick the most relevant product IDs ordered by best match. Always write a short, helpful 1-sentence summary in English.',
        input: JSON.stringify({ query, catalog }),
        generation_config: { thinking_level: 'low' },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              productIds: {
                type: 'array',
                items: { type: 'string' },
                description: 'Matching product IDs ordered by relevance.',
              },
              summary: {
                type: 'string',
                description: 'Brief 1-sentence summary in English.',
              },
            },
            required: ['productIds', 'summary'],
          },
        },
      });

      const rawText = interaction.output_text?.trim() || '{}';
      const parsed = JSON.parse(rawText) as { productIds?: string[]; summary?: string };
      const validIds = new Set(catalog.map((c) => c.id));
      const matchedIds = Array.isArray(parsed.productIds)
        ? parsed.productIds.filter((id) => typeof id === 'string' && validIds.has(id))
        : [];
      res.json({
        productIds: matchedIds,
        summary:
          typeof parsed.summary === 'string'
            ? parsed.summary
            : 'SHOWING BEST MATCHING PRODUCTS FOR YOUR SEARCH.',
      });
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // 7. AI Shopping Assistant Chat (Understands Bangla, English & Banglish; always replies in Bengali)
  app.post('/api/ai-chat', standardJson, async (req, res) => {
    const message = typeof req.body?.message === 'string' ? req.body.message.trim().slice(0, 800) : '';
    if (!message) {
      res.status(400).json({ error: 'অনুগ্রহ করে আপনার প্রশ্নটি লিখুন।' });
      return;
    }

    const catalog = sanitizeCatalog(req.body?.catalog);
    const storeInfo = req.body?.storeInfo && typeof req.body.storeInfo === 'object' ? (req.body.storeInfo as Record<string, unknown>) : {};
    const storeName = typeof storeInfo.siteName === 'string' && storeInfo.siteName.trim() ? storeInfo.siteName.trim() : 'SS SMART DELIVERY';
    const historyRaw = Array.isArray(req.body?.history) ? req.body.history.slice(-8) : [];
    const safeHistory: Array<{ role: 'user' | 'assistant'; content: string }> = historyRaw
      .filter(
        (m: unknown): m is { role: 'user' | 'assistant'; content: string } =>
          Boolean(m) &&
          typeof m === 'object' &&
          (((m as Record<string, unknown>).role === 'user') ||
            (m as Record<string, unknown>).role === 'assistant') &&
          typeof (m as Record<string, unknown>).content === 'string'
      )
      .map((m: { role: 'user' | 'assistant'; content: string }) => ({
        role: m.role,
        content: m.content.slice(0, 600),
      }));

    try {
      const ai = getGeminiClient();
      const contextSummary = JSON.stringify({ storeInfo, products: catalog });
      const transcript = safeHistory
        .map((m: { role: 'user' | 'assistant'; content: string }) => `${m.role === 'user' ? 'CUSTOMER' : 'SUPPORT'}: ${m.content}`)
        .join('\n');

      const interaction = await ai.interactions.create({
        model: 'gemini-3.5-flash-lite',
        store: false,
        system_instruction: `আপনি "${storeName}"-এর দ্রুত ও বিনয়ী কাস্টমার সাপোর্ট। বাংলা, English ও Banglish সব বুঝবেন, কিন্তু সবসময় সংক্ষেপে (১–৩ বাক্যে) স্পষ্ট বাংলায় উত্তর দেবেন। শুধু প্রদত্ত তথ্য ব্যবহার করবেন—দাম বা পণ্য বানাবেন না।\n${JSON.stringify({ storeInfo, products: catalog.slice(0, 35) })}`,
        input: transcript ? `${transcript}\nCUSTOMER: ${message}` : message,
        generation_config: {
          thinking_level: 'minimal',
          max_output_tokens: 220,
        },
      });

      const reply = interaction.output_text?.trim();
      if (!reply) {
        res.status(502).json({ error: 'এই মুহূর্তে উত্তর তৈরি করা যায়নি। আবার চেষ্টা করুন।' });
        return;
      }
      res.json({ reply });
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // 8. AI Vendor Product Description Writer (Admin protected)
  app.post('/api/ai-vendor-describe', requireAdminAuth, standardJson, async (req, res) => {
    const name = typeof req.body?.name === 'string' ? req.body.name.trim().slice(0, 140) : '';
    const category = typeof req.body?.category === 'string' ? req.body.category.trim().slice(0, 80) : '';
    const material = typeof req.body?.material === 'string' ? req.body.material.trim().slice(0, 140) : '';
    const price = Number(req.body?.price) || 0;

    if (!name) {
      res.status(400).json({ error: 'PLEASE ENTER A PRODUCT NAME.' });
      return;
    }

    try {
      const ai = getGeminiClient();
      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        store: false,
        system_instruction:
          'You are a senior e-commerce copywriter for a heritage Bangladeshi handloom and craft boutique called "BANGLAR TAAT". Generate refined, authentic, conversion-ready product copy in English in JSON format. Write a compelling English product description (2–3 sentences) in descriptionBn, a short English subtitle/description (1–2 sentences) in descriptionEn, concise English care instructions, and 4 concise search tags.',
        input: JSON.stringify({ name, category, material, priceBDT: price }),
        generation_config: { thinking_level: 'low' },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              descriptionBn: { type: 'string' },
              descriptionEn: { type: 'string' },
              careInstructions: { type: 'string' },
              tags: { type: 'array', items: { type: 'string' } },
            },
            required: ['descriptionBn', 'descriptionEn', 'careInstructions', 'tags'],
          },
        },
      });

      const parsed = JSON.parse(interaction.output_text?.trim() || '{}');
      res.json(parsed);
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // 9. AI Facebook Post Generator for Landing Pages (Admin protected, Gemini Interactions API)
  app.post('/api/admin/generate-facebook-post', requireAdminAuth, standardJson, async (req, res) => {
    const product =
      req.body?.product && typeof req.body.product === 'object'
        ? (req.body.product as Record<string, unknown>)
        : {};
    const store =
      req.body?.store && typeof req.body.store === 'object'
        ? (req.body.store as Record<string, unknown>)
        : {};
    const name = String(product.name || '').trim().slice(0, 180);
    if (!name) {
      res.status(400).json({ error: 'PRODUCT INFORMATION IS REQUIRED.' });
      return;
    }

    try {
      const ai = getGeminiClient();
      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        store: false,
        system_instruction:
          'You are an expert Bangladeshi Facebook e-commerce copywriter. Write a clean, high-converting, ready-to-post Facebook sales caption in natural Bengali (with clear English terms like Cash On Delivery, Order Now where natural) using ONLY the provided product and store data. Include an attention-grabbing headline, regular price vs offer price, concise bullet-point features/highlights, delivery charge info, hotline/WhatsApp number, the exact live landing page order link, and 5-7 relevant hashtags. Never invent fake discounts or specs. Return JSON matching the schema.',
        input: JSON.stringify({ product, store }),
        generation_config: { thinking_level: 'low' },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              headline: { type: 'string', description: 'Short catchy headline for the post.' },
              postText: {
                type: 'string',
                description: 'Full ready-to-paste Facebook post body with bullet points, price, delivery info, hotline, and live order link.',
              },
              hashtags: {
                type: 'string',
                description: 'Space-separated relevant hashtags.',
              },
            },
            required: ['headline', 'postText', 'hashtags'],
          },
        },
      });

      const parsed = JSON.parse(interaction.output_text?.trim() || '{}') as {
        headline?: string;
        postText?: string;
        hashtags?: string;
      };
      res.json({
        headline: String(parsed.headline || name),
        postText: String(parsed.postText || ''),
        hashtags: String(parsed.hashtags || ''),
      });
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // 10. Dynamic OpenGraph preview & binary image routes for WhatsApp/Facebook product & landing page previews
  const escapeHtmlAttr = (val: string): string =>
    val
      .replace(/&/g, '&amp;')
      .replace(/"/g, '&quot;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');

  const getPublicOrigin = (req: express.Request): string => {
    const rawProto = String(req.headers['x-forwarded-proto'] || req.protocol || 'https')
      .split(',')[0]
      .trim();
    const proto = rawProto === 'http' || rawProto === 'https' ? rawProto : 'https';
    const rawHost = String(req.headers['x-forwarded-host'] || req.get('host') || '')
      .split(',')[0]
      .trim();
    return rawHost ? `${proto}://${rawHost}` : '';
  };

  interface FsConfig {
    projectId: string;
    firestoreDatabaseId: string;
  }

  let cachedFsConfig: FsConfig | null | undefined;
  const getFsConfig = (): FsConfig | null => {
    if (cachedFsConfig !== undefined) return cachedFsConfig;
    try {
      const cfgPath = path.resolve(__dirname, 'firebase-applet-config.json');
      if (!fs.existsSync(cfgPath)) {
        cachedFsConfig = null;
        return null;
      }
      const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf-8')) as Partial<FsConfig>;
      if (parsed.projectId && parsed.firestoreDatabaseId) {
        cachedFsConfig = {
          projectId: parsed.projectId,
          firestoreDatabaseId: parsed.firestoreDatabaseId,
        };
        return cachedFsConfig;
      }
    } catch {
      // Ignore missing/invalid config
    }
    cachedFsConfig = null;
    return null;
  };

  const decodeFsValue = (val: unknown): unknown => {
    if (!val || typeof val !== 'object') return undefined;
    const v = val as Record<string, unknown>;
    if ('stringValue' in v) return String(v.stringValue ?? '');
    if ('integerValue' in v) return Number(v.integerValue);
    if ('doubleValue' in v) return Number(v.doubleValue);
    if ('booleanValue' in v) return Boolean(v.booleanValue);
    if ('nullValue' in v) return null;
    if ('arrayValue' in v) {
      const arr = (v.arrayValue as { values?: unknown[] })?.values;
      return Array.isArray(arr) ? arr.map(decodeFsValue) : [];
    }
    if ('mapValue' in v) {
      const fields = (v.mapValue as { fields?: Record<string, unknown> })?.fields || {};
      const obj: Record<string, unknown> = {};
      for (const [k, fv] of Object.entries(fields)) {
        obj[k] = decodeFsValue(fv);
      }
      return obj;
    }
    return undefined;
  };

  const decodeFsDoc = (doc: unknown): Record<string, unknown> | null => {
    if (!doc || typeof doc !== 'object') return null;
    const fields = (doc as { fields?: Record<string, unknown> }).fields;
    if (!fields) return null;
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(fields)) {
      out[k] = decodeFsValue(v);
    }
    return out;
  };

  let fsProductsCache: { items: Record<string, unknown>[]; fetchedAt: number } | null = null;
  let fsLandingsCache: { items: Record<string, unknown>[]; fetchedAt: number } | null = null;
  const FS_CACHE_TTL_MS = 60_000;

  const fetchFsCollection = async (collectionId: string): Promise<Record<string, unknown>[]> => {
    const cfg = getFsConfig();
    if (!cfg) return [];
    const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
      cfg.projectId
    )}/databases/${encodeURIComponent(cfg.firestoreDatabaseId)}/documents:runQuery`;
    try {
      const resp = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          structuredQuery: {
            from: [{ collectionId }],
            where: {
              fieldFilter: {
                field: { fieldPath: 'id' },
                op: 'NOT_EQUAL',
                value: { stringValue: '' },
              },
            },
            limit: 100,
          },
        }),
        signal: AbortSignal.timeout(4500),
      });
      if (!resp.ok) return [];
      const rows = (await resp.json()) as Array<{ document?: unknown }>;
      if (!Array.isArray(rows)) return [];
      const items: Record<string, unknown>[] = [];
      for (const row of rows) {
        const decoded = decodeFsDoc(row.document);
        if (decoded) items.push(decoded);
      }
      return items;
    } catch {
      return [];
    }
  };

  const getAllProductsForOg = async (): Promise<Record<string, unknown>[]> => {
    if (storeDB.products.length > 0) return storeDB.products;
    if (fsProductsCache && Date.now() - fsProductsCache.fetchedAt < FS_CACHE_TTL_MS) {
      return fsProductsCache.items;
    }
    const items = await fetchFsCollection('products');
    if (items.length > 0) {
      fsProductsCache = { items, fetchedAt: Date.now() };
    }
    return items;
  };

  const getAllLandingsForOg = async (): Promise<Record<string, unknown>[]> => {
    if (storeDB.landingPages.length > 0) {
      return storeDB.landingPages as unknown as Record<string, unknown>[];
    }
    if (fsLandingsCache && Date.now() - fsLandingsCache.fetchedAt < FS_CACHE_TTL_MS) {
      return fsLandingsCache.items;
    }
    const items = await fetchFsCollection('landingPages');
    if (items.length > 0) {
      fsLandingsCache = { items, fetchedAt: Date.now() };
    }
    return items;
  };

  const findProductByKeyAsync = async (
    keyRaw: string
  ): Promise<Record<string, unknown> | undefined> => {
    const key = keyRaw.trim().toLowerCase();
    if (!key) return undefined;
    const all = await getAllProductsForOg();
    const match = all.find(
      (p) =>
        String(p.sku || '').trim().toLowerCase() === key ||
        String(p.id || '').trim().toLowerCase() === key
    );
    if (match) return match;
    // Retry Firestore directly if local storeDB didn't contain this product
    if (storeDB.products.length > 0) {
      const fsItems =
        fsProductsCache && Date.now() - fsProductsCache.fetchedAt < FS_CACHE_TTL_MS
          ? fsProductsCache.items
          : await fetchFsCollection('products');
      if (fsItems.length > 0) {
        fsProductsCache = { items: fsItems, fetchedAt: Date.now() };
      }
      return fsItems.find(
        (p) =>
          String(p.sku || '').trim().toLowerCase() === key ||
          String(p.id || '').trim().toLowerCase() === key
      );
    }
    return undefined;
  };

  const findLandingBySlugAsync = async (
    slugRaw: string
  ): Promise<Record<string, unknown> | undefined> => {
    const slug = slugRaw.trim().toLowerCase();
    if (!slug) return undefined;
    const all = await getAllLandingsForOg();
    const match = all.find((item) => String(item.slug || '').trim().toLowerCase() === slug);
    if (match) return match;
    if (storeDB.landingPages.length > 0) {
      const fsItems =
        fsLandingsCache && Date.now() - fsLandingsCache.fetchedAt < FS_CACHE_TTL_MS
          ? fsLandingsCache.items
          : await fetchFsCollection('landingPages');
      if (fsItems.length > 0) {
        fsLandingsCache = { items: fsItems, fetchedAt: Date.now() };
      }
      return fsItems.find((item) => String(item.slug || '').trim().toLowerCase() === slug);
    }
    return undefined;
  };

  const pickGalleryImage = (
    product: Record<string, unknown> | undefined,
    lpMainImage: string | undefined,
    imgIdxRaw: unknown
  ): string => {
    const list: string[] = [];
    if (lpMainImage) {
      const safeMain = isSafeImageSrc(lpMainImage);
      if (safeMain) list.push(safeMain);
    }
    if (product) {
      const gallery = Array.isArray(product.gallery) ? product.gallery : [];
      const base = gallery.length > 0 ? gallery : [product.image];
      for (const entry of base) {
        const safe = isSafeImageSrc(entry);
        if (safe && !list.includes(safe)) list.push(safe);
      }
      if (list.length === 0) {
        const fallback = isSafeImageSrc(product.image);
        if (fallback) list.push(fallback);
      }
    }
    const idx = Number.parseInt(String(imgIdxRaw ?? '0'), 10);
    if (Number.isFinite(idx) && idx >= 0 && idx < list.length) {
      return list[idx];
    }
    return list[0] || '';
  };

  const detectImageMime = (src: string): string => {
    const dataMatch = /^data:(image\/(?:jpeg|jpg|png|webp|gif));base64,/i.exec(src);
    if (dataMatch) {
      const m = dataMatch[1].toLowerCase();
      return m === 'image/jpg' ? 'image/jpeg' : m;
    }
    if (/\.png(\?|$)/i.test(src)) return 'image/png';
    if (/\.webp(\?|$)/i.test(src)) return 'image/webp';
    if (/\.gif(\?|$)/i.test(src)) return 'image/gif';
    return 'image/jpeg';
  };

  const sendOgImageResponse = (rawImage: unknown, res: express.Response): void => {
    const src = isSafeImageSrc(rawImage);
    if (!src) {
      res.status(404).end();
      return;
    }
    if (/^https?:\/\//i.test(src)) {
      res.redirect(302, src);
      return;
    }
    const match = /^data:(image\/(?:jpeg|jpg|png|webp|gif));base64,(.+)$/i.exec(src);
    if (!match) {
      res.status(404).end();
      return;
    }
    const mime = match[1].toLowerCase() === 'image/jpg' ? 'image/jpeg' : match[1].toLowerCase();
    try {
      const buf = Buffer.from(match[2], 'base64');
      res.setHeader('Content-Type', mime);
      res.setHeader('Cache-Control', 'public, max-age=3600');
      res.send(buf);
    } catch {
      res.status(404).end();
    }
  };

  // --- Cloud SQL (PostgreSQL) Media Assets, Products (500+) & Dual-Sync Orders ---
  const sqlMediaCache = new Map<string, { buf: Buffer; mimeType: string }>();
  const SQL_MEDIA_CACHE_MAX = 120;
  let sqlProductsCache: { rows: Record<string, unknown>[]; expiresAt: number } | null = null;
  const SQL_PRODUCTS_CACHE_TTL_MS = 60_000;

  app.get('/api/media/:id', async (req, res) => {
    if (!isCloudSqlConfigured()) {
      res.status(404).end();
      return;
    }
    const id = String(req.params.id || '').trim();
    const cached = sqlMediaCache.get(id);
    if (cached) {
      res.setHeader('Content-Type', cached.mimeType);
      res.setHeader('Content-Length', String(cached.buf.length));
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      res.status(200).end(cached.buf);
      return;
    }
    try {
      const asset = await getMediaAssetById(id);
      if (!asset) {
        res.status(404).end();
        return;
      }
      const buf = Buffer.from(asset.dataBase64, 'base64');
      if (buf.length <= 450_000) {
        if (sqlMediaCache.size >= SQL_MEDIA_CACHE_MAX) {
          const firstKey = sqlMediaCache.keys().next().value;
          if (firstKey) sqlMediaCache.delete(firstKey);
        }
        sqlMediaCache.set(id, { buf, mimeType: asset.mimeType });
      }
      res.setHeader('Content-Type', asset.mimeType);
      res.setHeader('Content-Length', String(buf.length));
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      res.status(200).end(buf);
    } catch (error) {
      console.error('GET /api/media/:id error:', error);
      res.status(500).json({ error: 'Failed to load image.' });
    }
  });

  app.post('/api/admin/media', requireAdminAuth, largeJson, async (req, res) => {
    if (!isCloudSqlConfigured()) {
      res.status(503).json({ error: 'Cloud SQL storage is not configured.' });
      return;
    }
    const dataUrl = typeof req.body?.dataUrl === 'string' ? req.body.dataUrl : '';
    const kind = typeof req.body?.kind === 'string' ? req.body.kind : 'product';
    if (!dataUrl) {
      res.status(400).json({ error: 'Image dataUrl is required.' });
      return;
    }
    try {
      const saved = await saveMediaAssetFromDataUrl(dataUrl, kind);
      res.status(201).json({ ok: true, ...saved });
    } catch (error) {
      console.error('POST /api/admin/media error:', error);
      const message = error instanceof Error ? error.message : 'Failed to store uploaded image.';
      res.status(400).json({ error: message });
    }
  });

  app.get('/api/sql/products', async (_req, res) => {
    if (!isCloudSqlConfigured()) {
      res.json({ products: [], configured: false });
      return;
    }
    if (sqlProductsCache && sqlProductsCache.expiresAt > Date.now()) {
      res.setHeader('Cache-Control', 'public, max-age=30, stale-while-revalidate=120');
      res.json({ products: sqlProductsCache.rows, configured: true });
      return;
    }
    try {
      const rows = await listProductsFromCloudSql(600);
      sqlProductsCache = {
        rows: rows as unknown as Record<string, unknown>[],
        expiresAt: Date.now() + SQL_PRODUCTS_CACHE_TTL_MS,
      };
      res.setHeader('Cache-Control', 'public, max-age=30, stale-while-revalidate=120');
      res.json({ products: rows, configured: true });
    } catch (error) {
      console.error('GET /api/sql/products error:', error);
      res.status(500).json({ error: 'Failed to fetch products.' });
    }
  });

  app.post('/api/sql/products', requireAdminAuth, largeJson, async (req, res) => {
    if (!isCloudSqlConfigured()) {
      res.status(503).json({ error: 'Cloud SQL is not configured.' });
      return;
    }
    try {
      const row = await upsertProductInCloudSql((req.body || {}) as Record<string, unknown>);
      sqlProductsCache = null;
      res.status(200).json({ ok: true, id: row.id });
    } catch (error) {
      console.error('POST /api/sql/products error:', error);
      const message = error instanceof Error ? error.message : 'Failed to save product.';
      res.status(500).json({ error: message });
    }
  });

  app.delete('/api/sql/products/:id', requireAdminAuth, async (req, res) => {
    if (!isCloudSqlConfigured()) {
      res.status(503).json({ error: 'Cloud SQL is not configured.' });
      return;
    }
    try {
      await deleteProductFromCloudSql(String(req.params.id || ''));
      sqlProductsCache = null;
      res.json({ ok: true });
    } catch (error) {
      console.error('DELETE /api/sql/products/:id error:', error);
      res.status(500).json({ error: 'Failed to delete product.' });
    }
  });

  app.post('/api/sql/orders', orderSubmitLimiter, standardJson, async (req, res) => {
    if (!isCloudSqlConfigured()) {
      res.status(503).json({ error: 'Cloud SQL is not configured.' });
      return;
    }
    const token = extractBearerToken(req);
    const decoded = token ? await tryVerifyFirebaseToken(token) : null;
    try {
      if (decoded?.uid && decoded.email) {
        await upsertUserFromFirebase(decoded.uid, decoded.email, decoded.name || null);
      }
      const row = await upsertOrderInCloudSql(
        (req.body || {}) as Record<string, unknown>,
        decoded?.uid || null
      );
      res.status(201).json({ ok: true, id: row.id });
    } catch (error) {
      console.error('POST /api/sql/orders error:', error);
      res.status(500).json({ error: 'Failed to save order.' });
    }
  });

  app.get('/api/admin/sql/orders', requireAdminAuth, async (_req, res) => {
    if (!isCloudSqlConfigured()) {
      res.json({ orders: [], configured: false });
      return;
    }
    try {
      const rows = await listOrdersFromCloudSql(500);
      res.json({ orders: rows, configured: true });
    } catch (error) {
      console.error('GET /api/admin/sql/orders error:', error);
      res.status(500).json({ error: 'Failed to fetch orders.' });
    }
  });

  app.get('/api/admin/sql/summary', requireAdminAuth, async (_req, res) => {
    if (!isCloudSqlConfigured()) {
      res.json({ configured: false, mediaCount: 0, mediaTotalBytes: 0, productsCount: 0, ordersCount: 0 });
      return;
    }
    try {
      const summary = await getCloudSqlSummary();
      res.json(summary);
    } catch (error) {
      console.error('GET /api/admin/sql/summary error:', error);
      res.status(500).json({ error: 'Failed to load database summary.' });
    }
  });

  app.get('/api/og-image/product/:key', async (req, res) => {
    const key = String(req.params.key || '');
    const product = await findProductByKeyAsync(key);
    if (!product) {
      res.status(404).end();
      return;
    }
    const chosen = pickGalleryImage(product, undefined, req.query.img);
    sendOgImageResponse(chosen, res);
  });

  app.get('/api/og-image/lp/:slug', async (req, res) => {
    const slug = String(req.params.slug || '').trim().toLowerCase();
    const lp = await findLandingBySlugAsync(slug);
    if (!lp) {
      res.status(404).end();
      return;
    }
    const linked = await findProductByKeyAsync(String(lp.productId || ''));
    const chosen = pickGalleryImage(linked, String(lp.mainImage || ''), req.query.img);
    sendOgImageResponse(chosen, res);
  });

  const resolveOgMeta = async (
    req: express.Request
  ): Promise<{ title: string; description: string; image: string; imageMime: string; url: string } | null> => {
    const origin = getPublicOrigin(req);
    const lpParam = typeof req.query.lp === 'string' ? req.query.lp.trim() : '';
    const productParam = typeof req.query.product === 'string' ? req.query.product.trim() : '';
    const imgIdx = Number.parseInt(String(req.query.img ?? '0'), 10);
    const imgSuffix = Number.isFinite(imgIdx) && imgIdx > 0 ? `?img=${imgIdx}` : '';
    const urlImgSuffix = Number.isFinite(imgIdx) && imgIdx > 0 ? `&img=${imgIdx}` : '';

    if (lpParam) {
      const lp = await findLandingBySlugAsync(lpParam);
      if (!lp) return null;
      const linked = await findProductByKeyAsync(String(lp.productId || ''));
      const rawImg = pickGalleryImage(linked, String(lp.mainImage || ''), req.query.img);
      const lpSlug = String(lp.slug || lpParam);
      const image = /^https?:\/\//i.test(rawImg)
        ? rawImg
        : rawImg && origin
          ? `${origin}/api/og-image/lp/${encodeURIComponent(lpSlug)}${imgSuffix}`
          : '';
      const price = Number(lp.offerPrice || linked?.price || 0);
      const dynamicBrand =
        typeof storeDB.settings?.siteName === 'string' && storeDB.settings.siteName.trim()
          ? storeDB.settings.siteName.trim()
          : 'SS SMART DELIVERY';
      return {
        title: `${String(lp.headline || linked?.name || 'Product')}${price > 0 ? ` — ৳${price}` : ''} | ${dynamicBrand}`,
        description:
          String(lp.subheadline || linked?.description || linked?.descriptionEn || '').slice(
            0,
            220
          ) || `${dynamicBrand} — Cash on Delivery across Bangladesh.`,
        image,
        imageMime: rawImg ? detectImageMime(rawImg) : 'image/jpeg',
        url: origin ? `${origin}/?lp=${encodeURIComponent(lpSlug)}${urlImgSuffix}` : '',
      };
    }

    if (productParam) {
      const product = await findProductByKeyAsync(productParam);
      if (!product) return null;
      const name = String(product.name || 'Product').trim();
      const basePrice = Number(product.price || 0);
      const disc = Number(product.discountPercent || 0);
      const finalPrice =
        disc > 0 && disc < 100 ? Math.round(basePrice * (1 - disc / 100)) : basePrice;
      const sku = String(product.sku || product.id || productParam).trim();
      const rawImg = pickGalleryImage(product, undefined, req.query.img);
      const image = /^https?:\/\//i.test(rawImg)
        ? rawImg
        : rawImg && origin
          ? `${origin}/api/og-image/product/${encodeURIComponent(sku)}${imgSuffix}`
          : '';
      const descBase = String(product.description || product.descriptionEn || '').trim();
      const viewLanding = req.query.view === 'landing' ? '&view=landing' : '';
      const dynamicBrand =
        typeof storeDB.settings?.siteName === 'string' && storeDB.settings.siteName.trim()
          ? storeDB.settings.siteName.trim()
          : 'SS SMART DELIVERY';
      return {
        title: `${name}${finalPrice > 0 ? ` — ৳${finalPrice}` : ''} | ${dynamicBrand}`,
        description: (descBase || `SKU: ${sku} — অর্ডার করতে ক্লিক করুন। Cash on Delivery across Bangladesh.`).slice(
          0,
          220
        ),
        image,
        imageMime: rawImg ? detectImageMime(rawImg) : 'image/jpeg',
        url: origin ? `${origin}/?product=${encodeURIComponent(sku)}${viewLanding}${urlImgSuffix}` : '',
      };
    }

    return null;
  };

  const injectOgMeta = (
    html: string,
    meta: { title: string; description: string; image: string; imageMime: string; url: string }
  ): string => {
    const safeTitle = escapeHtmlAttr(meta.title);
    const safeDesc = escapeHtmlAttr(meta.description);
    let out = html
      .replace(/<title>[\s\S]*?<\/title>/i, `<title>${safeTitle}</title>`)
      .replace(
        /<meta\s+name="description"[\s\S]*?\/>/i,
        `<meta name="description" content="${safeDesc}" />`
      )
      .replace(
        /<meta\s+property="og:title"[\s\S]*?\/>/i,
        `<meta property="og:title" content="${safeTitle}" />`
      )
      .replace(
        /<meta\s+property="og:description"[\s\S]*?\/>/i,
        `<meta property="og:description" content="${safeDesc}" />`
      );
    const extraTags: string[] = [];
    if (meta.url) {
      extraTags.push(`<meta property="og:url" content="${escapeHtmlAttr(meta.url)}" />`);
    }
    if (meta.image) {
      const safeImg = escapeHtmlAttr(meta.image);
      extraTags.push(`<meta property="og:image" content="${safeImg}" />`);
      extraTags.push(`<meta property="og:image:secure_url" content="${safeImg}" />`);
      extraTags.push(`<meta property="og:image:type" content="${escapeHtmlAttr(meta.imageMime)}" />`);
      extraTags.push(`<meta property="og:image:alt" content="${safeTitle}" />`);
      extraTags.push(`<meta name="twitter:image" content="${safeImg}" />`);
    }
    if (extraTags.length > 0) {
      out = out.replace('</head>', `    ${extraTags.join('\n    ')}\n  </head>`);
    }
    return out;
  };

  // Mount Vite middleware in dev or serve built assets in production
  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.get('/', async (req, res, next) => {
      const ogMeta = await resolveOgMeta(req);
      if (!ogMeta) {
        next();
        return;
      }
      try {
        const indexPath = path.resolve(__dirname, 'index.html');
        const template = fs.readFileSync(indexPath, 'utf-8');
        const transformed = await vite.transformIndexHtml(req.originalUrl, template);
        res
          .status(200)
          .set({
            'Content-Type': 'text/html',
            'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0',
            Pragma: 'no-cache',
            Expires: '0',
          })
          .end(injectOgMeta(transformed, ogMeta));
      } catch (err) {
        next(err);
      }
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    const gzipAssetCache = new Map<string, { buf: Buffer; mime: string }>();
    const MIME_BY_EXT: Record<string, string> = {
      '.js': 'application/javascript; charset=utf-8',
      '.mjs': 'application/javascript; charset=utf-8',
      '.css': 'text/css; charset=utf-8',
      '.svg': 'image/svg+xml',
      '.json': 'application/json; charset=utf-8',
      '.html': 'text/html; charset=utf-8',
    };

    // Serve hashed build assets gzip-compressed (~5x smaller) with immutable long-term caching
    app.get('/assets/*', (req, res, next) => {
      const ext = path.extname(req.path).toLowerCase();
      const mime = MIME_BY_EXT[ext];
      const acceptGzip = String(req.headers['accept-encoding'] || '').includes('gzip');
      if (!mime || !acceptGzip) {
        next();
        return;
      }
      const relPath = req.path.replace(/^\/+/, '');
      const fullPath = path.resolve(distDir, relPath);
      if (!fullPath.startsWith(path.join(distDir, 'assets') + path.sep) || !fs.existsSync(fullPath)) {
        next();
        return;
      }
      try {
        let cached = gzipAssetCache.get(fullPath);
        if (!cached) {
          const raw = fs.readFileSync(fullPath);
          cached = { buf: zlib.gzipSync(raw, { level: 6 }), mime };
          gzipAssetCache.set(fullPath, cached);
        }
        res.setHeader('Content-Type', cached.mime);
        res.setHeader('Content-Encoding', 'gzip');
        res.setHeader('Vary', 'Accept-Encoding');
        res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
        res.status(200).end(cached.buf);
      } catch {
        next();
      }
    });

    app.use(
      express.static(distDir, {
        index: false,
        setHeaders: (res, filePath) => {
          if (filePath.includes(`${path.sep}assets${path.sep}`)) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          } else if (filePath.endsWith('.html')) {
            res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
          }
        },
      })
    );
    app.get('*', async (req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
        res.setHeader('Pragma', 'no-cache');
        res.setHeader('Expires', '0');
        const ogMeta = await resolveOgMeta(req);
        const rawHtml = fs.readFileSync(indexFile, 'utf-8');
        const finalHtml = ogMeta ? injectOgMeta(rawHtml, ogMeta) : rawHtml;
        if (String(req.headers['accept-encoding'] || '').includes('gzip')) {
          res.setHeader('Content-Type', 'text/html; charset=utf-8');
          res.setHeader('Content-Encoding', 'gzip');
          res.setHeader('Vary', 'Accept-Encoding');
          res.status(200).end(zlib.gzipSync(Buffer.from(finalHtml, 'utf-8')));
          return;
        }
        res.status(200).set({ 'Content-Type': 'text/html; charset=utf-8' }).send(finalHtml);
      } else {
        res.status(404).send('Build output not found. Run npm run build first.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`SS SMART DELIVERY server running at http://localhost:${PORT}`);
    if (isSupabaseConfigured()) {
      const bootTimer = setTimeout(() => {
        void runManagedSupabaseKeepAlive(false);
      }, 10_000);
      bootTimer.unref?.();

      const TWELVE_HOURS_MS = 12 * 60 * 60 * 1000;
      const timer = setInterval(() => {
        void runManagedSupabaseKeepAlive(false);
      }, TWELVE_HOURS_MS);
      timer.unref?.();
    }
  });
}

createServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
