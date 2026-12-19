# KLADI — Automated Verification & Test Report

Only actually executed checks are recorded below. No unexecuted tests are reported as passed.

## Executed Checks

| Check | Command | Result | Details |
| :--- | :--- | :--- | :--- |
| TypeScript Type Check | `tsc --noEmit` (`lint_applet`) | **PASS** | Completed with 0 errors across client, server, and shared modules. |
| Production Frontend Build | `vite build` (`compile_applet`) | **PASS** | Compiled successfully; `src/assets` copied into `dist/src/assets`. |
| Firestore Security Rules Lint | `npx eslint firestore.rules` | **PASS** | Exited with code 0, zero rule findings. |
| Backend, Security & Commerce Integration Suite | `npm test` (`tsx --test tests/*.test.ts`) | **PASS (4 / 4)** | Ran against isolated temp atomic store in 5.33s. |

## Test Cases Passed (`tests/kladi.test.ts`)
1. **Health Endpoint** (`62.77 ms`): Confirms `status: ok`, `persistence.mode: local_atomic_store`, 4 seeded sample atelier products, and honest integration status array.
2. **Auth Lifecycle & Password Recovery** (`453.41 ms`): Confirms unauthenticated `401` guard, registration, `/api/auth/me`, working `/api/auth/forgot-password` + `/api/auth/reset-password` (replacing legacy HTTP 501), old password rejection (`401`), and new password login (`200`).
3. **Avatar DNA Validation & Ownership** (`167.23 ms`): Confirms out-of-range facial parameters return `400`, valid avatar saves persist, and cross-user overwrite attempts return `403`.
4. **Marketplace, RBAC, Checkout, HMAC Webhook & Payouts** (`287.73 ms`): Confirms non-admin blocked from `/api/admin/overview` (`403`), one-time admin bootstrap (`200` then `409`), seller application + approval, unapproved product hidden publicly (`404`) until moderated (`200`), cart stock check (`409` on overstock), idempotent order creation (duplicate key deduplicated), bad IntaSend HMAC webhook signature rejected (`401`), valid HMAC webhook marks order paid and credits 90% net seller balance (`KES 21,600`), replay webhook deduplicated, and M-Pesa payout deducts balance atomically (`KES 16,600`).

## Not Executed Against Live External Services
- Live Gemini API chat responses (requires runtime `GEMINI_API_KEY`).
- Live IntaSend M-Pesa STK Push / card settlement (blocked pending final website URL onboarding).
- Live Smile ID KYC verification calls.
- Live Supabase/PostgreSQL migration execution and Firebase Hosting/Rules deploy.
- Automated Playwright browser E2E test pass over live WebGL canvas.
