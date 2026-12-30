export function toBnNum(value: number | string): string {
  return String(value);
}

export function formatBDT(amount: number): string {
  const safe = Number.isFinite(amount) ? Math.round(amount) : 0;
  return `৳${safe.toLocaleString('en-US')}`;
}

export function getDiscountedPrice(
  price: number,
  discountPercent?: number,
  salePrice?: number
): number {
  if (
    typeof salePrice === 'number' &&
    Number.isFinite(salePrice) &&
    salePrice > 0 &&
    salePrice < price
  ) {
    return Math.round(salePrice);
  }
  if (!discountPercent || discountPercent <= 0) return Math.round(price);
  return Math.round(price * (1 - Math.min(discountPercent, 90) / 100));
}

export function formatDateBn(isoString: string): string {
  try {
    const d = new Date(isoString);
    if (Number.isNaN(d.getTime())) return isoString;
    const months = [
      'JAN',
      'FEB',
      'MAR',
      'APR',
      'MAY',
      'JUN',
      'JUL',
      'AUG',
      'SEP',
      'OCT',
      'NOV',
      'DEC',
    ];
    const day = String(d.getDate()).padStart(2, '0');
    return `${day} ${months[d.getMonth()]} ${d.getFullYear()}`;
  } catch {
    return isoString;
  }
}

