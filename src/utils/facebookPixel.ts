// Dynamic Meta (Facebook) Pixel helper — brand-grade implementation using Meta's official
// fbevents.js bootstrap with:
// - Official `contents` + `content_ids` + `value` + `currency: 'BDT'` + `eventID` payloads
// - Persistent Purchase deduplication (memory + localStorage) & duplicate-order fingerprint guard
// - Strict anti-junk validation (rejects 0-value, empty-item, and invalid BD phone orders)
// - Admin-panel & localhost suppression so owner/dev traffic never pollutes Ads Manager
// - Early-event buffering until cloud siteSettings confirm the Pixel ID
// - Ad-blocker detection via script.onload / script.onerror

import { isValidBangladeshPhone, normalizeBangladeshPhone } from './formatters';

type FbqFn = ((...args: unknown[]) => void) & {
  callMethod?: (...args: unknown[]) => void;
  queue?: unknown[];
  push?: (...args: unknown[]) => void;
  loaded?: boolean;
  version?: string;
  disablePushState?: boolean;
};

interface PendingPixelEvent {
  eventName: string;
  params?: Record<string, unknown>;
  options?: { eventID?: string };
  createdAt: number;
}

interface PurchaseFingerprintRecord {
  fp: string;
  at: number;
}

declare global {
  interface Window {
    fbq?: FbqFn;
    _fbq?: FbqFn;
    __btActiveFbPixelId?: string;
    __btInitializedFbPixelIds?: Record<string, true>;
    __btFbPixelScriptStatus?: 'idle' | 'loading' | 'loaded' | 'blocked';
    __btFbPixelInitialPageViewSent?: Record<string, true>;
    __btFbPixelSuppressed?: boolean;
  }
}

const PENDING_MAX = 30;
const PENDING_TTL_MS = 120_000;
const TRACKED_ORDERS_KEY = 'ss-fb-tracked-orders-v1';
const TRACKED_ORDERS_MAX = 200;
const PURCHASE_FP_KEY = 'ss-fb-purchase-fp-v1';
const PURCHASE_FP_WINDOW_MS = 10_000;
const MAX_REASONABLE_ORDER_VALUE = 50_000_000;

const PAGE_VIEW_DEDUP_MS = 1_500;
const VIEW_CONTENT_DEDUP_MS = 3_000;
const ADD_TO_CART_DEDUP_MS = 1_200;
const CHECKOUT_DEDUP_MS = 5_000;
const CONTACT_DEDUP_MS = 3_000;

let pendingEvents: PendingPixelEvent[] = [];
const memoryTrackedOrderIds = new Set<string>();
const memoryDedupTimestamps = new Map<string, number>();
let capiUnavailable = false;

function getCookieValue(name: string): string {
  if (typeof document === 'undefined' || !document.cookie) return '';
  const prefix = `${name}=`;
  const parts = document.cookie.split(';');
  for (const part of parts) {
    const trimmed = part.trim();
    if (trimmed.startsWith(prefix)) {
      try {
        return decodeURIComponent(trimmed.slice(prefix.length)).trim();
      } catch {
        return trimmed.slice(prefix.length).trim();
      }
    }
  }
  return '';
}

function getFbcValue(): string {
  const fromCookie = getCookieValue('_fbc');
  if (fromCookie) return fromCookie;
  if (typeof window === 'undefined') return '';
  try {
    const fbclid = new URLSearchParams(window.location.search).get('fbclid')?.trim();
    if (fbclid && /^[A-Za-z0-9._-]{5,200}$/.test(fbclid)) {
      return `fb.1.${Date.now()}.${fbclid}`;
    }
  } catch {
    // Ignore malformed query string
  }
  return '';
}

function getCapiEndpoint(): string {
  const configured = String(import.meta.env.VITE_META_CAPI_URL || '').trim();
  if (configured) {
    if (configured.startsWith('/')) return configured;
    try {
      const parsed = new URL(configured);
      if (parsed.protocol === 'https:') return configured;
    } catch {
      return '/api/meta-capi/event';
    }
  }
  if (
    typeof window !== 'undefined' &&
    window.location.hostname.toLowerCase().endsWith('shopbd.workers.dev')
  ) {
    return 'https://ss-meta-capi.shopbd.workers.dev/api/meta-capi/event';
  }
  return '/api/meta-capi/event';
}

