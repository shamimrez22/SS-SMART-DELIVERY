import type { Order, OrderStatus } from '../types';
import { hasQueuedCloudSyncKey } from './cloudSyncQueue';
import {
  createOrderInFirestore,
  deleteOrderFromFirestore,
  updateOrderInFirestore,
} from './firebase';
import { generateOrderId } from './formatters';
import { readJsonSafe } from './http';
import { getAdminAuthBearerToken } from './adminAuthToken';
import { extractLocalCustomerUserId, isLocalCustomerToken } from './localAuth';
import { isBackendApiUnavailable, markBackendApiUnavailable } from './mediaUpload';
import { sendOrderEmailNotification } from './orderEmailNotification';
import { idbGet, idbSet, safeLocalSet } from './scaledStore';

export const ORDERS_STORAGE_KEY = 'bt-orders-v2';
export const ORDERS_UPDATED_EVENT = 'bt-orders-updated';

const LEGACY_DEMO_ORDER_IDS = new Set([
  'BT-2026-1042',
  'BT-2026-1041',
  'BT-2026-1039',
  'BT-2026-1038',
]);

function isUntouchedDemoOrders(list: Order[]): boolean {
  return list.length > 0 && list.every((o) => LEGACY_DEMO_ORDER_IDS.has(o.id));
}

let memoryOrders: Order[] | null = null;
let hydratedFromIdb = false;
let ordersCloudAuthoritative = false;
let authoritativeOrdersLoaded = false;
const recentLocalOrders = new Map<string, { order: Order; expiresAt: number }>();

function emitOrdersUpdated(orders: Order[]): void {
  window.dispatchEvent(new CustomEvent(ORDERS_UPDATED_EVENT, { detail: orders }));
}

function sortOrdersNewest(orders: Order[]): Order[] {
  return [...orders].sort(
    (a, b) => (Date.parse(b.createdAt) || 0) - (Date.parse(a.createdAt) || 0)
  );
}

function mergePendingLocal(authoritative: Order[]): Order[] {
  const now = Date.now();
  const map = new Map<string, Order>();
  for (const o of authoritative) {
    map.set(o.id, o);
    recentLocalOrders.delete(o.id);
  }
  for (const [id, entry] of recentLocalOrders.entries()) {
    const isQueued = hasQueuedCloudSyncKey(`order:${id}`);
    if (!isQueued && entry.expiresAt <= now) {
      recentLocalOrders.delete(id);
      continue;
    }
    if (!map.has(id)) {
      map.set(id, entry.order);
    }
  }
  return sortOrdersNewest(Array.from(map.values()));
}

export function setOrdersCloudAuthoritative(active: boolean): void {
  ordersCloudAuthoritative = active;
  if (!active) {
    authoritativeOrdersLoaded = false;
  }
}

export function hasAuthoritativeOrdersSnapshot(): boolean {
  return authoritativeOrdersLoaded;
}

export function applyAuthoritativeOrders(remoteOrders: Order[]): Order[] {
  authoritativeOrdersLoaded = true;
  const next = mergePendingLocal(remoteOrders);
  return saveOrders(next);
}

export function hydrateOrdersFromDB(): void {
  if (hydratedFromIdb || typeof window === 'undefined') return;
  hydratedFromIdb = true;
  void idbGet<Order[]>(ORDERS_STORAGE_KEY).then((stored) => {
    if (ordersCloudAuthoritative || authoritativeOrdersLoaded) return;
    if (Array.isArray(stored) && stored.length > 0 && !isUntouchedDemoOrders(stored)) {
      if (!memoryOrders || memoryOrders.length === 0) {
        memoryOrders = sortOrdersNewest(stored);
        emitOrdersUpdated(memoryOrders);
      }
    }
  });
}

