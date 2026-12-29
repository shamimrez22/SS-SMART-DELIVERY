import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const SNAPSHOT_PATH = path.join(ROOT, 'src', 'defaults', 'liveSnapshot.json');
const STORE_ASSETS_DIR = path.join(ROOT, 'public', 'store-assets');
const FIREBASE_CONFIG_PATH = path.join(ROOT, 'firebase-applet-config.json');

const DRY_RUN = process.argv.includes('--dry-run');
const FORCE = process.argv.includes('--force');

const firebaseConfig = JSON.parse(fs.readFileSync(FIREBASE_CONFIG_PATH, 'utf8'));
const PROJECT_ID = String(firebaseConfig.projectId || '').trim();
const DATABASE_ID = String(firebaseConfig.firestoreDatabaseId || '').trim();

if (!PROJECT_ID || !DATABASE_ID) {
  throw new Error('Missing projectId or firestoreDatabaseId in firebase-applet-config.json');
}

const FIRESTORE_REST_BASE = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
  PROJECT_ID
)}/databases/${encodeURIComponent(DATABASE_ID)}/documents`;

const MIME_TO_EXT = {
  'image/webp': 'webp',
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/png': 'png',
  'image/gif': 'gif',
};

const MAX_IMAGE_BYTES = 2 * 1024 * 1024; // 2 MB safety cap per image
const SAFE_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;

function sanitizeFileToken(raw, fallback) {
  const cleaned = String(raw || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
  return cleaned && SAFE_ID_RE.test(cleaned) ? cleaned : fallback;
}

function decodeRestValue(val) {
  if (!val || typeof val !== 'object') return undefined;
  if ('stringValue' in val) return val.stringValue ?? '';
  if ('booleanValue' in val) return Boolean(val.booleanValue);
  if ('integerValue' in val) return Number(val.integerValue ?? 0);
  if ('doubleValue' in val) return Number(val.doubleValue ?? 0);
  if ('timestampValue' in val) return val.timestampValue ?? '';
  if ('nullValue' in val) return null;
  if ('arrayValue' in val) {
    return Array.isArray(val.arrayValue?.values)
      ? val.arrayValue.values.map(decodeRestValue)
      : [];
  }
  if ('mapValue' in val) {
    return decodeRestFields(val.mapValue?.fields);
  }
  return undefined;
}

function decodeRestFields(fields) {
  const out = {};
  if (!fields || typeof fields !== 'object') return out;
  for (const [k, v] of Object.entries(fields)) {
    out[k] = decodeRestValue(v);
  }
  return out;
}

function docIdFromRestName(name) {
  if (!name || typeof name !== 'string') return '';
  const idx = name.lastIndexOf('/');
  return idx >= 0 ? name.slice(idx + 1) : name;
}

async function fetchRestDoc(docPath) {
  const res = await fetch(`${FIRESTORE_REST_BASE}/${docPath}`, {
    headers: { Accept: 'application/json' },
  });
  if (res.status === 404) return null;
  if (!res.ok) {
    throw new Error(`Firestore GET ${docPath} failed: HTTP ${res.status}`);
  }
  return res.json();
}

async function fetchRestCollection(collectionId, limitCount = 500) {
  const res = await fetch(`${FIRESTORE_REST_BASE}:runQuery`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({
      structuredQuery: {
        from: [{ collectionId }],
        where: {
          fieldFilter: {
            field: { fieldPath: 'id' },
            op: 'NOT_EQUAL',
            value: { stringValue: '' },
          },
        },
        limit: limitCount,
      },
    }),
  });
  if (!res.ok) {
    throw new Error(`Firestore runQuery ${collectionId} failed: HTTP ${res.status}`);
  }
  const rows = await res.json();
  if (!Array.isArray(rows)) return [];
  return rows.filter((r) => r && r.document && r.document.fields);
}

function saveDataUrlAsset(rawImage, filenameBase, referencedAssets) {
  const value = String(rawImage || '').trim();
  if (!value) return '';

  // Already a relative /store-assets/* path or external https/http URL
  if (value.startsWith('/store-assets/')) {
    const basename = path.basename(value);
    if (basename) referencedAssets.add(basename);
    return value;
  }
  if (/^https?:\/\//i.test(value)) {
    return value;
  }

  const match = value.match(/^data:(image\/(?:webp|jpeg|jpg|png|gif));base64,([A-Za-z0-9+/=\s]+)$/i);
  if (!match) {
    return value.startsWith('/') ? value : '';
  }

  const mime = match[1].toLowerCase();
  const ext = MIME_TO_EXT[mime];
  if (!ext) return '';

  const base64Body = match[2].replace(/\s+/g, '');
  const buffer = Buffer.from(base64Body, 'base64');
  if (buffer.length === 0 || buffer.length > MAX_IMAGE_BYTES) {
    return '';
  }

  const fileName = `${filenameBase}.${ext}`;
  const targetPath = path.resolve(STORE_ASSETS_DIR, fileName);
  const allowedPrefix = path.resolve(STORE_ASSETS_DIR) + path.sep;
  if (!targetPath.startsWith(allowedPrefix)) {
    throw new Error(`Refusing unsafe asset path: ${fileName}`);
  }

  referencedAssets.add(fileName);

  if (!DRY_RUN) {
    fs.mkdirSync(STORE_ASSETS_DIR, { recursive: true });
    let shouldWrite = true;
    if (fs.existsSync(targetPath)) {
      const existing = fs.readFileSync(targetPath);
      if (existing.equals(buffer)) shouldWrite = false;
    }
    if (shouldWrite) {
      fs.writeFileSync(targetPath, buffer);
    }
  }

  return `/store-assets/${fileName}`;
}

function readExistingSnapshot() {
  try {
    return JSON.parse(fs.readFileSync(SNAPSHOT_PATH, 'utf8'));
  } catch {
    return {
      metaUpdateTime: '',
      settingsUpdateTime: '',
      settings: {},
      offers: {
        popupEnabled: false,
        popupTitle: '',
        popupSubtitle: '',
        popupCouponCode: '',
        popupDiscountText: '',
        promoBannerTitle: '',
        promoBannerText: '',
        heroSlides: [],
      },
      categories: [],
      products: [],
      coupons: [],
      landingPages: [],
    };
  }
}

async function main() {
  const existing = readExistingSnapshot();

  // Lightweight 2-read check first: skip all collection queries if nothing changed
  const [metaDoc, settingsDoc] = await Promise.all([
    fetchRestDoc('storeMeta/global'),
    fetchRestDoc('siteSettings/global'),
  ]);

  const nextMetaTime = metaDoc?.updateTime || existing.metaUpdateTime || '';
  const nextSettingsTime = settingsDoc?.updateTime || existing.settingsUpdateTime || '';

  const metaChanged = Boolean(nextMetaTime && nextMetaTime !== existing.metaUpdateTime);
  const settingsChanged = Boolean(
    nextSettingsTime && nextSettingsTime !== existing.settingsUpdateTime
  );

  if (!FORCE && !metaChanged && !settingsChanged) {
    console.log(
      `No changes detected in Firestore (meta=${nextMetaTime}, settings=${nextSettingsTime}). Skipping sync.`
    );
    return;
  }

  console.log(
    `Changes detected (metaChanged=${metaChanged}, settingsChanged=${settingsChanged}, force=${FORCE}). Syncing live store to GitHub...`
  );

  const metaFields = decodeRestFields(metaDoc?.fields);
  const settingsFields = decodeRestFields(settingsDoc?.fields);
  delete settingsFields.updatedAt;

  const referencedAssets = new Set();

  // Preserve brand logo & favicon as static assets when embedded as data URLs
  if (typeof settingsFields.logoUrl === 'string' && settingsFields.logoUrl.startsWith('data:image/')) {
    settingsFields.logoUrl = saveDataUrlAsset(settingsFields.logoUrl, 'brand-logo', referencedAssets);
  }
  if (
    typeof settingsFields.faviconUrl === 'string' &&
    settingsFields.faviconUrl.startsWith('data:image/')
  ) {
    settingsFields.faviconUrl = saveDataUrlAsset(
      settingsFields.faviconUrl,
      'brand-favicon',
      referencedAssets
    );
  }

  const [slideRows, catRows, productRows, couponRows, lpRows] = await Promise.all([
    fetchRestCollection('heroSlides', 40),
    fetchRestCollection('categories', 80),
    fetchRestCollection('products', 500),
    fetchRestCollection('coupons', 80),
    fetchRestCollection('landingPages', 120),
  ]);

  const heroSlides = slideRows
    .map((r) => {
      const data = decodeRestFields(r.document.fields);
      const id = sanitizeFileToken(data.id || docIdFromRestName(r.document.name), 'slide');
      const slide = {
        id: String(data.id || docIdFromRestName(r.document.name)),
        kicker: String(data.kicker || ''),
        title: String(data.title || ''),
        subtitle: String(data.subtitle || ''),
        ctaLabel: String(data.ctaLabel || 'ORDER NOW'),
        ...(typeof data.ctaCategory === 'string' && data.ctaCategory
          ? { ctaCategory: data.ctaCategory }
          : {}),
        image: saveDataUrlAsset(data.image, `slide-${id}`, referencedAssets),
        fullBanner: Boolean(data.fullBanner),
        ...(typeof data.gradient === 'string' && data.gradient ? { gradient: data.gradient } : {}),
      };
      return {
        sortOrder: typeof data.sortOrder === 'number' ? data.sortOrder : 999,
        slide,
      };
    })
    .filter((x) => Boolean(x.slide.id))
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map((x) => x.slide);

  const categories = catRows
    .map((r) => {
      const data = decodeRestFields(r.document.fields);
      const id = sanitizeFileToken(data.id || docIdFromRestName(r.document.name), 'cat');
      const cat = {
        id: String(data.id || docIdFromRestName(r.document.name)),
        slug: String(data.slug || data.id || docIdFromRestName(r.document.name)),
        name: String(data.name || ''),
        nameEn: String(data.nameEn || data.name || ''),
        subtitle: String(data.subtitle || ''),
        image: saveDataUrlAsset(data.image, `cat-${id}`, referencedAssets),
        ...(typeof data.promoBanner === 'string' && data.promoBanner
          ? { promoBanner: saveDataUrlAsset(data.promoBanner, `cat-promo-${id}`, referencedAssets) }
          : {}),
        subcategories: Array.isArray(data.subcategories) ? data.subcategories.map(String) : [],
      };
      return {
        sortOrder: typeof data.sortOrder === 'number' ? data.sortOrder : 999,
        cat,
      };
    })
    .filter((x) => Boolean(x.cat.id))
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map((x) => x.cat);

  const products = productRows
    .map((r) => {
      const data = decodeRestFields(r.document.fields);
      const rawId = String(data.id || docIdFromRestName(r.document.name));
      const token = sanitizeFileToken(rawId, 'prod');
      const rawMainImage = String(data.image || '').trim();
      const savedMainImage = saveDataUrlAsset(rawMainImage, `prod-${token}`, referencedAssets);
      const gallery = Array.isArray(data.gallery)
        ? data.gallery
            .map((g, idx) => {
              const rawG = String(g || '').trim();
              if (rawG && rawG === rawMainImage && savedMainImage) {
                return savedMainImage;
              }
              return saveDataUrlAsset(rawG, `prod-${token}-g${idx + 1}`, referencedAssets);
            })
            .filter(Boolean)
        : undefined;
      return {
        id: rawId,
        sku: String(data.sku || ''),
        ...(typeof data.postId === 'string' && data.postId.trim()
          ? { postId: data.postId.trim() }
          : {}),
        name: String(data.name || ''),
        nameEn: String(data.nameEn || data.name || ''),
        category: String(data.category || ''),
        ...(typeof data.subcategory === 'string' && data.subcategory.trim()
          ? { subcategory: data.subcategory.trim() }
          : {}),
        price: Number(data.price) || 0,
        ...(typeof data.discountPercent === 'number'
          ? { discountPercent: data.discountPercent }
          : {}),
        ...(typeof data.salePrice === 'number' && data.salePrice > 0
          ? { salePrice: data.salePrice }
          : {}),
        ...(typeof data.dhakaDeliveryCharge === 'number'
          ? { dhakaDeliveryCharge: data.dhakaDeliveryCharge }
          : {}),
        ...(typeof data.outsideDeliveryCharge === 'number'
          ? { outsideDeliveryCharge: data.outsideDeliveryCharge }
          : {}),
        stock: Number(data.stock) || 0,
        ...(typeof data.unit === 'string' ? { unit: data.unit } : {}),
        ...(typeof data.material === 'string' ? { material: data.material } : {}),
        ...(typeof data.origin === 'string' ? { origin: data.origin } : {}),
        description: String(data.description || ''),
        ...(typeof data.descriptionEn === 'string' ? { descriptionEn: data.descriptionEn } : {}),
        ...(typeof data.careInstructions === 'string'
          ? { careInstructions: data.careInstructions }
          : {}),
        image: savedMainImage,
        ...(gallery && gallery.length > 0 ? { gallery } : {}),
        ...(Array.isArray(data.variants) ? { variants: data.variants.map(String) } : {}),
        ...(Array.isArray(data.tags) ? { tags: data.tags.map(String) } : {}),
        featured: Boolean(data.featured),
        directToLanding: Boolean(data.directToLanding),
        rating: typeof data.rating === 'number' ? data.rating : 5,
        reviews: [],
        vendorId: typeof data.vendorId === 'string' ? data.vendorId : 'v-rupgonj',
        createdAt: typeof data.createdAt === 'string' ? data.createdAt : new Date().toISOString(),
      };
    })
    .filter((p) => Boolean(p.id))
    .sort((a, b) => (Date.parse(b.createdAt || '') || 0) - (Date.parse(a.createdAt || '') || 0));

  const coupons = couponRows
    .map((r) => {
      const data = decodeRestFields(r.document.fields);
      return {
        code: String(data.code || ''),
        label: String(data.label || ''),
        type: data.type === 'free_shipping' ? 'free_shipping' : 'percent',
        value: Number(data.value) || 0,
        minOrder: Number(data.minOrder) || 0,
        active: data.active !== false,
      };
    })
    .filter((c) => Boolean(c.code));

  const landingPages = lpRows
    .map((r) => {
      const data = decodeRestFields(r.document.fields);
      const rawId = String(data.id || docIdFromRestName(r.document.name));
      const token = sanitizeFileToken(rawId, 'lp');
      return {
        id: rawId,
        slug: String(data.slug || ''),
        headline: String(data.headline || ''),
        subheadline: String(data.subheadline || ''),
        productId: String(data.productId || ''),
        ...(typeof data.mainImage === 'string' && data.mainImage
          ? { mainImage: saveDataUrlAsset(data.mainImage, `lp-${token}`, referencedAssets) }
          : {}),
        ...(typeof data.relatedCategory === 'string' && data.relatedCategory
          ? { relatedCategory: data.relatedCategory }
          : {}),
        ...(Array.isArray(data.relatedProductIds)
          ? { relatedProductIds: data.relatedProductIds.map(String) }
          : {}),
        offerPrice: Number(data.offerPrice) || 0,
        regularPrice: Number(data.regularPrice) || 0,
        badgeText: String(data.badgeText || 'SPECIAL OFFER'),
        highlights: Array.isArray(data.highlights) ? data.highlights.map(String) : [],
        ctaText: String(data.ctaText || 'ORDER NOW'),
        active: data.active !== false,
        createdAt: typeof data.createdAt === 'string' ? data.createdAt : new Date().toISOString(),
      };
    })
    .filter((lp) => Boolean(lp.id))
    .sort((a, b) => (Date.parse(b.createdAt || '') || 0) - (Date.parse(a.createdAt || '') || 0));

  const nextSnapshot = {
    metaUpdateTime: nextMetaTime,
    settingsUpdateTime: nextSettingsTime,
    settings: Object.keys(settingsFields).length > 0 ? settingsFields : existing.settings,
    offers: {
      popupEnabled:
        typeof metaFields.popupEnabled === 'boolean'
          ? metaFields.popupEnabled
          : existing.offers?.popupEnabled ?? false,
      popupTitle:
        typeof metaFields.popupTitle === 'string'
          ? metaFields.popupTitle
          : existing.offers?.popupTitle ?? '',
      popupSubtitle:
        typeof metaFields.popupSubtitle === 'string'
          ? metaFields.popupSubtitle
          : existing.offers?.popupSubtitle ?? '',
      popupCouponCode:
        typeof metaFields.popupCouponCode === 'string'
          ? metaFields.popupCouponCode
          : existing.offers?.popupCouponCode ?? '',
      popupDiscountText:
        typeof metaFields.popupDiscountText === 'string'
          ? metaFields.popupDiscountText
          : existing.offers?.popupDiscountText ?? '',
      promoBannerTitle:
        typeof metaFields.promoBannerTitle === 'string'
          ? metaFields.promoBannerTitle
          : existing.offers?.promoBannerTitle ?? '',
      promoBannerText:
        typeof metaFields.promoBannerText === 'string'
          ? metaFields.promoBannerText
          : existing.offers?.promoBannerText ?? '',
      heroSlides,
    },
    categories,
    products,
    coupons,
    landingPages,
  };

  // Prune orphaned images inside public/store-assets/ so deleted products never stay behind
  const managedPrefixes = ['prod-', 'slide-', 'cat-', 'lp-', 'brand-'];
  let prunedCount = 0;
  if (!DRY_RUN && fs.existsSync(STORE_ASSETS_DIR)) {
    for (const fileName of fs.readdirSync(STORE_ASSETS_DIR)) {
      if (!managedPrefixes.some((prefix) => fileName.startsWith(prefix))) continue;
      if (!referencedAssets.has(fileName)) {
        const fullPath = path.resolve(STORE_ASSETS_DIR, fileName);
        if (fullPath.startsWith(path.resolve(STORE_ASSETS_DIR) + path.sep)) {
          fs.unlinkSync(fullPath);
          prunedCount += 1;
        }
      }
    }
  }

  if (!DRY_RUN) {
    fs.writeFileSync(SNAPSHOT_PATH, `${JSON.stringify(nextSnapshot, null, 2)}\n`, 'utf8');
    // Keep <head> image preloads in sync with actual live products so deleted files never 404
    const indexPath = path.join(ROOT, 'index.html');
    if (fs.existsSync(indexPath)) {
      let html = fs.readFileSync(indexPath, 'utf8');
      const markerRe =
        /([ \t]*)<!-- AUTO-PRODUCT-PRELOADS:START -->[\s\S]*?<!-- AUTO-PRODUCT-PRELOADS:END -->/;
      if (markerRe.test(html)) {
        const preloadLines = products
          .map((p) => String(p.image || '').trim())
          .filter((url) => url.startsWith('/store-assets/') || /^https?:\/\//i.test(url))
          .slice(0, 12)
          .map(
            (url, idx) =>
              `    <link rel="preload" as="image" href="${url.replace(/"/g, '&quot;')}"${idx < 6 ? ' fetchpriority="high"' : ''} />`
          );
        const block = [
          '    <!-- AUTO-PRODUCT-PRELOADS:START -->',
          ...preloadLines,
          '    <!-- AUTO-PRODUCT-PRELOADS:END -->',
        ].join('\n');
        html = html.replace(markerRe, block);
        fs.writeFileSync(indexPath, html, 'utf8');
      }
      const firstSlide = heroSlides[0]?.image;
      if (firstSlide && (firstSlide.startsWith('/store-assets/') || /^https?:\/\//i.test(firstSlide))) {
        html = fs.readFileSync(indexPath, 'utf8');
        const nextHtml = html.replace(
          /(<link\s+rel="preload"\s+as="image"\s+href=")\/store-assets\/slide-[^"]+(")/,
          `$1${firstSlide}$2`
        );
        if (nextHtml !== html) {
          fs.writeFileSync(indexPath, nextHtml, 'utf8');
        }
      }
    }
  }

  console.log(
    `Synced${DRY_RUN ? ' (dry-run)' : ''}: products=${products.length}, slides=${heroSlides.length}, categories=${categories.length}, landingPages=${landingPages.length}, coupons=${coupons.length}, assets=${referencedAssets.size}, pruned=${prunedCount}`
  );
}

main().catch((err) => {
  console.error('Firebase -> GitHub sync failed:', err instanceof Error ? err.message : err);
  process.exit(1);
});