function sendCapiEvent(params: {
  eventName: string;
  eventId: string;
  customData?: Record<string, unknown>;
  userData?: {
    phone?: string;
    name?: string;
    city?: string;
    email?: string;
  };
}): void {
  if (typeof window === 'undefined' || capiUnavailable) return;
  if (shouldSuppressAutoEvent()) return;
  const endpoint = getCapiEndpoint();
  const fbp = getCookieValue('_fbp');
  const fbc = getFbcValue();
  const payload = {
    event_name: params.eventName,
    event_id: params.eventId,
    event_source_url: window.location.href,
    custom_data: params.customData || {},
    user_data: {
      ...(fbp ? { fbp } : {}),
      ...(fbc ? { fbc } : {}),
      ...(params.userData?.phone ? { phone: params.userData.phone } : {}),
      ...(params.userData?.name ? { name: params.userData.name } : {}),
      ...(params.userData?.city ? { city: params.userData.city } : {}),
      ...(params.userData?.email ? { email: params.userData.email } : {}),
    },
  };
  try {
    void fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      keepalive: true,
    })
      .then((res) => {
        const ct = (res.headers.get('content-type') || '').toLowerCase();
        if (res.status === 404 || res.status === 405 || res.status === 503 || ct.includes('text/html')) {
          capiUnavailable = true;
        }
      })
      .catch(() => {
        // Silent — browser Pixel continues normally
      });
  } catch {
    // Ignore fetch errors
  }
}

function isNonProductionPreviewHost(): boolean {
  if (typeof window === 'undefined') return false;
  const host = (window.location.hostname || '').toLowerCase();
  if (!host) return true;
  if (host === 'localhost' || host === '127.0.0.1' || host === '0.0.0.0' || host === '[::1]') {
    return true;
  }
  if (
    host.endsWith('.run.app') ||
    host.endsWith('.googleusercontent.com') ||
    host.endsWith('.local') ||
    host.startsWith('ais-dev-') ||
    host.startsWith('ais-pre-')
  ) {
    return true;
  }
  return false;
}

function shouldSuppressAutoEvent(): boolean {
  if (typeof window === 'undefined') return true;
  if (window.__btFbPixelSuppressed) return true;
  if (isNonProductionPreviewHost()) return true;
  return false;
}