export function getOrders(): Order[] {
  if (memoryOrders) return memoryOrders;
  try {
    const raw = localStorage.getItem(ORDERS_STORAGE_KEY);
    if (!raw) {
      memoryOrders = [];
      return memoryOrders;
    }
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed) || isUntouchedDemoOrders(parsed as Order[])) {
      memoryOrders = [];
      safeLocalSet(ORDERS_STORAGE_KEY, JSON.stringify([]));
      return memoryOrders;
    }
    memoryOrders = sortOrdersNewest(parsed as Order[]);
    return memoryOrders;
  } catch {
    memoryOrders = [];
    return memoryOrders;
  }
}

export function saveOrders(orders: Order[]): Order[] {
  memoryOrders = orders;
  safeLocalSet(ORDERS_STORAGE_KEY, JSON.stringify(orders));
  void idbSet(ORDERS_STORAGE_KEY, orders);
  emitOrdersUpdated(orders);
  return orders;
}

export type CheckoutOrderPayload = Omit<Order, 'id' | 'status' | 'createdAt' | 'updatedAt'>;

async function postOrderToServer(order: Order, customerToken?: string | null): Promise<void> {
  if (isBackendApiUnavailable()) return;
  try {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (customerToken) {
      headers.Authorization = `Bearer ${customerToken}`;
    }
    const body = JSON.stringify(order);
    const res = await fetch('/api/orders', {
      method: 'POST',
      headers,
      body,
      keepalive: body.length < 60_000,
    });
    const ct = (res.headers.get('content-type') || '').toLowerCase();
    if (res.status === 404 || res.status === 405 || res.status === 503 || ct.includes('text/html')) {
      markBackendApiUnavailable();
    }
  } catch {
    // Offline fallback: order stays persisted locally
  }
}

export function addOrderFromCheckout(
  payload: CheckoutOrderPayload,
  customerToken?: string | null
): Order {
  const now = new Date().toISOString();
  const localUid = extractLocalCustomerUserId(customerToken);
  const newOrder: Order = {
    ...payload,
    ...(localUid ? { userId: localUid } : {}),
    id: generateOrderId(),
    status: 'Pending',
    createdAt: now,
    updatedAt: now,
  };
  recentLocalOrders.set(newOrder.id, { order: newOrder, expiresAt: Date.now() + 12000 });
  const existing = getOrders();
  const next = [newOrder, ...existing.filter((o) => o.id !== newOrder.id)];
  saveOrders(next);
  void createOrderInFirestore(newOrder).then((ok) => {
    if (ok && !hasQueuedCloudSyncKey(`order:${newOrder.id}`)) {
      recentLocalOrders.delete(newOrder.id);
    }
  });
  const serverToken =
    customerToken === '__firebase_customer__' || isLocalCustomerToken(customerToken)
      ? null
      : customerToken;
  void postOrderToServer(newOrder, serverToken);
  void sendOrderEmailNotification(newOrder);
  return newOrder;
}

export async function syncAdminOrdersFromServer(
  authToken?: string | null,
  force = false
): Promise<Order[] | null> {
  if (isBackendApiUnavailable()) return null;
  const token = await getAdminAuthBearerToken(authToken);
  if (!token) return null;
  if (ordersCloudAuthoritative && !force) return null;
  try {
    const res = await fetch('/api/admin/orders', {
      headers: { Authorization: `Bearer ${token}` },
      cache: 'no-store',
    });
    const ct = (res.headers.get('content-type') || '').toLowerCase();
    if (res.status === 404 || res.status === 405 || res.status === 503 || ct.includes('text/html')) {
      markBackendApiUnavailable();
      return null;
    }
    const parsed = await readJsonSafe<{ orders?: Order[] }>(res);
    if (!parsed.ok || !Array.isArray(parsed.data?.orders)) return null;
    if (ordersCloudAuthoritative && !force) return null;
    const authoritative = applyAuthoritativeOrders(parsed.data.orders);
    return authoritative;
  } catch {
    return null;
  }
}

export async function updateOrderOnServer(
  orderId: string,
  patch: Partial<Order>,
  authToken?: string | null
): Promise<void> {
  if (isBackendApiUnavailable()) return;
  const token = await getAdminAuthBearerToken(authToken);
  if (!token) return;
  try {
    await fetch(`/api/admin/orders/${encodeURIComponent(orderId)}`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(patch),
    });
  } catch {
    // Keep optimistic local update
  }
}

