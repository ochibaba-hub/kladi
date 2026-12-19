# KLADI — External Integration Activation Checklist & Launch Status

## Honest Status Classification Matrix

| Component | Implemented | Tested Locally | Tested Against Real External Service | Production Configured | Production Deployed | Notes / Blocker |
| :--- | :---: | :---: | :---: | :---: | :---: | :--- |
| React + Router + Brand UI (`#3A4B41` / `#E6CFA7`) | Yes | Yes | N/A | N/A | No | Ready for build & deploy. |
| Express API + Auth + Password Recovery | Yes | Yes | N/A | No | No | Replaces legacy HTTP 501 with real expiring token flow. |
| Local Atomic Store (`data/kladi_store.json`) | Yes | Yes | N/A | Dev only | No | Switch to Supabase PostgreSQL for multi-instance prod. |
| Supabase / PostgreSQL SQL Migrations | Yes | Schema authored | No | No | No | Apply `/supabase/migrations/0001_kladi_schema.sql`. |
| Firebase Config, Rules & Indexes | Yes | ESLint rules check | No | Existing project ID | No | Deploy `firestore.rules` & `firestore.indexes.json`. |
| Gemini AI Stylist (`gemini-4-hydrogen`) | Yes | Adapter implemented | Requires runtime `GEMINI_API_KEY` | Depends on runtime secret | No | Verified product ID grounding enabled. |
| 3D Parametric Avatar Studio (Three.js) | Yes | Build checked | N/A | N/A | No | All DNA fields & 24 outfit slots interactive locally. |
| **IntaSend Payments (M-Pesa / Card)** | Yes (Sandbox adapter) | Yes (HMAC webhook + idempotency) | **No** | **No** | **No** | **BLOCKER**: Live onboarding requires KLADI's final production website URL. |
| **Smile ID Seller KYC** | Yes (Adapter + manual queue) | Yes (Upload + admin review) | No | No | No | Set `SMILE_ID_PARTNER_ID` & `SMILE_ID_API_KEY`. |
| **M-Pesa Seller Payouts** | Yes (Ledger + idempotency) | Yes | No | No | No | Live disbursement requires IntaSend B2C / M-Pesa Daraja credentials. |
| **Photo-to-3D Reconstruction** | Interface & disclosure | Yes | No | No | No | Requires external reconstruction API (`PHOTO_TO_3D_PROVIDER_URL`). |
| **Photographic Virtual Try-On** | Interface & disclosure | Yes | No | No | No | Requires external VTON provider (`TRY_ON_PROVIDER_URL`). |
| **Weather Context API** | Yes (Optional adapter) | Graceful fallback | No | No | No | Set `WEATHER_API_KEY` for live forecasts. |
| **External Commercial Product Feed** | Yes (Honest empty state) | Yes | No | No | No | Set `EXTERNAL_FEED_URL` & `EXTERNAL_FEED_API_KEY`. |
| **Transactional Email (SMTP)** | Yes (Token lifecycle) | Local dev token flow | No | No | No | Set `SMTP_HOST`, `SMTP_USER`, `SMTP_PASS`, `EMAIL_FROM`. |

## Launch Activation Checklist
1. Purchase/finalize KLADI production domain with HTTPS.
2. Complete **IntaSend** business onboarding using that final website URL; add `INTASEND_PUBLISHABLE_KEY`, `INTASEND_SECRET_KEY`, `INTASEND_WEBHOOK_SECRET`, and switch `INTASEND_ENV=live`.
3. Provision **Supabase PostgreSQL**, apply `0001_kladi_schema.sql`, and migrate data adapter to pooled Postgres queries.
4. Configure **Smile ID** sandbox → live KYC credentials and move KYC document storage to encrypted private object storage.
5. Configure **SMTP** provider (Postmark/Resend/SES) so password resets and receipts deliver to real inboxes.
6. Set `GEMINI_API_KEY`, `SESSION_SECRET` (64 random hex chars), and `ADMIN_EMAIL` / `ADMIN_PASSCODE` in production secrets.
7. Optionally connect Weather, Photo-to-3D, Virtual Try-On, and commercial product feed APIs.
