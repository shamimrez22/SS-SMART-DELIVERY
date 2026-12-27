// Zero-dependency server-side Supabase PostgREST client.
// Reads credentials strictly from server process.env (never exposed to browser).

type SupabaseRow = Record<string, unknown>;

const REQUEST_TIMEOUT_MS = 10_000;

function cleanEnv(raw: string | undefined): string {
  return String(raw || '')
    .trim()
    .replace(/^['"]+|['"]+$/g, '')
    .trim();
}

function getSupabaseUrl(): string {
  const raw = cleanEnv(process.env.SUPABASE_URL).replace(/\/+$/, '');
  if (!raw) return '';
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return '';
    return parsed.origin + parsed.pathname.replace(/\/+$/, '');
  } catch {
    return '';
  }
}

function getAnonKey(): string {
  return cleanEnv(process.env.SUPABASE_ANON_KEY);
}

function getServiceRoleKey(): string {
  return cleanEnv(process.env.SUPABASE_SERVICE_ROLE_KEY);
}

function isLikelyJwt(key: string): boolean {
  return key.startsWith('eyJ') && key.split('.').length === 3;
}

function isValidAnonKey(key: string): boolean {
  return key.startsWith('sb_publishable_') || isLikelyJwt(key);
}

function isValidServiceKey(key: string): boolean {
  return key.startsWith('sb_secret_') || isLikelyJwt(key);
}

function getReadKey(preferAdmin = false): string {
  const anon = getAnonKey();
  const srv = getServiceRoleKey();
  if (preferAdmin) return isValidServiceKey(srv) ? srv : '';
  // Least privilege: prefer valid public anon/publishable key for public storefront reads.
  if (isValidAnonKey(anon)) return anon;
  if (isValidServiceKey(srv)) return srv;
  return '';
}

export function isSupabaseConfigured(): boolean {
  return Boolean(
    getSupabaseUrl() && (isValidAnonKey(getAnonKey()) || isValidServiceKey(getServiceRoleKey()))
  );
}

export function isSupabaseAdminConfigured(): boolean {
  return Boolean(getSupabaseUrl() && isValidServiceKey(getServiceRoleKey()));
}

function buildSupabaseHeaders(key: string, extra?: Record<string, string>): Record<string, string> {
  const headers: Record<string, string> = {
    apikey: key,
    Accept: 'application/json',
    ...extra,
  };
  // Only legacy JWT anon/service_role keys belong in Authorization: Bearer.
  // Modern sb_publishable_ / sb_secret_ keys use the apikey header only.
  if (!key.startsWith('sb_') && key.split('.').length === 3) {
    headers.Authorization = `Bearer ${key}`;
  }
  return headers;
}

async function supabaseRequest<T = unknown>(
  tablePath: string,
  options: {
    method?: 'GET' | 'POST' | 'PATCH' | 'DELETE';
    key: string;
    body?: unknown;
    prefer?: string;
  }
): Promise<T> {
  const baseUrl = getSupabaseUrl();
  if (!baseUrl || !options.key) {
    throw new Error('SUPABASE_NOT_CONFIGURED');
  }
  const extra: Record<string, string> = {};
  if (options.body !== undefined) {
    extra['Content-Type'] = 'application/json';
  }
  if (options.prefer) {
    extra.Prefer = options.prefer;
  }
  const headers = buildSupabaseHeaders(options.key, extra);

  const resp = await fetch(`${baseUrl}/rest/v1/${tablePath}`, {
    method: options.method || 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });

  if (!resp.ok) {
    const status = resp.status;
    throw new Error(`SUPABASE_HTTP_${status}`);
  }

  if (resp.status === 204) return undefined as T;
  const text = await resp.text();
  if (!text) return undefined as T;
  return JSON.parse(text) as T;
}

let lastSupaReadWarnAt = 0;
let supaTablesMissingUntil = 0;

function logSupaReadWarningOnce(message: string): void {
  const now = Date.now();
  if (now - lastSupaReadWarnAt > 5 * 60 * 1000) {
    lastSupaReadWarnAt = now;
    console.warn(`[Supabase] ${message}`);
  }
}

async function safePublicSelect<T>(tablePath: string, fallback: T): Promise<T> {
  const key = getReadKey(false);
  if (!key) return fallback;
  // Back off briefly if schema.sql tables don't exist yet so we don't spam Supabase or logs
  if (Date.now() < supaTablesMissingUntil) return fallback;
  try {
    return await supabaseRequest<T>(tablePath, { method: 'GET', key });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg === 'SUPABASE_HTTP_404') {
      supaTablesMissingUntil = Date.now() + 60_000;
      logSupaReadWarningOnce('Tables not found yet — run supabase/schema.sql in Supabase SQL Editor. Using local fallback.');
      return fallback;
    }
    if (msg === 'SUPABASE_HTTP_401' || msg === 'SUPABASE_HTTP_403') {
      logSupaReadWarningOnce('Public read unauthorized — check SUPABASE_ANON_KEY and RLS policies. Using local fallback.');
      return fallback;
    }
    logSupaReadWarningOnce(`Read skipped (${msg}). Using local fallback.`);
    return fallback;
  }
}

function toNumber(val: unknown, fallback = 0): number {
  const n = Number(val);
  return Number.isFinite(n) ? n : fallback;
}

