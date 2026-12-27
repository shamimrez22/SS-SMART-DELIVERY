type D1Statement = {
  bind: (...values: unknown[]) => D1Statement;
  first: <T = Record<string, unknown>>() => Promise<T | null>;
  all: <T = Record<string, unknown>>() => Promise<{ results: T[] }>;
  run: () => Promise<unknown>;
};
type D1Database = { prepare: (sql: string) => D1Statement; batch: (statements: D1Statement[]) => Promise<unknown[]> };
type Env = {
  DB: D1Database;
  IMAGEKIT_PRIVATE_KEY?: string;
  IMAGEKIT_FOLDER?: string;
  ADMIN_USERNAME?: string;
  ADMIN_PASSWORD?: string;
  ADMIN_FIREBASE_EMAIL?: string;
  FIREBASE_WEB_API_KEY?: string;
};
type Ctx = { request: Request; env: Env; params: { path?: string | string[] } };

const SESSION_TTL = 12 * 60 * 60 * 1000;
const MAX_BODY = 15_000_000;
const json = (data: unknown, status = 200, headers?: HeadersInit) =>
  new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...Object.fromEntries(new Headers(headers).entries()) } });
const fail = (message: string, status = 400) => json({ error: message }, status);
const nowIso = () => new Date().toISOString();
const randomHex = (size = 32) => {
  const bytes = crypto.getRandomValues(new Uint8Array(size));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
};
const sha256 = async (value: string) => {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, '0')).join('');
};
const bytesFromB64 = (value: string) => {
  const raw = atob(value);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
};
const normalizePhone = (value: string) => {
  const digits = value.replace(/\D/g, '');
  return digits.length >= 10 ? digits.slice(-10) : digits;
};
const normalizeEmail = (value: string) => value.trim().toLowerCase();

