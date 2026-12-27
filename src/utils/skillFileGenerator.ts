import type {
  Category,
  CouponDefinition,
  LandingPageConfig,
  Product,
  SiteSettings,
  SpecialOfferSettings,
} from '../types';

export interface SkillExportInput {
  settings: SiteSettings;
  categories: Category[];
  coupons: CouponDefinition[];
  offers: SpecialOfferSettings;
  products: Product[];
  landingPages: LandingPageConfig[];
}

function slugifyFileName(name: string): string {
  const cleaned = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return cleaned || 'storefront';
}

function safeOneLine(val: unknown, fallback = ''): string {
  if (typeof val !== 'string') return fallback;
  return val.replace(/[\r\n]+/g, ' ').trim() || fallback;
}

/**
 * Generates a self-contained, zero-secret, ultra-precise SKILL.md specification
 * capturing every visual token, component, admin tab, API route, database schema,
 * security rule, white-label system, WordPress plugin, and hosting config of this storefront.
 */
export function buildWebsiteSkillMarkdown(input: SkillExportInput): string {
  const { settings, categories, coupons, offers, products, landingPages } = input;
  const brand = safeOneLine(settings.siteName, 'SS SMART DELIVERY');
  const brandSlug = slugifyFileName(brand);
  const primaryColor = safeOneLine(settings.primaryColor, '#F26522');
  const tagline = safeOneLine(
    settings.tagline,
    'FAST & TRUSTED NATIONWIDE CASH ON DELIVERY'
  );
  const gridCols = settings.gridCols || 6;

  const categoryLines =
    categories.length > 0
      ? categories
          .slice(0, 30)
          .map(
            (c, i) =>
              `  ${i + 1}. \`${safeOneLine(c.name)}\` (slug: \`${safeOneLine(c.slug)}\`${
                c.nameEn && c.nameEn !== c.name ? `, en: \`${safeOneLine(c.nameEn)}\`` : ''
              }${
                Array.isArray(c.subcategories) && c.subcategories.length > 0
                  ? `, sub: [${c.subcategories.map((s) => `\`${safeOneLine(s)}\``).join(', ')}]`
                  : ''
              })`
          )
          .join('\n')
      : '  - Configured dynamically inside Admin → CATEGORY SETUP (each category supports image, promoBanner, subcategories, sortOrder).';

  const couponLines =
    coupons.length > 0
      ? coupons
          .slice(0, 20)
          .map(
            (cp) =>
              `  - \`${safeOneLine(cp.code)}\` — ${cp.type === 'percent' ? `${cp.value}% OFF` : 'FREE SHIPPING'} (min order ৳${cp.minOrder}, active: ${cp.active !== false})`
          )
          .join('\n')
      : '  - Managed dynamically inside Admin → MONETIZE SETUP.';

  const generatedDate = new Date().toISOString().slice(0, 10);

  return `---
name: ${brandSlug}-exact-ecommerce-storefront
description: Complete, pixel-accurate blueprint to rebuild the exact "${brand}" white-label full-stack e-commerce storefront, COD landing page builder, admin dashboard, real-time tracking, bKash/Nagad verification, invoice printing, WordPress plugin, and multi-host deployment setup with zero deviations.
---

# ${brand} — Exact Storefront Rebuild Skill

> **Generated:** ${generatedDate}  
> **Catalog Snapshot (counts only — no PII/secrets):** ${products.length} products, ${categories.length} categories, ${landingPages.length} landing pages, ${coupons.length} coupons.  
> **CRITICAL INSTRUCTION FOR AI:** Rebuild this application **EXACTLY** as specified below. Preserve every color hex, font family, layout proportion, spacing rhythm, header/footer structure, admin panel section, orders row design, white-label branding system, API endpoint, Firestore collection/security rule, WordPress plugin, and hosting config. **Do NOT simplify, redesign, omit features, or replace real persistence with mocks.**

---

## 1. Tech Stack & Runtime Requirements

- **Frontend:** React 19 + TypeScript + Vite 8 + Tailwind CSS v4 (\`@import "tailwindcss";\`) + \`lucide-react\` + \`motion\`
- **Utilities:** \`html-to-image\`, \`jspdf\` (Invoice PDF & print fallback inside sandboxed iframes), \`qrcode.react\` (order phone QR codes)
- **Backend (Full-Stack):** Express (\`server.ts\`) mounting \`vite.middlewares\` in dev (\`"dev": "tsx server.ts"\`) and serving \`dist/\` in production (\`"start": "node server.ts"\`), running on **port 3000**.
- **Cloud Database & Auth:** Firebase JS SDK (Firestore + Google Sign-In Auth), reading config from \`firebase-applet-config.json\` and passing \`firebaseConfig.firestoreDatabaseId\` explicitly to \`getFirestore(app, firestoreDatabaseId)\`.
- **Environment & HTML Guards:**
  - Set \`<html lang="en" translate="no" class="notranslate">\` and \`<meta name="google" content="notranslate" />\` (prevents mobile Chrome Google Translate popups).
  - Never use \`window.alert\` or \`window.open\`.
  - No UI inputs for server API keys. Keep secrets only in \`.env\` (documented in \`.env.example\`).
  - Include lightweight startup error boundary script in \`index.html\` so unexpected boot errors show a friendly Bengali reload card instead of a blank page.

---

## 2. Exact Design System & Visual Tokens (\`src/index.css\`)

### Google Fonts (loaded in \`index.html\`)
- \`Plus Jakarta Sans\` (400, 500, 600, 700, 800)
- \`Hind Siliguri\` (400, 500, 600, 700) — crisp Bangla typography
- \`IBM Plex Mono\` (400, 500, 600, 700)

### Exact Tailwind \`@theme\` Color & Font Tokens
\`\`\`css
@import "tailwindcss";

@theme {
  --color-market-navy: #0B1E40;
  --color-market-orange: ${primaryColor};
  --color-market-orange-dark: #D95316;
  --color-market-canvas: #F5F6F8;
  --color-admin-teal: #007562;
  --color-admin-teal-dark: #005C4D;
  --color-admin-forest: #0B3D2E;
  --color-admin-mint: #E8FAF0;
  --color-ink: #1E293B;
  --color-muted: #64748B;
  --font-display: "Plus Jakarta Sans", "Hind Siliguri", system-ui, -apple-system, sans-serif;
  --font-sans: "Plus Jakarta Sans", "Hind Siliguri", system-ui, -apple-system, sans-serif;
  --font-mono: "IBM Plex Mono", "Hind Siliguri", ui-monospace, SFMono-Regular, monospace;
}
\`\`\`

### Global Surface & Typography Rules
- **Base canvas:** \`#EEF2F7\` with subtle multi-point soft radial gradients (orange \`rgba(242,101,34,0.08)\`, sky \`rgba(14,165,233,0.09)\`, white, emerald, amber).
- **Base font sizing:** \`14px\` mobile, \`14.5px\` \`md+\`; \`font-weight: 600\`, \`text-transform: uppercase\` on body (with \`input, textarea, .normal-case\` using \`text-transform: none\`).
- **Live Brand Accent Binding:** \`document.documentElement.style.setProperty('--color-market-orange', settings.primaryColor || '${primaryColor}')\`. Override \`.bg-[#F26522]\`, \`.text-[#F26522]\`, \`.border-[#F26522]\`, \`.fill-[#F26522]\`, \`.accent-[#F26522]\`, hover/focus states via \`--brand-accent\` and \`--brand-accent-dark: color-mix(in srgb, var(--brand-accent) 85%, black)\`.
- **Reusable CSS surface classes:**
  - \`.glass-header\`: \`rgba(255,255,255,0.97)\`, bottom border \`rgba(203,213,225,0.8)\`, subtle navy shadow.
  - \`.glass-surface\`: soft white diagonal gradient with crisp white border & inner hairline.
  - \`.glass-card\`: \`#ffffff\`, \`1px solid rgba(226,232,240,0.95)\`, subtle hover lift (\`translateY(-2px)\` on \`hover: hover\` devices).
  - \`.glass-notice\`: warm amber gradient \`#FFFBEB\` → \`#FEF3C7\`, border \`#FCD34D\`.
  - \`.glass-dark\`: deep navy gradient \`rgba(11,24,52,0.98)\` → \`rgba(6,13,30,0.99)\` for footer.
- **Scrolling marquee:** \`.animate-bt-marquee\` (34s linear infinite, pauses on hover).
- **Tabular numbers:** Always apply \`.tabular-nums\` on prices, SKUs, phone numbers, counts, and timestamps.

---

## 3. Storefront Default Brand Configuration

\`\`\`json
{
  "siteName": "${brand}",
  "siteNameEn": "${safeOneLine(settings.siteNameEn, brand)}",
  "tagline": "${tagline}",
  "primaryColor": "${primaryColor}",
  "gridCols": ${gridCols},
  "dhakaDeliveryCharge": ${Number(settings.dhakaDeliveryCharge) || 60},
  "outsideDeliveryCharge": ${Number(settings.outsideDeliveryCharge) || 120},
  "freeDeliveryThreshold": ${Number(settings.freeDeliveryThreshold) || 4000},
  "showNoticeBar": ${Boolean(settings.showNoticeBar)},
  "announcementBadge": "${safeOneLine(settings.announcementBadge, 'ANNOUNCEMENT')}",
  "announcementTopEnabled": ${Boolean(settings.announcementTopEnabled)},
  "announcementMiddleEnabled": ${Boolean(settings.announcementMiddleEnabled)},
  "announcementBottomEnabled": ${Boolean(settings.announcementBottomEnabled)},
  "showLiveSupport": ${settings.showLiveSupport !== false},
  "courierName": "${safeOneLine(settings.courierName, 'Steadfast / Pathao')}"
}
\`\`\`

> **Note:** Contact phone, WhatsApp number, email, address, bKash/Nagad numbers, Meta Pixel ID, and custom logo/favicon URLs are edited live inside **Admin Panel → Setting & Verify** (intentionally excluded as live secrets/PII from this portable skill).

### Active Categories Blueprint
${categoryLines}

### Active Coupons Blueprint
${couponLines}

### Hero Offer Popup Defaults
- Enabled: \`${Boolean(offers.popupEnabled)}\`
- Title: \`${safeOneLine(offers.popupTitle, 'SPECIAL OFFER')}\`
- Coupon Code: \`${safeOneLine(offers.popupCouponCode, '')}\`

---

## 4. Exact Storefront Pages & Layout Order

### Global Chrome (All Main Storefront Views)
1. **\`GlobalTopNoticeBar\`** (\`#0B1E40\`, height \`26px\`, \`text-[10px] sm:text-[10.5px]\`): Left free-delivery notice + helpline \`tel:\` link; Right direct WhatsApp link + verified trust badge + dismiss \`X\`.
2. **\`Navbar\`** (sticky top, \`.glass-header\`, height \`h-12 sm:h-[54px]\`, max-width \`1340px\`):
   - Left: **\`BrandLogo\`** (clicking opens Admin login/panel — also triggered by \`Ctrl + Shift + A\`), \`HOME\`, \`SHOP\`.
   - Center: Smart search bar (searches name, SKU, POST ID, category, tags).
   - Right: Wishlist, Track Order, Account/Google Sign-In, Cart Drawer toggle with live count badge.
3. **3 Independent Live Announcement Notice Bars (\`AnnouncementNoticeBar\`)**: Top (above hero), Middle (inside storefront sections), Bottom (above footer) — each individually toggled ON/OFF and editable live inside Admin.
4. **NO Blocking Splash Screen:** Storefront MUST render immediately with cached/default data and hydrate silently from Firestore/API in the background — never show a full-screen "loading products..." popup.
5. **Floating Direct WhatsApp \`LIVE SUPPORT\` Button (\`FloatingWhatsAppButton\`)**:
   - Rectangular orange button (\`bg-[#F26522] hover:bg-[#D95316]\`, white status dot + \`Globe\` icon + uppercase \`LIVE SUPPORT\`).
   - Compact & lower on mobile: \`right-2.5 sm:right-5 bottom-[62px] md:bottom-5 px-2.5 sm:px-4 py-1.5 sm:py-2.5 text-[10px] sm:text-xs\`.
   - Clicking opens WhatsApp DIRECTLY (no intermediate modal!) with a dynamic Salam welcome message containing \`settings.siteName\`.
   - Do **NOT** render a duplicate floating AI chat button alongside it.
6. **\`MobileBottomNav\`**: Fixed bottom navigation bar on mobile (\`< md\`) for Home, Shop, Cart, Track, Account.

### Home Page Order (Top → Bottom)
1. \`HeroSection\` (full-width responsive slider managed from Admin → \`SLIDER GALLERY\`, supports \`fullBanner\` images & text slides)
2. **\`CategoryStrip\`** (directly below Hero banner):
   - Horizontal scrollable compact card row (\`w-[94px] sm:w-[104px] lg:w-[114px]\`).
   - **Zero white side/top padding around image:** edge-to-edge photo (\`h-[54px] sm:h-[60px] lg:h-[64px] object-cover\`) with centered compact title underneath (\`px-1 py-1 text-[10px] sm:text-[10.5px]\`).
   - Uses \`cat.image\` if uploaded in Admin → Categories, falling back to first matching product image in that category.
3. \`ProductGrid\` sections (configurable 4 / 5 / 6 desktop columns via \`settings.gridCols\`, sharp \`PremiumCard\` cards with discount badge, price in BDT \`৳\`, quick view, add to cart, direct buy, wishlist, direct-to-landing support).
4. **Trust Badges Bar** (relocated directly **above \`Footer\`**): 4 horizontal cards — \`NATIONWIDE DELIVERY\`, \`CASH ON DELIVERY\`, \`7-DAY EASY RETURN\`, \`24/7 SUPPORT\`.
5. **\`Footer\`** (\`.glass-dark\`): 12-column responsive layout — BrandLogo (light variant) + description + address + email + phone + green direct WhatsApp button; Quick Links; Customer Care/Policies; Social Channels; Copyright line using dynamic \`settings.siteName\`.

### Additional Pages & Drawers
- **\`ShopPage\`**: Category filter chips, sorting, responsive product grid (NO duplicate internal search bar — uses Navbar search).
- **\`ProductDetailPage\`**: Multi-image gallery with thumbnails, variant/size selector, quantity stepper, Add to Cart, Direct Order, direct WhatsApp button (includes Salam intro + shareable product URL **first** for WhatsApp OG image preview + \`&img=<idx>\` selected thumbnail index + Name/SKU/POST ID/Variant/Qty/Price), related products.
- **\`LandingPageView\`** (\`/?lp=<slug>\` or \`/?product=<sku>&view=landing\`):
  - Standalone high-conversion single-product COD page with \`BrandLogo\` header & footer.
  - Gallery thumbnail switching + related-product override support.
  - Inline COD Checkout form + bKash/Nagad payment verification fields (\`paymentSenderNumber\` + \`transactionId\`).
  - All WhatsApp buttons open WhatsApp directly with pre-filled product preview URL & selected quantity/variant.
  - Automatic real-time tracking events (\`visit\`, \`order\`, \`exit\` on \`pagehide\`).
- **\`CheckoutModal\`**: Customer Name, Mobile, District/Thana/Village + optional detailed address label (\`আরো বিস্তারিত লিখতে চাইলে এখানে লিখুন (ঐচ্ছিক / Optional)\`), Delivery Area (\`dhaka\` / \`outside\`), Coupon input, Payment Method (\`cod\`, \`bkash\`, \`nagad\`, \`card\`). bKash/Nagad saves \`paymentSenderNumber\` & \`transactionId\` on the Order AND creates an \`Unread\` doc in \`paymentMessages\` for the Admin \`MESSAGE\` tab. Fires main website tracking \`order\` event + \`bt-website-order-placed\` event.
- **\`CartDrawer\`**, **\`WishlistDrawer\`**, **\`QuickViewModal\`**, **\`AccountModal\`** (Google Sign-In + saved delivery profile + own order history), **\`TrackingPage\`**, **\`AboutPage\`**, **\`ContactPage\`**.
- **\`InvoiceReportModal\`**: Clean printable Cash Memo with \`BrandLogo\`, order QR code (\`qrcode.react\`), itemized table, totals, and sandbox-safe \`PRINT\` (\`#bt-print-mount\` + jsPDF fallback).

---

## 5. Exact White-Label Branding System (Zero-Code Rebrand)

Every brand element is controlled **from inside the website** via **Admin Panel → Setting & Verify → STORE IDENTITY & CONTACT**:
- \`siteName\` & \`siteNameEn\` (synchronized when edited)
- \`tagline\`
- \`logoUrl\` — custom logo upload (PNG/JPG/WEBP/GIF via \`optimizeImageFile\` with \`preserveAlpha: true\`, max \`420×160\`, \`maxDataUrlLength: 220_000\`) OR image URL paste OR Remove/Reset.
- \`faviconUrl\` — browser tab icon upload (\`preserveAlpha: true\`, \`fitSquare: true\`, \`128×128\`, \`maxDataUrlLength: 100_000\`) OR URL paste OR Remove/Reset.
- **Live dual previews** side-by-side inside Settings: Light (Header/Invoice) AND Dark (Footer/Admin).
- **\`BrandLogo\` behavior (\`src/components/common/BrandLogo.tsx\`):**
  - Renders \`<img src={logoUrl} class="object-contain" />\` cleanly if \`logoUrl\` is set (falls back safely on \`onError\`).
  - If no custom logo is uploaded, generates a sharp geometric shield SVG with **dynamic 1–2 letter initials** derived from \`siteName\` (never hardcoded to \`SS\` when renamed) + split 2-line stacked wordmark highlighting the second word in \`--brand-accent\`.
- **Automatic Global Propagation:** Updates Navbar, Footer, Admin Sidebar, Landing Pages, Invoice/Cash Memo, \`document.title\`, \`<link rel="icon">\`, \`og:site_name\`, \`og:title\`, \`og:description\`, server-side OG meta tags, and all WhatsApp welcome greetings immediately and syncs via Firestore \`siteSettings/global\`.

---

## 6. Exact Admin Panel Architecture (\`VendorDashboardModal\`)

Full-screen modal (\`z-50\`) with emerald-teal left sidebar (\`bg-[#007562]\`, width \`w-60\`) and top numbered tab bar:
- **Sidebar Items:** \`MAIN DASHBOARD\`, \`PRODUCTS\`, \`MONETIZE SETUP\`, \`CATEGORY SETUP\`, \`SLIDER GALLERY\`, \`THEME & LAYOUT\`, \`SETTING & VERIFY\`, \`TRACKING\`, \`MESSAGE\` (with unread badge), \`E-COMMERCE\` (Orders + Landing Pages, pulses amber/red badge when \`Pending\` orders exist).
- **Numbered Top Tabs:** \`1. PRODUCTS\`, \`2. ORDERS\`, \`3. CATEGORIES\`, \`4. SETTINGS\`, \`5. LANDING PAGES\`, \`6. MESSAGE\`.
- **Orders Table (\`OrdersManagementView.tsx\`) — EXACT Row Specification:**
  - Clean \`font-sans\` (\`Plus Jakarta Sans\` + \`Hind Siliguri\`) + \`tabular-nums\`, zebra mint/white rows (\`#ECFDF5\` / \`#FFFFFF\`), pending rows glow softly.
  - **Customer Column:** **Bold dark labels** (\`text-[11px] font-extrabold text-[#0F172A]\`) for \`NAME:\`, \`MOBILE:\`, \`ADDRESS:\` + **bold timestamp** (\`text-[11px] font-bold text-[#0F172A] tabular-nums\`) + Order ID badge + inline copy buttons (\`w-5.5 h-5.5 border-[#CBD5E1]\`) sitting **immediately next to** each value (\`flex items-center gap-1.5\`, never floating on the far right).
  - **Product Details Column:** **Large crisp \`w-[88px] h-[88px]\` square product thumbnail** (\`rounded-[5px] border-[#CBD5E1] cursor-zoom-in\` opening full zoom modal), paired with a vertically balanced \`min-h-[88px] flex flex-col justify-between\` info block: 2-line product title top, green \`SKU:\` & blue \`POST:\` copyable pills middle, and bordered \`SIZE:\` & \`QTY:\` copyable chips bottom (multi-piece quantities render one row per piece up to 20).
  - **Contact Column:** Compact \`2×2\` icon grid — Phone (\`#2563EB\`), Edit Note (\`#0D9488\`), QR Code (\`#0F172A\` — hover preview & click modal), WhatsApp (\`#25D366\`).
  - **Payment Column:** Stacked method badge (\`COD\`/\`BKASH\`/\`NAGAD\`), status sublabel, sender number chip, TrxID chip.
  - **Amount Column:** \`w-[124px]\` aligned \`PRICE\`, \`DELIVERY\`, bordered \`TOTAL\` (\`#C2410C font-extrabold\`).
  - **Status Dropdown & Actions:** Colored status select (\`Pending\`, \`Processing\`, \`Delivered\`, \`Canceled\`) + \`Invoice\`, \`Edit\`, \`Delete\` icon buttons.
- **Categories Manager:** Add/edit/delete categories, subcategories, **photo upload** (\`480×300\`, quality \`0.78\`) or URL paste, preview/remove — synced live to Firestore & server.
- **Unified Real-Time Tracking Dashboard (\`TrackingDashboardView.tsx\`):**
  - Tracks **BOTH** the **Main Website** (\`slug: '__website__'\`, label \`MAIN WEBSITE (মূল ওয়েবসাইট)\`) **AND** all **Landing Pages** (\`/?lp=<slug>\`).
  - Filter tabs: \`ALL\`, \`WEBSITE\`, \`LANDING PAGES\`.
  - KPIs: Total Visits, Total Orders + Revenue, Exits/Left, Conversion Rate, Per-Page performance table with \`WEBSITE\` (blue) / \`LANDING\` (green) badges, and live activity feed (24h auto-prune on server).
- **Backup & Restore (JSON) + AI Skill File Export (\`SKILL.md\`):** Right sidebar column inside **Setting & Verify**.
- **Admin Credentials:** Standalone form (never nested inside settings form) supporting Firebase Auth password update + local fallback.

---

## 7. Server Routes (\`server.ts\`) & OpenGraph Social Previews

- \`GET /api/health\` — health check
- \`GET /api/store/settings\`, \`POST /api/admin/settings\` — store settings JSON persistence + SSE realtime broadcast
- \`GET/POST /api/store/products\`, \`/api/admin/products\`, \`/api/admin/categories\`, \`/api/admin/coupons\`, \`/api/admin/landing-pages\`, \`/api/admin/offers\`
- \`POST /api/orders\`, \`GET/POST /api/admin/orders\`
- \`POST /api/tracking/event\`, \`GET /api/admin/tracking\`, \`POST /api/admin/tracking/reset\` (24-hour auto-pruning)
- **Dynamic OpenGraph Image Previews for WhatsApp & Facebook Sharing:**
  - Injects dynamic \`og:title\`, \`og:description\`, \`og:image\`, \`og:image:secure_url\`, \`og:image:type\`, \`og:image:alt\`, \`og:url\`, \`twitter:image\` for \`?product=\` and \`?lp=\` requests (in both dev via \`vite.transformIndexHtml\` and production HTML), reading live \`storeDB.settings.siteName\`!
  - Binary image proxy routes: \`GET /api/og-image/product/:key\` and \`GET /api/og-image/lp/:slug\` (supporting \`?img=<idx>\` gallery index and \`data:image/...\` decoding), with a 60s cached **Firestore REST API fallback** so previews work even when \`data/store-db.json\` is empty.

---

## 8. Firestore Collections & Security Rules (\`firestore.rules\`)

Configure \`firebase-blueprint.json\` + hardened \`firestore.rules\` (linted with \`@firebase/eslint-plugin-security-rules\`) with default deny and strict schema/type/size checks:

| Collection | Read Access | Write Access | Key Fields |
| :--- | :--- | :--- | :--- |
| \`/products/{productId}\` | Public | Verified Admin | \`id, sku, postId?, name, nameEn?, category, price, discountPercent?, dhakaDeliveryCharge?, outsideDeliveryCharge?, stock, image (<=600KB), gallery?, variants?, tags?, featured?, directToLanding?, updatedAt\` |
| \`/landingPages/{landingPageId}\` | Public | Verified Admin | \`id, slug, headline, subheadline?, productId, mainImage?, relatedCategory?, relatedProductIds?, offerPrice, regularPrice, badgeText?, highlights?, ctaText?, active, updatedAt\` |
| \`/siteSettings/global\` | Public (\`get\` only) | Verified Admin | \`siteName, siteNameEn, logoUrl (<=250KB)?, faviconUrl (<=120KB)?, tagline, ownerName, phone, whatsapp, email, address, description, noticeBarText, showNoticeBar, announcement*, social/policy URLs, bkashNumber, nagadNumber, metaPixel*, seo*, primaryColor, gridCols (2-6), showLiveSupport, courierName, delivery charges, updatedAt\` |
| \`/categories/{categoryId}\` | Public | Verified Admin | \`id, slug, name, nameEn?, subtitle?, image (<=600KB)?, promoBanner?, subcategories?, sortOrder?, updatedAt\` |
| \`/coupons/{couponId}\` | Public | Verified Admin | \`id, code, label?, type (percent|free_shipping), value, minOrder, active?, updatedAt\` |
| \`/heroSlides/{slideId}\` | Public | Verified Admin | \`id, kicker?, title?, subtitle?, ctaLabel?, ctaCategory?, image (<=600KB)?, fullBanner?, gradient?, sortOrder?, updatedAt\` |
| \`/storeMeta/global\` | Public (\`get\` only) | Verified Admin | Sync flags + popup/promo settings |
| \`/customerProfiles/{uid}\` | Owner UID only | Owner UID only | \`uid, name, phone?, email?, city?, address?, createdAt?, updatedAt\` |
| \`/orders/{orderId}\` | Owner UID or Admin | Public create (\`Pending\` only); Admin update/delete | \`id, customerName, customerPhone, customerEmail?, address, city, deliveryArea, paymentMethod, paymentSenderNumber?, transactionId?, couponCode?, discountAmount, subtotal, deliveryCharge, total, status, items (1..40), note?, userId?, createdAt, updatedAt\` |
| \`/paymentMessages/{messageId}\` | Admin only | Public create (\`Unread\` only); Admin update status / delete | \`id, method (bkash|nagad), senderNumber, transactionId, amount?, customerName?, orderId?, note?, status, createdAt, updatedAt\` |
| \`/admins/{adminUid}\` | Matching UID or Admin | Blocked client-side | \`uid, email, role, createdAt\` |

- Validate image fields with \`isSafeImage\` allowing only \`https://\`, \`http://\`, relative \`/...\`, or \`data:image/(jpeg|jpg|png|webp|gif);base64,...\` (never SVG data URLs).
- Enforce \`request.auth.token.email_verified == true\` for admins (matching bootstrapped admin email or \`/admins/{uid}\`).
- Always bound queries and keep \`updatedAt == request.time\`.

---

## 9. Key Directory Structure

\`\`\`
index.html
server.ts
firebase-applet-config.json
firebase-blueprint.json
firestore.rules
eslint.config.mjs
netlify.toml
vercel.json
README.md
public/
  .htaccess               # Apache/cPanel SPA fallback + MIME + caching
  favicon.svg
  robots.txt
scripts/
  build-wp-plugin.mjs     # Packages dist/ + PHP plugin into WordPress plugin
wordpress-plugin/
  ss-smart-delivery/
    ss-smart-delivery.php # [ss_smart_delivery] shortcode + admin settings page
    readme.txt
src/
  main.tsx, App.tsx, index.css, types.ts
  defaults/mockData.ts
  components/
    common/       (BrandLogo, SafeImage, WhatsAppButton, AnnouncementNoticeBar, BkashPaymentModal, PaginationBar)
    layout/       (GlobalTopNoticeBar, Navbar, MobileBottomNav, Footer, AutoNoticeModal)
    marketplace/  (HeroSection, CategoryStrip, CategoryCloud)
    product/      (ProductGrid, PremiumCard, ProductDetailPage, QuickViewModal)
    shop/         (ShopPage)
    cart/         (CartDrawer, CheckoutModal)
    wishlist/     (WishlistDrawer)
    landing/      (LandingPageView)
    invoice/      (InvoiceReportModal)
    tracking/     (TrackingPage)
    user/         (AccountModal)
    about/        (AboutPage)
    contact/      (ContactPage)
    vendor/       (VendorDashboardModal, AdminOverviewPanel, OrdersManagementView, TrackingDashboardView, PaymentMessagesView, SliderGalleryManager, FacebookPostModal, WpMetaBox, VendorHub)
  utils/
    firebase.ts, siteSettings.ts, productsManager.ts, categoryManager.ts,
    couponsManager.ts, landingPagesManager.ts, ordersManager.ts,
    paymentMessagesManager.ts, specialOfferManager.ts, trackingManager.ts,
    realtimeSync.ts, imageOptimizer.ts, backupManager.ts, skillFileGenerator.ts,
    facebookPixel.ts, formatters.ts, scaledStore.ts, localAuth.ts, http.ts
\`\`\`

---

## 10. Universal Deployment & WordPress Packaging

- **Development:** \`npm run dev\` (Express + Vite middlewares on port 3000)
- **Typecheck:** \`npm run lint\` (\`tsc --noEmit\`)
- **Static Hosting (cPanel / Shared Hosting / Cloudflare / Netlify / Vercel):** \`npm run build\` → upload contents of \`dist/\` (cPanel uses \`.htaccess\`, Netlify uses \`netlify.toml\`, Vercel uses \`vercel.json\`, Cloudflare handles SPA routing automatically without \`_redirects\`).
- **Node.js VPS Hosting:** \`npm install && npm run build && npm start\`
- **WordPress Plugin:** \`npm run build:wp\` (\`vite build --base=./ && node scripts/build-wp-plugin.mjs\`) → upload ZIP in **WordPress Admin → Plugins → Add New → Upload Plugin**, activate, and place shortcode \`[ss_smart_delivery]\` on any page (optional backend URL supported in plugin settings).

---

## 11. Quality Checklist Before Finishing a Rebuild

1. Zero TypeScript errors (\`npm run lint\`) and clean production build (\`npm run build\`).
2. Zero ESLint errors on \`firestore.rules\` (\`npx eslint firestore.rules\`).
3. Changing **Store Name**, **Tagline**, **Logo**, and **Favicon** inside Admin Settings updates every header, footer, landing page, invoice, browser tab, favicon, and WhatsApp greeting instantaneously.
4. Orders table shows crisp bold \`NAME:\` / \`MOBILE:\` / \`ADDRESS:\` labels, bold timestamp, inline copy icons right next to each value, and large \`88px × 88px\` product photos vertically balanced with \`SKU\`/\`POST\`/\`SIZE\`/\`QTY\`.
5. Real-time Tracking Dashboard accurately counts visits, orders, exits, and conversion for **both** Main Website and Landing Pages with \`ALL\` / \`WEBSITE\` / \`LANDING PAGES\` filters.
6. WhatsApp buttons open WhatsApp directly with pre-filled messages (no intermediate popup).
7. Category strip below Hero has zero white padding around images and is fully manageable with custom photo uploads from Admin.
8. WordPress build (\`npm run build:wp\`) succeeds cleanly.
`;
}

export function downloadWebsiteSkillFile(input: SkillExportInput): string {
  const markdown = buildWebsiteSkillMarkdown(input);
  const brandSlug = slugifyFileName(input.settings.siteName || 'website');
  const filename = `${brandSlug}-SKILL.md`;
  const blob = new Blob([markdown], { type: 'text/markdown;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  return filename;
}
