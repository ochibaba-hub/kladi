# KLADI — Security Review (OWASP ASVS 5.0.0 Baseline)

## Controls Implemented
1. **Authentication & Credential Storage**: Passwords hashed via Node `crypto.scryptSync` with per-user 16-byte random salt and compared with `crypto.timingSafeEqual`. No plaintext or weak MD5/SHA hashes.
2. **Session Management**: HMAC-SHA256 signed opaque session tokens stored in memory on the client (never `localStorage`) and/or `HttpOnly; SameSite` cookies (`Secure; SameSite=None; Partitioned` in production). Server maintains revocable hashed session records; password reset revokes all active sessions.
3. **Authorization & RBAC**: Every protected route verifies authentication (`401`) and ownership or admin role (`403`). Cross-user avatar overwrites, order reads, seller edits, and admin endpoints are strictly rejected server-side.
4. **Input Validation**: All API request bodies validated via strict `zod` schemas (exact numeric bounds, hex color regex, ID regex `^[a-zA-Z0-9_\-]{1,128}$`, Kenyan phone regex, safe URL protocol checks).
5. **Payment Webhook Hardening**: `/api/payments/intasend/webhook` validates raw request bytes against `INTASEND_WEBHOOK_SECRET` using HMAC-SHA256 + `timingSafeEqual` and records event SHA-256 hashes to prevent replay attacks.
6. **File Upload Safety**: Validates declared MIME allowlist, file magic bytes (`JPEG`, `PNG`, `WEBP`, `PDF`), size limit (`3.5 MB`), and enforces `path.resolve` + `path.sep` confinement.
7. **Secrets Protection**: `GEMINI_API_KEY`, `INTASEND_SECRET_KEY`, `INTASEND_WEBHOOK_SECRET`, `SMILE_ID_API_KEY`, and `SESSION_SECRET` remain strictly server-side. Zero secrets committed in `.env.example` or client bundles.
8. **XSS & Rendering**: Markdown responses from Gemini render safely through `react-markdown` without `dangerouslySetInnerHTML`.
9. **Rate Limiting**: Per-IP rate limit buckets protect `/api/auth/*`, `/api/stylist/*`, and `/api/orders` checkout routes.
10. **Firestore Security Rules**: Restored `firestore.rules` passes `@firebase/eslint-plugin-security-rules` checks; strict owner isolation, `email_verified` write enforcement, immutable `createdAt`/`ownerId`, exact field allowlists.

## Remaining Production Hardening Steps
- Configure a persistent Redis/database rate limiter for multi-instance Cloud Run deployments.
- Set a strong 64-char random `SESSION_SECRET` in production secrets.
- Configure HTTPS HSTS at the reverse proxy/load balancer edge.
- Move uploaded seller KYC documents from local disk to an encrypted private S3/GCS/Supabase Storage bucket with signed short-lived admin access URLs.