export function isSafeUrl(url: string | undefined): boolean {
  if (!url) return false;
  const trimmed = url.trim();
  if (trimmed.startsWith('/')) return true;
  if (trimmed.startsWith('data:image/')) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function normalizeExternalUrl(url: string | undefined): string {
  if (!url) return '';
  const trimmed = url.trim();
  if (!trimmed) return '';
  if (/^(javascript|data|vbscript|file):/i.test(trimmed)) return '';
  if (trimmed.startsWith('/')) return trimmed;
  const withScheme = /^https?:\/\//i.test(trimmed)
    ? trimmed
    : /^[a-z0-9-]+(\.[a-z0-9-]+)+([/?#].*)?$/i.test(trimmed)
      ? `https://${trimmed}`
      : '';
  if (!withScheme) return '';
  try {
    const parsed = new URL(withScheme);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.toString() : '';
  } catch {
    return '';
  }
}

function normalizeBanglaDigits(value: string): string {
  const map: Record<string, string> = {
    '০': '0',
    '১': '1',
    '২': '2',
    '৩': '3',
    '৪': '4',
    '৫': '5',
    '৬': '6',
    '৭': '7',
    '৮': '8',
    '৯': '9',
  };
  return value.replace(/[০-৯]/g, (ch) => map[ch] || ch);
}

export function sanitizePhoneForLink(phone: string): string {
  return normalizeBanglaDigits(phone || '').replace(/[^\d+]/g, '');
}

export function sanitizePhoneForWhatsApp(phone: string): string {
  const digits = normalizeBanglaDigits(phone || '').replace(/\D/g, '');
  if (digits.startsWith('880')) return digits;
  if (digits.startsWith('01')) return `88${digits}`;
  return digits;
}

export function normalizeBangladeshPhone(phone: string): string {
  const digits = normalizeBanglaDigits(phone || '').replace(/\D/g, '');
  if (digits.startsWith('8801') && digits.length === 13) {
    return digits.slice(2);
  }
  if (digits.startsWith('008801') && digits.length === 15) {
    return digits.slice(4);
  }
  return digits;
}

export function isValidBangladeshPhone(phone: string): boolean {
  const normalized = normalizeBangladeshPhone(phone);
  if (!/^01[3-9]\d{8}$/.test(normalized)) return false;
  // Reject obvious fake repeated numbers like 01700000000 or 01711111111
  if (/^(\d)\1{7}$/.test(normalized.slice(3))) return false;
  return true;
}

export function getBangladeshPhoneValidationError(phone: string, label = 'মোবাইল নম্বর'): string | null {
  const trimmed = (phone || '').trim();
  if (!trimmed) {
    return `অনুগ্রহ করে আপনার ${label} লিখুন।`;
  }
  const normalized = normalizeBangladeshPhone(trimmed);
  if (!normalized || /\D/.test(trimmed.replace(/[\s\-+()০-৯]/g, ''))) {
    if (normalized.length === 0) {
      return `সঠিক সংখ্যায় ১১ ডিজিটের ${label} লিখুন (যেমন: 017XXXXXXXX)।`;
    }
  }
  if (normalized.length < 11) {
    return `${label}টি ১১ ডিজিটের কম হয়েছে (এখন ${normalized.length} ডিজিট দিয়েছেন)। সঠিক ১১ ডিজিট লিখুন।`;
  }
  if (normalized.length > 11) {
    return `${label}টি ১১ ডিজিটের বেশি হয়েছে (এখন ${normalized.length} ডিজিট দিয়েছেন)। সঠিক ১১ ডিজিট লিখুন।`;
  }
  if (!/^01[3-9]\d{8}$/.test(normalized)) {
    return `সঠিক বাংলাদেশি ${label} লিখুন — নম্বরটি 013 থেকে 019 দিয়ে শুরু হতে হবে (যেমন: 017XXXXXXXX)।`;
  }
  if (/^(\d)\1{7}$/.test(normalized.slice(3))) {
    return `সঠিক ও চালু ${label} লিখুন (ভুল বা একই সংখ্যার নম্বর গ্রহণযোগ্য নয়)।`;
  }
  return null;
}

const SIZE_SINGLE_TOKEN_RE =
  /^(?:XXS|XS|S|M|L|XL|XXL|XXXL|XXXXL|[2-6]XL|FREE|ONE|[\d\u09E6-\u09EF]+(?:\.\d+)?(?:[-–—][\d\u09E6-\u09EF]+(?:\.\d+)?)?(?:Y|YR|YRS|M|MO|MOS|CM|IN|INCH|KG|GM|G|ML|L|PCS|["”′'])?)$/i;

const SIZE_WORD_UNIT_RE =
  /^(?:YEARS?|MONTHS?|YRS?|MOS?|INCH(?:ES)?|SIZE|CM|KG|GM|ML|PCS|বছর|মাস|ইঞ্চি|সাইজ)$/i;

function splitSizeChunk(rawChunk: string): string[] {
  const chunk = rawChunk.trim();
  if (!chunk) return [];
  const words = chunk.split(/\s+/).filter(Boolean);
  if (words.length <= 1) return [chunk];

  // Keep pairs like "Free Size", "One Size", "2-3 Years", "6-12 Months", "42 Inch" together.
  const grouped: string[] = [];
  for (let i = 0; i < words.length; i += 1) {
    const w = words[i];
    const next = words[i + 1];
    if (
      next &&
      SIZE_WORD_UNIT_RE.test(next) &&
      (SIZE_SINGLE_TOKEN_RE.test(w) || /^(?:free|one)$/i.test(w))
    ) {
      grouped.push(`${w} ${next}`);
      i += 1;
      continue;
    }
    grouped.push(w);
  }

  if (grouped.length <= 1) return [chunk];

  const allSizeLike = grouped.every((token) =>
    SIZE_SINGLE_TOKEN_RE.test(token.split(/\s+/)[0])
  );
  return allSizeLike ? grouped : [chunk];
}

export function parseProductVariants(
  variants?: readonly string[] | string,
  fallbackVariant?: string
): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  const pushClean = (raw: string | undefined | null) => {
    const clean = (raw || '').trim();
    if (!clean) return;
    const key = clean.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    result.push(clean);
  };
  const pushValue = (raw: string | undefined | null) => {
    if (!raw) return;
    const majorParts = String(raw).split(/[,،;|\n\r\t]+/);
    for (const part of majorParts) {
      const trimmed = part.trim();
      if (!trimmed) continue;
      if (trimmed.includes('/')) {
        const slashParts = trimmed
          .split(/\s*\/\s*/)
          .map((s) => s.trim())
          .filter(Boolean);
        const expandedSlash = slashParts.flatMap(splitSizeChunk);
        const slashAllSizes =
          expandedSlash.length > 1 &&
          expandedSlash.every((tok) => SIZE_SINGLE_TOKEN_RE.test(tok.split(/\s+/)[0]));
        if (slashAllSizes) {
          for (const tok of expandedSlash) pushClean(tok);
          continue;
        }
      }
      for (const tok of splitSizeChunk(trimmed)) {
        pushClean(tok);
      }
    }
  };
  if (Array.isArray(variants)) {
    for (const v of variants) pushValue(v);
  } else if (typeof variants === 'string') {
    pushValue(variants);
  }
  if (fallbackVariant && fallbackVariant.trim()) {
    const expandedFallback = parseProductVariants(fallbackVariant);
    if (expandedFallback.length === 1) {
      const clean = expandedFallback[0];
      const key = clean.toLowerCase();
      if (!seen.has(key)) {
        result.unshift(clean);
      }
    } else {
      for (const tok of expandedFallback) pushClean(tok);
    }
  }
  return result;
}

export function isSetProductItem(
  item?: { name?: string; nameEn?: string; unit?: string } | null
): boolean {
  if (!item) return false;
  const unit = (item.unit || '').trim().toLowerCase();
  if (unit && (/\bset\b/.test(unit) || /সেট/.test(unit))) return true;
  const title = `${item.name || ''} ${item.nameEn || ''}`.toLowerCase();
  return /\bset\b/.test(title) || /সেট/.test(title);
}

export function formatOrderQtyUnit(
  items: ReadonlyArray<{ quantity: number; name?: string; nameEn?: string; unit?: string }>,
  lang: 'en' | 'bn' = 'en'
): string {
  const totalQty = items.reduce((s, i) => s + i.quantity, 0);
  const allSets = items.length > 0 && items.every((i) => isSetProductItem(i));
  const label = allSets ? (lang === 'bn' ? 'সেট' : 'SET') : lang === 'bn' ? 'পিস' : 'PCS';
  return `${totalQty} ${label}`;
}

export function generateOrderId(): string {
  const year = new Date().getFullYear();
  const timePart = String(Date.now()).slice(-4);
  const randPart = String(Math.floor(100 + Math.random() * 900));
  return `BT-${year}-${timePart}${randPart}`;
}