async function readBody(request: Request): Promise<Record<string, any> | null> {
  const raw = await request.text();
  if (raw.length > MAX_BODY) throw new Error('PAYLOAD_TOO_LARGE');
  if (!raw) return {};
  const parsed = JSON.parse(raw);
  return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
}
async function hashPassword(password: string, salt = randomHex(16)): Promise<string> {
  const saltBytes = Uint8Array.from(salt.match(/.{1,2}/g) || [], (x) => parseInt(x, 16));
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: saltBytes, iterations: 160000, hash: 'SHA-256' }, key, 256);
  return salt + ':' + Array.from(new Uint8Array(bits), (b) => b.toString(16).padStart(2, '0')).join('');
}
async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [salt, expected] = stored.split(':');
  if (!salt || !expected) return false;
  const actual = (await hashPassword(password, salt)).split(':')[1];
  if (actual.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < actual.length; i++) diff |= actual.charCodeAt(i) ^ expected.charCodeAt(i);
  return diff === 0;
}
function publicCustomer(row: Record<string, any>) {
  return { id: row.id, name: row.name, phone: row.phone, email: row.email, city: row.city, address: row.address, createdAt: row.created_at };
}
async function createSession(env: Env, userId: string, role: 'admin' | 'customer') {
  const token = randomHex(32);
  await env.DB.prepare('INSERT INTO sessions(token_hash,user_id,role,expires_at,created_at) VALUES(?,?,?,?,?)')
    .bind(await sha256(token), userId, role, Date.now() + SESSION_TTL, nowIso()).run();
  return token;
}
async function getSession(request: Request, env: Env) {
  const auth = request.headers.get('authorization') || '';
  if (!auth.startsWith('Bearer ')) return null;
  const token = auth.slice(7).trim();
  if (!token) return null;
  const row = await env.DB.prepare('SELECT user_id, role, expires_at FROM sessions WHERE token_hash=?')
    .bind(await sha256(token)).first<{ user_id: string; role: string; expires_at: number }>();
  if (!row || row.expires_at <= Date.now()) {
    if (row) await env.DB.prepare('DELETE FROM sessions WHERE token_hash=?').bind(await sha256(token)).run();
    return null;
  }
  return { ...row, token };
}
type FirebaseIdentity = { uid: string; email: string; emailVerified: boolean; displayName: string; phoneNumber: string };
async function firebaseIdentity(request: Request, env: Env): Promise<FirebaseIdentity | null> {
  const apiKey = env.FIREBASE_WEB_API_KEY;
  const auth = request.headers.get('authorization') || '';
  if (!apiKey || !auth.startsWith('Bearer ')) return null;
  const idToken = auth.slice(7).trim();
  if (!idToken || idToken.length > 5000) return null;
  try {
    const response = await fetch('https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=' + encodeURIComponent(apiKey), {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ idToken }),
    });
    if (!response.ok) return null;
    const payload = await response.json() as { users?: Array<{ localId?:string; email?: string; emailVerified?: boolean; displayName?:string; phoneNumber?:string }> };
    const user = payload.users?.[0];
    if (!user?.localId || !user.email) return null;
    return { uid:user.localId,email:user.email,emailVerified:Boolean(user.emailVerified),displayName:user.displayName||'',phoneNumber:user.phoneNumber||'' };
  } catch { return null; }
}
async function isFirebaseAdmin(request: Request, env: Env): Promise<boolean> {
  const identity = await firebaseIdentity(request,env);
  return Boolean(identity?.emailVerified && env.ADMIN_FIREBASE_EMAIL &&
    identity.email.toLowerCase() === env.ADMIN_FIREBASE_EMAIL.toLowerCase());
}
async function requireAdmin(request: Request, env: Env): Promise<boolean> {
  const session = await getSession(request, env);
  if (session?.role === 'admin') return true;
  return isFirebaseAdmin(request, env);
}
async function requireCustomer(request: Request, env: Env) {
  const session = await getSession(request, env);
  if (session?.role === 'customer') {
    return await env.DB.prepare('SELECT * FROM customers WHERE id=?').bind(session.user_id).first<Record<string, any>>();
  }
  const identity = await firebaseIdentity(request,env);
  if (!identity || !identity.emailVerified) return null;
  // Reuse an existing email account where possible; otherwise link the Google/Firebase UID to a D1 profile.
  let user = await env.DB.prepare('SELECT * FROM customers WHERE id=?').bind(identity.uid).first<Record<string, any>>();
  if (user) return user;
  user = await env.DB.prepare('SELECT * FROM customers WHERE email_key=?').bind(normalizeEmail(identity.email)).first<Record<string, any>>();
  if (user) return user;
  const now = nowIso();
  const id = identity.uid;
  const name = identity.displayName || identity.email.split('@')[0] || 'Customer';
  await env.DB.prepare('INSERT OR IGNORE INTO customers(id,name,phone,phone_key,email,email_key,city,address,password_hash,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)')
    .bind(id,name,identity.phoneNumber,normalizePhone(identity.phoneNumber),identity.email,normalizeEmail(identity.email),'','',await hashPassword(randomHex(24)),now,now).run();
  return await env.DB.prepare('SELECT * FROM customers WHERE id=?').bind(id).first<Record<string, any>>();
}
async function ensureAdmin(env: Env) {
  const existing = await env.DB.prepare('SELECT id FROM admin_account WHERE id=1').first();
  if (existing) return;
  if (!env.ADMIN_USERNAME || !env.ADMIN_PASSWORD) return;
  await env.DB.prepare('INSERT OR IGNORE INTO admin_account(id,username,password_hash,updated_at) VALUES(1,?,?,?)')
    .bind(env.ADMIN_USERNAME.trim(), await hashPassword(env.ADMIN_PASSWORD), nowIso()).run();
}
async function saveRecord(env: Env, type: string, id: string, data: unknown, sort = 0) {
  await env.DB.prepare('INSERT INTO store_records(type,id,sort_order,updated_at,data_json) VALUES(?,?,?,?,?) ON CONFLICT(type,id) DO UPDATE SET sort_order=excluded.sort_order,updated_at=excluded.updated_at,data_json=excluded.data_json')
    .bind(type, id, sort, nowIso(), JSON.stringify(data)).run();
}
async function listRecords(env: Env, type: string) {
  const rows = await env.DB.prepare('SELECT data_json FROM store_records WHERE type=? ORDER BY sort_order ASC, updated_at DESC')
    .bind(type).all<{ data_json: string }>();
  return rows.results.map((r) => JSON.parse(r.data_json));
}
async function storeImage(env: Env, source: unknown, subfolder = 'products'): Promise<string> {
  if (typeof source !== 'string' || !source.startsWith('data:image/')) return typeof source === 'string' ? source : '';
  const match = source.match(/^data:(image\/(?:png|jpeg|jpg|webp|gif));base64,([A-Za-z0-9+/=]+)$/i);
  if (!match) throw new Error('UNSUPPORTED_IMAGE_FORMAT');
  const bytes = bytesFromB64(match[2]);
  if (bytes.byteLength > 4_000_000) throw new Error('IMAGE_TOO_LARGE');
  const privateKey = env.IMAGEKIT_PRIVATE_KEY;
  if (!privateKey) throw new Error('IMAGEKIT_NOT_CONFIGURED');
  const extension = match[1].toLowerCase().split('/')[1].replace('jpeg', 'jpg');
  const fileName = 'ss-' + Date.now() + '-' + randomHex(10) + '.' + extension;
  const folderRoot = (env.IMAGEKIT_FOLDER || '/ss-smart-delivery').replace(/\/+$/, '');
  const folder = folderRoot + '/' + subfolder.replace(/^\/+|\/+$/g, '');
  const form = new FormData();
  form.set('file', new Blob([bytes], { type: match[1] }), fileName);
  form.set('fileName', fileName);
  form.set('folder', folder);
  form.set('useUniqueFileName', 'true');
  const response = await fetch('https://upload.imagekit.io/api/v1/files/upload', {
    method: 'POST',
    headers: { authorization: 'Basic ' + btoa(privateKey + ':') },
    body: form,
  });
  const result = await response.json().catch(() => ({})) as { url?: string; message?: string; help?: string };
  if (!response.ok || !result.url || !/^https:\/\//i.test(result.url)) {
    throw new Error('IMAGEKIT_UPLOAD_FAILED: ' + String(result.message || 'IMAGE UPLOAD FAILED').slice(0, 180));
  }
  return result.url;
}
async function externalizeProductImages(env: Env, input: Record<string, any>) {
  const product = { ...input };
  const uploaded = new Map<string, string>();
  const convert = async (value: unknown) => {
    if (typeof value !== 'string' || !value.startsWith('data:image/')) return await storeImage(env, value);
    const cached = uploaded.get(value);
    if (cached) return cached;
    const url = await storeImage(env, value, 'products');
    uploaded.set(value, url);
    return url;
  };
  if (product.image) product.image = await convert(product.image);
  if (Array.isArray(product.gallery)) {
    const images = [];
    for (const image of product.gallery.slice(0, 12)) images.push(await convert(image));
    product.gallery = images;
  }
  return product;
}
function parseJson<T>(raw: string, fallback: T): T {
  try { return JSON.parse(raw) as T; } catch { return fallback; }
}
function safeOrder(raw: Record<string, any>, userId?: string | null) {
  const name = String(raw.customerName || '').trim().slice(0, 140);
  const phone = String(raw.customerPhone || '').trim().slice(0, 40);
  const address = String(raw.address || '').trim().slice(0, 400);
  const items = Array.isArray(raw.items) ? raw.items.slice(0, 60).map((x: any) => ({
    productId: String(x.productId || 'item').slice(0, 80), sku: String(x.sku || 'SKU').slice(0, 80),
    name: String(x.name || 'PRODUCT').slice(0, 220), variant: x.variant ? String(x.variant).slice(0, 80) : undefined,
    price: Math.max(0, Number(x.price) || 0), quantity: Math.min(999, Math.max(1, Math.floor(Number(x.quantity) || 1))),
    image: typeof x.image === 'string' ? x.image.slice(0, 2000) : '',
  })) : [];
  if (!name || !phone || !address || !items.length) return null;
  const subtotal = Math.max(0, Number(raw.subtotal) || items.reduce((s: number, x: any) => s + x.price * x.quantity, 0));
  const discountAmount = Math.max(0, Number(raw.discountAmount) || 0);
  const deliveryCharge = Math.max(0, Number(raw.deliveryCharge) || 0);
  const id = String(raw.id || ('SS-' + Date.now() + '-' + randomHex(3))).replace(/[^A-Za-z0-9_-]/g, '').slice(0, 40);
  const now = nowIso();
  return { ...raw, id, customerName: name, customerPhone: phone, address, items, subtotal, discountAmount, deliveryCharge,
    total: Math.max(0, subtotal - discountAmount + deliveryCharge), status: 'Pending', userId: userId || undefined,
    createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : now, updatedAt: now };
}
async function saveProduct(env: Env, raw: Record<string, any>) {
  if (!raw.id) throw new Error('PRODUCT_ID_REQUIRED');
  const p = await externalizeProductImages(env, raw);
  const id = String(p.id).slice(0, 128);
  const created = typeof p.createdAt === 'string' ? p.createdAt : nowIso();
  await env.DB.prepare('INSERT INTO products(id,sku,name,category,price,stock,featured,created_at,updated_at,data_json) VALUES(?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET sku=excluded.sku,name=excluded.name,category=excluded.category,price=excluded.price,stock=excluded.stock,featured=excluded.featured,updated_at=excluded.updated_at,data_json=excluded.data_json')
    .bind(id, String(p.sku || ''), String(p.name || ''), String(p.category || ''), Number(p.price) || 0, Number(p.stock) || 0, p.featured ? 1 : 0, created, nowIso(), JSON.stringify(p)).run();
  return p;
}
async function getProducts(env: Env, url: URL) {
  const page = Math.max(1, Math.floor(Number(url.searchParams.get('page')) || 1));
  const limit = Math.min(1000, Math.max(1, Math.floor(Number(url.searchParams.get('limit')) || 100)));
  const offset = (page - 1) * limit;
  const category = url.searchParams.get('category') || '';
  const q = (url.searchParams.get('q') || '').trim().slice(0, 100);
  const minPrice = url.searchParams.get('minPrice');
  const maxPrice = url.searchParams.get('maxPrice');
  const inStock = url.searchParams.get('inStock') === '1';
  const sort = url.searchParams.get('sort') || 'newest';
  const where: string[] = [];
  const values: unknown[] = [];
  if (category) { where.push('category=?'); values.push(category); }
  if (q) { where.push('(lower(name) LIKE ? OR lower(sku) LIKE ? OR lower(category) LIKE ?)'); values.push('%' + q.toLowerCase() + '%', '%' + q.toLowerCase() + '%', '%' + q.toLowerCase() + '%'); }
  if (inStock) where.push('stock > 0');
  if (minPrice !== null && minPrice !== '' && Number.isFinite(Number(minPrice))) { where.push('price >= ?'); values.push(Number(minPrice)); }
  if (maxPrice !== null && maxPrice !== '' && Number.isFinite(Number(maxPrice))) { where.push('price <= ?'); values.push(Number(maxPrice)); }
  const clause = where.length ? ' WHERE ' + where.join(' AND ') : '';
  const orderBy = sort === 'price-asc' ? 'price ASC, created_at DESC' :
    sort === 'price-desc' ? 'price DESC, created_at DESC' :
    sort === 'discount' ? 'CAST(json_extract(data_json, "$.discountPercent") AS REAL) DESC, created_at DESC' : 'created_at DESC';
  const rows = await env.DB.prepare('SELECT data_json FROM products' + clause + ' ORDER BY ' + orderBy + ' LIMIT ? OFFSET ?')
    .bind(...values, limit, offset).all<{ data_json: string }>();
  const count = await env.DB.prepare('SELECT COUNT(*) AS total FROM products' + clause)
    .bind(...values).first<{ total: number }>();
  return { products: rows.results.map((r) => JSON.parse(r.data_json)), page, limit, total: count?.total || 0, hasMore: offset + rows.results.length < (count?.total || 0) };
}
async function putRecords(env: Env, type: string, items: unknown[], idField = 'id') {
  const safe = items.filter((x): x is Record<string, any> => Boolean(x) && typeof x === 'object');
  for (let i = 0; i < safe.length; i++) {
    const item = { ...safe[i] };
    if (typeof item.image === 'string') item.image = await storeImage(env,item.image);
    if (typeof item.promoBanner === 'string') item.promoBanner = await storeImage(env,item.promoBanner);
    if (typeof item.mainImage === 'string') item.mainImage = await storeImage(env,item.mainImage);
    const id = String(item[idField] || item.code || item.slug || (type + '-' + i)).slice(0, 128);
    await saveRecord(env, type, id, item, i);
  }
  return safe.length;
}

