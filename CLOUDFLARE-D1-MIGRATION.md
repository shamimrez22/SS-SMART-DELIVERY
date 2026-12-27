# SS SMART DELIVERY — Cloudflare Workers + D1/R2

## Cloudflare project type

The connected Cloudflare Git integration reports a **Workers Build** for the Worker named `ss-smart-delivery`. This repository therefore uses a root Wrangler configuration and a Worker entry point. It is not deployed as a Pages Functions project.

## What this branch contains

- `wrangler.toml`: recognised Worker configuration; its `name` matches the Cloudflare Worker and its `main` points to `worker.ts`.
- `worker.ts`: serves Vite static assets and forwards only `/api` requests to the D1/R2 API handler.
- `functions/api/[[path]].ts`: API handlers for catalog, customers, orders, Admin, settings, categories, coupons, landing pages, banners, payment verification and tracking.
- `migrations/0001_cloudflare.sql`: indexed D1 schema.
- `src/utils/firebase.ts`: keeps Firebase Authentication for existing verified Google sign-in only; store data APIs are routed to Cloudflare D1/R2.

## Build configuration

- Wrangler Preview requires a top-level `previews = {}` configuration block. The root `wrangler.toml` includes an empty block so `npx wrangler preview` can start before preview-specific D1/R2 resources have been created. Add staging bindings under `[previews]` after those staging resources exist; do not point previews at production data.

Wrangler runs `npm run build` before deploy through the `[build]` section. The Cloudflare Workers Build project should use its default deploy command `npx wrangler deploy` and default preview command supported by its installed Wrangler version. Confirm these under Worker → Settings → Builds. Worker name must remain `ss-smart-delivery`.

## Required account resources before the database API is enabled

Create in the same Cloudflare account:

1. D1 database: `ss-smart-delivery-db`.
2. R2 bucket: `ss-smart-delivery-images`.

Copy the real D1 database ID into the `[[d1_databases]]` block shown in `wrangler.example.toml`, then add the D1 and R2 blocks to root `wrangler.toml`. Do not use a placeholder ID. The current root config intentionally omits these account-specific binding IDs, so the static Worker preview can build while the API responds with a clear 503 until the bindings are configured.

Apply the schema after D1 has been created:

```bash
npx wrangler d1 execute ss-smart-delivery-db --remote --file=migrations/0001_cloudflare.sql
```

Set these as **runtime secrets/variables** in Worker → Settings → Variables and Secrets:

- `ADMIN_FIREBASE_EMAIL`: the one verified Google account allowed to administer the store.
- `FIREBASE_WEB_API_KEY`: Firebase Web API key used only to verify the existing Google ID token during the transition.
- `ADMIN_USERNAME` and `ADMIN_PASSWORD`: optional initial D1 Admin login; use a strong password.

Do not store passwords or API secrets in GitHub.

## Data migration and safety

The Git repository's tracked JSON files are starter data, not the live Firestore database. This branch cannot import records that have not been exported from the live Firebase project. Before switching the production data source:

1. Export live Firestore collections and the associated customer profiles from Firebase.
2. Import products, orders, categories, coupons, landing pages, banners, settings, payment verification records and customer profiles into D1 in batches.
3. Move product and banner image files to R2 and verify every media URL.
4. Reconcile source/destination record counts and test product edits, checkout, order tracking, Customer login/profile/orders, Admin login, bulk order actions, payments, banners, settings and invoice printing.
5. Only then enable D1/R2 bindings and merge/deploy the production cutover.

Customer Google sign-in currently remains on Firebase Authentication. Firestore is no longer the intended data store in the adapter, but removing the Authentication provider itself requires a separate account migration/reset process and should not invalidate customer accounts.

## Free-plan limits

D1 and R2 are quota-limited free tiers, not unlimited services. Monitor usage before importing or serving a very large catalogue.
