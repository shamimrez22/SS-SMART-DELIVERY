import { DEFAULT_ORDERS } from '../data/mockData';
import type { Order, OrderStatus } from '../types';
import {
  createOrderInFirestore,
  deleteOrderFromFirestore,
  updateOrderInFirestore,
} from './firebase';
import { generateOrderId } from './formatters';
import { readJsonSafe } from './http';
import { extractLocalCustomerUserId, isLocalCustomerToken, LOCAL_ADMIN_TOKEN } from './localAuth';
import { idbGet, idbSet, safeLocalSet } from './scaledStore';

export const ORDERS_STORAGE_KEY = 'bt-orders-v2';
export const ORDERS_UPDATED_EVENT = 'bt-orders-updated';

let memoryOrders: Order[] | null = null;
let hydratedFromIdb = false;

function emitOrdersUpdated(orders: Order[]): void {
  window.dispatchEvent(new CustomEvent(ORDERS_UPDATED_EVENT, { detail: orders }));
}

function mergeOrdersById(primary: Order[], secondary: Order[]): Order[] {
  const map = new Map<string, Order>();
  for (const o of secondary) map.set(o.id, o);
  for (const o of primary) {
    const prev = map.get(o.id);
    if (!prev) {
      map.set(o.id, o);
    } else {
      const prevTime = Date.parse(prev.updatedAt || prev.createdAt) || 0;
      const nextTime = Date.parse(o.updatedAt || o.createdAt) || 0;
      map.set(o.id, nextTime >= prevTime ? o : prev);
    }
  }
  return Array.from(map.values()).sort(
    (a, b) => (Date.parse(b.createdAt) || 0) - (Date.parse(a.createdAt) || 0)
  );
}

export function hydrateOrdersFromDB(): void {
  if (hydratedFromIdb || typeof window === 'undefined') return;
  hydratedFromIdb = true;
  void idbGet<Order[]>(ORDERS_STORAGE_KEY).then((stored) => {
    if (Array.isArray(stored) && stored.length > 0) {
      memoryOrders = mergeOrdersById(stored, memoryOrders || []);
      emitOrdersUpdated(memoryOrders);
    }
  });
}

export function getOrders(): Order[] {
  if (memoryOrders) return memoryOrders;
  try {
    const raw = localStorage.getItem(ORDERS_STORAGE_KEY);
    if (!raw) {
      safeLocalSet(ORDERS_STORAGE_KEY, JSON.stringify(DEFAULT_ORDERS));
      memoryOrders = DEFAULT_ORDERS;
      return memoryOrders;
    }
    const parsed = JSON.parse(raw);
    memoryOrders = Array.isArray(parsed) ? (parsed as Order[]) : DEFAULT_ORDERS;
    return memoryOrders;
  } catch {
    memoryOrders = DEFAULT_ORDERS;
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
  try {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (customerToken) {
      headers.Authorization = `Bearer ${customerToken}`;
    }
    await fetch('/api/orders', {
      method: 'POST',
      headers,
      body: JSON.stringify(order),
    });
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
  const existing = getOrders();
  const next = [newOrder, ...existing];
  saveOrders(next);
  void createOrderInFirestore(newOrder);
  const serverToken =
    customerToken === '__firebase_customer__' || isLocalCustomerToken(customerToken)
      ? null
      : customerToken;
  void postOrderToServer(newOrder, serverToken);
  return newOrder;
}

export async function syncAdminOrdersFromServer(authToken: string): Promise<Order[] | null> {
  if (!authToken || authToken === LOCAL_ADMIN_TOKEN) return null;
  try {
    const res = await fetch('/api/admin/orders', {
      headers: { Authorization: `Bearer ${authToken}` },
      cache: 'no-store',
    });
    const parsed = await readJsonSafe<{ orders?: Order[] }>(res);
    if (!parsed.ok || !Array.isArray(parsed.data?.orders)) return null;
    const merged = mergeOrdersById(parsed.data.orders, getOrders());
    saveOrders(merged);
    return merged;
  } catch {
    return null;
  }
}

export async function updateOrderOnServer(
  orderId: string,
  patch: Partial<Order>,
  authToken?: string | null
): Promise<void> {
  if (!authToken || authToken === LOCAL_ADMIN_TOKEN) return;
  try {
    await fetch(`/api/admin/orders/${encodeURIComponent(orderId)}`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${authToken}`,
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
  if (!authToken || authToken === LOCAL_ADMIN_TOKEN) return;
  try {
    await fetch(`/api/admin/orders/${encodeURIComponent(orderId)}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${authToken}` },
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
  if (!authToken || authToken === LOCAL_ADMIN_TOKEN || ids.length === 0) return;
  try {
    await fetch('/api/admin/orders/bulk', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${authToken}`,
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
