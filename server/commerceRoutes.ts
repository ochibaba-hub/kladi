import crypto from 'crypto';
import type { Express, NextFunction, Request, Response } from 'express';
import {
  deliveryOtpVerifySchema,
  deliveryQuoteSchema,
  disputeCreateSchema,
  disputeEvidenceSchema,
  disputeResolveSchema,
  platformSettingsUpdateSchema,
  sandboxPaymentSimulateSchema,
  sellerDeliveryConfigSchema,
  subOrderActionSchema,
} from '../src/shared/validation.ts';
import type {
  DeliveryRecord,
  DisputeRecord,
  EscrowHoldRecord,
  SellerDeliveryConfig,
  SellerSubOrder,
} from '../src/shared/types.ts';
import { verifyHmacSignature } from './security.ts';
import { appendAuditLog, pushNotification, store, type KladiDatabase, type StoredUser } from './storage.ts';
import {
  appendLedgerEntry,
  buildAdminFinancialSummary,
  calculateCommissionBreakdown,
  calculateRefundCommission,
  calculateSellerDeliveryFee,
  createEscrowAdapter,
  DEFAULT_COMMISSION_RATE,
  generateDeliveryOtp,
  getCommerceConfig,
  getDeliveryAdapter,
  MAX_OTP_ATTEMPTS,
  verifyOtpHash,
} from './commerce.ts';

function csvSafeCell(value: unknown): string {
  const s = String(value ?? '');
  const neutralized = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return `"${neutralized.replace(/"/g, '""')}"`;
}

function getSellerForUser(db: KladiDatabase, userId: string) {
  return db.sellers.find((s) => s.userId === userId);
}

/**
 * Shared atomic helper that confirms payment for an order, secures funds inside
 * the provider-independent escrow adapter (simulated in sandbox), generates
 * per-seller Delivery OTPs (NEVER exposed to sellers), records auditable ledger
 * entries, and notifies each seller only about their own sub-order.
 */
export function applyVerifiedOrderPayment(
  db: KladiDatabase,
  params: {
    orderId: string;
    providerRef: string;
    receiptRef?: string | null;
    isSimulated: boolean;
    actorRole: string;
  }
): { updated: boolean; subOrdersUpdated: number } {
  const order = db.orders.find((o) => o.id === params.orderId);
  if (!order) return { updated: false, subOrdersUpdated: 0 };

  const payment = db.payments.find((p) => p.orderId === order.id);
  const now = new Date().toISOString();
  const settings = db.platformSettings;
  const acceptanceMs = (settings?.sellerAcceptanceDeadlineHours ?? 24) * 3600_000;
  const dispatchMs = (settings?.sellerDispatchDeadlineHours ?? 72) * 3600_000;
  const otpExpiryMs = (settings?.deliveryOtpExpiryHours ?? 48) * 3600_000;

  if (payment && (payment.status === 'completed' || payment.status === 'secured' || payment.status === 'paid')) {
    return { updated: false, subOrdersUpdated: 0 };
  }

  if (payment) {
    payment.status = 'secured';
    payment.verificationStatus = 'verified';
    payment.holdingStatus = 'secured';
    payment.refundStatus = 'none';
    payment.isSimulated = params.isSimulated;
    payment.paidAt = now;
    if (params.receiptRef) payment.mpesaReceiptNumber = params.receiptRef;
    payment.updatedAt = now;
  }

  order.status = 'paid';
  order.isSandbox = params.isSimulated;
  order.updatedAt = now;

  const subOrders = db.sellerSubOrders.filter((so) => so.orderId === order.id);
  let count = 0;

  for (const so of subOrders) {
    if (so.status !== 'pending_payment') continue;
    so.status = 'paid';
    so.paymentStatus = 'secured';
    so.holdingStatus = 'secured';
    so.isSimulated = params.isSimulated;
    so.acceptanceDeadlineAt = new Date(Date.now() + acceptanceMs).toISOString();
    so.dispatchDeadlineAt = new Date(Date.now() + dispatchMs).toISOString();
    so.escrowHoldRef = params.isSimulated
      ? `SIM-HOLD-${so.id.slice(-6).toUpperCase()}`
      : `ESC-HOLD-${params.providerRef.slice(-8).toUpperCase()}`;
    so.updatedAt = now;

    // Record conditional holding entry (honestly marked simulated until provider contracted)
    const hold: EscrowHoldRecord = {
      id: `hold_${crypto.randomBytes(6).toString('hex')}`,
      orderId: order.id,
      subOrderId: so.id,
      provider: params.isSimulated ? 'sandbox_holding_simulation' : process.env.ESCROW_PROVIDER || 'external_escrow',
      providerRef: so.escrowHoldRef,
      amountKes: so.totalKes,
      currency: 'KES',
      status: 'secured',
      isSimulated: params.isSimulated,
      createdAt: now,
      updatedAt: now,
    };
    db.escrowHolds.unshift(hold);

    // Auditable ledger entries: product sale, KLADI 5% commission, delivery fee (separate!), seller payable (held)
    appendLedgerEntry(db, {
      orderId: order.id,
      subOrderId: so.id,
      sellerId: so.sellerId,
      buyerId: order.buyerId,
      type: 'product_sale',
      direction: 'credit',
      amountKes: so.subtotalKes,
      description: `Product sale held for ${so.subOrderNumber}`,
      reference: params.providerRef,
      isSimulated: params.isSimulated,
    });
    appendLedgerEntry(db, {
      orderId: order.id,
      subOrderId: so.id,
      sellerId: so.sellerId,
      buyerId: order.buyerId,
      type: 'kladi_commission',
      direction: 'credit',
      amountKes: so.commissionKes,
      description: `Pending KLADI ${(so.commissionRate * 100).toFixed(1)}% commission (product subtotal only) for ${so.subOrderNumber}`,
      reference: params.providerRef,
      isSimulated: params.isSimulated,
    });
    if (so.deliveryFeeKes > 0) {
      appendLedgerEntry(db, {
        orderId: order.id,
        subOrderId: so.id,
        sellerId: so.sellerId,
        buyerId: order.buyerId,
        type: 'delivery_fee',
        direction: 'credit',
        amountKes: so.deliveryFeeKes,
        description: `Separate delivery fee (excluded from commission) for ${so.subOrderNumber}`,
        reference: params.providerRef,
        isSimulated: params.isSimulated,
      });
    }
    appendLedgerEntry(db, {
      orderId: order.id,
      subOrderId: so.id,
      sellerId: so.sellerId,
      buyerId: order.buyerId,
      type: 'seller_payable',
      direction: 'credit',
      amountKes: so.sellerEarningsKes,
      description: `Seller payable earnings held until delivery verification (${so.subOrderNumber})`,
      reference: so.escrowHoldRef,
      isSimulated: params.isSimulated,
    });

    // Generate cryptographically secure single-use Delivery OTP (buyer-only!)
    const generated = generateDeliveryOtp();
    db.deliveryOtps.unshift({
      id: `otp_${crypto.randomBytes(6).toString('hex')}`,
      subOrderId: so.id,
      buyerId: order.buyerId,
      otpSalt: generated.salt,
      otpHash: generated.hash,
      buyerPlainOtpForInApp: generated.otp, // In-app fallback when SMS provider unconfigured
      attempts: 0,
      maxAttempts: MAX_OTP_ATTEMPTS,
      expiresAt: new Date(Date.now() + otpExpiryMs).toISOString(),
      usedAt: null,
      createdAt: now,
    });

    // Notify ONLY this seller about their own paid sub-order
    const seller = db.sellers.find((s) => s.id === so.sellerId);
    if (seller && seller.userId !== 'system_sample_catalogue') {
      pushNotification(
        db,
        seller.userId,
        `New paid order: ${so.subOrderNumber}`,
        `Accept within ${settings?.sellerAcceptanceDeadlineHours ?? 24}h and arrange delivery. Expected product earnings: KES ${so.sellerEarningsKes.toLocaleString('en-KE')} (after ${(so.commissionRate * 100).toFixed(1)}% fee).`,
        'order',
        '/seller'
      );
    }

    count += 1;
  }

  pushNotification(
    db,
    order.buyerId,
    `Payment verified for ${order.orderNumber}`,
    params.isSimulated
      ? 'Sandbox payment verified. Delivery OTP is now available in Orders (no real funds held — provider activation pending).'
      : 'Payment confirmed. Your seller(s) have been notified and your Delivery OTP is ready in Orders.',
    'order',
    '/orders'
  );

  appendAuditLog(db, {
    actorUserId: null,
    actorRole: params.actorRole,
    action: params.isSimulated ? 'SANDBOX_PAYMENT_SECURED' : 'PAYMENT_SECURED',
    entityType: 'order',
    entityId: order.id,
    metadata: { providerRef: params.providerRef, subOrdersUpdated: count, isSimulated: params.isSimulated },
  });

  return { updated: true, subOrdersUpdated: count };
}

