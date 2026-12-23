import type { CustomerUser } from '../types';
import { idbGet, idbSet } from './scaledStore';

const LOCAL_ADMIN_AUTH_KEY = 'ss-local-admin-auth-v1';
const LOCAL_CUSTOMERS_KEY = 'ss-local-customer-users-v1';
const PBKDF2_ITERATIONS = 100_000;

export const LOCAL_ADMIN_TOKEN = '__local_admin__';
export const LOCAL_CUSTOMER_TOKEN_PREFIX = '__local_customer__:';

interface StoredLocalAdmin {
  username: string;
  passwordHash: string;
  updatedAt: string;
}

interface StoredLocalCustomer {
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

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function hexToBytes(hex: string): Uint8Array {
  const len = Math.floor(hex.length / 2);
  const out = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function constantTimeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length || a.length === 0) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

async function hashPassword(password: string, existingSaltHex?: string): Promise<string> {
  const saltBytes = existingSaltHex
    ? hexToBytes(existingSaltHex)
    : crypto.getRandomValues(new Uint8Array(16));
  const saltHex = bytesToHex(saltBytes);
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(password),
    { name: 'PBKDF2' },
    false,
    ['deriveBits']
  );
  const bits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: saltBytes as BufferSource,
      iterations: PBKDF2_ITERATIONS,
      hash: 'SHA-256',
    },
    keyMaterial,
    256
  );
  return `${saltHex}:${bytesToHex(new Uint8Array(bits))}`;
}

async function verifyPassword(password: string, storedHash: string): Promise<boolean> {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [saltHex] = parts;
  if (!saltHex) return false;
  const computed = await hashPassword(password, saltHex);
  return constantTimeEqualHex(computed, storedHash);
}

function normalizePhoneKey(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  return digits.length >= 10 ? digits.slice(-10) : digits;
}

function normalizeEmailKey(email: string): string {
  return email.trim().toLowerCase();
}

