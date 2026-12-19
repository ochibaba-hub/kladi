# KLADI — Backend API Documentation

Base URL: `/api` (all JSON responses, strict `zod` validation, `Authorization: Bearer <token>` or `HttpOnly` session cookie).

## System
- `GET /api/health` — Returns service health, persistence mode (`local_atomic_store` or `supabase_postgres`), published product count, and integration readiness array.
- `GET /api/uploads/products/:filename` — Serves validated seller product images with path confinement.

## Authentication & Password Recovery
- `POST /api/auth/register` — `{ email, password, displayName, phoneKe? }` → `201 { user, token }`.
- `POST /api/auth/login` — `{ email, password }` → `200 { user, token }`.
- `POST /api/auth/logout` — Revokes session token and clears session cookie.
- `GET /api/auth/me` — Auth required. Returns current user, seller status, bag count, unread notification count.
- `POST /api/auth/verify-email` — Auth required. Marks email verified locally (configure SMTP for production links).
- `POST /api/auth/forgot-password` — `{ email }` → issues 30-min single-use hashed token (returns `localResetToken` only in non-production without SMTP).
- `POST /api/auth/reset-password` — `{ token, newPassword }` → updates scrypt password hash & revokes active sessions.
- `POST /api/auth/change-password` — Auth required. Verifies current password before updating.
- `DELETE /api/auth/delete-account` — Auth required. Deletes user, profile, preferences, conversations, avatars, outfits, wishlist, cart, notifications.
- `GET /api/auth/admin-bootstrap-status` — Reports whether an admin account already exists.
- `POST /api/auth/admin-bootstrap` — Auth required. One-time atomic claim when zero admins exist (returns `409` afterwards).

## Profile, Preferences & Notifications
- `GET /api/profile`, `PATCH /api/profile`
- `GET /api/preferences`, `PATCH /api/preferences`
- `GET /api/notifications`, `PATCH /api/notifications/read-all`

## AI Stylist (Server-side Gemini `gemini-4-hydrogen`)
- `GET /api/stylist/config`, `PATCH /api/stylist/config` — Name, personality, tone, language (`en` | `sw`), climate city.
- `GET /api/stylist/conversations`
- `GET /api/stylist/conversations/:id`
- `PATCH /api/stylist/conversations/:id` — Rename or bookmark.
- `DELETE /api/stylist/conversations/:id`
- `POST /api/stylist/chat` — Supports `incognito`, optional JPEG/PNG/WebP image attachment, English & Kiswahili; returns prose + strictly verified `recommendedProducts`.
- `POST /api/stylist/analyze-photo` — Honest styling analysis of uploaded photo (never claims 3D mesh reconstruction).

## 3D Avatar Studio
- `GET /api/avatar/capabilities` — Honest status disclosures for Photo-to-3D and Virtual Try-On adapters.
- `GET /api/avatars`, `POST /api/avatars`, `DELETE /api/avatars/:id`
- `GET /api/outfits`, `POST /api/outfits`, `DELETE /api/outfits/:id`

## Marketplace, Wishlist, Cart & Orders
- `GET /api/products` — Query params: `q`, `category`, `color`, `size`, `minPrice`, `maxPrice`, `sort`. Strictly returns `approved` products only.
- `GET /api/products/:id` — Product detail + published reviews.
- `POST /api/products/:id/reviews` — Auth required.
- `GET /api/external-feed` — Returns honest empty state when `EXTERNAL_FEED_URL` is unconfigured.
- `GET /api/wishlist`, `POST /api/wishlist/:productId`
- `GET /api/recently-viewed`, `POST /api/recently-viewed/:productId`
- `GET /api/cart`, `POST /api/cart`, `PATCH /api/cart/:itemId`, `DELETE /api/cart/:itemId`
- `GET /api/orders`, `GET /api/orders/:id`
- `POST /api/orders` — Atomic stock deduction + idempotency key deduplication + IntaSend sandbox/live payment initiation.
- `POST /api/orders/:id/cancel` — Cancels unpaid pending order and restores stock.
- `POST /api/orders/:id/refund` — Opens refund request for paid orders.

## IntaSend Payments
- `GET /api/payments/intasend/status/:ref`
- `POST /api/payments/intasend/webhook` — Verifies raw-body HMAC-SHA256 (`X-IntaSend-Signature`) via `timingSafeEqual`; deduplicates replays; credits seller net balance (90% after 10% commission).

## Seller Hub
- `GET /api/seller/me`
- `POST /api/seller/apply`
- `POST /api/seller/verification` — Uploads KYC doc (`national_id` | `passport` | `business_cert`) via magic-byte validation to Smile ID adapter / manual review queue.
- `POST /api/seller/products`, `PATCH /api/seller/products/:id`, `DELETE /api/seller/products/:id`
- `PATCH /api/seller/orders/:orderId/fulfilment` — `packed` | `shipped` | `delivered`.
- `POST /api/seller/payout-destinations` — Saves masked M-Pesa / Kenyan bank destination.
- `POST /api/seller/payouts` — Idempotent payout request deducting `availableBalanceKes` atomically.

## Admin Console (RBAC: `role === 'admin'`)
- `GET /api/admin/overview`
- `PATCH /api/admin/sellers/:id/review` (`approved` | `rejected` | `suspended`)
- `PATCH /api/admin/verifications/:id/review` (`verified` | `rejected`)
- `PATCH /api/admin/products/:id/moderate` (`approved` | `rejected` | `archived`)
- `PATCH /api/admin/refunds/:id/resolve` (`approved` | `rejected`)
- `PATCH /api/admin/payouts/:id/resolve` (`approved` | `paid` | `rejected`)
