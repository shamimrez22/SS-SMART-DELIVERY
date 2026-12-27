# SS SMART DELIVERY — Cloudflare D1/R2 Migration Foundation

This branch adds the Cloudflare Pages Functions backend and D1 schema foundation. It is intentionally isolated from `main`: the production storefront still uses its existing Firebase integration until the D1/R2 resources are created, the Firebase data is exported/imported, and the client-side cutover is verified.

## Included in this branch

- `functions/api/[[path]].ts`: Pages Functions API for product catalog, customer sessions, orders, admin product/order/settings/category/coupon/landing-page operations, tracking, payment-message storage, and R2 media reads/writes.
- `migrations/0001_cloudflare.sql`: normalized D1 tables and indexes for large product catalog and customer/order data.
- `public/_routes.json`: routes only `/api/*` through Pages Functions so normal static assets remain served as Pages assets.
- `wrangler.example.toml`: binding template; do not deploy with the placeholder D1 database ID.

## Required Cloudflare resources

Create these resources in the Cloudflare dashboard:

1. D1 database: `ss-smart-delivery-db`.
2. R2 bucket: `ss-smart-delivery-images`.
3. In the Pages project connected to this repository, add bindings:
   - D1 binding variable: `DB` → `ss-smart-delivery-db`
   - R2 binding variable: `IMAGES` → `ss-smart-delivery-images`
4. Add Pages production and preview variables/secrets:
   - `ADMIN_USERNAME`
   - `ADMIN_PASSWORD` (choose a strong password; do not use the old demo fallback)
   - `ADMIN_FIREBASE_EMAIL` and `FIREBASE_WEB_API_KEY` only if retaining the existing Firebase Auth sign-in during the transition.
5. Apply `migrations/0001_cloudflare.sql` to the D1 database, e.g. with Wrangler:
   ```bash
   npx wrangler d1 execute ss-smart-delivery-db --remote --file=migrations/0001_cloudflare.sql
   ```
   Or use the D1 console to run the migration SQL.

After adding bindings/secrets, trigger a new Pages deployment. Pages Functions require the repository root `functions/` folder and the Pages build output remains `dist`.

## API and scalability notes

- Products are stored as one D1 row per product with searchable/indexed SKU, category, name, price, stock, created/updated timestamps. Product images supplied as base64 data URLs are moved into R2; D1 stores the R2 API path.
- The public products endpoint accepts `page`, `limit` (max 1,000), `q`, and `category` query parameters and returns `total` and `hasMore`.
- The existing frontend currently hydrates product collections as arrays and has not yet been switched to cursor-based server-side browsing. Do not enable this backend as the only catalog source for a catalogue larger than the frontend can load until the storefront/product grid is updated for server-side pagination and search.
- Admin auth supports D1-backed username/password sessions. Firebase Auth can temporarily be checked via Identity Toolkit when the Firebase bridge environment variables are set. This is a transition mechanism, not a claim that the current UI has been fully detached from Firebase.
- D1/R2 have free-plan quotas; they are not unlimited. Check Cloudflare current pricing/limits before a large import.

## Existing data migration

Do not delete Firebase or the current production data. The repository's tracked `data/store-db.json` and `data/customer-users.json` are empty starter files, not a copy of the live Firebase database.

Before cutover:
1. Export the live Firestore collections (products, orders, landingPages, categories, coupons, heroSlides, storeMeta, settings, paymentMessages, customerProfiles) from the actual Firebase project.
2. Export customer-auth identities separately. Password hashes from a different auth provider cannot be assumed to be portable; use account migration/reset or keep Firebase Auth until users have a supported replacement login.
3. Import and reconcile counts in D1; move product/category/banner images to R2 and confirm every referenced media object returns HTTP 200.
4. Update frontend managers and auth/session flows to use this API, including server-side pagination/search for the storefront.
5. Test checkout, login/signup, admin permissions, product editing, order status, landing pages, payment verification, invoice printing, settings and tracking on a preview deployment.
6. Only after all checks pass should the production frontend be cut over and Firestore reads/writes disabled.

## Important

This branch is a backend foundation, not a completed production migration. It does not deploy D1/R2 resources inside your Cloudflare account, and it cannot copy private Firebase data without a Firestore export and access to that export. It should not be merged into `main` as the final cutover until the steps above are complete.
