import type { Order, SiteSettings } from '../types';
import { formatBDT, formatOrderQtyUnit } from './formatters';
import { getSiteSettings } from './siteSettings';

const SENT_EMAIL_STORAGE_KEY = 'ss-order-email-sent-ids-v1';
const MAX_STORED_SENT_IDS = 200;
const memorySentIds = new Set<string>();

function readSentIds(): Set<string> {
  try {
    const raw = sessionStorage.getItem(SENT_EMAIL_STORAGE_KEY);
    if (!raw) return memorySentIds;
    const arr = JSON.parse(raw);
    if (Array.isArray(arr)) {
      for (const id of arr) {
        if (typeof id === 'string' && id) memorySentIds.add(id);
      }
    }
  } catch {
    // Ignore storage errors
  }
  return memorySentIds;
}

function markOrderEmailSent(orderId: string): void {
  const set = readSentIds();
  set.add(orderId);
  try {
    const recent = Array.from(set).slice(-MAX_STORED_SENT_IDS);
    sessionStorage.setItem(SENT_EMAIL_STORAGE_KEY, JSON.stringify(recent));
  } catch {
    // Ignore storage errors
  }
}

export function cleanOrderEmailTarget(raw?: string | null): string {
  return String(raw || '').trim();
}

/**
 * Validates either a standard email address (e.g. shamimrez22@gmail.com)
 * or a FormSubmit activated hash token (e.g. 32-char hex string from FormSubmit).
 */
export function isValidOrderEmailTarget(raw?: string | null): boolean {
  const target = cleanOrderEmailTarget(raw);
  if (!target) return false;
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
  const formSubmitHashRegex = /^[a-f0-9]{16,64}$/i;
  return emailRegex.test(target) || formSubmitHashRegex.test(target);
}

function buildFormSubmitAjaxUrl(target: string): string {
  return `https://formsubmit.co/ajax/${encodeURIComponent(cleanOrderEmailTarget(target))}`;
}

function formatPaymentLabel(order: Order): string {
  const method = (order.paymentMethod || 'cod').toUpperCase();
  if (method === 'COD') return 'Cash on Delivery (COD)';
  if (method === 'BKASH') return 'bKash';
  if (method === 'NAGAD') return 'Nagad';
  if (method === 'CARD') return 'Card';
  return method;
}

function formatOrderTimeBD(iso?: string): string {
  const date = iso ? new Date(iso) : new Date();
  if (Number.isNaN(date.getTime())) return String(iso || '');
  try {
    return new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Dhaka',
      dateStyle: 'medium',
      timeStyle: 'short',
      hour12: true,
    }).format(date);
  } catch {
    return date.toISOString();
  }
}

function buildOrderEmailPayload(order: Order, settings: SiteSettings): Record<string, string> {
  const storeName = (settings.siteName || 'SS SMART DELIVERY').trim();
  const areaLabel = order.deliveryArea === 'dhaka' ? 'ঢাকার ভিতরে (Inside Dhaka)' : 'ঢাকার বাইরে (Outside Dhaka)';
  const itemsText = (order.items || [])
    .map((item, idx) => {
      const variantPart = item.variant ? ` | Size: ${item.variant}` : '';
      const skuPart = item.sku ? ` | SKU: ${item.sku}` : '';
      const qtyPart = formatOrderQtyUnit([item], 'bn');
      return `${idx + 1}. ${item.name}${variantPart}${skuPart} — ${qtyPart} x ${formatBDT(item.price)} = ${formatBDT(item.price * item.quantity)}`;
    })
    .join('\n');

  const payload: Record<string, string> = {
    _subject: `নতুন অর্ডার #${order.id} — ${formatBDT(order.total)} (${order.customerName})`,
    _template: 'table',
    _captcha: 'false',
    _replyto: order.customerEmail?.trim() || '',
    'Store Name': storeName,
    'Order ID': order.id,
    'Order Time (BD)': formatOrderTimeBD(order.createdAt),
    'Customer Name': order.customerName,
    'Mobile Number': order.customerPhone,
    'Delivery Area': areaLabel,
    District: order.city || '',
    'Full Address': order.address,
    'Payment Method': formatPaymentLabel(order),
    'Ordered Items': itemsText || '-',
    Subtotal: formatBDT(order.subtotal),
    'Delivery Charge': formatBDT(order.deliveryCharge),
    Total: formatBDT(order.total),
  };

  if (!payload._replyto) {
    delete payload._replyto;
  }
  if (order.customerEmail?.trim()) {
    payload['Customer Email'] = order.customerEmail.trim();
  }
  if (order.discountAmount > 0) {
    payload.Discount = `${formatBDT(order.discountAmount)}${order.couponCode ? ` (${order.couponCode})` : ''}`;
  }
  if (order.paymentSenderNumber?.trim()) {
    payload['Payment Sender Number'] = order.paymentSenderNumber.trim();
  }
  if (order.transactionId?.trim()) {
    payload['Transaction ID'] = order.transactionId.trim();
  }
  if (order.note?.trim()) {
    payload['Customer Note'] = order.note.trim();
  }

  return payload;
}

