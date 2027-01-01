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

export function isGoogleAppsScriptUrl(raw?: string | null): boolean {
  const target = cleanOrderEmailTarget(raw);
  return /^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec$/i.test(target);
}

/**
 * Validates a Google Apps Script Web App URL (recommended — never blocked),
 * a standard email address, or a FormSubmit activated hash token.
 */
export function isValidOrderEmailTarget(raw?: string | null): boolean {
  const target = cleanOrderEmailTarget(raw);
  if (!target) return false;
  if (isGoogleAppsScriptUrl(target)) return true;
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
  const formSubmitHashRegex = /^[a-f0-9]{16,64}$/i;
  return emailRegex.test(target) || formSubmitHashRegex.test(target);
}

export function buildGoogleAppsScriptCode(recipientEmail = 'info.sssmartdelivery@gmail.com'): string {
  const safeRecipient = String(recipientEmail || 'info.sssmartdelivery@gmail.com')
    .trim()
    .replace(/['"\\\r\n]/g, '');
  return `function doPost(e) {
  try {
    var data = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    var to = '${safeRecipient}';
    var subject = data._subject || 'নতুন অর্ডার — SS SMART DELIVERY';
    var esc = function(s) {
      return String(s == null ? '' : s)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/\\n/g, '<br>');
    };
    var textLines = [];
    var rows = '';
    for (var key in data) {
      if (key.indexOf('_') === 0 || key === 'to') continue;
      var val = String(data[key] == null ? '' : data[key]);
      textLines.push(key + ': ' + val);
      rows += '<tr><td style="padding:8px 12px;border:1px solid #e2e8f0;font-weight:bold;background:#f8fafc;width:180px;">' +
        esc(key) + '</td><td style="padding:8px 12px;border:1px solid #e2e8f0;">' + esc(val) + '</td></tr>';
    }
    var htmlBody = '<div style="font-family:Arial,sans-serif;max-width:640px;">' +
      '<h2 style="color:#007562;margin:0 0 12px;">' + esc(subject) + '</h2>' +
      '<table style="border-collapse:collapse;width:100%;font-size:14px;">' + rows + '</table></div>';
    MailApp.sendEmail({
      to: to,
      subject: subject,
      body: textLines.join('\\n\\n'),
      htmlBody: htmlBody
    });
    return ContentService.createTextOutput(JSON.stringify({ ok: true }))
      .setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return ContentService.createTextOutput(JSON.stringify({ ok: false, error: String(err) }))
      .setMimeType(ContentService.MimeType.JSON);
  }
}`;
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

async function postToGoogleAppsScript(
  scriptUrl: string,
  payload: Record<string, string>
): Promise<{ ok: boolean; opaque?: boolean; error?: string }> {
  const body = JSON.stringify(payload);
  try {
    const res = await fetch(scriptUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'text/plain;charset=utf-8',
      },
      body,
      redirect: 'follow',
      keepalive: body.length < 60_000,
    });
    if (!res.ok) {
      return { ok: false, error: `HTTP ${res.status}` };
    }
    const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
    if (data && data.ok === false) {
      return { ok: false, error: data.error || 'Apps Script error' };
    }
    return { ok: true };
  } catch {
    try {
      await fetch(scriptUrl, {
        method: 'POST',
        mode: 'no-cors',
        headers: {
          'Content-Type': 'text/plain;charset=utf-8',
        },
        body,
        keepalive: body.length < 60_000,
      });
      return { ok: true, opaque: true };
    } catch {
      return { ok: false, error: 'network' };
    }
  }
}

/**
 * Automatically sends an order alert email via Google Apps Script Web App URL
 * (recommended — direct Gmail, never blocked) or FormSubmit.co fallback.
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
    if (isGoogleAppsScriptUrl(target)) {
      const result = await postToGoogleAppsScript(target, payload);
      if (!result.ok) {
        sentSet.delete(order.id);
        return false;
      }
      return true;
    }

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
 * Sends a test order email via Google Apps Script Web App URL (instant Gmail)
 * or FormSubmit.co fallback.
 */
export async function sendTestOrderEmail(
  rawTarget: string,
  storeName?: string
): Promise<TestOrderEmailResult> {
  const target = cleanOrderEmailTarget(rawTarget);
  if (!isValidOrderEmailTarget(target)) {
    return {
      ok: false,
      message: 'সঠিক Google Apps Script Web App URL (https://script.google.com/macros/s/.../exec) অথবা Gmail দিন।',
    };
  }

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

  if (isGoogleAppsScriptUrl(target)) {
    const result = await postToGoogleAppsScript(target, payload);
    if (result.ok) {
      return {
        ok: true,
        message: result.opaque
          ? 'Google Script-এ টেস্ট অর্ডার পাঠানো হয়েছে! কয়েক সেকেন্ডের মধ্যে আপনার Gmail ইনবক্স (বা Spam) চেক করুন।'
          : 'টেস্ট অর্ডার ইমেইল সফলভাবে পাঠানো হয়েছে! আপনার Gmail ইনবক্স চেক করুন।',
      };
    }
    return {
      ok: false,
      message: result.error && result.error !== 'network'
        ? `Google Script এরর: ${result.error}`
        : 'Google Script URL-এ পাঠানো যায়নি। Deploy করার সময় "Who has access: Anyone" সিলেক্ট করা আছে কি না চেক করুন।',
    };
  }

  try {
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
      message: 'formsubmit.co আপনার নেটওয়ার্কে খোলে না। নিচের "COPY SCRIPT" বাটন দিয়ে Google Apps Script Web App URL বসিয়ে দিন — সাথে সাথেই Gmail-এ যাবে।',
    };
  }
}
