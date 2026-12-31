# KLADI Commerce, Buyer Protection, Escrow Readiness & Delivery Guide

This guide documents KLADI's implemented marketplace commerce architecture (KES / KSh), commission rules, seller-managed manual delivery workflow, buyer-protection controls, and external activation checklist.

> **Important Status**: All payment, escrow/conditional holding, and future delivery provider keys are intentionally **blank**. The system runs strictly in `sandbox` simulation mode (`ENABLE_LIVE_PAYMENTS=false`, `ENABLE_ESCROW_RELEASE=false`, `ENABLE_SELLER_PAYOUTS=false`). Simulated holds, payments, and payouts must never be described as real safeguarded funds or real bank/M-Pesa transfers.

---

## 1. Safety Flags & Environment Variables

See `.env.example` for placeholders (leave blank until contracted providers approve access):

| Variable | Default / Sandbox Value | Purpose |
| --- | --- | --- |
| `PAYMENT_ENVIRONMENT` | `sandbox` | `'sandbox'` or `'live'` |
| `ENABLE_LIVE_PAYMENTS` | `false` | Master gate for live payment collection |
| `ENABLE_ESCROW_RELEASE` | `false` | Master gate for live escrow release |
| `ENABLE_SELLER_PAYOUTS` | `false` | Master gate for live seller disbursements |
| `MPESA_CONSUMER_KEY`, `MPESA_CONSUMER_SECRET`, `MPESA_SHORTCODE`, `MPESA_PASSKEY`, `MPESA_CALLBACK_SECRET` | blank | Safaricom Daraja STK Push |
| `INTASEND_API_KEY`, `INTASEND_PUBLISHABLE_KEY`, `INTASEND_WEBHOOK_SECRET` | blank | IntaSend checkout & HMAC webhook verification |
| `ESCROW_PROVIDER`, `ESCROW_API_KEY`, `ESCROW_API_SECRET`, `ESCROW_WEBHOOK_SECRET` | blank | Contracted escrow / conditional holding partner |
| `DELIVERY_PROVIDER`, `DELIVERY_API_KEY`, `DELIVERY_API_SECRET` | blank | Future KLADI delivery network adapter |

Live flags remain locked to `false` on the server unless explicitly set to `"true"` **and** required credentials are non-blank.

---

## 2. Commission & Revenue Math (Default 5%)

- **Default KLADI commission**: **5% on product subtotal only**.
- **Excluded from commission**: Delivery fees and any disclosed taxes.
- **Buyer fees**: Buyers pay **KSh 0** extra KLADI commission.
- **Example (single item, KSh 3,000 + KSh 250 delivery)**:
  - Buyer pays: `KSh 3,250`
  - KLADI 5% commission: `KSh 150` (`3,000 × 0.05`)
  - Seller expected product earnings: `KSh 2,850` (`3,000 - 150`)
  - Delivery fee (separate, excluded from fee): `KSh 250`
- **Refunds**: Full refunds reverse 100% of the recorded commission. Partial refunds reverse proportional commission (`Math.round(refundProductAmount × snapshotRate)`).
- **Rate snapshots**: Every sub-order snapshots `commissionRate` at checkout so future admin rate changes only affect new orders.

---

## 3. Multi-Seller Orders & Conditional Holding

1. Checkout (`POST /api/orders`) splits cart items by `sellerId` into independent `SellerSubOrder` records (`KLD-...-S1`, `KLD-...-S2`, etc.).
2. Each sub-order has its own:
   - product subtotal, 5% commission, and separate delivery fee
   - acceptance deadline (default 24h) and dispatch deadline (default 72h)
   - manual delivery record and single-use 6-digit Delivery OTP
   - escrow holding status (`awaiting_payment`, `secured`, `disputed`, `released`, `refunded`, `cancelled`)
3. Verified payments (`POST /api/payments/mpesa/callback`, `POST /api/payments/intasend/webhook`, or sandbox `POST /api/payments/sandbox/simulate`) place funds into conditional holding (`availableBalanceKes` is **not** credited until release).
4. Disputes freeze **only** the disputed sub-order. Unrelated sellers in the same parent order continue fulfilling and receiving releases independently.

---

## 4. Seller-Managed Manual Delivery (Launch Model)

Initial launch uses **seller-managed delivery** (`boda_boda`, `local_driver`, `courier`, `self_delivery`, `customer_collection`). KLADI does **not** fabricate live GPS tracking.

1. Sellers configure delivery zones, default fee, estimated window, and pickup availability in **Seller Hub → Manual Delivery Settings** (`PUT /api/seller/delivery-config`).
2. Sellers see **only** paid/actionable sub-orders (`GET /api/seller/orders`).
3. Workflow actions (`POST /api/seller/sub-orders/:id/action`):
   - `accept` / `reject` (rejection restores stock, reverses commission, records refund ledger entries)
   - `pack` / `ready_for_collection`
   - `dispatch` (records rider name/phone, courier, tracking number, estimated date, notes)
4. Upon handover, the seller enters the buyer's 6-digit OTP (`POST /api/seller/sub-orders/:id/verify-otp`).
   - OTPs are stored as salted SHA-256 hashes, expire after 48h, lock after 5 failed attempts, and are single-use.
   - Sellers can **never** read buyer OTPs (`GET /api/orders/:orderId/sub-orders/:subOrderId/otp` returns `403` for sellers).
5. Successful OTP verification marks the shipment `delivered` and starts the **24-hour inspection window**.
6. A future adapter interface (`getDeliveryAdapter('kladi_fleet')`) is ready for when KLADI adds its own courier network.

---

## 5. Buyer Protection, Disputes & Admin Reporting

- **In-app OTP fallback**: Buyers retrieve their private Delivery OTP in **Orders & Tracking**.
- **Confirm receipt**: Buyers can confirm satisfaction to release only that seller's eligible funds (`POST /api/orders/:orderId/sub-orders/:subOrderId/confirm-receipt`).
- **Overdue escalation**: `POST /api/admin/sub-orders/check-deadlines` flags missed acceptance/dispatch deadlines without ever auto-releasing seller funds.
- **Disputes**: Buyers submit a category, description, and evidence (`POST /api/disputes`). Sellers may reply (`POST /api/disputes/:id/evidence`). Admins resolve (`PATCH /api/admin/disputes/:id/resolve`) via `full_refund`, `partial_refund`, `release_seller_payout`, `return_and_refund`, or `further_investigation`.
- **Financial overview**: **Admin Console** (`GET /api/admin/finance`) separates GMV from completed sales, net KLADI revenue, pending commission, held awaiting delivery, under dispute, seller payables, completed payouts, refunds, and delivery fees.
- **CSV Export**: `GET /api/admin/finance/export.csv` exports the immutable ledger with spreadsheet formula neutralization.

---

## 6. Pending External Approvals Checklist

- [ ] Safaricom Daraja live shortcode, passkey, HTTPS callback URL, and `MPESA_CALLBACK_SECRET`
- [ ] IntaSend business account verification and webhook secret
- [ ] Licensed Kenyan escrow / conditional holding partner agreement & API keys
- [ ] SMS provider credentials for Delivery OTP delivery (in-app fallback active today)
- [ ] Optional PostgreSQL / Supabase deployment of `/supabase/migrations/0002_kladi_commerce_escrow_delivery.sql`