function toFormData(payload: Record<string, string>): FormData {
  const fd = new FormData();
  for (const [k, v] of Object.entries(payload)) {
    fd.append(k, v);
  }
  return fd;
}

/**
 * Automatically sends an unlimited, free order alert email via FormSubmit.co
 * whenever a new order is placed (works on static hosting & full-stack alike).
 */
export async function sendOrderEmailNotification(
  order: Order,
  settingsOverride?: SiteSettings
): Promise<boolean> {
  if (typeof window === 'undefined') return false;
  if (!order?.id) return false;

  const settings = settingsOverride || getSiteSettings();
  if (!settings.orderEmailEnabled) return false;

  const target = cleanOrderEmailTarget(settings.orderNotificationEmail);
  if (!isValidOrderEmailTarget(target)) return false;

  const sentSet = readSentIds();
  if (sentSet.has(order.id)) return true;
  markOrderEmailSent(order.id);

  try {
    const payload = buildOrderEmailPayload(order, settings);
    const body = toFormData(payload);
    const res = await fetch(buildFormSubmitAjaxUrl(target), {
      method: 'POST',
      headers: {
        Accept: 'application/json',
      },
      body,
      keepalive: true,
    });
    if (!res.ok) {
      sentSet.delete(order.id);
      return false;
    }
    return true;
  } catch {
    sentSet.delete(order.id);
    return false;
  }
}

export interface TestOrderEmailResult {
  ok: boolean;
  needsActivation?: boolean;
  message: string;
}

/**
 * Sends a test email (and triggers FormSubmit's one-time activation email on first use).
 */
export async function sendTestOrderEmail(
  rawTarget: string,
  storeName?: string
): Promise<TestOrderEmailResult> {
  const target = cleanOrderEmailTarget(rawTarget);
  if (!isValidOrderEmailTarget(target)) {
    return {
      ok: false,
      message: 'সঠিক Gmail অ্যাড্রেস দিন (যেমন: shamimrez22@gmail.com)।',
    };
  }

  try {
    const name = (storeName || 'SS SMART DELIVERY').trim();
    const payload: Record<string, string> = {
      _subject: `[TEST] ${name} — নতুন অর্ডার ইমেইল অ্যালার্ট চালু হয়েছে!`,
      _template: 'table',
      _captcha: 'false',
      'Store Name': name,
      Status: 'TEST ORDER EMAIL — অটোমেটিক অর্ডার ইমেইল সিস্টেম সচল আছে।',
      'Order ID': 'TEST-ORDER-001',
      'Customer Name': 'Test Customer',
      'Mobile Number': '01700000000',
      'Delivery Area': 'ঢাকার ভিতরে (Inside Dhaka)',
      'Ordered Items': '1. Sample Product (Size: M) — 1 PCS x ৳500 = ৳500',
      Total: '৳580',
      'Time (BD)': formatOrderTimeBD(new Date().toISOString()),
    };
    const res = await fetch(buildFormSubmitAjaxUrl(target), {
      method: 'POST',
      headers: {
        Accept: 'application/json',
      },
      body: toFormData(payload),
    });

    const data = (await res.json().catch(() => ({}))) as {
      success?: string | boolean;
      message?: string;
    };
    const msg = String(data?.message || '');
    const lowerMsg = msg.toLowerCase();

    if (lowerMsg.includes('activation') || lowerMsg.includes('activate')) {
      return {
        ok: true,
        needsActivation: true,
        message: `${target}-এ একটি Activation ইমেইল পাঠানো হয়েছে! Gmail Inbox (বা Spam) খুলে "Activate Form" বাটনে ১ বার ক্লিক করলেই সব নতুন অর্ডার সাথে সাথে যেতে থাকবে।`,
      };
    }

    if (res.ok && (data.success === true || data.success === 'true' || !msg)) {
      return {
        ok: true,
        message: `টেস্ট অর্ডার ইমেইল ${target}-এ পাঠানো হয়েছে! Gmail ইনবক্স (বা Spam) চেক করুন।`,
      };
    }

    return {
      ok: false,
      message: msg || 'টেস্ট ইমেইল পাঠানো যায়নি। দয়া করে আবার চেষ্টা করুন।',
    };
  } catch {
    return {
      ok: false,
      message: 'নেটওয়ার্ক বা অ্যাড-ব্লকারের কারণে ইমেইল পাঠানো যায়নি। অ্যাড-ব্লকার বন্ধ করে (বা অন্য ব্রাউজারে) আবার চেষ্টা করুন।',
    };
  }
}