function toPublicCustomer(u: StoredLocalCustomer): CustomerUser {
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

export function isLocalCustomerToken(token: string | null | undefined): boolean {
  return Boolean(token && token.startsWith(LOCAL_CUSTOMER_TOKEN_PREFIX));
}

export function extractLocalCustomerUserId(token: string | null | undefined): string | null {
  if (!token || !token.startsWith(LOCAL_CUSTOMER_TOKEN_PREFIX)) return null;
  const id = token.slice(LOCAL_CUSTOMER_TOKEN_PREFIX.length).trim();
  return id || null;
}

// --- Local Admin Auth (Salted PBKDF2 in IndexedDB, used when /api is unreachable) ---
export async function hasLocalAdminAccount(): Promise<boolean> {
  const rec = await idbGet<StoredLocalAdmin>(LOCAL_ADMIN_AUTH_KEY);
  return Boolean(rec && rec.username && rec.passwordHash);
}

export async function setupLocalAdminAccount(
  username: string,
  password: string
): Promise<{ ok: boolean; username?: string; error?: string }> {
  const existing = await idbGet<StoredLocalAdmin>(LOCAL_ADMIN_AUTH_KEY);
  if (existing && existing.username && existing.passwordHash) {
    return { ok: false, error: 'অ্যাডমিন অ্যাকাউন্ট আগেই সেট করা আছে। আপনার ইউজারনেম ও পাসওয়ার্ড দিয়ে লগইন করুন।' };
  }
  const cleanUser = username.trim();
  const cleanPass = password.trim();
  if (cleanUser.length < 3) {
    return { ok: false, error: 'ইউজারনেম কমপক্ষে ৩ অক্ষরের হতে হবে।' };
  }
  if (cleanPass.length < 3) {
    return { ok: false, error: 'পাসওয়ার্ড কমপক্ষে ৩ অক্ষরের হতে হবে।' };
  }
  const passwordHash = await hashPassword(cleanPass);
  const record: StoredLocalAdmin = {
    username: cleanUser,
    passwordHash,
    updatedAt: new Date().toISOString(),
  };
  await idbSet(LOCAL_ADMIN_AUTH_KEY, record);
  return { ok: true, username: cleanUser };
}

export async function verifyLocalAdminAccount(
  username: string,
  password: string
): Promise<{ ok: boolean; username?: string; error?: string }> {
  const rec = await idbGet<StoredLocalAdmin>(LOCAL_ADMIN_AUTH_KEY);
  if (!rec || !rec.username || !rec.passwordHash) {
    return { ok: false, error: 'NO_LOCAL_ADMIN' };
  }
  const userMatches = rec.username.trim().toLowerCase() === username.trim().toLowerCase();
  const passMatches = await verifyPassword(password.trim(), rec.passwordHash);
  if (!userMatches || !passMatches) {
    return { ok: false, error: 'ইউজারনেম অথবা পাসওয়ার্ড সঠিক নয়।' };
  }
  return { ok: true, username: rec.username };
}

export async function updateLocalAdminAccount(
  currentPassword: string,
  newUsername: string,
  newPassword: string
): Promise<{ ok: boolean; username?: string; error?: string }> {
  const rec = await idbGet<StoredLocalAdmin>(LOCAL_ADMIN_AUTH_KEY);
  if (rec && rec.username && rec.passwordHash) {
    const valid = await verifyPassword(currentPassword.trim(), rec.passwordHash);
    if (!valid) {
      return { ok: false, error: 'বর্তমান পাসওয়ার্ড সঠিক নয়।' };
    }
  }
  const targetUser = newUsername.trim() || rec?.username || 'ADMIN';
  const targetPass = newPassword.trim() || currentPassword.trim();
  if (targetUser.length < 3) {
    return { ok: false, error: 'ইউজারনেম কমপক্ষে ৩ অক্ষরের হতে হবে।' };
  }
  if (targetPass.length < 3) {
    return { ok: false, error: 'নতুন পাসওয়ার্ড কমপক্ষে ৩ অক্ষরের হতে হবে।' };
  }
  const passwordHash = await hashPassword(targetPass);
  await idbSet<StoredLocalAdmin>(LOCAL_ADMIN_AUTH_KEY, {
    username: targetUser,
    passwordHash,
    updatedAt: new Date().toISOString(),
  });
  return { ok: true, username: targetUser };
}

export async function syncLocalAdminFromServerLogin(
  username: string,
  password: string
): Promise<void> {
  try {
    const passwordHash = await hashPassword(password.trim());
    await idbSet<StoredLocalAdmin>(LOCAL_ADMIN_AUTH_KEY, {
      username: username.trim(),
      passwordHash,
      updatedAt: new Date().toISOString(),
    });
  } catch {
    // Non-blocking
  }
}

// --- Local Customer Auth (Mobile + Password, Strictly Isolated Per User) ---
async function readLocalCustomers(): Promise<StoredLocalCustomer[]> {
  const list = await idbGet<StoredLocalCustomer[]>(LOCAL_CUSTOMERS_KEY);
  return Array.isArray(list) ? list : [];
}

export async function localCustomerSignup(input: {
  name: string;
  phone: string;
  email: string;
  city: string;
  address: string;
  password: string;
}): Promise<{ ok: boolean; token?: string; user?: CustomerUser; error?: string }> {
  const name = input.name.trim().slice(0, 120);
  const phone = input.phone.trim().slice(0, 40);
  const email = input.email.trim().slice(0, 160);
  const city = input.city.trim().slice(0, 80);
  const address = input.address.trim().slice(0, 300);
  const password = input.password;

  if (!name) return { ok: false, error: 'আপনার পূর্ণ নাম লিখুন।' };
  const phoneKey = normalizePhoneKey(phone);
  const emailKey = normalizeEmailKey(email);
  if (phoneKey.length < 10 && !emailKey) {
    return { ok: false, error: 'সঠিক মোবাইল নম্বর বা ইমেইল দিন।' };
  }
  if (password.length < 6) {
    return { ok: false, error: 'পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে।' };
  }

  const users = await readLocalCustomers();
  if (phoneKey.length >= 10 && users.some((u) => u.phoneKey === phoneKey)) {
    return { ok: false, error: 'এই মোবাইল নম্বর দিয়ে আগেই অ্যাকাউন্ট খোলা আছে। অনুগ্রহ করে লগইন করুন।' };
  }
  if (emailKey && users.some((u) => u.emailKey && u.emailKey === emailKey)) {
    return { ok: false, error: 'এই ইমেইল দিয়ে আগেই অ্যাকাউন্ট খোলা আছে। অনুগ্রহ করে লগইন করুন।' };
  }

  const now = new Date().toISOString();
  const id = `usr-${Date.now()}-${bytesToHex(crypto.getRandomValues(new Uint8Array(4)))}`;
  const passwordHash = await hashPassword(password);
  const newUser: StoredLocalCustomer = {
    id,
    name,
    phone,
    phoneKey,
    email,
    emailKey,
    city,
    address,
    passwordHash,
    createdAt: now,
    updatedAt: now,
  };
  await idbSet(LOCAL_CUSTOMERS_KEY, [...users, newUser]);
  return {
    ok: true,
    token: `${LOCAL_CUSTOMER_TOKEN_PREFIX}${id}`,
    user: toPublicCustomer(newUser),
  };
}

export async function localCustomerLogin(
  identifier: string,
  password: string
): Promise<{ ok: boolean; token?: string; user?: CustomerUser; error?: string }> {
  const cleanId = identifier.trim();
  if (!cleanId || !password) {
    return { ok: false, error: 'মোবাইল নম্বর/ইমেইল ও পাসওয়ার্ড লিখুন।' };
  }
  const phoneKey = normalizePhoneKey(cleanId);
  const emailKey = normalizeEmailKey(cleanId);
  const users = await readLocalCustomers();
  const found = users.find(
    (u) =>
      (emailKey && u.emailKey && u.emailKey === emailKey) ||
      (phoneKey.length >= 10 && u.phoneKey && u.phoneKey === phoneKey)
  );
  if (!found) {
    return { ok: false, error: 'মোবাইল/ইমেইল অথবা পাসওয়ার্ড সঠিক নয়।' };
  }
  const valid = await verifyPassword(password, found.passwordHash);
  if (!valid) {
    return { ok: false, error: 'মোবাইল/ইমেইল অথবা পাসওয়ার্ড সঠিক নয়।' };
  }
  return {
    ok: true,
    token: `${LOCAL_CUSTOMER_TOKEN_PREFIX}${found.id}`,
    user: toPublicCustomer(found),
  };
}

export async function localCustomerUpdateProfile(
  userId: string,
  patch: { name: string; phone: string; email: string; city: string; address: string }
): Promise<{ ok: boolean; user?: CustomerUser; error?: string }> {
  const users = await readLocalCustomers();
  const idx = users.findIndex((u) => u.id === userId);
  if (idx < 0) return { ok: false, error: 'অ্যাকাউন্ট পাওয়া যায়নি। আবার লগইন করুন।' };

  const phoneKey = normalizePhoneKey(patch.phone);
  const emailKey = normalizeEmailKey(patch.email);
  if (phoneKey.length >= 10 && users.some((u) => u.id !== userId && u.phoneKey === phoneKey)) {
    return { ok: false, error: 'এই মোবাইল নম্বরটি অন্য অ্যাকাউন্টে ব্যবহৃত হচ্ছে।' };
  }
  if (emailKey && users.some((u) => u.id !== userId && u.emailKey && u.emailKey === emailKey)) {
    return { ok: false, error: 'এই ইমেইলটি অন্য অ্যাকাউন্টে ব্যবহৃত হচ্ছে।' };
  }

  const updated: StoredLocalCustomer = {
    ...users[idx],
    name: patch.name.trim().slice(0, 120) || users[idx].name,
    phone: patch.phone.trim().slice(0, 40),
    phoneKey,
    email: patch.email.trim().slice(0, 160),
    emailKey,
    city: patch.city.trim().slice(0, 80),
    address: patch.address.trim().slice(0, 300),
    updatedAt: new Date().toISOString(),
  };
  const next = [...users];
  next[idx] = updated;
  await idbSet(LOCAL_CUSTOMERS_KEY, next);
  return { ok: true, user: toPublicCustomer(updated) };
}