/**
 * Releases ONE seller sub-order's held funds (if no active dispute exists!).
 * Credits seller.availableBalanceKes with sellerEarningsKes + deliveryFeeKes.
 */
export function releaseSubOrderFunds(
  db: KladiDatabase,
  subOrder: SellerSubOrder,
  actorUserId: string | null,
  actorRole: string,
  reason: string
): boolean {
  if (subOrder.holdingStatus === 'released' || subOrder.status === 'completed') {
    return false;
  }
  const hasOpenDispute = db.disputes.some(
    (d) =>
      d.subOrderId === subOrder.id &&
      (d.status === 'open' || d.status === 'under_review')
  );
  if (hasOpenDispute || subOrder.holdingStatus === 'disputed' || subOrder.status === 'disputed') {
    return false;
  }

  const now = new Date().toISOString();
  const netProductEarnings = Math.max(0, subOrder.sellerEarningsKes - Math.max(0, subOrder.refundedProductAmountKes - subOrder.refundedCommissionKes));
  const netDeliveryFee = Math.max(0, subOrder.deliveryFeeKes - subOrder.refundedDeliveryFeeKes);
  const totalSellerCredit = netProductEarnings + netDeliveryFee;

  subOrder.holdingStatus = 'released';
  subOrder.paymentStatus = 'released';
  subOrder.status = 'completed';
  subOrder.releasedAt = now;
  subOrder.updatedAt = now;

  const hold = db.escrowHolds.find((h) => h.subOrderId === subOrder.id);
  if (hold) {
    hold.status = 'released';
    hold.updatedAt = now;
  }

  const seller = db.sellers.find((s) => s.id === subOrder.sellerId);
  if (seller) {
    seller.availableBalanceKes += totalSellerCredit;
    seller.updatedAt = now;
    if (seller.userId !== 'system_sample_catalogue') {
      pushNotification(
        db,
        seller.userId,
        `Funds released: ${subOrder.subOrderNumber}`,
        `KES ${totalSellerCredit.toLocaleString('en-KE')} added to your available balance (${reason}).`,
        'payout',
        '/seller'
      );
    }
  }

  // Update parent order status if all sibling sub-orders are completed/refunded/cancelled
  const siblings = db.sellerSubOrders.filter((s) => s.orderId === subOrder.orderId);
  const parent = db.orders.find((o) => o.id === subOrder.orderId);
  if (parent && siblings.every((s) => ['completed', 'refunded', 'cancelled', 'rejected'].includes(s.status))) {
    parent.status = siblings.some((s) => s.status === 'completed') ? 'completed' : 'refunded';
    parent.updatedAt = now;
  }

  appendLedgerEntry(db, {
    orderId: subOrder.orderId,
    subOrderId: subOrder.id,
    sellerId: subOrder.sellerId,
    buyerId: subOrder.buyerId,
    type: 'adjustment',
    direction: 'credit',
    amountKes: totalSellerCredit,
    description: `Conditional release to seller balance (${reason}) — ${subOrder.subOrderNumber}`,
    reference: subOrder.escrowHoldRef,
    isSimulated: subOrder.isSimulated || !getCommerceConfig().enableEscrowRelease,
  });

  appendAuditLog(db, {
    actorUserId,
    actorRole,
    action: 'SUBORDER_FUNDS_RELEASED',
    entityType: 'sub_order',
    entityId: subOrder.id,
    metadata: { totalSellerCredit, reason, isSimulated: !getCommerceConfig().enableEscrowRelease },
  });

  return true;
}