export async function deleteOrderOnServer(
  orderId: string,
  authToken?: string | null
): Promise<void> {
  if (isBackendApiUnavailable()) return;
  const token = await getAdminAuthBearerToken(authToken);
  if (!token) return;
  try {
    await fetch(`/api/admin/orders/${encodeURIComponent(orderId)}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    });
  } catch {
    // Keep optimistic local update
  }
}

export async function bulkOrdersOnServer(
  ids: string[],
  action: 'status' | 'delete',
  authToken?: string | null,
  status?: OrderStatus
): Promise<void> {
  if (isBackendApiUnavailable()) return;
  const token = await getAdminAuthBearerToken(authToken);
  if (!token || ids.length === 0) return;
  try {
    await fetch('/api/admin/orders/bulk', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ ids, action, status }),
    });
  } catch {
    // Keep optimistic local update
  }
}

export function updateOrderStatus(
  orderId: string,
  status: OrderStatus,
  authToken?: string | null
): Order[] {
  const now = new Date().toISOString();
  let updatedOrder: Order | null = null;
  const next = getOrders().map((order) => {
    if (order.id !== orderId) return order;
    updatedOrder = { ...order, status, updatedAt: now };
    return updatedOrder;
  });
  saveOrders(next);
  if (updatedOrder) void updateOrderInFirestore(updatedOrder).catch(() => {});
  void updateOrderOnServer(orderId, { status }, authToken);
  return next;
}

export function updateOrder(
  orderId: string,
  patch: Partial<Order>,
  authToken?: string | null
): Order[] {
  const now = new Date().toISOString();
  let updatedOrder: Order | null = null;
  const next = getOrders().map((order) => {
    if (order.id !== orderId) return order;
    updatedOrder = { ...order, ...patch, id: order.id, updatedAt: now };
    return updatedOrder;
  });
  saveOrders(next);
  if (updatedOrder) void updateOrderInFirestore(updatedOrder).catch(() => {});
  void updateOrderOnServer(orderId, patch, authToken);
  return next;
}

export function deleteOrder(orderId: string, authToken?: string | null): Order[] {
  recentLocalOrders.delete(orderId);
  const next = getOrders().filter((order) => order.id !== orderId);
  saveOrders(next);
  void deleteOrderFromFirestore(orderId).catch(() => {});
  void deleteOrderOnServer(orderId, authToken);
  return next;
}

export function subscribeOrders(callback: (orders: Order[]) => void): () => void {
  hydrateOrdersFromDB();
  const handleCustom = () => callback(getOrders());
  const handleStorage = (e: StorageEvent) => {
    if (e.key === ORDERS_STORAGE_KEY) {
      memoryOrders = null;
      callback(getOrders());
    }
  };
  window.addEventListener(ORDERS_UPDATED_EVENT, handleCustom);
  window.addEventListener('storage', handleStorage);
  return () => {
    window.removeEventListener(ORDERS_UPDATED_EVENT, handleCustom);
    window.removeEventListener('storage', handleStorage);
  };
}

export function exportOrdersToCSV(orders: Order[]): void {
  const header = [
    'Order ID',
    'Customer',
    'Phone',
    'City',
    'Address',
    'Items',
    'Subtotal',
    'Discount',
    'Delivery',
    'Total',
    'Payment',
    'Status',
    'Date',
  ];
  const escape = (val: string | number) => `"${String(val).replace(/"/g, '""')}"`;
  const rows = orders.map((o) =>
    [
      o.id,
      o.customerName,
      o.customerPhone,
      o.city,
      o.address,
      o.items.map((i) => `${i.name} (${i.sku} x${i.quantity})`).join(' | '),
      o.subtotal,
      o.discountAmount,
      o.deliveryCharge,
      o.total,
      o.paymentMethod.toUpperCase(),
      o.status,
      o.createdAt,
    ]
      .map(escape)
      .join(',')
  );
  const csvContent = `\uFEFF${[header.map(escape).join(','), ...rows].join('\n')}`;
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `banglar-taat-orders-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