export async function onRequest(context: Ctx): Promise<Response> {
  const request = context.request;
  const env = context.env;
  const url = new URL(request.url);
  const path = url.pathname.replace(/^\/api\/?/, '').replace(/\/+$/, '');
  const method = request.method.toUpperCase();
  try {
    await ensureAdmin(env);
    if (method === 'OPTIONS') return new Response(null, { status: 204, headers: { 'access-control-allow-methods': 'GET,POST,PUT,DELETE,OPTIONS', 'access-control-allow-headers': 'Content-Type,Authorization' } });

    if (path === 'health' && method === 'GET') {
      const count = await env.DB.prepare('SELECT COUNT(*) AS total FROM products').first<{ total: number }>();
      return json({ ok: true, service: 'ss-smart-delivery-cloudflare', imageStorage: 'imagekit', imageStorageConfigured: Boolean(env.IMAGEKIT_PRIVATE_KEY), productsCount: count?.total || 0, timestamp: nowIso() });
    }

    if (path === 'store/products' && method === 'GET') return json(await getProducts(env, url));
    if (path === 'store/settings' && method === 'GET') {
      const row = await env.DB.prepare('SELECT data_json FROM store_records WHERE type=? AND id=?').bind('settings', 'global').first<{ data_json: string }>();
      return json({ settings: row ? JSON.parse(row.data_json) : null });
    }
    if (path === 'store/categories' && method === 'GET') return json({ categories: await listRecords(env, 'categories') });
    if (path === 'store/coupons' && method === 'GET') return json({ coupons: await listRecords(env, 'coupons') });
    if (path === 'store/offers' && method === 'GET') {
      const row = await env.DB.prepare('SELECT data_json FROM store_records WHERE type=? AND id=?').bind('offers', 'global').first<{ data_json: string }>();
      return json({ offers: row ? JSON.parse(row.data_json) : null });
    }
    if (path === 'store/landing-pages' && method === 'GET') return json({ landingPages: await listRecords(env, 'landingPages') });
    if (path.startsWith('store/landing-pages/') && method === 'GET') {
      const slug = decodeURIComponent(path.slice('store/landing-pages/'.length)).toLowerCase();
      const page = (await listRecords(env, 'landingPages')).find((x: any) => String(x.slug || '').toLowerCase() === slug);
      return page ? json({ landingPage: page }) : fail('LANDING PAGE NOT FOUND', 404);
    }
    if (path === 'store/events' && method === 'GET') {
      return new Response('event: connected\ndata: {}\n\n', { headers: { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', 'x-accel-buffering': 'no' } });
    }

    if (path === 'auth/signup' && method === 'POST') {
      const body = await readBody(request);
      if (!body) return fail('INVALID REQUEST');
      const name = String(body.name || '').trim().slice(0, 120);
      const phone = String(body.phone || '').trim().slice(0, 40);
      const email = String(body.email || '').trim().slice(0, 160);
      const phoneKey = normalizePhone(phone), emailKey = normalizeEmail(email);
      const password = String(body.password || '');
      if (!name) return fail('আপনার পূর্ণ নাম লিখুন।');
      if (phoneKey.length < 10 && !emailKey) return fail('সঠিক মোবাইল নম্বর বা ইমেইল দিন।');
      if (password.length < 6) return fail('পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে।');
      const duplicate = await env.DB.prepare("SELECT id FROM customers WHERE (phone_key=? AND ?<>'') OR (email_key=? AND ?<>'') LIMIT 1").bind(phoneKey, phoneKey, emailKey, emailKey).first();
      if (duplicate) return fail('এই মোবাইল নম্বর বা ইমেইল দিয়ে আগেই অ্যাকাউন্ট খোলা আছে।', 409);
      const id = 'usr-' + Date.now() + '-' + randomHex(4);
      const now = nowIso();
      const hash = await hashPassword(password);
      await env.DB.prepare('INSERT INTO customers(id,name,phone,phone_key,email,email_key,city,address,password_hash,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)')
        .bind(id,name,phone,phoneKey,email,emailKey,String(body.city||'').slice(0,80),String(body.address||'').slice(0,300),hash,now,now).run();
      const token = await createSession(env,id,'customer');
      return json({ ok: true, token, user: { id, name, phone, email, city: body.city || '', address: body.address || '', createdAt: now } }, 201);
    }
    if (path === 'auth/login' && method === 'POST') {
      const body = await readBody(request); if (!body) return fail('INVALID REQUEST');
      const identifier = String(body.identifier || '').trim(), password = String(body.password || '');
      const phoneKey = normalizePhone(identifier), emailKey = normalizeEmail(identifier);
      const user = await env.DB.prepare("SELECT * FROM customers WHERE (phone_key=? AND ?<>'') OR (email_key=? AND ?<>'') LIMIT 1").bind(phoneKey,phoneKey,emailKey,emailKey).first<Record<string, any>>();
      if (!user || !(await verifyPassword(password,user.password_hash))) return fail('মোবাইল/ইমেইল অথবা পাসওয়ার্ড সঠিক নয়।',401);
      const token = await createSession(env,user.id,'customer');
      return json({ ok: true, token, user: publicCustomer(user) });
    }
    if (path === 'auth/logout' && method === 'POST') {
      const auth = request.headers.get('authorization') || '';
      if (auth.startsWith('Bearer ')) await env.DB.prepare('DELETE FROM sessions WHERE token_hash=?').bind(await sha256(auth.slice(7).trim())).run();
      return json({ ok: true });
    }
    if (path === 'auth/me' && method === 'GET') {
      const user = await requireCustomer(request,env);
      return user ? json({ ok:true,user:publicCustomer(user) }) : fail('PLEASE SIGN IN TO ACCESS YOUR ACCOUNT',401);
    }
    if (path === 'auth/google-profile' && method === 'POST') {
      const user = await requireCustomer(request,env); if (!user) return fail('PLEASE SIGN IN WITH A VERIFIED GOOGLE ACCOUNT',401);
      const body = await readBody(request) || {};
      const phone = String(body.phone ?? user.phone).slice(0,40), email = String(body.email ?? user.email).slice(0,160);
      const phoneKey = normalizePhone(phone), emailKey = normalizeEmail(email);
      const duplicate = await env.DB.prepare("SELECT id FROM customers WHERE id<>? AND ((phone_key=? AND ?<>'') OR (email_key=? AND ?<>'')) LIMIT 1")
        .bind(user.id,phoneKey,phoneKey,emailKey,emailKey).first();
      if (duplicate) return fail('এই মোবাইল নম্বর বা ইমেইল অন্য অ্যাকাউন্টে ব্যবহৃত হচ্ছে।',409);
      const profile = {name:String(body.name || user.name).slice(0,120),phone,email,city:String(body.city ?? user.city).slice(0,80),address:String(body.address ?? user.address).slice(0,300)};
      await env.DB.prepare('UPDATE customers SET name=?,phone=?,phone_key=?,email=?,email_key=?,city=?,address=?,updated_at=? WHERE id=?')
        .bind(profile.name,phone,phoneKey,email,emailKey,profile.city,profile.address,nowIso(),user.id).run();
      const updated = await env.DB.prepare('SELECT * FROM customers WHERE id=?').bind(user.id).first<Record<string,any>>();
      return json({ok:true,user:publicCustomer(updated || user)});
    }
    if (path === 'auth/profile' && method === 'PUT') {
      const user = await requireCustomer(request,env); if (!user) return fail('PLEASE SIGN IN',401);
      const body = await readBody(request); if (!body) return fail('INVALID REQUEST');
      const phone = String(body.phone ?? user.phone).slice(0,40), email = String(body.email ?? user.email).slice(0,160);
      const phoneKey = normalizePhone(phone), emailKey = normalizeEmail(email);
      const duplicate = await env.DB.prepare("SELECT id FROM customers WHERE id<>? AND ((phone_key=? AND ?<>'') OR (email_key=? AND ?<>'')) LIMIT 1").bind(user.id,phoneKey,phoneKey,emailKey,emailKey).first();
      if (duplicate) return fail('এই মোবাইল নম্বর বা ইমেইল অন্য অ্যাকাউন্টে ব্যবহৃত হচ্ছে।',409);
      const profile = { name:String(body.name ?? user.name).slice(0,120),phone,email,city:String(body.city ?? user.city).slice(0,80),address:String(body.address ?? user.address).slice(0,300) };
      await env.DB.prepare('UPDATE customers SET name=?,phone=?,phone_key=?,email=?,email_key=?,city=?,address=?,updated_at=? WHERE id=?')
        .bind(profile.name,phone,phoneKey,email,emailKey,profile.city,profile.address,nowIso(),user.id).run();
      return json({ ok:true,user:{ id:user.id,...profile,createdAt:user.created_at } });
    }

    if (path === 'orders' && method === 'POST') {
      const body = await readBody(request); if (!body) return fail('INVALID REQUEST');
      const session = await getSession(request,env);
      const firebaseAdmin = await isFirebaseAdmin(request,env);
      const customer = session?.role === 'customer' ? null : (!firebaseAdmin ? await requireCustomer(request,env) : null);
      const ownerId = session?.role === 'customer' ? session.user_id : customer?.id || null;
      const order = safeOrder(body,ownerId);
      if (!order) return fail('PLEASE PROVIDE VALID NAME, PHONE, ADDRESS AND ITEMS');
      const prior = await env.DB.prepare('SELECT data_json FROM orders WHERE id=?').bind(order.id).first<{data_json:string}>();
      if (prior) return json({ ok:true,order:JSON.parse(prior.data_json) });
      await env.DB.prepare('INSERT INTO orders(id,user_id,customer_phone,status,total,created_at,updated_at,data_json) VALUES(?,?,?,?,?,?,?,?)')
        .bind(order.id,order.userId || null,order.customerPhone,order.status,order.total,order.createdAt,order.updatedAt,JSON.stringify(order)).run();
      return json({ ok:true,order },201);
    }
    if (path === 'orders/track' && method === 'POST') {
      const body = await readBody(request); if (!body) return fail('INVALID REQUEST');
      const q = String(body.query || '').trim(), digits = normalizePhone(q);
      if (q.length < 6) return json({ orders:[] });
      const rows = await env.DB.prepare('SELECT data_json FROM orders WHERE id=? OR customer_phone LIKE ? ORDER BY created_at DESC LIMIT 20')
        .bind(q, '%' + digits).all<{data_json:string}>();
      const orders = rows.results.map(r=>JSON.parse(r.data_json)).map((o:any)=>({ id:o.id,customerName:o.customerName,city:o.city,status:o.status,total:o.total,subtotal:o.subtotal,discountAmount:o.discountAmount,deliveryCharge:o.deliveryCharge,paymentMethod:o.paymentMethod,items:o.items,createdAt:o.createdAt,updatedAt:o.updatedAt }));
      return json({orders});
    }
    if (path === 'auth/my-orders' && method === 'GET') {
      const user = await requireCustomer(request,env);
      if (user) {
        const rows = await env.DB.prepare('SELECT data_json FROM orders WHERE user_id=? ORDER BY created_at DESC LIMIT 250').bind(user.id).all<{data_json:string}>();
        return json({ ok:true,orders:rows.results.map(r=>JSON.parse(r.data_json)) });
      }
      // Firebase Google customer identities are still used for sign-in; link their UID through order ownership.
      return fail('PLEASE SIGN IN AGAIN',401);
    }

    if (path === 'admin/status' && method === 'GET') return json({ configured:true,source:'cloudflare-d1' });
    if (path === 'admin/login' && method === 'POST') {
      const body = await readBody(request); if (!body) return fail('INVALID REQUEST');
      const account = await env.DB.prepare('SELECT username,password_hash FROM admin_account WHERE id=1').first<{username:string;password_hash:string}>();
      if (!account || String(body.username||'').toLowerCase() !== account.username.toLowerCase() || !(await verifyPassword(String(body.password || body.passcode || ''),account.password_hash))) {
        return fail('INVALID USERNAME OR PASSWORD. PLEASE TRY AGAIN.',401);
      }
      const token = await createSession(env,'admin','admin');
      return json({ok:true,token,username:account.username});
    }
    if (path === 'admin/me' && method === 'GET') {
      if (!(await requireAdmin(request,env))) return fail('ADMIN AUTHORIZATION REQUIRED',401);
      const account = await env.DB.prepare('SELECT username FROM admin_account WHERE id=1').first<{username:string}>();
      return json({ok:true,username:account?.username || env.ADMIN_USERNAME || 'ADMIN'});
    }
    if (path === 'admin/verify' && method === 'GET') return (await requireAdmin(request,env)) ? json({ok:true}) : fail('ADMIN AUTHORIZATION REQUIRED',401);
    if (path === 'admin/logout' && method === 'POST') {
      const auth = request.headers.get('authorization') || '';
      if (auth.startsWith('Bearer ')) await env.DB.prepare('DELETE FROM sessions WHERE token_hash=?').bind(await sha256(auth.slice(7).trim())).run();
      return json({ok:true});
    }
    if (path === 'admin/bootstrap-credentials' && method === 'POST') {
      if (!(await isFirebaseAdmin(request,env))) return fail('VERIFIED ADMIN GOOGLE SIGN-IN REQUIRED',401);
      const body=await readBody(request);if(!body)return fail('INVALID REQUEST');
      const username=String(body.newUsername||body.username||'SHAMIM').trim();
      const password=String(body.newPassword||body.password||'');
      if(username.length<3||username.length>48)return fail('USERNAME MUST BE 3 TO 48 CHARACTERS');
      const current=await env.DB.prepare('SELECT username,password_hash FROM admin_account WHERE id=1').first<{username:string;password_hash:string}>();
      if(!current&&!password)return fail('SET A NEW PASSWORD OF AT LEAST 8 CHARACTERS FIRST');
      if(password&&password.length<8)return fail('PASSWORD MUST BE AT LEAST 8 CHARACTERS');
      if(current){
        await env.DB.prepare('UPDATE admin_account SET username=?,password_hash=?,updated_at=? WHERE id=1')
          .bind(username,password?await hashPassword(password):current.password_hash,nowIso()).run();
      }else{
        await env.DB.prepare('INSERT INTO admin_account(id,username,password_hash,updated_at) VALUES(1,?,?,?)')
          .bind(username,await hashPassword(password),nowIso()).run();
      }
      return json({ok:true,username,message:'CLOUDFLARE ADMIN CREDENTIALS UPDATED'});
    }
    if (path === 'admin/credentials' && method === 'POST') {
      if (!(await requireAdmin(request,env))) return fail('ADMIN AUTHORIZATION REQUIRED',401);
      const body = await readBody(request); if (!body) return fail('INVALID REQUEST');
      const account = await env.DB.prepare('SELECT username,password_hash FROM admin_account WHERE id=1').first<{username:string;password_hash:string}>();
      if (!account || !(await verifyPassword(String(body.currentPassword||''),account.password_hash))) return fail('CURRENT PASSWORD IS INCORRECT',401);
      const username = String(body.newUsername || account.username).trim();
      const password = String(body.newPassword || '');
      if (username.length < 3 || username.length > 48 || (password && (password.length < 8 || password.length > 128))) return fail('USERNAME OR PASSWORD FORMAT IS INVALID');
      await env.DB.prepare('UPDATE admin_account SET username=?,password_hash=?,updated_at=? WHERE id=1')
        .bind(username,password ? await hashPassword(password) : account.password_hash,nowIso()).run();
      return json({ok:true,username});
    }

    if (path === 'store/products' && method === 'GET') return json(await getProducts(env,url));

    if (path === 'admin/import' && method === 'POST') {
      if (!(await requireAdmin(request,env))) return fail('ADMIN AUTHORIZATION REQUIRED',401);
      const body=await readBody(request);if(!body)return fail('INVALID IMPORT PAYLOAD');
      const type=String(body.type||'');
      const items=Array.isArray(body.items)?body.items:[];
      if(items.length>100)return fail('IMPORT IN BATCHES OF 100 ITEMS OR LESS',413);
      if(type==='products'){
        for(const item of items)await saveProduct(env,item);
      } else if(type==='orders'){
        for(const raw of items){
          const order={...raw,id:String(raw.id||randomHex(8))};
          await env.DB.prepare('INSERT INTO orders(id,user_id,customer_phone,status,total,created_at,updated_at,data_json) VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET user_id=excluded.user_id,customer_phone=excluded.customer_phone,status=excluded.status,total=excluded.total,updated_at=excluded.updated_at,data_json=excluded.data_json')
            .bind(order.id,order.userId||null,String(order.customerPhone||''),String(order.status||'Pending'),Number(order.total)||0,String(order.createdAt||nowIso()),nowIso(),JSON.stringify(order)).run();
        }
      } else if(type==='settings') {
        if(body.settings)await saveRecord(env,'settings','global',body.settings);
      } else if(type==='offers') {
        if(body.offers)await saveRecord(env,'offers','global',body.offers);
      } else if(type==='customerProfiles') {
        for (let i=0;i<items.length;i++) {
          const item={...items[i]};
          const id=String(item.id||item.uid||item.userId||item.firebaseUid||'').slice(0,128);
          if(!id) continue;
          const name=String(item.name||item.displayName||'Customer').slice(0,120);
          const phone=String(item.phone||item.phoneNumber||'').slice(0,40);
          const email=String(item.email||'').slice(0,160);
          const phoneKey=normalizePhone(phone), emailKey=normalizeEmail(email);
          const existing=await env.DB.prepare("SELECT id,password_hash FROM customers WHERE id=? OR (email_key=? AND ?<>'') OR (phone_key=? AND ?<>'') LIMIT 1")
            .bind(id,emailKey,emailKey,phoneKey,phoneKey).first<{id:string;password_hash:string}>();
          const now=nowIso(), createdAt=String(item.createdAt||now);
          const address=String(item.address||'').slice(0,300), city=String(item.city||'').slice(0,80);
          const passwordHash=existing?.password_hash||await hashPassword(randomHex(24));
          if(existing && existing.id!==id){
            await env.DB.prepare('UPDATE orders SET user_id=? WHERE user_id=?').bind(id,existing.id).run();
            await env.DB.prepare('UPDATE customers SET id=?,name=?,phone=?,phone_key=?,email=?,email_key=?,city=?,address=?,updated_at=? WHERE id=?')
              .bind(id,name,phone,phoneKey,email,emailKey,city,address,now,existing.id).run();
          } else {
            await env.DB.prepare('INSERT INTO customers(id,name,phone,phone_key,email,email_key,city,address,password_hash,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name,phone=excluded.phone,phone_key=excluded.phone_key,email=excluded.email,email_key=excluded.email_key,city=excluded.city,address=excluded.address,updated_at=excluded.updated_at')
              .bind(id,name,phone,phoneKey,email,emailKey,city,address,passwordHash,createdAt,now).run();
          }
          await saveRecord(env,'customerProfiles',id,{...item,id},i);
        }
      } else if(['categories','coupons','landingPages','paymentMessages'].includes(type)) {
        for(let i=0;i<items.length;i++){
          const item={...items[i]};
          const key=String(item.id||item.code||item.slug||type+'-'+i);
          if(item.image)item.image=await storeImage(env,item.image);
          if(item.mainImage)item.mainImage=await storeImage(env,item.mainImage);
          await saveRecord(env,type,key,item,i);
        }
      } else return fail('UNSUPPORTED IMPORT TYPE');
      return json({ok:true,type,count:items.length});
    }
    if (path === 'admin/products' && method === 'GET') {
      if (!(await requireAdmin(request,env))) return fail('ADMIN AUTHORIZATION REQUIRED',401);
      return json(await getProducts(env,url));
    }
    if (path === 'admin/products' && method === 'POST') {
      if (!(await requireAdmin(request,env))) return fail('ADMIN AUTHORIZATION REQUIRED',401);
      const body = await readBody(request); if (!body || !Array.isArray(body.products)) return fail('INVALID PRODUCTS PAYLOAD');
      if (body.products.length > 100) return fail('UPLOAD AT MOST 100 PRODUCTS PER REQUEST');
      const saved = [];
      for (const product of body.products) saved.push(await saveProduct(env,product));
      return json({ok:true,count:saved.length});
    }
    if (path === 'admin/products/upsert' && method === 'POST') {
      if (!(await requireAdmin(request,env))) return fail('ADMIN AUTHORIZATION REQUIRED',401);
      const body = await readBody(request); if (!body?.product || typeof body.product !== 'object') return fail('INVALID PRODUCT PAYLOAD');
      return json({ok:true,product:await saveProduct(env,body.product)});
    }
    if (path.startsWith('admin/products/') && method === 'DELETE') {
      if (!(await requireAdmin(request,env))) return fail('ADMIN AUTHORIZATION REQUIRED',401);
      const id = decodeURIComponent(path.slice('admin/products/'.length));
      await env.DB.prepare('DELETE FROM products WHERE id=?').bind(id).run();
      return json({ok:true});
    }
    if (path === 'admin/settings' && method === 'POST') {
      if (!(await requireAdmin(request,env))) return fail('ADMIN AUTHORIZATION REQUIRED',401);
      const body = await readBody(request); if (!body?.settings) return fail('INVALID SETTINGS PAYLOAD');
      const settings = { ...body.settings };
      if (settings.logoUrl) settings.logoUrl = await storeImage(env,settings.logoUrl);
      if (settings.faviconUrl) settings.faviconUrl = await storeImage(env,settings.faviconUrl);
      await saveRecord(env,'settings','global',settings);
      return json({ok:true,settings});
    }
    if (path === 'admin/categories' && method === 'POST') {
      if (!(await requireAdmin(request,env))) return fail('ADMIN AUTHORIZATION REQUIRED',401);
      const body = await readBody(request); if (!Array.isArray(body?.categories)) return fail('INVALID CATEGORIES PAYLOAD');
      await env.DB.prepare('DELETE FROM store_records WHERE type=?').bind('categories').run();
      const count = await putRecords(env,'categories',body.categories);
      return json({ok:true,count});
    }
    if (path === 'admin/coupons' && method === 'POST') {
      if (!(await requireAdmin(request,env))) return fail('ADMIN AUTHORIZATION REQUIRED',401);
      const body = await readBody(request); if (!Array.isArray(body?.coupons)) return fail('INVALID COUPONS PAYLOAD');
      await env.DB.prepare('DELETE FROM store_records WHERE type=?').bind('coupons').run();
      const count = await putRecords(env,'coupons',body.coupons,'code');
      return json({ok:true,count});
    }
    if (path === 'admin/categories/upsert' && method === 'POST') {
      if (!(await requireAdmin(request,env))) return fail('ADMIN AUTHORIZATION REQUIRED',401);
      const body = await readBody(request); if (!body?.category) return fail('INVALID CATEGORY');
      const category = { ...body.category };
      if (category.image) category.image = await storeImage(env,category.image);
      if (category.promoBanner) category.promoBanner = await storeImage(env,category.promoBanner);
      const id = String(category.id || category.slug || randomHex(8));
      await saveRecord(env,'categories',id,category,Number(body.sortOrder)||0);
      return json({ok:true,category});
    }
    if (path.startsWith('admin/categories/') && method === 'DELETE') {
      if (!(await requireAdmin(request,env))) return fail('ADMIN AUTHORIZATION REQUIRED',401);
      const id=decodeURIComponent(path.slice('admin/categories/'.length));
      await env.DB.prepare('DELETE FROM store_records WHERE type=? AND id=?').bind('categories',id).run();
      return json({ok:true});
    }
    if (path === 'admin/coupons/upsert' && method === 'POST') {
      if (!(await requireAdmin(request,env))) return fail('ADMIN AUTHORIZATION REQUIRED',401);
      const body=await readBody(request);if(!body?.coupon)return fail('INVALID COUPON');
      const coupon=body.coupon;const id=String(coupon.code||coupon.id||'').toUpperCase().slice(0,128);
      if(!id)return fail('COUPON CODE REQUIRED');
      await saveRecord(env,'coupons',id,coupon);return json({ok:true});
    }
    if (path.startsWith('admin/coupons/') && method === 'DELETE') {
      if (!(await requireAdmin(request,env))) return fail('ADMIN AUTHORIZATION REQUIRED',401);
      const id=decodeURIComponent(path.slice('admin/coupons/'.length)).toUpperCase();
      await env.DB.prepare('DELETE FROM store_records WHERE type=? AND id=?').bind('coupons',id).run();
      return json({ok:true});
    }
    if (path === 'admin/landing-pages/upsert' && method === 'POST') {
      if (!(await requireAdmin(request,env))) return fail('ADMIN AUTHORIZATION REQUIRED',401);
      const body=await readBody(request);if(!body?.landingPage)return fail('INVALID LANDING PAGE');
      const page={...body.landingPage};
      if(page.mainImage)page.mainImage=await storeImage(env,page.mainImage);
      await saveRecord(env,'landingPages',String(page.id||page.slug),page);
      return json({ok:true,landingPage:page});
    }
    if (path.startsWith('admin/landing-pages/') && method === 'DELETE') {
      if (!(await requireAdmin(request,env))) return fail('ADMIN AUTHORIZATION REQUIRED',401);
      const id=decodeURIComponent(path.slice('admin/landing-pages/'.length));
      await env.DB.prepare('DELETE FROM store_records WHERE type=? AND id=?').bind('landingPages',id).run();
      return json({ok:true});
    }
    if (path === 'admin/hero-slides/upsert' && method === 'POST') {
      if (!(await requireAdmin(request,env))) return fail('ADMIN AUTHORIZATION REQUIRED',401);
      const body=await readBody(request);if(!body?.slide)return fail('INVALID SLIDE');
      const current=await env.DB.prepare('SELECT data_json FROM store_records WHERE type=? AND id=?').bind('offers','global').first<{data_json:string}>();
      const offers=current?JSON.parse(current.data_json):{heroSlides:[]};
      const slide={...body.slide};if(slide.image)slide.image=await storeImage(env,slide.image);
      const slides=Array.isArray(offers.heroSlides)?offers.heroSlides:[];
      const index=slides.findIndex((x:any)=>x.id===slide.id);
      if(index>=0)slides[index]=slide;else slides.push(slide);
      offers.heroSlides=slides;await saveRecord(env,'offers','global',offers,0);
      return json({ok:true});
    }
    if (path.startsWith('admin/hero-slides/') && method === 'DELETE') {
      if (!(await requireAdmin(request,env))) return fail('ADMIN AUTHORIZATION REQUIRED',401);
      const id=decodeURIComponent(path.slice('admin/hero-slides/'.length));
      const current=await env.DB.prepare('SELECT data_json FROM store_records WHERE type=? AND id=?').bind('offers','global').first<{data_json:string}>();
      const offers=current?JSON.parse(current.data_json):{heroSlides:[]};
      offers.heroSlides=(offers.heroSlides||[]).filter((x:any)=>x.id!==id);
      await saveRecord(env,'offers','global',offers,0);return json({ok:true});
    }
    if (path === 'admin/offers' && method === 'POST') {
      if (!(await requireAdmin(request,env))) return fail('ADMIN AUTHORIZATION REQUIRED',401);
      const body = await readBody(request); if (!body?.offers) return fail('INVALID OFFERS PAYLOAD');
      const offers = { ...body.offers };
      if (Array.isArray(offers.heroSlides)) {
        const slides = [];
        for (const rawSlide of offers.heroSlides.slice(0,40)) {
          const slide = { ...rawSlide };
          if (slide.image) slide.image = await storeImage(env,slide.image);
          slides.push(slide);
        }
        offers.heroSlides = slides;
      }
      await saveRecord(env,'offers','global',offers);
      return json({ok:true,offers});
    }
    if (path === 'admin/landing-pages' && method === 'POST') {
      if (!(await requireAdmin(request,env))) return fail('ADMIN AUTHORIZATION REQUIRED',401);
      const body = await readBody(request); if (!Array.isArray(body?.landingPages)) return fail('INVALID LANDING PAGES PAYLOAD');
      await env.DB.prepare('DELETE FROM store_records WHERE type=?').bind('landingPages').run();
      const count = await putRecords(env,'landingPages',body.landingPages);
      return json({ok:true,count});
    }

    if (path === 'admin/orders' && method === 'GET') {
      if (!(await requireAdmin(request,env))) return fail('ADMIN AUTHORIZATION REQUIRED',401);
      const page = Math.max(1,Number(url.searchParams.get('page')) || 1);
      const limit = Math.min(500,Math.max(1,Number(url.searchParams.get('limit')) || 250));
      const rows = await env.DB.prepare('SELECT data_json FROM orders ORDER BY created_at DESC LIMIT ? OFFSET ?').bind(limit,(page-1)*limit).all<{data_json:string}>();
      const count = await env.DB.prepare('SELECT COUNT(*) AS total FROM orders').first<{total:number}>();
      return json({orders:rows.results.map(r=>JSON.parse(r.data_json)),total:count?.total||0,page,limit});
    }
    if (path.startsWith('admin/orders/') && method === 'PUT') {
      if (!(await requireAdmin(request,env))) return fail('ADMIN AUTHORIZATION REQUIRED',401);
      const id = decodeURIComponent(path.slice('admin/orders/'.length));
      const body = await readBody(request); if (!body) return fail('INVALID REQUEST');
      const current = await env.DB.prepare('SELECT data_json FROM orders WHERE id=?').bind(id).first<{data_json:string}>();
      if (!current) return fail('ORDER NOT FOUND',404);
      const updated = {...JSON.parse(current.data_json),...body, id, updatedAt:nowIso()};
      await env.DB.prepare('UPDATE orders SET status=?,updated_at=?,data_json=? WHERE id=?')
        .bind(updated.status || 'Pending',updated.updatedAt,JSON.stringify(updated),id).run();
      return json({ok:true,order:updated});
    }
    if (path.startsWith('admin/orders/') && method === 'DELETE') {
      if (!(await requireAdmin(request,env))) return fail('ADMIN AUTHORIZATION REQUIRED',401);
      const id = decodeURIComponent(path.slice('admin/orders/'.length));
      await env.DB.prepare('DELETE FROM orders WHERE id=?').bind(id).run();
      return json({ok:true});
    }
    if (path === 'admin/orders/bulk' && method === 'POST') {
      if (!(await requireAdmin(request,env))) return fail('ADMIN AUTHORIZATION REQUIRED',401);
      const body = await readBody(request); if (!Array.isArray(body?.ids)) return fail('INVALID IDS');
      const ids = body.ids.slice(0,500).map(String);
      if (body.action === 'delete') {
        for (const id of ids) await env.DB.prepare('DELETE FROM orders WHERE id=?').bind(id).run();
      } else {
        const status = String(body.status || 'Processing');
        for (const id of ids) {
          const row = await env.DB.prepare('SELECT data_json FROM orders WHERE id=?').bind(id).first<{data_json:string}>();
          if (!row) continue;
          const order = {...JSON.parse(row.data_json),status,updatedAt:nowIso()};
          await env.DB.prepare('UPDATE orders SET status=?,updated_at=?,data_json=? WHERE id=?').bind(status,order.updatedAt,JSON.stringify(order),id).run();
        }
      }
      return json({ok:true,count:ids.length});
    }

    if (path === 'tracking/event' && method === 'POST') {
      let body: Record<string,any> = {};
      try { body = await request.clone().json(); } catch { try { body = JSON.parse(await request.text()); } catch {} }
      const slug = String(body.slug || '__website__').slice(0,120);
      const type = ['visit','order','exit'].includes(body.type) ? body.type : 'visit';
      await env.DB.prepare('INSERT INTO tracking_events(id,slug,headline,event_type,amount,created_at) VALUES(?,?,?,?,?,?)')
        .bind(randomHex(12),slug,String(body.headline || slug).slice(0,240),type,Math.max(0,Number(body.amount)||0),nowIso()).run();
      await env.DB.prepare("DELETE FROM tracking_events WHERE created_at < datetime('now','-1 day')").run();
      return json({ok:true});
    }
    if (path === 'admin/tracking' && method === 'GET') {
      if (!(await requireAdmin(request,env))) return fail('ADMIN AUTHORIZATION REQUIRED',401);
      const rows = await env.DB.prepare("SELECT slug,MAX(headline) AS headline,SUM(CASE WHEN event_type='visit' THEN 1 ELSE 0 END) AS visits,SUM(CASE WHEN event_type='order' THEN 1 ELSE 0 END) AS orders,SUM(CASE WHEN event_type='exit' THEN 1 ELSE 0 END) AS exits,SUM(CASE WHEN event_type='order' THEN amount ELSE 0 END) AS revenue,MAX(created_at) AS lastActivity FROM tracking_events WHERE created_at >= datetime('now','-1 day') GROUP BY slug").all();
      const events = await env.DB.prepare("SELECT id,slug,headline,event_type AS type,amount,created_at AS createdAt FROM tracking_events WHERE created_at >= datetime('now','-1 day') ORDER BY created_at DESC LIMIT 500").all();
      const perPage: Record<string,any> = {};
      for (const r of rows.results as any[]) perPage[r.slug] = { ...r, lastActivity:r.lastActivity };
      return json({tracking:{perPage,recentEvents:events.results}});
    }
    if (path === 'admin/tracking/reset' && method === 'POST') {
      if (!(await requireAdmin(request,env))) return fail('ADMIN AUTHORIZATION REQUIRED',401);
      await env.DB.prepare('DELETE FROM tracking_events').run();
      return json({ok:true});
    }
    if (path === 'payment-messages' && method === 'POST') {
      const body = await readBody(request) || {};
      const message = body.message || body;
      const senderNumber = String(message.senderNumber || '').trim().slice(0,40);
      const transactionId = String(message.transactionId || '').trim().slice(0,80);
      if (!senderNumber || !transactionId) return fail('SENDER NUMBER AND TRANSACTION ID ARE REQUIRED');
      const id = String(message.id || ('pm-' + Date.now() + '-' + randomHex(4))).slice(0,128);
      const safe = {id,method:message.method === 'nagad' ? 'nagad' : 'bkash',senderNumber,transactionId,
        amount:Math.max(0,Number(message.amount)||0),customerName:String(message.customerName||'').slice(0,140),
        orderId:String(message.orderId||'').slice(0,80),note:String(message.note||'').slice(0,500),
        status:'Unread',createdAt:nowIso(),updatedAt:nowIso()};
      await saveRecord(env,'paymentMessages',id,safe);
      return json({ok:true,id,message:safe},201);
    }
    if (path.startsWith('admin/payment-messages') && method !== 'GET') {
      if (!(await requireAdmin(request,env))) return fail('ADMIN AUTHORIZATION REQUIRED',401);
      const body = await readBody(request) || {};
      if (path === 'admin/payment-messages' && method === 'POST') {
        const message = body.message || body;
        const id = String(message.id || ('pm-' + Date.now() + '-' + randomHex(4)));
        await saveRecord(env,'paymentMessages',id,{...message,id,status:'Unread'});
        return json({ok:true,id});
      }
      const id = decodeURIComponent(path.split('/').pop() || '');
      if (method === 'PUT') {
        const row = await env.DB.prepare('SELECT data_json FROM store_records WHERE type=? AND id=?').bind('paymentMessages',id).first<{data_json:string}>();
        if (!row) return fail('MESSAGE NOT FOUND',404);
        const next = {...JSON.parse(row.data_json),status:body.status === 'Verified' ? 'Verified' : 'Unread',updatedAt:nowIso()};
        await saveRecord(env,'paymentMessages',id,next);
        return json({ok:true,message:next});
      }
      if (method === 'DELETE') {
        await env.DB.prepare('DELETE FROM store_records WHERE type=? AND id=?').bind('paymentMessages',id).run();
        return json({ok:true});
      }
    }
    if (path === 'admin/payment-messages' && method === 'GET') {
      if (!(await requireAdmin(request,env))) return fail('ADMIN AUTHORIZATION REQUIRED',401);
      return json({messages:await listRecords(env,'paymentMessages')});
    }
    return fail('API ROUTE NOT FOUND',404);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'INTERNAL ERROR';
    const status = message === 'PAYLOAD_TOO_LARGE' || message === 'IMAGE_TOO_LARGE' ? 413 : message === 'IMAGEKIT_NOT_CONFIGURED' ? 503 : 500;
    return fail(status === 500 ? 'INTERNAL SERVER ERROR' : message, status);
  }
}