export function registerCommerceRoutes(
  app: Express,
  deps: {
    requireAuth: (req: Request, res: Response, next: NextFunction) => void;
    requireAdmin: (req: Request, res: Response, next: NextFunction) => void;
  }
) {
  const { requireAuth, requireAdmin } = deps;

  // ---------------------------------------------------------------------------
  // Public Commerce Readiness Status (no secrets!)
  // ---------------------------------------------------------------------------
  app.get('/api/commerce/status', (_req, res) => {
    const db = store.getState();
    const cfg = getCommerceConfig();
    const deliveryAdapter = getDeliveryAdapter('seller_manual');
    const escrowAdapter = createEscrowAdapter();

    res.json({
      currency: 'KES',
      commissionRate: db.platformSettings?.commissionRate ?? DEFAULT_COMMISSION_RATE,
      commissionNote: 'Default 5% commission applies to product subtotal only. Delivery fees and disclosed taxes are excluded.',
      paymentEnvironment: cfg.paymentEnvironment,
      enableLivePayments: cfg.enableLivePayments,
      enableEscrowRelease: cfg.enableEscrowRelease,
      enableSellerPayouts: cfg.enableSellerPayouts,
      intasendConfigured: cfg.intasendConfigured,
      escrow: {
        configured: escrowAdapter.isRealEscrowConfigured,
        provider: escrowAdapter.providerName,
        activationPending: cfg.escrowActivationPending,
        note: cfg.escrowActivationPending
          ? 'External escrow / conditional holding provider approval is pending. Sandbox mode simulates holding without claiming real safeguarded funds.'
          : `Connected to contracted holding provider (${escrowAdapter.providerName}).`,
      },
      delivery: deliveryAdapter,
      livePaymentsBlockedReason: cfg.livePaymentsBlockedReason,
      settings: db.platformSettings,
    });
  });

  // ---------------------------------------------------------------------------
  // Checkout Multi-Seller Quote (exact per-seller subtotal & delivery fee)
  // ---------------------------------------------------------------------------
  app.post('/api/checkout/quote', requireAuth, (req, res) => {
    const parsed = deliveryQuoteSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Provide delivery county.' });
      return;
    }
    const db = store.getState();
    const cartRows = db.cartItems.filter((c) => c.userId === req.authUser!.id);
    if (cartRows.length === 0) {
      res.json({ groups: [], subtotalKes: 0, totalDeliveryFeeKes: 0, taxKes: 0, totalPayableKes: 0 });
      return;
    }

    const bySeller = new Map<string, { sellerId: string; sellerShopName: string; subtotalKes: number; itemCount: number }>();
    for (const row of cartRows) {
      const prod = db.products.find((p) => p.id === row.productId && p.status === 'approved');
      if (!prod) continue;
      const existing = bySeller.get(prod.sellerId) || {
        sellerId: prod.sellerId,
        sellerShopName: prod.sellerShopName,
        subtotalKes: 0,
        itemCount: 0,
      };
      existing.subtotalKes += prod.priceKes * row.quantity;
      existing.itemCount += row.quantity;
      bySeller.set(prod.sellerId, existing);
    }

    let subtotalKes = 0;
    let totalDeliveryFeeKes = 0;
    const groups = Array.from(bySeller.values()).map((g) => {
      const deliveryConfig = db.sellerDeliveryConfigs.find((dc) => dc.sellerId === g.sellerId);
      const delivery = calculateSellerDeliveryFee({
        deliveryConfig,
        county: parsed.data.county,
        town: parsed.data.town,
        settings: db.platformSettings,
      });
      subtotalKes += g.subtotalKes;
      totalDeliveryFeeKes += delivery.feeKes;
      return {
        ...g,
        deliveryFeeKes: delivery.feeKes,
        estimatedDelivery: delivery.estimatedWindow,
        deliveryMode: delivery.mode,
      };
    });

    res.json({
      groups,
      subtotalKes,
      totalDeliveryFeeKes,
      taxKes: 0,
      totalPayableKes: subtotalKes + totalDeliveryFeeKes,
      buyerCommissionKes: 0,
      currency: 'KES',
    });
  });

  // ---------------------------------------------------------------------------
  // Sandbox Payment Simulation (Strictly disabled when live payments active!)
  // ---------------------------------------------------------------------------
  app.post('/api/payments/sandbox/simulate', requireAuth, async (req, res) => {
    const cfg = getCommerceConfig();
    if (cfg.enableLivePayments) {
      res.status(403).json({
        error: 'Sandbox payment simulation is disabled while live payments are active.',
      });
      return;
    }

    const parsed = sandboxPaymentSimulateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid simulation request.' });
      return;
    }

    const result = await store.mutate((db) => {
      const order = db.orders.find((o) => o.id === parsed.data.orderId);
      if (!order) return { status: 404, body: { error: 'Order not found.' } };
      if (order.buyerId !== req.authUser!.id && req.authUser!.role !== 'admin') {
        return { status: 403, body: { error: 'Forbidden.' } };
      }

      const payment = db.payments.find((p) => p.orderId === order.id);
      const providerRef = payment?.providerRef || `SANDBOX-MOCK-${order.orderNumber}`;

      if (parsed.data.outcome === 'failed') {
        if (payment && !['secured', 'completed', 'paid', 'released'].includes(payment.status)) {
          payment.status = 'failed';
          payment.verificationStatus = 'failed';
          payment.isSimulated = true;
          payment.updatedAt = new Date().toISOString();
        }
        appendAuditLog(db, {
          actorUserId: req.authUser!.id,
          actorRole: req.authUser!.role,
          action: 'SANDBOX_PAYMENT_FAILED',
          entityType: 'order',
          entityId: order.id,
        });
        return {
          status: 200,
          body: {
            simulated: true,
            outcome: 'failed',
            note: 'Simulated failed payment. Order was NOT sent to sellers.',
            orderStatus: order.status,
          },
        };
      }

      const applied = applyVerifiedOrderPayment(db, {
        orderId: order.id,
        providerRef,
        receiptRef: parsed.data.receiptRef || `SBX-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
        isSimulated: true,
        actorRole: 'sandbox_simulator',
      });

      return {
        status: 200,
        body: {
          simulated: true,
          outcome: 'paid',
          deduplicated: !applied.updated,
          subOrdersUpdated: applied.subOrdersUpdated,
          note: 'Simulated sandbox payment verified. No real funds were charged or placed in real escrow.',
          orderStatus: order.status,
        },
      };
    });

    res.status(result.status).json(result.body);
  });

  // ---------------------------------------------------------------------------
  // Signed IntaSend Webhook (honestly returns 503 if secret is blank)
  // ---------------------------------------------------------------------------
  app.post('/api/payments/intasend/webhook', async (req, res) => {
    const secret = process.env.INTASEND_WEBHOOK_SECRET?.trim() || '';
    if (!secret) {
      res.status(503).json({
        error: 'IntaSend webhook secret (INTASEND_WEBHOOK_SECRET) is not configured yet.',
      });
      return;
    }
    const rawBody = req.rawBody || Buffer.from(JSON.stringify(req.body || {}));
    const sig = req.headers['x-intasend-signature'] as string | undefined;
    if (!verifyHmacSignature(rawBody, sig, secret)) {
      res.status(401).json({ error: 'Invalid IntaSend webhook signature.' });
      return;
    }

    const eventHash = crypto.createHash('sha256').update(rawBody).digest('hex');
    const invoiceId = String(req.body?.invoice_id || req.body?.providerRef || '').trim();
    const state = String(req.body?.state || '').toUpperCase();

    const outcome = await store.mutate((db) => {
      if (db.webhookEvents.some((e) => e.eventHash === eventHash)) {
        return { deduplicated: true, updated: false };
      }
      db.webhookEvents.unshift({
        id: `wh_${crypto.randomBytes(6).toString('hex')}`,
        eventHash,
        providerRef: invoiceId || 'intasend',
        processedAt: new Date().toISOString(),
      });
      const payment = db.payments.find((p) => p.providerRef === invoiceId);
      if (!payment) return { deduplicated: false, updated: false };
      if (state === 'COMPLETE') {
        const applied = applyVerifiedOrderPayment(db, {
          orderId: payment.orderId,
          providerRef: invoiceId,
          receiptRef: String(req.body?.mpesa_reference || invoiceId),
          isSimulated: !getCommerceConfig().enableLivePayments,
          actorRole: 'intasend_webhook',
        });
        return { deduplicated: false, updated: applied.updated };
      }
      if (state === 'FAILED') {
        payment.status = 'failed';
        payment.verificationStatus = 'failed';
        payment.updatedAt = new Date().toISOString();
        return { deduplicated: false, updated: true };
      }
      return { deduplicated: false, updated: false };
    });

    res.json({ received: true, ...outcome });
  });

  // ---------------------------------------------------------------------------
  // Seller Manual Delivery Settings
  // ---------------------------------------------------------------------------
  app.get('/api/seller/delivery-config', requireAuth, (req, res) => {
    const db = store.getState();
    const seller = getSellerForUser(db, req.authUser!.id);
    if (!seller) {
      res.status(404).json({ error: 'Seller account not found.' });
      return;
    }
    const existing = db.sellerDeliveryConfigs.find((c) => c.sellerId === seller.id);
    res.json({
      config: existing || {
        sellerId: seller.id,
        countiesServed: ['Nairobi'],
        zones: [
          { county: 'Nairobi', townOrZone: 'CBD / Westlands', feeKes: 250, estimatedDays: 'Same-day / next-day' },
        ],
        defaultFeeKes: 450,
        sameDayAvailable: false,
        nextDayAvailable: true,
        collectionAvailable: false,
        collectionInstructions: '',
        estimatedDeliveryTime: '1–3 business days',
        updatedAt: new Date().toISOString(),
      },
    });
  });

  app.put('/api/seller/delivery-config', requireAuth, async (req, res) => {
    const parsed = sellerDeliveryConfigSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid delivery settings.' });
      return;
    }
    const saved = await store.mutate((db) => {
      const seller = getSellerForUser(db, req.authUser!.id);
      if (!seller) return null;
      const record: SellerDeliveryConfig = {
        sellerId: seller.id,
        ...parsed.data,
        updatedAt: new Date().toISOString(),
      };
      const idx = db.sellerDeliveryConfigs.findIndex((c) => c.sellerId === seller.id);
      if (idx >= 0) db.sellerDeliveryConfigs[idx] = record;
      else db.sellerDeliveryConfigs.push(record);
      return record;
    });
    if (!saved) {
      res.status(404).json({ error: 'Seller account not found.' });
      return;
    }
    res.json({ config: saved });
  });

  // ---------------------------------------------------------------------------
  // Seller Sub-Orders (Strictly isolated per seller — NO buyer OTP exposed!)
  // ---------------------------------------------------------------------------
  app.get('/api/seller/orders', requireAuth, (req, res) => {
    const db = store.getState();
    const seller = getSellerForUser(db, req.authUser!.id);
    if (!seller) {
      res.status(404).json({ error: 'Seller account not found.' });
      return;
    }
    // Sellers see ONLY paid/actionable sub-orders (never unpaid failed orders!)
    const subOrders = db.sellerSubOrders
      .filter((so) => so.sellerId === seller.id && so.status !== 'pending_payment')
      .map((so) => ({
        ...so,
        delivery: db.deliveries.find((d) => d.subOrderId === so.id) || null,
        activeDisputeId:
          db.disputes.find(
            (d) => d.subOrderId === so.id && (d.status === 'open' || d.status === 'under_review')
          )?.id || null,
      }));
    res.json({ subOrders });
  });

  app.post('/api/seller/sub-orders/:id/action', requireAuth, async (req, res) => {
    const parsed = subOrderActionSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid order action.' });
      return;
    }

    const result = await store.mutate((db) => {
      const seller = getSellerForUser(db, req.authUser!.id);
      if (!seller) return { status: 404, body: { error: 'Seller account not found.' } };
      const so = db.sellerSubOrders.find(
        (x) => x.id === req.params.id && x.sellerId === seller.id
      );
      if (!so) return { status: 404, body: { error: 'Sub-order not found for this seller.' } };
      if (so.status === 'pending_payment') {
        return { status: 409, body: { error: 'Cannot act on an unpaid order.' } };
      }

      const now = new Date().toISOString();
      let delivery = db.deliveries.find((d) => d.subOrderId === so.id);
      if (!delivery) {
        delivery = {
          id: `del_${crypto.randomBytes(6).toString('hex')}`,
          orderId: so.orderId,
          subOrderId: so.id,
          sellerId: seller.id,
          mode: 'seller_manual',
          providerName: 'Seller-Managed Delivery',
          deliveryMethod: parsed.data.deliveryMethod || 'boda_boda',
          deliveryFeeKes: so.deliveryFeeKes,
          status: 'preparing',
          riderName: null,
          riderPhone: null,
          courierCompany: null,
          trackingNumber: null,
          dispatchDate: null,
          estimatedDeliveryDate: null,
          deliveredDate: null,
          deliveryNotes: null,
          proofOfDeliveryRef: null,
          otpVerifiedAt: null,
          createdAt: now,
          updatedAt: now,
        };
        db.deliveries.unshift(delivery);
      }

      const { action } = parsed.data;
      if (action === 'accept') {
        so.status = 'accepted';
        so.acceptedAt = now;
        so.items.forEach((i) => (i.fulfilmentStatus = 'accepted'));
      } else if (action === 'reject') {
        so.status = 'rejected';
        so.holdingStatus = 'refunded';
        so.paymentStatus = 'refunded';
        so.refundedProductAmountKes = so.subtotalKes;
        so.refundedCommissionKes = so.commissionKes;
        so.refundedDeliveryFeeKes = so.deliveryFeeKes;
        so.items.forEach((i) => {
          i.fulfilmentStatus = 'cancelled';
          const prod = db.products.find((p) => p.id === i.productId);
          if (prod) prod.stockQuantity += i.quantity;
        });
        appendLedgerEntry(db, {
          orderId: so.orderId,
          subOrderId: so.id,
          sellerId: so.sellerId,
          buyerId: so.buyerId,
          type: 'refund',
          direction: 'debit',
          amountKes: so.totalKes,
          description: `Seller rejected ${so.subOrderNumber} — full refund queued (${parsed.data.reason || 'Unavailable'})`,
          isSimulated: so.isSimulated,
        });
        appendLedgerEntry(db, {
          orderId: so.orderId,
          subOrderId: so.id,
          sellerId: so.sellerId,
          type: 'commission_refund',
          direction: 'debit',
          amountKes: so.commissionKes,
          description: `Commission reversed for rejected sub-order ${so.subOrderNumber}`,
          isSimulated: so.isSimulated,
        });
        pushNotification(
          db,
          so.buyerId,
          `Order item rejected by ${seller.shopName}`,
          `${so.subOrderNumber} was declined (${parsed.data.reason || 'out of stock'}). Full refund initiated.`,
          'order',
          '/orders'
        );
      } else if (action === 'pack') {
        so.status = 'packed';
        so.deliveryStatus = 'preparing';
        delivery.status = 'preparing';
        so.items.forEach((i) => (i.fulfilmentStatus = 'packed'));
      } else if (action === 'ready_for_collection') {
        so.status = 'ready_for_collection';
        so.deliveryStatus = 'ready_for_collection';
        delivery.status = 'ready_for_collection';
        so.items.forEach((i) => (i.fulfilmentStatus = 'ready_for_collection'));
      } else if (action === 'dispatch') {
        so.status = 'dispatched';
        so.deliveryStatus = 'dispatched';
        so.dispatchedAt = now;
        delivery.status = 'dispatched';
        delivery.dispatchDate = now;
        delivery.deliveryMethod = parsed.data.deliveryMethod || delivery.deliveryMethod;
        delivery.riderName = parsed.data.riderName || delivery.riderName;
        delivery.riderPhone = parsed.data.riderPhone || delivery.riderPhone;
        delivery.courierCompany = parsed.data.courierCompany || delivery.courierCompany;
        delivery.trackingNumber = parsed.data.trackingNumber || delivery.trackingNumber;
        delivery.estimatedDeliveryDate = parsed.data.estimatedDeliveryDate || delivery.estimatedDeliveryDate;
        delivery.deliveryNotes = parsed.data.deliveryNotes || delivery.deliveryNotes;
        so.items.forEach((i) => (i.fulfilmentStatus = 'dispatched'));
        pushNotification(
          db,
          so.buyerId,
          `Shipment dispatched: ${so.subOrderNumber}`,
          `Dispatched via ${delivery.deliveryMethod.replace(/_/g, ' ')}${delivery.riderName ? ` (Rider: ${delivery.riderName})` : ''}${delivery.trackingNumber ? ` · Ref: ${delivery.trackingNumber}` : ''}. Share your 6-digit Delivery OTP only on handover.`,
          'order',
          '/orders'
        );
      } else if (['in_transit', 'out_for_delivery', 'delivery_failed', 'returned_to_seller'].includes(action)) {
        so.deliveryStatus = action;
        delivery.status = action;
        if (action === 'in_transit' || action === 'out_for_delivery') {
          so.status = action;
        }
        if (parsed.data.deliveryNotes) delivery.deliveryNotes = parsed.data.deliveryNotes;
      }

      so.updatedAt = now;
      delivery.updatedAt = now;
      appendAuditLog(db, {
        actorUserId: req.authUser!.id,
        actorRole: 'seller',
        action: `SUBORDER_${action.toUpperCase()}`,
        entityType: 'sub_order',
        entityId: so.id,
        metadata: { reason: parsed.data.reason || null, trackingNumber: delivery.trackingNumber },
      });

      return { status: 200, body: { subOrder: so, delivery } };
    });

    res.status(result.status).json(result.body);
  });

  // Seller verifies buyer's 6-digit Delivery OTP on handover
  app.post('/api/seller/sub-orders/:id/verify-otp', requireAuth, async (req, res) => {
    const parsed = deliveryOtpVerifySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Enter a 6-digit OTP.' });
      return;
    }

    const result = await store.mutate((db) => {
      const seller = getSellerForUser(db, req.authUser!.id);
      if (!seller) return { status: 404, body: { error: 'Seller account not found.' } };
      const so = db.sellerSubOrders.find(
        (x) => x.id === req.params.id && x.sellerId === seller.id
      );
      if (!so) return { status: 404, body: { error: 'Sub-order not found.' } };

      const otpRecord = db.deliveryOtps.find((o) => o.subOrderId === so.id);
      if (!otpRecord) {
        return { status: 404, body: { error: 'No delivery OTP found for this shipment.' } };
      }
      if (otpRecord.usedAt) {
        return { status: 409, body: { error: 'This delivery OTP has already been used.' } };
      }
      if (Date.now() > new Date(otpRecord.expiresAt).getTime()) {
        return { status: 410, body: { error: 'This delivery OTP has expired.' } };
      }
      if (otpRecord.attempts >= otpRecord.maxAttempts) {
        return { status: 429, body: { error: 'Maximum OTP verification attempts exceeded. Open a support review.' } };
      }

      otpRecord.attempts += 1;
      const isValid = verifyOtpHash(parsed.data.otp, otpRecord.otpSalt, otpRecord.otpHash);
      if (!isValid) {
        appendAuditLog(db, {
          actorUserId: req.authUser!.id,
          actorRole: 'seller',
          action: 'DELIVERY_OTP_FAILED',
          entityType: 'sub_order',
          entityId: so.id,
          metadata: { attempts: otpRecord.attempts },
        });
        return {
          status: 400,
          body: {
            error: `Incorrect delivery OTP. ${Math.max(0, otpRecord.maxAttempts - otpRecord.attempts)} attempt(s) left.`,
          },
        };
      }

      const now = new Date().toISOString();
      const inspectionHours = db.platformSettings?.inspectionWindowHours ?? 24;
      otpRecord.usedAt = now;
      otpRecord.buyerPlainOtpForInApp = null; // Remove plaintext once used

      so.status = 'delivered';
      so.deliveryStatus = 'delivered';
      so.deliveredAt = now;
      so.inspectionEndsAt = new Date(Date.now() + inspectionHours * 3600_000).toISOString();
      so.updatedAt = now;
      so.items.forEach((i) => (i.fulfilmentStatus = 'delivered'));

      const delivery = db.deliveries.find((d) => d.subOrderId === so.id);
      if (delivery) {
        delivery.status = 'delivered';
        delivery.deliveredDate = now;
        delivery.otpVerifiedAt = now;
        delivery.proofOfDeliveryRef = `OTP-VERIFIED-${otpRecord.id.slice(-6).toUpperCase()}`;
        delivery.updatedAt = now;
      }

      pushNotification(
        db,
        so.buyerId,
        `Delivery confirmed for ${so.subOrderNumber}`,
        `Your ${inspectionHours}-hour inspection window has started. Confirm satisfaction or open a dispute if there is an issue.`,
        'order',
        '/orders'
      );

      appendAuditLog(db, {
        actorUserId: req.authUser!.id,
        actorRole: 'seller',
        action: 'DELIVERY_OTP_VERIFIED',
        entityType: 'sub_order',
        entityId: so.id,
        metadata: { inspectionEndsAt: so.inspectionEndsAt },
      });

      return {
        status: 200,
        body: {
          verified: true,
          subOrder: so,
          inspectionEndsAt: so.inspectionEndsAt,
          note: `Delivery confirmed! Buyer now has a ${inspectionHours}-hour inspection window before release.`,
        },
      };
    });

    res.status(result.status).json(result.body);
  });

  // Escalate overdue seller acceptance / dispatch deadlines (NEVER releases seller funds!)
  app.post('/api/admin/sub-orders/check-deadlines', requireAdmin, async (_req, res) => {
    const escalated = await store.mutate((db) => {
      const nowMs = Date.now();
      const hits: Array<{ subOrderId: string; type: 'acceptance_overdue' | 'dispatch_overdue' }> = [];
      for (const so of db.sellerSubOrders) {
        if (so.status === 'paid' && so.acceptanceDeadlineAt && nowMs > new Date(so.acceptanceDeadlineAt).getTime()) {
          hits.push({ subOrderId: so.id, type: 'acceptance_overdue' });
          pushNotification(
            db,
            so.buyerId,
            `Seller acceptance overdue (${so.subOrderNumber})`,
            'The seller missed the acceptance deadline. Funds remain held and you may contact support or request cancellation.',
            'order',
            '/orders'
          );
          appendAuditLog(db, {
            actorUserId: null,
            actorRole: 'system',
            action: 'ACCEPTANCE_DEADLINE_MISSED',
            entityType: 'sub_order',
            entityId: so.id,
          });
        } else if (
          ['paid', 'accepted', 'packed', 'ready_for_collection'].includes(so.status) &&
          so.dispatchDeadlineAt &&
          nowMs > new Date(so.dispatchDeadlineAt).getTime()
        ) {
          hits.push({ subOrderId: so.id, type: 'dispatch_overdue' });
          pushNotification(
            db,
            so.buyerId,
            `Dispatch overdue (${so.subOrderNumber})`,
            'The seller missed the dispatch deadline. Funds are NOT released automatically and remain protected.',
            'order',
            '/orders'
          );
          appendAuditLog(db, {
            actorUserId: null,
            actorRole: 'system',
            action: 'DISPATCH_DEADLINE_MISSED',
            entityType: 'sub_order',
            entityId: so.id,
          });
        }
      }
      return hits;
    });
    res.json({ escalatedCount: escalated.length, escalated });
  });

  // ---------------------------------------------------------------------------
  // Buyer-Only Delivery OTP Retrieval & Receipt Confirmation
  // ---------------------------------------------------------------------------
  app.get('/api/orders/:orderId/sub-orders/:subOrderId/otp', requireAuth, (req, res) => {
    const db = store.getState();
    const so = db.sellerSubOrders.find(
      (x) => x.id === req.params.subOrderId && x.orderId === req.params.orderId
    );
    if (!so) {
      res.status(404).json({ error: 'Shipment not found.' });
      return;
    }
    // Strict security rule: sellers MUST NEVER view buyer OTPs!
    if (so.buyerId !== req.authUser!.id) {
      res.status(403).json({ error: 'Only the buyer may view their Delivery OTP.' });
      return;
    }
    const otpRecord = db.deliveryOtps.find((o) => o.subOrderId === so.id);
    if (!otpRecord) {
      res.status(404).json({ error: 'Delivery OTP not generated yet.' });
      return;
    }
    res.json({
      otp: otpRecord.usedAt ? null : otpRecord.buyerPlainOtpForInApp || null,
      expiresAt: otpRecord.expiresAt,
      usedAt: otpRecord.usedAt,
      attemptsRemaining: Math.max(0, otpRecord.maxAttempts - otpRecord.attempts),
      deliveryNote: 'Share this 6-digit code with the rider or seller ONLY when you physically receive your item.',
    });
  });

  app.post('/api/orders/:orderId/sub-orders/:subOrderId/confirm-receipt', requireAuth, async (req, res) => {
    const result = await store.mutate((db) => {
      const so = db.sellerSubOrders.find(
        (x) => x.id === req.params.subOrderId && x.orderId === req.params.orderId
      );
      if (!so) return { status: 404, body: { error: 'Shipment not found.' } };
      if (so.buyerId !== req.authUser!.id) return { status: 403, body: { error: 'Forbidden.' } };
      if (so.status === 'disputed' || so.holdingStatus === 'disputed') {
        return { status: 409, body: { error: 'This shipment has an open dispute. Funds remain frozen.' } };
      }
      if (!['paid', 'accepted', 'packed', 'ready_for_collection', 'dispatched', 'in_transit', 'out_for_delivery', 'delivered'].includes(so.status)) {
        return { status: 409, body: { error: `Cannot confirm receipt while status is "${so.status}".` } };
      }
      const now = new Date().toISOString();
      if (!so.deliveredAt) so.deliveredAt = now;
      so.buyerConfirmedAt = now;
      so.deliveryStatus = 'delivered';
      so.updatedAt = now;

      const released = releaseSubOrderFunds(
        db,
        so,
        req.authUser!.id,
        'buyer',
        'Buyer confirmed receipt and satisfaction'
      );
      return {
        status: 200,
        body: {
          confirmed: true,
          released,
          subOrder: so,
          isSimulated: !getCommerceConfig().enableEscrowRelease,
        },
      };
    });
    res.status(result.status).json(result.body);
  });

  // ---------------------------------------------------------------------------
  // Disputes & Resolution Workflow
  // ---------------------------------------------------------------------------
  app.get('/api/disputes', requireAuth, (req, res) => {
    const db = store.getState();
    const user = req.authUser!;
    if (user.role === 'admin') {
      res.json({ disputes: db.disputes });
      return;
    }
    const seller = getSellerForUser(db, user.id);
    const items = db.disputes.filter(
      (d) => d.buyerId === user.id || (seller && d.sellerId === seller.id)
    );
    res.json({ disputes: items });
  });

  app.post('/api/disputes', requireAuth, async (req, res) => {
    const parsed = disputeCreateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid dispute details.' });
      return;
    }
    const result = await store.mutate((db) => {
      const so = db.sellerSubOrders.find((x) => x.id === parsed.data.subOrderId);
      if (!so) return { status: 404, body: { error: 'Shipment not found.' } };
      if (so.buyerId !== req.authUser!.id) return { status: 403, body: { error: 'Forbidden.' } };
      if (['pending_payment', 'cancelled', 'refunded', 'rejected'].includes(so.status)) {
        return { status: 409, body: { error: 'Cannot open a dispute on this shipment status.' } };
      }
      if (db.disputes.some((d) => d.subOrderId === so.id && (d.status === 'open' || d.status === 'under_review'))) {
        return { status: 409, body: { error: 'A dispute is already open for this shipment.' } };
      }

      const now = new Date().toISOString();
      const dispute: DisputeRecord = {
        id: `dsp_${crypto.randomBytes(6).toString('hex')}`,
        orderId: so.orderId,
        orderNumber: so.orderNumber,
        subOrderId: so.id,
        subOrderNumber: so.subOrderNumber,
        buyerId: so.buyerId,
        buyerName: so.buyerName,
        sellerId: so.sellerId,
        sellerShopName: so.sellerShopName,
        category: parsed.data.category,
        description: parsed.data.description,
        buyerEvidence: parsed.data.evidence,
        sellerResponse: null,
        sellerEvidence: [],
        status: 'open',
        resolution: null,
        refundAmountKes: null,
        resolutionNotes: null,
        resolvedByAdminId: null,
        createdAt: now,
        updatedAt: now,
        resolvedAt: null,
      };
      db.disputes.unshift(dispute);

      // Freeze ONLY this seller's sub-order — unrelated seller shipments stay unaffected!
      so.status = 'disputed';
      so.holdingStatus = 'disputed';
      so.paymentStatus = 'disputed';
      so.activeDisputeId = dispute.id;
      so.updatedAt = now;

      const hold = db.escrowHolds.find((h) => h.subOrderId === so.id);
      if (hold) {
        hold.status = 'disputed';
        hold.updatedAt = now;
      }

      const seller = db.sellers.find((s) => s.id === so.sellerId);
      if (seller && seller.userId !== 'system_sample_catalogue') {
        pushNotification(
          db,
          seller.userId,
          `Dispute opened: ${so.subOrderNumber}`,
          `Category: ${parsed.data.category.replace(/_/g, ' ')}. Payout for this shipment is frozen pending admin review.`,
          'dispute',
          '/seller'
        );
      }

      appendAuditLog(db, {
        actorUserId: req.authUser!.id,
        actorRole: 'buyer',
        action: 'DISPUTE_OPENED',
        entityType: 'dispute',
        entityId: dispute.id,
        metadata: { subOrderId: so.id, category: dispute.category },
      });

      return { status: 201, body: { dispute } };
    });

    res.status(result.status).json(result.body);
  });

  app.post('/api/disputes/:id/evidence', requireAuth, async (req, res) => {
    const parsed = disputeEvidenceSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid evidence submission.' });
      return;
    }
    const result = await store.mutate((db) => {
      const dispute = db.disputes.find((d) => d.id === req.params.id);
      if (!dispute) return { status: 404, body: { error: 'Dispute not found.' } };
      const seller = getSellerForUser(db, req.authUser!.id);
      const isBuyer = dispute.buyerId === req.authUser!.id;
      const isSeller = Boolean(seller && seller.id === dispute.sellerId);
      if (!isBuyer && !isSeller) return { status: 403, body: { error: 'Forbidden.' } };

      if (isBuyer) {
        dispute.buyerEvidence.push(...parsed.data.evidence);
      } else {
        if (parsed.data.note) dispute.sellerResponse = parsed.data.note;
        dispute.sellerEvidence.push(...parsed.data.evidence);
      }
      dispute.status = 'under_review';
      dispute.updatedAt = new Date().toISOString();
      return { status: 200, body: { dispute } };
    });
    res.status(result.status).json(result.body);
  });

  app.patch('/api/admin/disputes/:id/resolve', requireAdmin, async (req, res) => {
    const parsed = disputeResolveSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid dispute resolution.' });
      return;
    }
    const result = await store.mutate((db) => {
      const dispute = db.disputes.find((d) => d.id === req.params.id);
      if (!dispute) return { status: 404, body: { error: 'Dispute not found.' } };
      const so = db.sellerSubOrders.find((x) => x.id === dispute.subOrderId);
      if (!so) return { status: 404, body: { error: 'Linked sub-order not found.' } };

      const now = new Date().toISOString();
      const { resolution, notes } = parsed.data;

      dispute.resolution = resolution;
      dispute.resolutionNotes = notes;
      dispute.resolvedByAdminId = req.authUser!.id;
      dispute.updatedAt = now;

      if (resolution === 'further_investigation') {
        dispute.status = 'under_review';
      } else if (resolution === 'full_refund' || resolution === 'return_and_refund') {
        const refundAmt = so.totalKes;
        dispute.status = 'resolved';
        dispute.refundAmountKes = refundAmt;
        dispute.resolvedAt = now;
        so.status = 'refunded';
        so.holdingStatus = 'refunded';
        so.paymentStatus = 'refunded';
        so.refundedProductAmountKes = so.subtotalKes;
        so.refundedCommissionKes = so.commissionKes;
        so.refundedDeliveryFeeKes = so.deliveryFeeKes;
        so.activeDisputeId = null;
        so.updatedAt = now;
        const hold = db.escrowHolds.find((h) => h.subOrderId === so.id);
        if (hold) hold.status = 'refunded';
        appendLedgerEntry(db, {
          orderId: so.orderId,
          subOrderId: so.id,
          sellerId: so.sellerId,
          buyerId: so.buyerId,
          type: 'refund',
          direction: 'debit',
          amountKes: refundAmt,
          description: `Dispute ${resolution.replace(/_/g, ' ')} refund for ${so.subOrderNumber}`,
          reference: dispute.id,
          isSimulated: so.isSimulated,
        });
        appendLedgerEntry(db, {
          orderId: so.orderId,
          subOrderId: so.id,
          sellerId: so.sellerId,
          type: 'commission_refund',
          direction: 'debit',
          amountKes: so.commissionKes,
          description: `Commission reversed on refunded ${so.subOrderNumber}`,
          reference: dispute.id,
          isSimulated: so.isSimulated,
        });
      } else if (resolution === 'partial_refund') {
        const refundProductKes = Math.min(
          so.subtotalKes,
          Math.max(1, Math.round(parsed.data.refundAmountKes || so.subtotalKes / 2))
        );
        const commRefund = calculateRefundCommission(refundProductKes, so.commissionRate);
        dispute.status = 'resolved';
        dispute.refundAmountKes = refundProductKes;
        dispute.resolvedAt = now;
        so.refundedProductAmountKes = refundProductKes;
        so.refundedCommissionKes = commRefund;
        so.status = 'partially_refunded';
        so.paymentStatus = 'partially_refunded';
        so.holdingStatus = 'secured'; // Allow remaining eligible amount to release cleanly
        so.activeDisputeId = null;
        so.updatedAt = now;
        appendLedgerEntry(db, {
          orderId: so.orderId,
          subOrderId: so.id,
          sellerId: so.sellerId,
          buyerId: so.buyerId,
          type: 'refund',
          direction: 'debit',
          amountKes: refundProductKes,
          description: `Partial refund for ${so.subOrderNumber}`,
          reference: dispute.id,
          isSimulated: so.isSimulated,
        });
        appendLedgerEntry(db, {
          orderId: so.orderId,
          subOrderId: so.id,
          sellerId: so.sellerId,
          type: 'commission_refund',
          direction: 'debit',
          amountKes: commRefund,
          description: `Proportional commission refund for ${so.subOrderNumber}`,
          reference: dispute.id,
          isSimulated: so.isSimulated,
        });
        // Release remaining non-refunded balance to seller
        releaseSubOrderFunds(db, so, req.authUser!.id, 'admin', 'Remaining balance released after partial refund');
      } else if (resolution === 'release_seller_payout') {
        dispute.status = 'resolved';
        dispute.resolvedAt = now;
        so.status = 'delivered';
        so.holdingStatus = 'secured';
        so.activeDisputeId = null;
        so.updatedAt = now;
        releaseSubOrderFunds(db, so, req.authUser!.id, 'admin', 'Admin resolved dispute in seller favor');
      }

      pushNotification(
        db,
        so.buyerId,
        `Dispute updated: ${so.subOrderNumber}`,
        `Decision: ${resolution.replace(/_/g, ' ')}. ${notes}`,
        'dispute',
        '/orders'
      );
      const seller = db.sellers.find((s) => s.id === so.sellerId);
      if (seller && seller.userId !== 'system_sample_catalogue') {
        pushNotification(
          db,
          seller.userId,
          `Dispute updated: ${so.subOrderNumber}`,
          `Decision: ${resolution.replace(/_/g, ' ')}. ${notes}`,
          'dispute',
          '/seller'
        );
      }

      appendAuditLog(db, {
        actorUserId: req.authUser!.id,
        actorRole: 'admin',
        action: 'DISPUTE_RESOLVED',
        entityType: 'dispute',
        entityId: dispute.id,
        metadata: { resolution, refundAmountKes: dispute.refundAmountKes, notes },
      });

      return { status: 200, body: { dispute, subOrder: so } };
    });

    res.status(result.status).json(result.body);
  });

  // ---------------------------------------------------------------------------
  // Admin Financial Overview, Platform Settings & CSV Export
  // ---------------------------------------------------------------------------
  app.get('/api/admin/finance', requireAdmin, (_req, res) => {
    const db = store.getState();
    res.json({
      summary: buildAdminFinancialSummary(db),
      settings: db.platformSettings,
      commerceConfig: getCommerceConfig(),
      disputes: db.disputes,
      escrowHolds: db.escrowHolds.slice(0, 100),
      ledgerEntries: db.ledgerEntries.slice(0, 200),
      subOrders: db.sellerSubOrders.slice(0, 100),
    });
  });

  app.patch('/api/admin/settings', requireAdmin, async (req, res) => {
    const parsed = platformSettingsUpdateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid settings.' });
      return;
    }
    const updated = await store.mutate((db) => {
      db.platformSettings = {
        ...db.platformSettings,
        ...parsed.data,
        updatedAt: new Date().toISOString(),
        updatedBy: req.authUser!.id,
      };
      appendAuditLog(db, {
        actorUserId: req.authUser!.id,
        actorRole: 'admin',
        action: 'PLATFORM_SETTINGS_UPDATED',
        entityType: 'settings',
        entityId: 'platform',
        metadata: parsed.data,
      });
      return db.platformSettings;
    });
    res.json({ settings: updated });
  });

  app.get('/api/admin/finance/export.csv', requireAdmin, (_req, res) => {
    const db = store.getState();
    const header = [
      'id',
      'createdAt',
      'type',
      'direction',
      'amountKes',
      'currency',
      'orderId',
      'subOrderId',
      'sellerId',
      'reference',
      'isSimulated',
      'description',
    ].join(',');
    const rows = (db.ledgerEntries || []).map((l) =>
      [
        l.id,
        l.createdAt,
        l.type,
        l.direction,
        l.amountKes,
        l.currency,
        l.orderId || '',
        l.subOrderId || '',
        l.sellerId || '',
        l.reference || '',
        l.isSimulated,
        l.description,
      ]
        .map(csvSafeCell)
        .join(',')
    );
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="kladi-financial-ledger.csv"');
    res.send([header, ...rows].join('\n'));
  });
}
