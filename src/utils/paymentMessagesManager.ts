import type { PaymentMessage, PaymentMessageStatus } from '../types';
import { getAdminAuthBearerToken } from './adminAuthToken';
import {
  deletePaymentMessageFromFirestore,
  savePaymentMessageToFirestore,
  updatePaymentMessageStatusInFirestore,
} from './firebase';
import { isBackendApiUnavailable, markBackendApiUnavailable } from './mediaUpload';

const STORAGE_KEY = 'bt-payment-messages-v1';
const UPDATE_EVENT = 'bt-payment-messages-updated';

let memoryCache: PaymentMessage[] | null = null;

function readStorage(): PaymentMessage[] {
  if (memoryCache) return memoryCache;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      memoryCache = [];
      return memoryCache;
    }
    const parsed = JSON.parse(raw);
    memoryCache = Array.isArray(parsed) ? (parsed as PaymentMessage[]) : [];
    return memoryCache;
  } catch {
    memoryCache = [];
    return memoryCache;
  }
}

function writeStorage(list: PaymentMessage[]) {
  memoryCache = list;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(list.slice(0, 200)));
  } catch {
    // Ignore storage quota errors
  }
  window.dispatchEvent(new CustomEvent(UPDATE_EVENT));
}

export function getPaymentMessages(): PaymentMessage[] {
  return readStorage().slice();
}

export function applyAuthoritativePaymentMessages(list: PaymentMessage[]) {
  const sorted = list
    .slice()
    .sort((a, b) => (Date.parse(b.createdAt) || 0) - (Date.parse(a.createdAt) || 0));
  writeStorage(sorted);
}

export function subscribePaymentMessages(cb: (messages: PaymentMessage[]) => void): () => void {
  const handler = () => cb(getPaymentMessages());
  const storageHandler = (e: StorageEvent) => {
    if (e.key === STORAGE_KEY) {
      memoryCache = null;
      handler();
    }
  };
  window.addEventListener(UPDATE_EVENT, handler);
  window.addEventListener('storage', storageHandler);
  return () => {
    window.removeEventListener(UPDATE_EVENT, handler);
    window.removeEventListener('storage', storageHandler);
  };
}

export async function submitPaymentMessage(input: {
  method?: 'bkash' | 'nagad';
  senderNumber: string;
  transactionId: string;
  amount?: number;
  customerName?: string;
  orderId?: string;
  note?: string;
}): Promise<{ message: PaymentMessage; cloudSynced: boolean }> {
  const now = new Date().toISOString();
  const id = `pm-${Date.now()}-${Math.floor(1000 + Math.random() * 9000)}`;
  const msg: PaymentMessage = {
    id,
    method: input.method === 'nagad' ? 'nagad' : 'bkash',
    senderNumber: input.senderNumber.trim().slice(0, 40),
    transactionId: input.transactionId.trim().slice(0, 80),
    amount:
      typeof input.amount === 'number' && Number.isFinite(input.amount) && input.amount > 0
        ? Math.round(input.amount)
        : undefined,
    customerName: input.customerName?.trim().slice(0, 140) || undefined,
    orderId: input.orderId?.trim().slice(0, 80) || undefined,
    note: input.note?.trim().slice(0, 500) || undefined,
    status: 'Unread',
    createdAt: now,
    updatedAt: now,
  };

  // Save optimistically locally so instant feedback is guaranteed
  writeStorage([msg, ...readStorage().filter((m) => m.id !== msg.id)]);

  let serverOk = false;
  if (!isBackendApiUnavailable()) {
    try {
      const res = await fetch('/api/payment-messages', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(msg),
      });
      const ct = (res.headers.get('content-type') || '').toLowerCase();
      if (res.status === 404 || res.status === 405 || res.status === 503 || ct.includes('text/html')) {
        markBackendApiUnavailable();
      } else {
        serverOk = res.ok;
      }
    } catch {
      // Offline fallback
    }
  }

  let cloudSynced = false;
  try {
    cloudSynced = await savePaymentMessageToFirestore(msg);
  } catch (err) {
    console.warn('Payment message cloud save failed:', err);
  }
  return { message: msg, cloudSynced: cloudSynced || serverOk };
}

export async function syncAdminPaymentMessagesFromServer(
  authToken?: string | null
): Promise<PaymentMessage[] | null> {
  if (isBackendApiUnavailable()) return null;
  const token = await getAdminAuthBearerToken(authToken);
  if (!token) return null;
  try {
    const res = await fetch('/api/admin/payment-messages', {
      headers: { Authorization: `Bearer ${token}` },
      cache: 'no-store',
    });
    const ct = (res.headers.get('content-type') || '').toLowerCase();
    if (res.status === 404 || res.status === 405 || res.status === 503 || ct.includes('text/html')) {
      markBackendApiUnavailable();
      return null;
    }
    if (!res.ok) return null;
    const data = (await res.json()) as { messages?: PaymentMessage[] };
    if (!Array.isArray(data.messages)) return null;
    if (data.messages.length > 0) {
      applyAuthoritativePaymentMessages(data.messages);
    }
    return data.messages;
  } catch {
    return null;
  }
}

export async function togglePaymentMessageStatus(
  id: string,
  nextStatus: PaymentMessageStatus,
  authToken?: string | null
): Promise<void> {
  const now = new Date().toISOString();
  writeStorage(
    readStorage().map((m) => (m.id === id ? { ...m, status: nextStatus, updatedAt: now } : m))
  );
  const token = isBackendApiUnavailable() ? null : await getAdminAuthBearerToken(authToken);
  if (token) {
    void fetch(`/api/admin/payment-messages/${encodeURIComponent(id)}`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ status: nextStatus }),
    }).catch(() => {});
  }
  try {
    await updatePaymentMessageStatusInFirestore(id, nextStatus);
  } catch (err) {
    console.warn('Payment message status update failed:', err);
  }
}

export async function removePaymentMessage(
  id: string,
  authToken?: string | null
): Promise<void> {
  writeStorage(readStorage().filter((m) => m.id !== id));
  const token = isBackendApiUnavailable() ? null : await getAdminAuthBearerToken(authToken);
  if (token) {
    void fetch(`/api/admin/payment-messages/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    }).catch(() => {});
  }
  try {
    await deletePaymentMessageFromFirestore(id);
  } catch (err) {
    console.warn('Payment message delete failed:', err);
  }
}