function toNullableNumber(val: unknown): number | null {
  if (val === undefined || val === null || val === '') return null;
  const n = Number(val);
  return Number.isFinite(n) ? n : null;
}

function toStringOrNull(val: unknown): string | null {
  if (typeof val !== 'string') return null;
  const trimmed = val.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function toArray(val: unknown): unknown[] {
  return Array.isArray(val) ? val : [];
}

function omitUndefined<T extends SupabaseRow>(obj: T): SupabaseRow {
  const out: SupabaseRow = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) out[k] = v;
  }
  return out;
}

async function replaceTableRows(
  table: string,
  rows: SupabaseRow[],
  options: { idField?: string; preserveWhenEmpty?: boolean } = {}
): Promise<void> {
  const key = getServiceRoleKey();
  if (!key) throw new Error('SUPABASE_ADMIN_KEY_MISSING');

  const idField = options.idField || 'id';
  if (rows.length > 0) {
    // Batch upserts in chunks of 100 to avoid oversized payloads
    for (let i = 0; i < rows.length; i += 100) {
      const chunk = rows.slice(i, i + 100);
      await supabaseRequest(`${table}?on_conflict=${encodeURIComponent(idField)}`, {
        method: 'POST',
        key,
        body: chunk,
        prefer: 'resolution=merge-duplicates,return=minimal',
      });
    }
  } else if (options.preserveWhenEmpty) {
    return;
  }

  // Delete rows that are no longer present in the incoming snapshot
  const existing = await supabaseRequest<Array<SupabaseRow>>(
    `${table}?select=${encodeURIComponent(idField)}`,
    { method: 'GET', key }
  );
  const keepIds = new Set(rows.map((r) => String(r[idField] ?? '')));
  const staleIds = (Array.isArray(existing) ? existing : [])
    .map((r) => String(r[idField] ?? ''))
    .filter((id) => id && !keepIds.has(id));

  for (let i = 0; i < staleIds.length; i += 10) {
    const batch = staleIds.slice(i, i + 10);
    await Promise.all(
      batch.map((staleId) =>
        supabaseRequest(`${table}?${encodeURIComponent(idField)}=eq.${encodeURIComponent(staleId)}`, {
          method: 'DELETE',
          key,
          prefer: 'return=minimal',
        })
      )
    );
  }
}

