# White-Label E-Commerce Storefront & COD Landing Page Builder

A full-featured, ready-to-sell e-commerce storefront with an integrated Admin Panel, unlimited standalone Cash-on-Delivery landing pages, live visitor/order tracking, bKash/Nagad verification, invoice printing, and **100% in-app white-label branding** (change Website Name, Logo, Favicon, Colors, Links, Contact Info, and SEO straight from inside the website).

---

## 1. Change Website Name, Logo & Favicon (Zero Coding Required)

After opening the website on any host or WordPress site:
1. Open the **Admin Panel**:
   - **Desktop:** Click the brand logo in the header (or press `Ctrl + Shift + A`).
   - **Mobile:** Tap the brand logo in the header.
2. Go to **Setting & Verify → STORE IDENTITY & CONTACT**.
3. Update:
   - **STORE NAME (Website Name)**
   - **STORE TAGLINE**
   - **CUSTOM LOGO IMAGE** (upload PNG/JPG/WEBP with transparent background support, or paste a URL)
   - **FAVICON** (browser tab icon upload or URL)
4. Click **SAVE ALL SETTINGS LIVE**.

The new name, logo, tagline, and favicon update **automatically everywhere across the entire site**:
- Header & Mobile Navigation
- Footer & Copyright
- Landing Pages (header & footer)
- Admin Panel Sidebar
- Printable Invoice / Cash Memo
- Browser Tab Title, Favicon & OpenGraph Share Tags
- WhatsApp Greeting Messages

> Other editable brand items inside Settings: primary brand color, helpline/WhatsApp numbers, social links, bKash & Nagad numbers, delivery charges, notice bars, Meta Pixel, and SEO title/keywords/description.

---

## 2. Install on WordPress (Plugin ZIP)

1. Download or clone this repository from GitHub.
2. Install dependencies & build the WordPress plugin package:
   ```bash
   npm install
   npm run build:wp
   ```
   This generates **`ss-smart-delivery-wordpress.zip`** in the project root (and stages the plugin folder inside `wp-build/ss-smart-delivery/`).
3. In **WordPress Admin → Plugins → Add New → Upload Plugin**, upload **`ss-smart-delivery-wordpress.zip`**, click **Install Now**, and click **Activate**.
4. Create any WordPress Page and paste the shortcode:
   ```text
   [ss_smart_delivery]
   ```
5. *(Recommended for full backend sync)* Go to **WordPress Admin → Storefront Settings** and enter your live hosted Node/Express URL (optional). Leaving it blank runs the bundled storefront directly inside WordPress.

---

## 3. Deploy on Any Hosting

### Option A: cPanel / Shared Hosting (Static Build)
1. Run:
   ```bash
   npm install
   npm run build
   ```
2. Upload **all contents** inside the `dist/` folder (including hidden `.htaccess`) to your domain's `public_html/` directory via cPanel File Manager or FTP.
3. Done — Apache SPA routing (`public/.htaccess`) is already included.

### Option B: Cloudflare Pages / Workers & Netlify (Free & Fast)
1. Push this repo to your GitHub account.
2. Connect the repo in Cloudflare Pages / Workers or Netlify.
3. Use build settings:
   - **Build command:** `npm run build`
   - **Publish / Output directory:** `dist`
4. SPA routing is automatic on **Cloudflare** (no `_redirects` file needed — avoids infinite-loop errors during deploy). **Netlify** automatically uses `netlify.toml`.

### Option C: Vercel
1. Import the GitHub repository in Vercel.
2. Vercel auto-detects Vite (`npm run build` → `dist/`) and uses the included `vercel.json`.

### Option D: VPS / Node.js Hosting (Railway, Render, DigitalOcean, cPanel Node App)
1. Upload/clone the repository.
2. Configure environment variables from `.env.example` (optional `PORT=3000`, `ADMIN_USERNAME`, `ADMIN_PASSWORD`).
3. Run:
   ```bash
   npm install
   npm run build
   npm start
   ```
   The Express server serves both the built frontend and all `/api/*` endpoints (plus dynamic OpenGraph product/landing previews for WhatsApp & Facebook sharing).

---

## 4. Connect a New Buyer's Own Firebase Project (Optional Cloud Sync)

Each buyer can connect their own free Firebase project for live multi-device sync of products, orders, categories, landing pages, and brand settings:
1. Create a project in [Firebase Console](https://console.firebase.google.com/).
2. Enable **Firestore Database** and **Authentication → Google Sign-In**.
3. Replace `firebase-applet-config.json` with the buyer's web app config (including `firestoreDatabaseId`).
4. Update the bootstrap admin email in `firestore.rules` (line `request.auth.token.email == '...'`) and `src/utils/firebase.ts` (`ADMIN_FIREBASE_EMAIL`).
5. Deploy `firestore.rules` from Firebase Console or CLI (`firebase deploy --only firestore:rules`).

---

## 5. Useful Scripts

| Command | Purpose |
| :--- | :--- |
| `npm run dev` | Start development server on port 3000 |
| `npm run build` | Build production static files into `dist/` |
| `npm run build:wp` | Build WordPress plugin ZIP (`ss-smart-delivery-wordpress.zip`) |
| `npm start` | Start production Node.js/Express server |
| `npm run lint` | TypeScript typecheck (`tsc --noEmit`) |