function makeEventId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}-${Date.now()}-${rand}`;
}

function isDuplicateWithin(key: string, windowMs: number): boolean {
  const now = Date.now();
  const prev = memoryDedupTimestamps.get(key);
  if (prev !== undefined && now - prev < windowMs) {
    return true;
  }
  memoryDedupTimestamps.set(key, now);
  if (memoryDedupTimestamps.size > 150) {
    for (const [k, ts] of memoryDedupTimestamps) {
      if (now - ts > 60_000) memoryDedupTimestamps.delete(k);
    }
  }
  return false;
}

function readStoredOrderIds(): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(TRACKED_ORDERS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function hasOrderAlreadyTracked(orderId: string): boolean {
  if (memoryTrackedOrderIds.has(orderId)) return true;
  const stored = readStoredOrderIds();
  if (stored.includes(orderId)) {
    memoryTrackedOrderIds.add(orderId);
    return true;
  }
  return false;
}

function markOrderAsTracked(orderId: string): void {
  memoryTrackedOrderIds.add(orderId);
  if (typeof window === 'undefined') return;
  try {
    const current = readStoredOrderIds().filter((id) => id !== orderId);
    current.push(orderId);
    const trimmed = current.slice(-TRACKED_ORDERS_MAX);
    window.localStorage.setItem(TRACKED_ORDERS_KEY, JSON.stringify(trimmed));
  } catch {
    // Ignore storage quota or blocked storage errors
  }
}

function isRecentDuplicatePurchaseFingerprint(fp: string): boolean {
  if (typeof window === 'undefined') return false;
  const now = Date.now();
  try {
    const raw = window.localStorage.getItem(PURCHASE_FP_KEY);
    if (raw) {
      const list = JSON.parse(raw);
      if (Array.isArray(list)) {
        const hit = list.some(
          (entry: PurchaseFingerprintRecord) =>
            entry && entry.fp === fp && typeof entry.at === 'number' && now - entry.at < PURCHASE_FP_WINDOW_MS
        );
        if (hit) return true;
      }
    }
  } catch {
    // Ignore storage errors
  }
  return false;
}

function savePurchaseFingerprint(fp: string): void {
  if (typeof window === 'undefined') return;
  const now = Date.now();
  try {
    const raw = window.localStorage.getItem(PURCHASE_FP_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    const list: PurchaseFingerprintRecord[] = Array.isArray(parsed)
      ? parsed.filter(
          (entry: PurchaseFingerprintRecord) =>
            entry && typeof entry.fp === 'string' && typeof entry.at === 'number' && now - entry.at < PURCHASE_FP_WINDOW_MS
        )
      : [];
    list.push({ fp, at: now });
    window.localStorage.setItem(PURCHASE_FP_KEY, JSON.stringify(list.slice(-30)));
  } catch {
    // Ignore storage errors
  }
}

function toSafeNumber(value: unknown, fallback = 0): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function getCurrentPageKey(): string {
  if (typeof window === 'undefined') return '/';
  return `${window.location.pathname || '/'}${window.location.search || ''}`;
}

/**
 * Suppresses passive Meta Pixel tracking while the owner is working inside the Admin Panel
 * so admin previews/edits never pollute Ads Manager data.
 */
export function setFacebookPixelSuppressed(suppressed: boolean): void {
  if (typeof window === 'undefined') return;
  window.__btFbPixelSuppressed = suppressed;
  if (suppressed) {
    pendingEvents = [];
  }
}

/**
 * Extracts a clean numeric Meta Pixel ID (5–25 digits) whether the user pastes
 * only digits ("123456789012345"), a full Meta Pixel snippet (fbq('init', '123...')),
 * or an Events Manager / noscript URL (?id=123...).
 */
export function extractFacebookPixelId(raw?: string): string {
  const input = String(raw || '').trim();
  if (!input) return '';

  const initMatch = input.match(/fbq\(\s*['"]init['"]\s*,\s*['"](\d{5,25})['"]/i);
  if (initMatch?.[1]) return initMatch[1];

  const urlMatch = input.match(/[?&]id=(\d{5,25})/i);
  if (urlMatch?.[1]) return urlMatch[1];

  const digits = input.replace(/[^\d]/g, '');
  return /^\d{5,25}$/.test(digits) ? digits : '';
}

export function isFacebookPixelActive(): boolean {
  return typeof window !== 'undefined' && Boolean(window.__btActiveFbPixelId && window.fbq);
}

export function isFacebookPixelScriptBlocked(): boolean {
  return typeof window !== 'undefined' && window.__btFbPixelScriptStatus === 'blocked';
}

function dispatchToFbq(
  pixelId: string,
  eventName: string,
  params?: Record<string, unknown>,
  options?: { eventID?: string }
): boolean {
  if (typeof window === 'undefined' || !window.fbq) return false;
  try {
    if (options?.eventID) {
      window.fbq('trackSingle', pixelId, eventName, params || {}, options);
    } else if (params) {
      window.fbq('trackSingle', pixelId, eventName, params);
    } else {
      window.fbq('trackSingle', pixelId, eventName);
    }
    return true;
  } catch {
    return false;
  }
}

function flushPendingEvents(pixelId: string, skipPageView = false): void {
  if (!pendingEvents.length) return;
  if (shouldSuppressAutoEvent()) {
    pendingEvents = [];
    return;
  }
  const now = Date.now();
  const toSend = pendingEvents.filter((ev) => now - ev.createdAt <= PENDING_TTL_MS);
  pendingEvents = [];
  for (const ev of toSend) {
    if (skipPageView && ev.eventName === 'PageView') continue;
    dispatchToFbq(pixelId, ev.eventName, ev.params, ev.options);
  }
}

function trackSingleEvent(
  eventName: string,
  params?: Record<string, unknown>,
  options?: { eventID?: string },
  capiUserData?: { phone?: string; name?: string; city?: string; email?: string }
): boolean {
  if (typeof window === 'undefined') return false;
  if (shouldSuppressAutoEvent()) return false;

  if (options?.eventID) {
    sendCapiEvent({
      eventName,
      eventId: options.eventID,
      customData: params,
      userData: capiUserData,
    });
  }

  if (!isFacebookPixelActive() || !window.__btActiveFbPixelId) {
    // Buffer early events (e.g. direct landing page ViewContent) until cloud settings arrive
    const now = Date.now();
    pendingEvents = pendingEvents.filter((ev) => now - ev.createdAt <= PENDING_TTL_MS);
    if (pendingEvents.length >= PENDING_MAX) pendingEvents.shift();
    pendingEvents.push({ eventName, params, options, createdAt: now });
    return false;
  }
  return dispatchToFbq(window.__btActiveFbPixelId, eventName, params, options);
}

function ensureFbqBootstrap(): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  if (!window.fbq) {
    // Exact official Meta Pixel bootstrap queue using `arguments`
    const fbq: FbqFn = function () {
      if (fbq.callMethod) {
        // eslint-disable-next-line prefer-rest-params
        fbq.callMethod.apply(fbq, arguments as unknown as unknown[]);
      } else {
        // eslint-disable-next-line prefer-rest-params
        fbq.queue?.push(arguments);
      }
    };
    fbq.push = fbq;
    fbq.loaded = true;
    fbq.version = '2.0';
    fbq.queue = [];
    // Prevent Meta fbevents.js from firing automatic duplicate PageView events (with empty Event ID)
    // whenever the SPA updates the URL via history.pushState / replaceState.
    fbq.disablePushState = true;
    window.fbq = fbq;
    if (!window._fbq) window._fbq = fbq;
  }

  const existingScript = document.querySelector('script[data-bt-fb-pixel="1"]');
  if (!existingScript) {
    window.__btFbPixelScriptStatus = 'loading';
    const script = document.createElement('script');
    script.async = true;
    script.src = 'https://connect.facebook.net/en_US/fbevents.js';
    script.setAttribute('data-bt-fb-pixel', '1');
    script.onload = () => {
      window.__btFbPixelScriptStatus = 'loaded';
    };
    script.onerror = () => {
      window.__btFbPixelScriptStatus = 'blocked';
    };
    document.head.appendChild(script);
  }
}

export function syncFacebookPixel(
  enabled: boolean,
  rawPixelId?: string,
  authoritative = false
): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  // Never initialize a cached/snapshot Pixel ID before cloud siteSettings confirm the active ID
  // (prevents an old Pixel ID from initializing alongside the new Pixel ID on first load).
  if (!authoritative) return;

  const pixelId = enabled ? extractFacebookPixelId(rawPixelId) : '';
  if (!pixelId || isNonProductionPreviewHost()) {
    window.__btActiveFbPixelId = undefined;
    pendingEvents = [];
    return;
  }
  if (window.__btActiveFbPixelId === pixelId && window.fbq) {
    flushPendingEvents(pixelId);
    return;
  }

  try {
    ensureFbqBootstrap();
    if (!window.__btInitializedFbPixelIds) {
      window.__btInitializedFbPixelIds = {};
    }
    if (!window.__btFbPixelInitialPageViewSent) {
      window.__btFbPixelInitialPageViewSent = {};
    }
    window.__btActiveFbPixelId = pixelId;

    if (!window.__btInitializedFbPixelIds[pixelId]) {
      if (window.fbq) {
        window.fbq.disablePushState = true;
      }
      // Disable Meta's automatic button-click detection (prevents unwanted SubscribedButtonClick
      // on buttons like BACK TO STORE) while keeping all explicit manual events & cookies active.
      window.fbq?.('set', 'autoConfig', false, pixelId);
      window.fbq?.('init', pixelId);
      window.__btInitializedFbPixelIds[pixelId] = true;
    }
    let sentInitialPageView = false;
    if (!window.__btFbPixelInitialPageViewSent[pixelId] && !shouldSuppressAutoEvent()) {
      const pageKey = getCurrentPageKey();
      memoryDedupTimestamps.set(`pv:${pageKey}`, Date.now());
      dispatchToFbq(pixelId, 'PageView', undefined, { eventID: makeEventId('pv') });
      window.__btFbPixelInitialPageViewSent[pixelId] = true;
      sentInitialPageView = true;
    }
    flushPendingEvents(pixelId, sentInitialPageView);
  } catch {
    window.__btFbPixelScriptStatus = 'blocked';
  }
}

/**
 * Manual test event triggered explicitly from the Admin Panel "TEST PIXEL" button.
 * Always dispatches even while admin panel suppression is active.
 */
export function sendTestFacebookPixelEvent(): boolean {
  if (!isFacebookPixelActive() || !window.__btActiveFbPixelId) return false;
  return dispatchToFbq(window.__btActiveFbPixelId, 'PageView', undefined, {
    eventID: `test-${Date.now()}`,
  });
}

export function trackFbPageView(): void {
  if (shouldSuppressAutoEvent()) return;
  const pageKey = getCurrentPageKey();
  if (isDuplicateWithin(`pv:${pageKey}`, PAGE_VIEW_DEDUP_MS)) return;
  trackSingleEvent('PageView', undefined, { eventID: makeEventId('pv') });
}

export function trackFbViewContent(params: {
  id: string;
  name: string;
  price: number;
  category?: string;
}): void {
  if (shouldSuppressAutoEvent()) return;
  const id = String(params.id || '').trim();
  if (!id) return;
  const price = Math.max(0, Math.round(toSafeNumber(params.price, 0)));
  if (price <= 0) return;
  if (isDuplicateWithin(`vc:${id}`, VIEW_CONTENT_DEDUP_MS)) return;

  const payload: Record<string, unknown> = {
    content_ids: [id],
    content_name: String(params.name || '').trim() || id,
    content_type: 'product',
    contents: [{ id, quantity: 1, item_price: price }],
    value: price,
    currency: 'BDT',
  };
  if (params.category && params.category.trim()) {
    payload.content_category = params.category.trim();
  }
  trackSingleEvent('ViewContent', payload, { eventID: makeEventId('vc') });
}

export function trackFbAddToCart(params: {
  id: string;
  name: string;
  price: number;
  quantity?: number;
}): void {
  if (shouldSuppressAutoEvent()) return;
  const id = String(params.id || '').trim();
  if (!id) return;
  const qty = Math.max(1, Math.round(toSafeNumber(params.quantity, 1)));
  const unitPrice = Math.max(0, Math.round(toSafeNumber(params.price, 0)));
  if (unitPrice <= 0) return;
  const totalValue = unitPrice * qty;
  if (isDuplicateWithin(`atc:${id}:${qty}:${unitPrice}`, ADD_TO_CART_DEDUP_MS)) return;

  trackSingleEvent(
    'AddToCart',
    {
      content_ids: [id],
      content_name: String(params.name || '').trim() || id,
      content_type: 'product',
      contents: [{ id, quantity: qty, item_price: unitPrice }],
      value: totalValue,
      currency: 'BDT',
      num_items: qty,
    },
    { eventID: makeEventId('atc') }
  );
}

export function trackFbInitiateCheckout(params: {
  total: number;
  items: { productId: string; quantity: number; price?: number }[];
}): void {
  if (shouldSuppressAutoEvent()) return;
  const validItems = (params.items || [])
    .map((i) => ({
      id: String(i.productId || '').trim(),
      quantity: Math.max(1, Math.round(toSafeNumber(i.quantity, 1))),
      price: i.price !== undefined ? Math.max(0, Math.round(toSafeNumber(i.price, 0))) : undefined,
    }))
    .filter((i) => Boolean(i.id));
  if (!validItems.length) return;

  const value = Math.max(0, Math.round(toSafeNumber(params.total, 0)));
  if (value <= 0) return;
  const sig = `${validItems.map((i) => `${i.id}x${i.quantity}`).join(',')}:${value}`;
  if (isDuplicateWithin(`ic:${sig}`, CHECKOUT_DEDUP_MS)) return;

  trackSingleEvent(
    'InitiateCheckout',
    {
      content_ids: validItems.map((i) => i.id),
      content_type: 'product',
      contents: validItems.map((i) =>
        i.price !== undefined
          ? { id: i.id, quantity: i.quantity, item_price: i.price }
          : { id: i.id, quantity: i.quantity }
      ),
      value,
      currency: 'BDT',
      num_items: validItems.reduce((sum, i) => sum + i.quantity, 0),
    },
    { eventID: makeEventId('ic') }
  );
}

export function trackFbPurchase(params: {
  orderId: string;
  total: number;
  customerPhone?: string;
  customerName?: string;
  customerCity?: string;
  contentName?: string;
  contentCategory?: string;
  items: { productId: string; quantity: number; price?: number }[];
}): void {
  if (shouldSuppressAutoEvent()) return;

  const orderId = String(params.orderId || '').trim();
  if (!orderId) return;

  // Permanent deduplication — the exact same order ID can NEVER fire twice
  if (hasOrderAlreadyTracked(orderId)) return;

  const total = Math.round(toSafeNumber(params.total, 0));
  if (total <= 0 || total > MAX_REASONABLE_ORDER_VALUE) return;

  // Anti-junk phone validation — never send bogus/test phones (e.g. "DDDDDDDD") to Ads Manager
  if (params.customerPhone !== undefined && !isValidBangladeshPhone(params.customerPhone)) {
    return;
  }

  const validItems = (params.items || [])
    .map((i) => ({
      id: String(i.productId || '').trim(),
      quantity: Math.max(1, Math.round(toSafeNumber(i.quantity, 1))),
      price: i.price !== undefined ? Math.max(0, Math.round(toSafeNumber(i.price, 0))) : undefined,
    }))
    .filter((i) => Boolean(i.id));
  if (!validItems.length) return;

  // Short-window fingerprint guard against repeat orders from same buyer within 60 seconds
  const normPhone = params.customerPhone ? normalizeBangladeshPhone(params.customerPhone) : '';
  const itemsSig = validItems
    .map((i) => `${i.id}x${i.quantity}`)
    .sort()
    .join(',');
  const fp = normPhone ? `${normPhone}|${total}|${itemsSig}` : '';
  if (fp && isRecentDuplicatePurchaseFingerprint(fp)) {
    markOrderAsTracked(orderId);
    return;
  }

  // Mark before dispatch so synchronous re-entry can never double-fire
  markOrderAsTracked(orderId);
  if (fp) savePurchaseFingerprint(fp);

  const payload: Record<string, unknown> = {
    content_ids: validItems.map((i) => i.id),
    content_type: 'product',
    contents: validItems.map((i) =>
      i.price !== undefined
        ? { id: i.id, quantity: i.quantity, item_price: i.price }
        : { id: i.id, quantity: i.quantity }
    ),
    value: total,
    currency: 'BDT',
    num_items: validItems.reduce((sum, i) => sum + i.quantity, 0),
    order_id: orderId,
  };
  if (params.contentName && params.contentName.trim()) {
    payload.content_name = params.contentName.trim();
  }
  if (params.contentCategory && params.contentCategory.trim()) {
    payload.content_category = params.contentCategory.trim();
  }

  // Pass customer info strictly to first-party server CAPI (hashed with SHA-256 server-side),
  // NEVER into window.fbq browser payload.
  trackSingleEvent('Purchase', payload, { eventID: orderId }, {
    phone: normPhone || undefined,
    name: params.customerName?.trim() || undefined,
    city: params.customerCity?.trim() || undefined,
  });
}

export function trackFbSearch(query: string): void {
  if (shouldSuppressAutoEvent()) return;
  const clean = String(query || '').trim();
  if (clean.length < 2) return;
  if (isDuplicateWithin(`srch:${clean.toLowerCase()}`, 3_000)) return;
  trackSingleEvent(
    'Search',
    { search_string: clean.slice(0, 120) },
    { eventID: makeEventId('srch') }
  );
}

export function trackFbContact(channel?: string): void {
  if (shouldSuppressAutoEvent()) return;
  const label = String(channel || 'Contact').trim() || 'Contact';
  if (isDuplicateWithin(`ct:${label}`, CONTACT_DEDUP_MS)) return;
  trackSingleEvent('Contact', channel ? { content_name: label } : undefined, {
    eventID: makeEventId('ct'),
  });
}