// --- Keep-Alive ---
export async function pingSupabaseKeepAlive(): Promise<{
  ok: boolean;
  configured: boolean;
  status?: number;
  mode?: 'upsert' | 'read';
  hint?: string;
  anonReadOk?: boolean;
  anonHint?: string;
}> {
  const baseUrl = getSupabaseUrl();
  const serviceKey = getServiceRoleKey();
  const anonKey = getAnonKey();
  if (!baseUrl || (!serviceKey && !anonKey)) {
    return { ok: false, configured: false };
  }

  const classifyError = async (resp: Response, keyUsed: string): Promise<string> => {
    let bodyText = '';
    try {
      bodyText = (await resp.text()).slice(0, 300);
    } catch {
      bodyText = '';
    }
    const lower = bodyText.toLowerCase();
    if (keyUsed === serviceKey && keyUsed.startsWith('sb_publishable_')) {
      return 'PUBLISHABLE_KEY_USED_AS_SERVICE_ROLE';
    }
    if (resp.status === 404 || lower.includes('relation') || lower.includes('could not find the table')) {
      return 'SCHEMA_SQL_NOT_RUN_YET';
    }
    if (resp.status === 401) {
      if (lower.includes('invalid api key')) return 'INVALID_API_KEY';
      if (lower.includes('jwt')) return 'INVALID_JWT_FORMAT';
      return 'UNAUTHORIZED_KEY';
    }
    if (resp.status === 403) return 'PERMISSION_OR_RLS_DENIED';
    return `HTTP_${resp.status}`;
  };

  try {
    if (isValidServiceKey(serviceKey)) {
      const resp = await fetch(`${baseUrl}/rest/v1/keepalive_pings?on_conflict=id`, {
        method: 'POST',
        headers: buildSupabaseHeaders(serviceKey, {
          'Content-Type': 'application/json',
          Prefer: 'resolution=merge-duplicates,return=minimal',
        }),
        body: JSON.stringify([{ id: 1, last_ping: new Date().toISOString() }]),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      if (resp.ok) {
        return { ok: true, configured: true, status: resp.status, mode: 'upsert' };
      }
      const hint = await classifyError(resp, serviceKey);
      // Also check anon key read health so we know whether both keys or only service key failed
      let anonReadOk: boolean | undefined;
      let anonHint: string | undefined;
      if (anonKey) {
        const readResp = await fetch(`${baseUrl}/rest/v1/keepalive_pings?select=id,last_ping&limit=1`, {
          method: 'GET',
          headers: buildSupabaseHeaders(anonKey),
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        });
        anonReadOk = readResp.ok;
        if (!readResp.ok) {
          anonHint = await classifyError(readResp, anonKey);
        }
      }
      return {
        ok: false,
        configured: true,
        status: resp.status,
        mode: 'upsert',
        hint,
        anonReadOk,
        ...(anonHint ? { anonHint } : {}),
      };
    }

    const resp = await fetch(`${baseUrl}/rest/v1/keepalive_pings?select=id,last_ping&limit=1`, {
      method: 'GET',
      headers: buildSupabaseHeaders(anonKey),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (resp.ok) {
      return { ok: true, configured: true, status: resp.status, mode: 'read' };
    }
    return {
      ok: false,
      configured: true,
      status: resp.status,
      mode: 'read',
      hint: await classifyError(resp, anonKey),
    };
  } catch {
    return { ok: false, configured: true, hint: 'NETWORK_ERROR' };
  }
}

// --- Products ---
function mapProductToRow(p: SupabaseRow): SupabaseRow {
  const now = new Date().toISOString();
  return {
    id: String(p.id || '').trim(),
    sku: String(p.sku || p.id || '').trim(),
    post_id: toStringOrNull(p.postId),
    name: String(p.name || ''),
    name_en: String(p.nameEn || ''),
    category: String(p.category || 'Uncategorized'),
    subcategory: toStringOrNull(p.subcategory),
    price: Math.max(0, toNumber(p.price, 0)),
    discount_percent: toNullableNumber(p.discountPercent),
    dhaka_delivery_charge:
      p.dhakaDeliveryCharge !== undefined && p.dhakaDeliveryCharge !== null && p.dhakaDeliveryCharge !== ''
        ? Math.max(0, Math.round(toNumber(p.dhakaDeliveryCharge, 0)))
        : null,
    outside_delivery_charge:
      p.outsideDeliveryCharge !== undefined &&
      p.outsideDeliveryCharge !== null &&
      p.outsideDeliveryCharge !== ''
        ? Math.max(0, Math.round(toNumber(p.outsideDeliveryCharge, 0)))
        : null,
    stock: Math.max(0, Math.round(toNumber(p.stock, 0))),
    unit: toStringOrNull(p.unit),
    material: toStringOrNull(p.material),
    origin: toStringOrNull(p.origin),
    description: String(p.description || ''),
    description_en: toStringOrNull(p.descriptionEn),
    care_instructions: toStringOrNull(p.careInstructions),
    image: String(p.image || ''),
    gallery: toArray(p.gallery),
    variants: toArray(p.variants),
    tags: toArray(p.tags),
    featured: Boolean(p.featured),
    direct_to_landing: Boolean(p.directToLanding),
    rating: toNumber(p.rating, 5),
    vendor_id: String(p.vendorId || 'v-rupgonj'),
    created_at: typeof p.createdAt === 'string' && p.createdAt ? p.createdAt : now,
    updated_at: now,
  };
}

function mapRowToProduct(r: SupabaseRow): SupabaseRow {
  return omitUndefined({
    id: r.id,
    sku: r.sku,
    postId: r.post_id ?? undefined,
    name: r.name,
    nameEn: r.name_en ?? '',
    category: r.category,
    subcategory: r.subcategory ?? undefined,
    price: toNumber(r.price, 0),
    discountPercent: r.discount_percent !== null && r.discount_percent !== undefined ? toNumber(r.discount_percent) : undefined,
    dhakaDeliveryCharge:
      r.dhaka_delivery_charge !== null && r.dhaka_delivery_charge !== undefined
        ? toNumber(r.dhaka_delivery_charge)
        : undefined,
    outsideDeliveryCharge:
      r.outside_delivery_charge !== null && r.outside_delivery_charge !== undefined
        ? toNumber(r.outside_delivery_charge)
        : undefined,
    stock: toNumber(r.stock, 0),
    unit: r.unit ?? undefined,
    material: r.material ?? undefined,
    origin: r.origin ?? undefined,
    description: r.description ?? '',
    descriptionEn: r.description_en ?? undefined,
    careInstructions: r.care_instructions ?? undefined,
    image: r.image ?? '',
    gallery: toArray(r.gallery),
    variants: toArray(r.variants),
    tags: toArray(r.tags),
    featured: Boolean(r.featured),
    directToLanding: Boolean(r.direct_to_landing),
    rating: toNumber(r.rating, 5),
    vendorId: r.vendor_id || 'v-rupgonj',
    createdAt: r.created_at,
  });
}

export async function listSupabaseProducts(): Promise<SupabaseRow[]> {
  const rows = await safePublicSelect<SupabaseRow[]>(
    'products?select=*&order=updated_at.desc',
    []
  );
  return (Array.isArray(rows) ? rows : []).map(mapRowToProduct);
}

export async function upsertSupabaseProduct(product: SupabaseRow): Promise<void> {
  const key = getServiceRoleKey();
  if (!key) throw new Error('SUPABASE_ADMIN_KEY_MISSING');
  await supabaseRequest('products?on_conflict=id', {
    method: 'POST',
    key,
    body: [mapProductToRow(product)],
    prefer: 'resolution=merge-duplicates,return=minimal',
  });
}

export async function replaceSupabaseProducts(products: SupabaseRow[]): Promise<void> {
  const valid = products
    .filter((p) => p && typeof p.id === 'string' && p.id.trim().length > 0)
    .map(mapProductToRow);
  await replaceTableRows('products', valid);
}

export async function deleteSupabaseProduct(id: string): Promise<void> {
  const key = getServiceRoleKey();
  if (!key) throw new Error('SUPABASE_ADMIN_KEY_MISSING');
  await supabaseRequest(`products?id=eq.${encodeURIComponent(id)}`, {
    method: 'DELETE',
    key,
    prefer: 'return=minimal',
  });
}

// --- Categories ---
function mapCategoryToRow(c: SupabaseRow, idx: number): SupabaseRow {
  return {
    id: String(c.id || c.slug || `cat-${idx}`).trim(),
    slug: String(c.slug || c.id || `cat-${idx}`).trim(),
    name: String(c.name || ''),
    name_en: String(c.nameEn || ''),
    subtitle: String(c.subtitle || ''),
    image: String(c.image || ''),
    promo_banner: toStringOrNull(c.promoBanner),
    subcategories: toArray(c.subcategories),
    sort_order: Number.isFinite(Number(c.sortOrder)) ? Math.round(Number(c.sortOrder)) : idx,
    updated_at: new Date().toISOString(),
  };
}

function mapRowToCategory(r: SupabaseRow): SupabaseRow {
  return omitUndefined({
    id: r.id,
    slug: r.slug,
    name: r.name,
    nameEn: r.name_en ?? '',
    subtitle: r.subtitle ?? '',
    image: r.image ?? '',
    promoBanner: r.promo_banner ?? undefined,
    subcategories: toArray(r.subcategories),
    sortOrder: toNumber(r.sort_order, 0),
  });
}

export async function listSupabaseCategories(): Promise<SupabaseRow[]> {
  const rows = await safePublicSelect<SupabaseRow[]>(
    'categories?select=*&order=sort_order.asc',
    []
  );
  return (Array.isArray(rows) ? rows : []).map(mapRowToCategory);
}

export async function replaceSupabaseCategories(categories: SupabaseRow[]): Promise<void> {
  const valid = categories.map((c, idx) => mapCategoryToRow(c, idx)).filter((r) => String(r.id).length > 0);
  await replaceTableRows('categories', valid);
}

// --- Coupons ---
function mapCouponToRow(c: SupabaseRow): SupabaseRow {
  const code = String(c.code || '').trim().toUpperCase();
  return {
    id: String(c.id || code).trim(),
    code,
    label: String(c.label || ''),
    type: String(c.type || 'percent'),
    value: Math.max(0, toNumber(c.value, 0)),
    min_order: Math.max(0, toNumber(c.minOrder, 0)),
    active: c.active !== false,
    updated_at: new Date().toISOString(),
  };
}

function mapRowToCoupon(r: SupabaseRow): SupabaseRow {
  return {
    id: r.id,
    code: r.code,
    label: r.label ?? '',
    type: r.type || 'percent',
    value: toNumber(r.value, 0),
    minOrder: toNumber(r.min_order, 0),
    active: r.active !== false,
  };
}

export async function listSupabaseCoupons(): Promise<SupabaseRow[]> {
  const rows = await safePublicSelect<SupabaseRow[]>(
    'coupons?select=*&order=code.asc',
    []
  );
  return (Array.isArray(rows) ? rows : []).map(mapRowToCoupon);
}

export async function replaceSupabaseCoupons(coupons: SupabaseRow[]): Promise<void> {
  const valid = coupons
    .map(mapCouponToRow)
    .filter((r) => String(r.id).length > 0 && String(r.code).length > 0);
  await replaceTableRows('coupons', valid);
}

// --- Landing Pages ---
function mapLandingToRow(lp: SupabaseRow): SupabaseRow {
  const now = new Date().toISOString();
  return {
    id: String(lp.id || '').trim(),
    slug: String(lp.slug || '').trim().toLowerCase(),
    headline: String(lp.headline || ''),
    subheadline: String(lp.subheadline || ''),
    product_id: String(lp.productId || ''),
    main_image: toStringOrNull(lp.mainImage),
    related_category: toStringOrNull(lp.relatedCategory),
    related_product_ids: toArray(lp.relatedProductIds),
    offer_price: Math.max(0, toNumber(lp.offerPrice, 0)),
    regular_price: Math.max(0, toNumber(lp.regularPrice, 0)),
    badge_text: String(lp.badgeText || 'SPECIAL OFFER'),
    highlights: toArray(lp.highlights),
    cta_text: String(lp.ctaText || 'ORDER NOW'),
    active: lp.active !== false,
    created_at: typeof lp.createdAt === 'string' && lp.createdAt ? lp.createdAt : now,
    updated_at: now,
  };
}

function mapRowToLanding(r: SupabaseRow): SupabaseRow {
  const related = toArray(r.related_product_ids);
  return omitUndefined({
    id: r.id,
    slug: r.slug,
    headline: r.headline ?? '',
    subheadline: r.subheadline ?? '',
    productId: r.product_id ?? '',
    mainImage: r.main_image ?? undefined,
    relatedCategory: r.related_category ?? undefined,
    relatedProductIds: related.length > 0 ? related : undefined,
    offerPrice: toNumber(r.offer_price, 0),
    regularPrice: toNumber(r.regular_price, 0),
    badgeText: r.badge_text ?? 'SPECIAL OFFER',
    highlights: toArray(r.highlights),
    ctaText: r.cta_text ?? 'ORDER NOW',
    active: r.active !== false,
    createdAt: r.created_at,
  });
}

export async function listSupabaseLandingPages(): Promise<SupabaseRow[]> {
  const rows = await safePublicSelect<SupabaseRow[]>(
    'landing_pages?select=*&order=updated_at.desc',
    []
  );
  return (Array.isArray(rows) ? rows : []).map(mapRowToLanding);
}

export async function replaceSupabaseLandingPages(pages: SupabaseRow[]): Promise<void> {
  const valid = pages
    .filter((lp) => lp && typeof lp.id === 'string' && lp.id.trim().length > 0)
    .map(mapLandingToRow);
  await replaceTableRows('landing_pages', valid);
}

// --- Offers & Hero Slides ---
function mapSlideToRow(s: SupabaseRow, idx: number): SupabaseRow {
  return {
    id: String(s.id || `slide-${idx}`).trim(),
    kicker: String(s.kicker || ''),
    title: String(s.title || ''),
    subtitle: String(s.subtitle || ''),
    cta_label: String(s.ctaLabel || 'ORDER NOW'),
    cta_category: toStringOrNull(s.ctaCategory),
    image: String(s.image || ''),
    full_banner: Boolean(s.fullBanner),
    gradient: toStringOrNull(s.gradient),
    sort_order: idx,
    updated_at: new Date().toISOString(),
  };
}

function mapRowToSlide(r: SupabaseRow): SupabaseRow {
  return omitUndefined({
    id: r.id,
    kicker: r.kicker ?? '',
    title: r.title ?? '',
    subtitle: r.subtitle ?? '',
    ctaLabel: r.cta_label ?? 'ORDER NOW',
    ctaCategory: r.cta_category ?? undefined,
    image: r.image ?? '',
    fullBanner: Boolean(r.full_banner),
    gradient: r.gradient ?? undefined,
  });
}

export async function getSupabaseOffers(): Promise<SupabaseRow | null> {
  const [metaRows, slideRows] = await Promise.all([
    safePublicSelect<SupabaseRow[]>('store_meta?select=data&id=eq.offers&limit=1', []),
    safePublicSelect<SupabaseRow[]>('hero_slides?select=*&order=sort_order.asc', []),
  ]);
  const metaData =
    Array.isArray(metaRows) && metaRows[0] && typeof metaRows[0].data === 'object'
      ? (metaRows[0].data as SupabaseRow)
      : null;
  const heroSlides = (Array.isArray(slideRows) ? slideRows : []).map(mapRowToSlide);
  if (!metaData && heroSlides.length === 0) return null;
  return {
    ...(metaData || {}),
    heroSlides,
  };
}

export async function saveSupabaseOffers(offers: SupabaseRow): Promise<void> {
  const key = getServiceRoleKey();
  if (!key) throw new Error('SUPABASE_ADMIN_KEY_MISSING');
  const heroSlides = Array.isArray(offers.heroSlides)
    ? (offers.heroSlides as SupabaseRow[])
    : [];
  const metaPayload: SupabaseRow = { ...offers };
  delete metaPayload.heroSlides;

  await supabaseRequest('store_meta?on_conflict=id', {
    method: 'POST',
    key,
    body: [{ id: 'offers', data: metaPayload, updated_at: new Date().toISOString() }],
    prefer: 'resolution=merge-duplicates,return=minimal',
  });
  await replaceTableRows(
    'hero_slides',
    heroSlides.map((s, idx) => mapSlideToRow(s, idx))
  );
}

// --- Site Settings ---
export async function getSupabaseSettings(): Promise<SupabaseRow | null> {
  const rows = await safePublicSelect<SupabaseRow[]>(
    'site_settings?select=data&id=eq.main&limit=1',
    []
  );
  if (!Array.isArray(rows) || !rows[0] || typeof rows[0].data !== 'object') return null;
  return rows[0].data as SupabaseRow;
}

export async function saveSupabaseSettings(settings: SupabaseRow): Promise<void> {
  const key = getServiceRoleKey();
  if (!key) throw new Error('SUPABASE_ADMIN_KEY_MISSING');
  await supabaseRequest('site_settings?on_conflict=id', {
    method: 'POST',
    key,
    body: [{ id: 'main', data: settings, updated_at: new Date().toISOString() }],
    prefer: 'resolution=merge-duplicates,return=minimal',
  });
}

// --- Orders (Admin reads require SUPABASE_SERVICE_ROLE_KEY for PII safety; public inserts may use anon key) ---
function mapOrderToRow(o: SupabaseRow): SupabaseRow {
  const now = new Date().toISOString();
  return {
    id: String(o.id || '').trim(),
    customer_name: String(o.customerName || ''),
    customer_phone: String(o.customerPhone || ''),
    customer_email: toStringOrNull(o.customerEmail),
    address: String(o.address || ''),
    city: String(o.city || ''),
    delivery_area: String(o.deliveryArea || 'dhaka'),
    payment_method: String(o.paymentMethod || 'cod'),
    payment_sender_number: toStringOrNull(o.paymentSenderNumber),
    transaction_id: toStringOrNull(o.transactionId),
    coupon_code: toStringOrNull(o.couponCode),
    discount_amount: Math.max(0, toNumber(o.discountAmount, 0)),
    subtotal: Math.max(0, toNumber(o.subtotal, 0)),
    delivery_charge: Math.max(0, toNumber(o.deliveryCharge, 0)),
    total: Math.max(0, toNumber(o.total, 0)),
    status: String(o.status || 'Pending'),
    items: toArray(o.items),
    note: toStringOrNull(o.note),
    user_id: toStringOrNull(o.userId),
    created_at: typeof o.createdAt === 'string' && o.createdAt ? o.createdAt : now,
    updated_at: typeof o.updatedAt === 'string' && o.updatedAt ? o.updatedAt : now,
  };
}

function mapRowToOrder(r: SupabaseRow): SupabaseRow {
  return omitUndefined({
    id: r.id,
    customerName: r.customer_name,
    customerPhone: r.customer_phone,
    customerEmail: r.customer_email ?? undefined,
    address: r.address,
    city: r.city,
    deliveryArea: r.delivery_area || 'dhaka',
    paymentMethod: r.payment_method || 'cod',
    paymentSenderNumber: r.payment_sender_number ?? undefined,
    transactionId: r.transaction_id ?? undefined,
    couponCode: r.coupon_code ?? undefined,
    discountAmount: toNumber(r.discount_amount, 0),
    subtotal: toNumber(r.subtotal, 0),
    deliveryCharge: toNumber(r.delivery_charge, 0),
    total: toNumber(r.total, 0),
    status: r.status || 'Pending',
    items: toArray(r.items),
    note: r.note ?? undefined,
    userId: r.user_id ?? undefined,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  });
}

export async function listSupabaseOrders(): Promise<SupabaseRow[]> {
  const key = getServiceRoleKey();
  if (!key) return [];
  const rows = await supabaseRequest<SupabaseRow[]>(
    'orders?select=*&order=created_at.desc',
    { method: 'GET', key }
  );
  return (Array.isArray(rows) ? rows : []).map(mapRowToOrder);
}

export async function insertPublicSupabaseOrder(order: SupabaseRow): Promise<void> {
  const srv = getServiceRoleKey();
  const anon = getAnonKey();
  const validSrv = isValidServiceKey(srv);
  const key = validSrv ? srv : isValidAnonKey(anon) ? anon : '';
  if (!key) return;
  const row = { ...mapOrderToRow(order), status: 'Pending' };
  await supabaseRequest('orders', {
    method: 'POST',
    key,
    body: [row],
    prefer: validSrv ? 'resolution=merge-duplicates,return=minimal' : 'return=minimal',
  });
}

export async function upsertSupabaseOrder(order: SupabaseRow): Promise<void> {
  const key = getServiceRoleKey();
  if (!key) throw new Error('SUPABASE_ADMIN_KEY_MISSING');
  await supabaseRequest('orders?on_conflict=id', {
    method: 'POST',
    key,
    body: [mapOrderToRow(order)],
    prefer: 'resolution=merge-duplicates,return=minimal',
  });
}

export async function deleteSupabaseOrder(id: string): Promise<void> {
  const key = getServiceRoleKey();
  if (!key) throw new Error('SUPABASE_ADMIN_KEY_MISSING');
  await supabaseRequest(`orders?id=eq.${encodeURIComponent(id)}`, {
    method: 'DELETE',
    key,
    prefer: 'return=minimal',
  });
}

export async function bulkSupabaseOrders(
  ids: string[],
  action: 'status' | 'delete',
  status?: string
): Promise<void> {
  const key = getServiceRoleKey();
  if (!key) throw new Error('SUPABASE_ADMIN_KEY_MISSING');
  const cleanIds = ids.map((id) => String(id).trim()).filter(Boolean);
  if (cleanIds.length === 0) return;

  if (action === 'delete') {
    for (let i = 0; i < cleanIds.length; i += 10) {
      await Promise.all(
        cleanIds.slice(i, i + 10).map((id) =>
          supabaseRequest(`orders?id=eq.${encodeURIComponent(id)}`, {
            method: 'DELETE',
            key,
            prefer: 'return=minimal',
          })
        )
      );
    }
    return;
  }

  if (action === 'status' && status) {
    const now = new Date().toISOString();
    for (let i = 0; i < cleanIds.length; i += 10) {
      await Promise.all(
        cleanIds.slice(i, i + 10).map((id) =>
          supabaseRequest(`orders?id=eq.${encodeURIComponent(id)}`, {
            method: 'PATCH',
            key,
            body: { status, updated_at: now },
            prefer: 'return=minimal',
          })
        )
      );
    }
  }
}

// --- Payment Messages ---
function mapPaymentMsgToRow(m: SupabaseRow): SupabaseRow {
  const now = new Date().toISOString();
  return {
    id: String(m.id || '').trim(),
    method: m.method === 'nagad' ? 'nagad' : 'bkash',
    sender_number: String(m.senderNumber || ''),
    transaction_id: String(m.transactionId || ''),
    amount: toNullableNumber(m.amount),
    customer_name: toStringOrNull(m.customerName),
    order_id: toStringOrNull(m.orderId),
    note: toStringOrNull(m.note),
    status: m.status === 'Verified' ? 'Verified' : 'Unread',
    created_at: typeof m.createdAt === 'string' && m.createdAt ? m.createdAt : now,
    updated_at: typeof m.updatedAt === 'string' && m.updatedAt ? m.updatedAt : now,
  };
}

function mapRowToPaymentMsg(r: SupabaseRow): SupabaseRow {
  return omitUndefined({
    id: r.id,
    method: r.method === 'nagad' ? 'nagad' : 'bkash',
    senderNumber: r.sender_number,
    transactionId: r.transaction_id,
    amount: r.amount !== null && r.amount !== undefined ? toNumber(r.amount) : undefined,
    customerName: r.customer_name ?? undefined,
    orderId: r.order_id ?? undefined,
    note: r.note ?? undefined,
    status: r.status === 'Verified' ? 'Verified' : 'Unread',
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  });
}

export async function listSupabasePaymentMessages(): Promise<SupabaseRow[]> {
  const key = getServiceRoleKey();
  if (!key) return [];
  const rows = await supabaseRequest<SupabaseRow[]>(
    'payment_messages?select=*&order=created_at.desc',
    { method: 'GET', key }
  );
  return (Array.isArray(rows) ? rows : []).map(mapRowToPaymentMsg);
}

export async function insertPublicSupabasePaymentMessage(msg: SupabaseRow): Promise<void> {
  const srv = getServiceRoleKey();
  const anon = getAnonKey();
  const validSrv = isValidServiceKey(srv);
  const key = validSrv ? srv : isValidAnonKey(anon) ? anon : '';
  if (!key) return;
  const row = { ...mapPaymentMsgToRow(msg), status: 'Unread' };
  await supabaseRequest('payment_messages', {
    method: 'POST',
    key,
    body: [row],
    prefer: validSrv ? 'resolution=merge-duplicates,return=minimal' : 'return=minimal',
  });
}

export async function upsertSupabasePaymentMessage(msg: SupabaseRow): Promise<void> {
  const key = getServiceRoleKey();
  if (!key) throw new Error('SUPABASE_ADMIN_KEY_MISSING');
  await supabaseRequest('payment_messages?on_conflict=id', {
    method: 'POST',
    key,
    body: [mapPaymentMsgToRow(msg)],
    prefer: 'resolution=merge-duplicates,return=minimal',
  });
}

export async function deleteSupabasePaymentMessage(id: string): Promise<void> {
  const key = getServiceRoleKey();
  if (!key) throw new Error('SUPABASE_ADMIN_KEY_MISSING');
  await supabaseRequest(`payment_messages?id=eq.${encodeURIComponent(id)}`, {
    method: 'DELETE',
    key,
    prefer: 'return=minimal',
  });
}

// --- Live Database Health & Storage Report (Admin Only — never exposes secrets) ---
export interface SupabaseTableStat {
  table: string;
  label: string;
  rows: number;
  sizeBytes: number;
  lastUpdated: string | null;
  ok: boolean;
}

export interface SupabaseDatabaseReport {
  configured: boolean;
  adminConfigured: boolean;
  connected: boolean;
  projectHost: string | null;
  regionLabel: string;
  latencyMs: number | null;
  lastPingAt: string | null;
  updatedRecently: boolean;
  keepAliveIntervalHours: number;
  quotaBytes: number;
  usedBytes: number;
  freeBytes: number;
  usedPercent: number;
  freePercent: number;
  sizeSource: 'exact' | 'estimated';
  totalRows: number;
  tables: SupabaseTableStat[];
  checkedAt: string;
  hint?: string;
}

const SUPABASE_FREE_QUOTA_BYTES = 500 * 1024 * 1024; // 500 MB Free Tier

const REPORT_TABLES: Array<{ table: string; label: string; updatedCol?: string }> = [
  { table: 'products', label: 'PRODUCTS (পণ্য)', updatedCol: 'updated_at' },
  { table: 'categories', label: 'CATEGORIES (ক্যাটাগরি)', updatedCol: 'updated_at' },
  { table: 'orders', label: 'ORDERS (অর্ডার)', updatedCol: 'updated_at' },
  { table: 'landing_pages', label: 'LANDING PAGES', updatedCol: 'updated_at' },
  { table: 'hero_slides', label: 'BANNERS / SLIDERS', updatedCol: 'updated_at' },
  { table: 'coupons', label: 'COUPONS (কুপন)', updatedCol: 'updated_at' },
  { table: 'payment_messages', label: 'PAYMENT MESSAGES', updatedCol: 'updated_at' },
  { table: 'site_settings', label: 'SITE SETTINGS', updatedCol: 'updated_at' },
  { table: 'store_meta', label: 'OFFERS & META', updatedCol: 'updated_at' },
  { table: 'keepalive_pings', label: 'KEEP-ALIVE LOG', updatedCol: 'last_ping' },
];

export async function getSupabaseDatabaseReport(): Promise<SupabaseDatabaseReport> {
  const checkedAt = new Date().toISOString();
  const baseUrl = getSupabaseUrl();
  const srv = getServiceRoleKey();
  const anon = getAnonKey();
  const adminConfigured = Boolean(baseUrl && isValidServiceKey(srv));
  const configured = Boolean(baseUrl && (isValidAnonKey(anon) || adminConfigured));

  let projectHost: string | null = null;
  if (baseUrl) {
    try {
      projectHost = new URL(baseUrl).host;
    } catch {
      projectHost = null;
    }
  }

  const baseEmpty: SupabaseDatabaseReport = {
    configured,
    adminConfigured,
    connected: false,
    projectHost,
    regionLabel: 'Supabase Free Plan (500 MB)',
    latencyMs: null,
    lastPingAt: null,
    updatedRecently: false,
    keepAliveIntervalHours: 48,
    quotaBytes: SUPABASE_FREE_QUOTA_BYTES,
    usedBytes: 0,
    freeBytes: SUPABASE_FREE_QUOTA_BYTES,
    usedPercent: 0,
    freePercent: 100,
    sizeSource: 'estimated',
    totalRows: 0,
    tables: [],
    checkedAt,
  };

  if (!configured) {
    return { ...baseEmpty, hint: 'SUPABASE_NOT_CONFIGURED' };
  }

  const key = adminConfigured ? srv : anon;
  const startedAt = Date.now();
  let lastPingAt: string | null = null;
  let connected = false;
  let latencyMs: number | null = null;

  try {
    const pingResp = await fetch(`${baseUrl}/rest/v1/keepalive_pings?select=id,last_ping&limit=1`, {
      method: 'GET',
      headers: buildSupabaseHeaders(key),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    latencyMs = Math.max(1, Date.now() - startedAt);
    if (pingResp.ok) {
      connected = true;
      const rows = (await pingResp.json()) as Array<{ last_ping?: string }>;
      if (Array.isArray(rows) && rows[0]?.last_ping) {
        lastPingAt = String(rows[0].last_ping);
      }
    } else if (pingResp.status === 404) {
      return { ...baseEmpty, latencyMs, hint: 'SCHEMA_SQL_NOT_RUN_YET' };
    } else if (pingResp.status === 401 || pingResp.status === 403) {
      return { ...baseEmpty, latencyMs, hint: 'INVALID_API_KEY' };
    }
  } catch {
    return { ...baseEmpty, hint: 'NETWORK_ERROR' };
  }

  // Optional exact PostgreSQL disk size RPC (if installed in SQL Editor)
  let exactDbBytes: number | null = null;
  if (adminConfigured) {
    try {
      const rpcResp = await fetch(`${baseUrl}/rest/v1/rpc/get_db_size_bytes`, {
        method: 'POST',
        headers: buildSupabaseHeaders(srv, { 'Content-Type': 'application/json' }),
        body: '{}',
        signal: AbortSignal.timeout(6_000),
      });
      if (rpcResp.ok) {
        const val = await rpcResp.json();
        const n = Number(val);
        if (Number.isFinite(n) && n >= 0) exactDbBytes = n;
      }
    } catch {
      // Optional RPC not installed; fall back to live estimated row payload size
    }
  }

  // Fetch per-table row counts, measured JSON byte size, and latest updated timestamp in parallel
  const tables: SupabaseTableStat[] = await Promise.all(
    REPORT_TABLES.map(async (def): Promise<SupabaseTableStat> => {
      // orders & payment_messages are private under RLS; only query with valid service role key
      if (!adminConfigured && (def.table === 'orders' || def.table === 'payment_messages')) {
        return { table: def.table, label: def.label, rows: 0, sizeBytes: 0, lastUpdated: null, ok: false };
      }
      try {
        const resp = await fetch(`${baseUrl}/rest/v1/${def.table}?select=*`, {
          method: 'GET',
          headers: buildSupabaseHeaders(key),
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        });
        if (!resp.ok) {
          return { table: def.table, label: def.label, rows: 0, sizeBytes: 0, lastUpdated: null, ok: false };
        }
        const rawText = await resp.text();
        const sizeBytes = Buffer.byteLength(rawText, 'utf8');
        const parsed = rawText ? (JSON.parse(rawText) as SupabaseRow[]) : [];
        const list = Array.isArray(parsed) ? parsed : [];
        let lastUpdated: string | null = null;
        if (def.updatedCol && list.length > 0) {
          let maxTs = 0;
          for (const row of list) {
            const rawDate = row[def.updatedCol];
            if (typeof rawDate === 'string') {
              const ts = Date.parse(rawDate);
              if (Number.isFinite(ts) && ts > maxTs) {
                maxTs = ts;
                lastUpdated = rawDate;
              }
            }
          }
        }
        return {
          table: def.table,
          label: def.label,
          rows: list.length,
          sizeBytes,
          lastUpdated,
          ok: true,
        };
      } catch {
        return { table: def.table, label: def.label, rows: 0, sizeBytes: 0, lastUpdated: null, ok: false };
      }
    })
  );

  const totalRows = tables.reduce((sum, t) => sum + (t.table === 'keepalive_pings' ? 0 : t.rows), 0);
  const estimatedBytes = tables.reduce((sum, t) => sum + t.sizeBytes, 0);
  const usedBytes = exactDbBytes !== null ? exactDbBytes : estimatedBytes;
  const freeBytes = Math.max(0, SUPABASE_FREE_QUOTA_BYTES - usedBytes);
  const usedPercent = Math.min(100, Number(((usedBytes / SUPABASE_FREE_QUOTA_BYTES) * 100).toFixed(2)));
  const freePercent = Math.max(0, Number((100 - usedPercent).toFixed(2)));

  const lastPingTs = lastPingAt ? Date.parse(lastPingAt) : 0;
  const updatedRecently = Boolean(lastPingTs && Date.now() - lastPingTs < 72 * 60 * 60 * 1000);

  return {
    configured,
    adminConfigured,
    connected,
    projectHost,
    regionLabel: 'Supabase Free Plan (500 MB)',
    latencyMs,
    lastPingAt,
    updatedRecently,
    keepAliveIntervalHours: 48,
    quotaBytes: SUPABASE_FREE_QUOTA_BYTES,
    usedBytes,
    freeBytes,
    usedPercent,
    freePercent,
    sizeSource: exactDbBytes !== null ? 'exact' : 'estimated',
    totalRows,
    tables,
    checkedAt,
  };
}

