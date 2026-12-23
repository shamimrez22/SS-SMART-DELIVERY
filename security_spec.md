# Security Specification — SS Smart Delivery Firestore Rules

## Data Invariants
1. Public catalog collections (`/products`, `/landingPages`, `/siteSettings`) are publicly readable so shoppers on any browser or mobile device see live products, landing pages, and notice bars immediately.
2. Only verified admins (`request.auth.token.email_verified == true` matching `shamimrez22@gmail.com` or an existing `/admins/{uid}` document) may create, update, or delete products, landing pages, or site settings.
3. No document ID may exceed 128 characters or contain characters outside `^[a-zA-Z0-9_\-]+$`.
4. All writes enforce strict field allowlists (`hasAll`/`hasOnly` on create, `affectedKeys().hasOnly()` on update) and explicit size limits on every string and array.
5. All `updatedAt` timestamps on write must equal `request.time`.
6. `/admins/{uid}` documents cannot be written or elevated by clients.
7. `/test/connection` supports connectivity checks only (read allowed only to `false` or explicitly scoped; default deny handles unauthorized access).
8. `/customerProfiles/{uid}` is strictly isolated to `request.auth.uid == uid`; `list` and `delete` are denied.
9. `/orders/{orderId}` lets guests (with no `userId`) or signed-in customers (with `userId == request.auth.uid`) create `Pending` orders only. Only the owning UID or a verified admin may read orders, and only a verified admin may update or delete orders.

## Dirty Dozen Adversarial Payloads (All Must Fail with PERMISSION_DENIED)
1. Unauthenticated create on `/products/p-1`.
2. Non-admin verified user create on `/products/p-2`.
3. Spoofed admin email with `email_verified: false` attempting delete on `/products/p-3`.
4. Admin create on `/products/bad$id!` (ID poisoning).
5. Admin create on `/products/p-4` with extra shadow field `{ isAdmin: true }`.
6. Admin create on `/products/p-5` with `price: -50` (negative price).
7. Admin create on `/products/p-6` with client-forged `updatedAt` instead of `request.time`.
8. Admin create on `/products/p-7` with 1MB `name` string (resource poisoning).
9. Admin update on `/landingPages/lp-1` changing immutable `id` or `createdAt`.
10. Non-admin update on `/siteSettings/global` trying to hijack `announcementTopText`.
11. Signed-in user creating `/admins/{uid}` to self-escalate to admin.
12. Signed-in user A reading or updating `/customerProfiles/{userB}` or listing `/customerProfiles`.
13. Guest or signed-in customer creating an order with `status: 'Delivered'` or spoofed `userId`.
14. Non-admin attempting to list all `/orders` or change an order's `status`.
15. Any request touching an undefined collection `/secrets/foo`.
