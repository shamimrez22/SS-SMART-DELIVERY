import type { User } from 'firebase/auth';
import type { Order, Product } from '../types';

const BACKEND_UNAVAILABLE_KEY = 'ss-backend-api-unavailable-v1';
let backendUnavailableMemory: boolean | null = null;

const STATIC_HOST_SUFFIXES = [
  '.workers.dev',
  '.pages.dev',
  '.github.io',
  '.netlify.app',
  '.vercel.app',
  '.web.app',
  '.firebaseapp.com',
];

/**
 * Returns true when running on a static-only host (e.g. Cloudflare Workers Static Assets)
 * or after an /api/* call has confirmed no Node.js Express backend exists.
 * Prevents repeated 404/HTML requests and wasted latency on static deployments.
 */
export function isBackendApiUnavailable(): boolean {
  if (typeof window === 'undefined') return true;
  if (backendUnavailableMemory !== null) return backendUnavailableMemory;

  const host = (window.location.hostname || '').toLowerCase();
  if (STATIC_HOST_SUFFIXES.some((suffix) => host.endsWith(suffix))) {
    backendUnavailableMemory = true;
    return true;
  }

  try {
    if (window.sessionStorage.getItem(BACKEND_UNAVAILABLE_KEY) === '1') {
      backendUnavailableMemory = true;
      return true;
    }
  } catch {
    // Ignore sessionStorage restrictions
  }

  return false;
}

export function markBackendApiUnavailable(): void {
  backendUnavailableMemory = true;
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(BACKEND_UNAVAILABLE_KEY, '1');
  } catch {
    // Ignore sessionStorage restrictions
  }
}

function checkResponseIndicatesStaticHost(res: Response): boolean {
  if (res.status === 404 || res.status === 405 || res.status === 501 || res.status === 503) {
    markBackendApiUnavailable();
    return true;
  }
  const ct = (res.headers.get('content-type') || '').toLowerCase();
  if (ct.includes('text/html')) {
    markBackendApiUnavailable();
    return true;
  }
  return false;
}

async function getBearerHeader(user: User | null | undefined): Promise<Record<string, string>> {
  if (!user) return {};
  try {
    const token = await user.getIdToken();
    return token ? { Authorization: `Bearer ${token}` } : {};
  } catch {
    return {};
  }
}

/**
 * Uploads a base64 data:image/* string to Cloud SQL PostgreSQL media_assets via /api/admin/media
 * and returns a tiny, permanent, 1-year cached URL (/api/media/<id>).
 * Immediately skips when running on a static-only host (no Node.js server).
 */
export async function offloadImageToCloudSql(
  image: string | undefined | null,
  kind: 'product' | 'slide' | 'category' | 'landing',
  adminUser: User | null | undefined
): Promise<string> {
  const raw = String(image || '').trim();
  if (!raw) return '';
  if (!/^data:image\/(webp|jpeg|jpg|png|gif);base64,/i.test(raw)) return raw;
  if (isBackendApiUnavailable()) return raw;
  if (!adminUser) return raw;

  try {
    const authHeaders = await getBearerHeader(adminUser);
    if (!authHeaders.Authorization) return raw;

    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 8000);
    const res = await fetch('/api/admin/media', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...authHeaders,
      },
      body: JSON.stringify({ dataUrl: raw, kind }),
      signal: controller.signal,
    });
    window.clearTimeout(timer);

    if (checkResponseIndicatesStaticHost(res)) return raw;
    if (!res.ok) return raw;
    const json = (await res.json()) as { ok?: boolean; url?: string };
    if (json.ok && typeof json.url === 'string' && json.url.startsWith('/api/media/')) {
      return json.url;
    }
    return raw;
  } catch {
    return raw;
  }
}

export async function mirrorProductToCloudSql(
  product: Product,
  adminUser: User | null | undefined
): Promise<void> {
  if (isBackendApiUnavailable() || !adminUser) return;
  try {
    const authHeaders = await getBearerHeader(adminUser);
    if (!authHeaders.Authorization) return;
    const res = await fetch('/api/sql/products', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...authHeaders },
      body: JSON.stringify(product),
    });
    checkResponseIndicatesStaticHost(res);
  } catch {
    // Non-blocking secondary mirror; Firebase Firestore remains active
  }
}

export async function mirrorDeleteProductFromCloudSql(
  productId: string,
  adminUser: User | null | undefined
): Promise<void> {
  if (isBackendApiUnavailable() || !adminUser || !productId) return;
  try {
    const authHeaders = await getBearerHeader(adminUser);
    if (!authHeaders.Authorization) return;
    const res = await fetch(`/api/sql/products/${encodeURIComponent(productId)}`, {
      method: 'DELETE',
      headers: authHeaders,
    });
    checkResponseIndicatesStaticHost(res);
  } catch {
    // Non-blocking
  }
}

export async function mirrorOrderToCloudSql(
  order: Order,
  currentUser: User | null | undefined
): Promise<void> {
  if (isBackendApiUnavailable()) return;
  try {
    const authHeaders = await getBearerHeader(currentUser);
    const res = await fetch('/api/sql/orders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...authHeaders },
      body: JSON.stringify(order),
    });
    checkResponseIndicatesStaticHost(res);
  } catch {
    // Non-blocking secondary backup
  }
}
