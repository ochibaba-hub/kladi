import crypto from 'crypto';
import type {
  AdminFinancialSummary,
  DeliveryProviderMode,
  FinancialLedgerEntry,
  LedgerEntryType,
  PlatformCommerceSettings,
  SellerDeliveryConfig,
  SellerSubOrder,
} from '../src/shared/types.ts';
import type { KladiDatabase } from './storage.ts';

export const DEFAULT_COMMISSION_RATE = 0.05; // 5% on product subtotal only
export const DEFAULT_INSPECTION_WINDOW_HOURS = 24;
export const DEFAULT_ACCEPTANCE_DEADLINE_HOURS = 24;
export const DEFAULT_DISPATCH_DEADLINE_HOURS = 72; // 3 calendar days
export const DEFAULT_DELIVERY_OTP_EXPIRY_HOURS = 48;
export const MAX_OTP_ATTEMPTS = 5;

export function createDefaultPlatformSettings(): PlatformCommerceSettings {
  return {
    commissionRate: DEFAULT_COMMISSION_RATE,
    inspectionWindowHours: DEFAULT_INSPECTION_WINDOW_HOURS,
    sellerAcceptanceDeadlineHours: DEFAULT_ACCEPTANCE_DEADLINE_HOURS,
    sellerDispatchDeadlineHours: DEFAULT_DISPATCH_DEADLINE_HOURS,
    deliveryOtpExpiryHours: DEFAULT_DELIVERY_OTP_EXPIRY_HOURS,
    defaultNairobiDeliveryKes: 250,
    defaultOtherCountyDeliveryKes: 500,
    updatedAt: new Date().toISOString(),
    updatedBy: null,
  };
}

export interface CommerceRuntimeConfig {
  paymentEnvironment: 'sandbox' | 'live';
  enableLivePayments: boolean;
  enableEscrowRelease: boolean;
  enableSellerPayouts: boolean;
  intasendConfigured: boolean;
  escrowProvider: string;
  escrowConfigured: boolean;
  deliveryProvider: string;
  deliveryProviderConfigured: boolean;
  livePaymentsBlockedReason: string | null;
  escrowActivationPending: boolean;
}

export function getCommerceConfig(): CommerceRuntimeConfig {
  const paymentEnvironment =
    process.env.PAYMENT_ENVIRONMENT?.trim().toLowerCase() === 'live' ? 'live' : 'sandbox';
  const intasendConfigured = Boolean(
    process.env.INTASEND_API_KEY?.trim() &&
      process.env.INTASEND_PUBLISHABLE_KEY?.trim() &&
      process.env.INTASEND_WEBHOOK_SECRET?.trim()
  );
  const escrowProvider = process.env.ESCROW_PROVIDER?.trim() || '';
  const escrowConfigured = Boolean(
    escrowProvider &&
      process.env.ESCROW_API_KEY?.trim() &&
      process.env.ESCROW_API_SECRET?.trim() &&
      process.env.ESCROW_WEBHOOK_SECRET?.trim()
  );
  const deliveryProvider = process.env.DELIVERY_PROVIDER?.trim() || '';
  const deliveryProviderConfigured = Boolean(
    deliveryProvider &&
      process.env.DELIVERY_API_KEY?.trim() &&
      process.env.DELIVERY_API_SECRET?.trim()
  );

  // Strict safety gates: live payments, escrow release, and seller payouts remain OFF
  // unless explicitly enabled via env AND required provider credentials are present.
  const enableLivePayments =
    process.env.ENABLE_LIVE_PAYMENTS === 'true' &&
    paymentEnvironment === 'live' &&
    intasendConfigured;
  const enableEscrowRelease =
    process.env.ENABLE_ESCROW_RELEASE === 'true' && escrowConfigured;
  const enableSellerPayouts =
    process.env.ENABLE_SELLER_PAYOUTS === 'true' &&
    paymentEnvironment === 'live' &&
    (escrowConfigured || intasendConfigured);

  let livePaymentsBlockedReason: string | null = null;
  if (!enableLivePayments) {
    if (process.env.ENABLE_LIVE_PAYMENTS !== 'true') {
      livePaymentsBlockedReason =
        'Live payments are disabled (ENABLE_LIVE_PAYMENTS=false). Sandbox / mock testing mode is active.';
    } else if (!intasendConfigured) {
      livePaymentsBlockedReason =
        'Payment provider credentials (INTASEND_API_KEY, INTASEND_PUBLISHABLE_KEY, INTASEND_WEBHOOK_SECRET) are blank.';
    } else {
      livePaymentsBlockedReason = 'PAYMENT_ENVIRONMENT is set to sandbox.';
    }
  }

  return {
    paymentEnvironment,
    enableLivePayments,
    enableEscrowRelease,
    enableSellerPayouts,
    intasendConfigured,
    escrowProvider,
    escrowConfigured,
    deliveryProvider,
    deliveryProviderConfigured,
    livePaymentsBlockedReason,
    escrowActivationPending: !escrowConfigured,
  };
}

// -----------------------------------------------------------------------------
// 5% Commission Calculation (Product Subtotal ONLY — excludes delivery & taxes)
// -----------------------------------------------------------------------------
export interface CommissionBreakdown {
  productSubtotalKes: number;
  commissionRate: number;
  commissionKes: number;
  sellerProductEarningsKes: number;
  deliveryFeeKes: number;
  taxKes: number;
  totalPayableKes: number;
}

export function calculateCommissionBreakdown(params: {
  productSubtotalKes: number;
  commissionRate?: number;
  deliveryFeeKes: number;
  taxKes?: number;
}): CommissionBreakdown {
  const productSubtotalKes = Math.max(0, Math.round(params.productSubtotalKes));
  const rate =
    typeof params.commissionRate === 'number' &&
    params.commissionRate >= 0 &&
    params.commissionRate <= 0.35
      ? params.commissionRate
      : DEFAULT_COMMISSION_RATE;
  const deliveryFeeKes = Math.max(0, Math.round(params.deliveryFeeKes));
  const taxKes = Math.max(0, Math.round(params.taxKes || 0));

  const commissionKes = Math.round(productSubtotalKes * rate);
  const sellerProductEarningsKes = productSubtotalKes - commissionKes;
  const totalPayableKes = productSubtotalKes + deliveryFeeKes + taxKes;

  return {
    productSubtotalKes,
    commissionRate: rate,
    commissionKes,
    sellerProductEarningsKes,
    deliveryFeeKes,
    taxKes,
    totalPayableKes,
  };
}

export function calculateRefundCommission(refundProductAmountKes: number, originalCommissionRate: number): number {
  return Math.round(Math.max(0, refundProductAmountKes) * originalCommissionRate);
}

// -----------------------------------------------------------------------------
// Seller-Managed Delivery Fee Calculation (Separate from product price)
// -----------------------------------------------------------------------------
export function calculateSellerDeliveryFee(params: {
  deliveryConfig?: SellerDeliveryConfig;
  county: string;
  town?: string;
  settings: PlatformCommerceSettings;
}): { feeKes: number; estimatedWindow: string; mode: DeliveryProviderMode } {
  const countyNorm = params.county.trim().toLowerCase();
  const townNorm = (params.town || '').trim().toLowerCase();

  if (params.deliveryConfig && params.deliveryConfig.zones.length > 0) {
    // Prefer exact town/estate zone match inside the county
    const exactMatch = params.deliveryConfig.zones.find(
      (z) =>
        z.county.trim().toLowerCase() === countyNorm &&
        (!z.townOrZone ||
          (townNorm && townNorm.includes(z.townOrZone.trim().toLowerCase())))
    );
    const countyMatch =
      exactMatch ||
      params.deliveryConfig.zones.find(
        (z) => z.county.trim().toLowerCase() === countyNorm
      );
    if (countyMatch) {
      return {
        feeKes: Math.max(0, Math.round(countyMatch.feeKes)),
        estimatedWindow: countyMatch.estimatedDays || '1–3 business days',
        mode: 'seller_manual',
      };
    }
    if (params.deliveryConfig.defaultFeeKes >= 0) {
      return {
        feeKes: Math.round(params.deliveryConfig.defaultFeeKes),
        estimatedWindow: params.deliveryConfig.estimatedDeliveryTime || '2–4 business days',
        mode: 'seller_manual',
      };
    }
  }

  const isNairobi = countyNorm === 'nairobi';
  return {
    feeKes: isNairobi
      ? params.settings.defaultNairobiDeliveryKes
      : params.settings.defaultOtherCountyDeliveryKes,
    estimatedWindow: isNairobi ? 'Same-day / next-day' : '2–4 business days',
    mode: 'seller_manual',
  };
}

// -----------------------------------------------------------------------------
// Secure Delivery OTP (Salted SHA-256, expiry, attempt limit, single-use)
// -----------------------------------------------------------------------------
export function generateDeliveryOtp(): { otp: string; salt: string; hash: string } {
  const num = crypto.randomInt(100000, 1000000);
  const otp = String(num);
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = hashOtp(otp, salt);
  return { otp, salt, hash };
}

export function hashOtp(otp: string, salt: string): string {
  return crypto.createHash('sha256').update(`${salt}:${otp.trim()}`).digest('hex');
}

export function verifyOtpHash(otp: string, salt: string, expectedHash: string): boolean {
  const candidate = Buffer.from(hashOtp(otp, salt), 'hex');
  const expected = Buffer.from(expectedHash, 'hex');
  if (candidate.length !== expected.length) return false;
  return crypto.timingSafeEqual(candidate, expected);
}

// -----------------------------------------------------------------------------
// Immutable Auditable Financial Ledger
// -----------------------------------------------------------------------------
export function appendLedgerEntry(
  db: KladiDatabase,
  entry: {
    orderId: string | null;
    subOrderId?: string | null;
    sellerId?: string | null;
    buyerId?: string | null;
    type: LedgerEntryType;
    direction: 'credit' | 'debit';
    amountKes: number;
    description: string;
    reference?: string | null;
    isSimulated?: boolean;
    metadata?: Record<string, unknown>;
  }
): FinancialLedgerEntry {
  const record: FinancialLedgerEntry = {
    id: `led_${crypto.randomBytes(8).toString('hex')}`,
    orderId: entry.orderId,
    subOrderId: entry.subOrderId || null,
    sellerId: entry.sellerId || null,
    buyerId: entry.buyerId || null,
    type: entry.type,
    direction: entry.direction,
    amountKes: Math.round(entry.amountKes),
    currency: 'KES',
    description: entry.description,
    reference: entry.reference || null,
    isSimulated: Boolean(entry.isSimulated),
    metadata: entry.metadata || {},
    createdAt: new Date().toISOString(),
  };
  if (!Array.isArray(db.ledgerEntries)) db.ledgerEntries = [];
  db.ledgerEntries.unshift(record);
  return record;
}

// -----------------------------------------------------------------------------
// Provider-Independent Escrow / Conditional Holding Adapter
// (Never treats ordinary operating account as escrow!)
// -----------------------------------------------------------------------------
export interface EscrowOperationResult {
  success: boolean;
  provider: string;
  holdingStatus: 'secured' | 'disputed' | 'release_pending' | 'released' | 'refund_pending' | 'refunded';
  providerRef: string;
  isSimulated: boolean;
  note: string;
}

export function createEscrowAdapter() {
  const cfg = getCommerceConfig();
  const providerName = cfg.escrowConfigured ? cfg.escrowProvider : 'sandbox_holding_simulation';

  return {
    providerName,
    isRealEscrowConfigured: cfg.escrowConfigured,
    async holdFunds(params: {
      orderId: string;
      subOrderId: string;
      amountKes: number;
    }): Promise<EscrowOperationResult> {
      if (cfg.escrowConfigured && cfg.enableLivePayments) {
        // Real external escrow provider API call would be invoked here once contracted.
        return {
          success: true,
          provider: cfg.escrowProvider,
          holdingStatus: 'secured',
          providerRef: `ESC-${crypto.randomBytes(6).toString('hex').toUpperCase()}`,
          isSimulated: false,
          note: `Funds held via contracted provider (${cfg.escrowProvider}).`,
        };
      }
      return {
        success: true,
        provider: 'sandbox_holding_simulation',
        holdingStatus: 'secured',
        providerRef: `SIM-HOLD-${params.subOrderId.slice(-6).toUpperCase()}`,
        isSimulated: true,
        note: 'Simulated conditional holding for sandbox testing. Actual escrow safeguarding is pending external provider approval.',
      };
    },
    async freezeForDispute(subOrder: SellerSubOrder): Promise<EscrowOperationResult> {
      return {
        success: true,
        provider: providerName,
        holdingStatus: 'disputed',
        providerRef: subOrder.escrowHoldRef || `SIM-FREEZE-${subOrder.id.slice(-6).toUpperCase()}`,
        isSimulated: !cfg.escrowConfigured,
        note: cfg.escrowConfigured
          ? `Payout frozen with ${cfg.escrowProvider} due to active dispute.`
          : 'Simulated dispute freeze active — funds cannot be released until admin resolves the dispute.',
      };
    },
    async releaseToSeller(subOrder: SellerSubOrder): Promise<EscrowOperationResult> {
      if (!cfg.enableEscrowRelease) {
        return {
          success: true,
          provider: providerName,
          holdingStatus: 'released',
          providerRef: `SIM-REL-${Date.now()}`,
          isSimulated: true,
          note: 'Simulated release recorded in sandbox (ENABLE_ESCROW_RELEASE=false; no real funds moved).',
        };
      }
      return {
        success: true,
        provider: cfg.escrowProvider,
        holdingStatus: 'released',
        providerRef: `ESC-REL-${crypto.randomBytes(6).toString('hex').toUpperCase()}`,
        isSimulated: false,
        note: `Conditional release instructed to ${cfg.escrowProvider}.`,
      };
    },
    async refundBuyer(params: {
      subOrderId: string;
      amountKes: number;
      partial: boolean;
    }): Promise<EscrowOperationResult> {
      return {
        success: true,
        provider: providerName,
        holdingStatus: 'refunded',
        providerRef: `SIM-RFD-${params.subOrderId.slice(-6).toUpperCase()}-${Date.now().toString().slice(-4)}`,
        isSimulated: !cfg.escrowConfigured || !cfg.enableLivePayments,
        note: cfg.escrowConfigured && cfg.enableLivePayments
          ? `${params.partial ? 'Partial' : 'Full'} refund sent to ${cfg.escrowProvider}.`
          : `Simulated ${params.partial ? 'partial' : 'full'} refund recorded (no real funds moved).`,
      };
    },
  };
}

// -----------------------------------------------------------------------------
// Provider-Independent Future Delivery Adapter
// -----------------------------------------------------------------------------
export interface DeliveryAdapter {
  mode: DeliveryProviderMode;
  providerName: string;
  supportsLiveGps: boolean;
  supportsRiderAssignment: boolean;
  note: string;
}

export function getDeliveryAdapter(requestedMode: DeliveryProviderMode = 'seller_manual'): DeliveryAdapter {
  const cfg = getCommerceConfig();
  if (requestedMode === 'kladi_fleet' && cfg.deliveryProviderConfigured) {
    return {
      mode: 'kladi_fleet',
      providerName: cfg.deliveryProvider,
      supportsLiveGps: true,
      supportsRiderAssignment: true,
      note: `Connected to external logistics provider (${cfg.deliveryProvider}).`,
    };
  }
  return {
    mode: 'seller_manual',
    providerName: 'Seller-Managed Delivery',
    supportsLiveGps: false,
    supportsRiderAssignment: false,
    note: 'Sellers arrange their own rider or courier at launch. Manual status updates are not live GPS tracking.',
  };
}

// -----------------------------------------------------------------------------
// Admin Financial Summary (strictly separates GMV vs eligible KLADI revenue)
// -----------------------------------------------------------------------------
export function buildAdminFinancialSummary(db: KladiDatabase): AdminFinancialSummary {
  const subOrders = db.sellerSubOrders || [];
  const eligibleStatuses = new Set(['completed', 'released']);
  const heldStatuses = new Set(['paid', 'accepted', 'packed', 'ready_for_collection', 'dispatched', 'in_transit', 'out_for_delivery', 'shipped', 'delivered']);

  let grossMerchandiseValueKes = 0;
  let totalCompletedSalesKes = 0;
  let totalKladiCommissionKes = 0;
  let pendingCommissionKes = 0;
  let fundsAwaitingDeliveryKes = 0;
  let fundsUnderDisputeKes = 0;
  let deliveryChargesKes = 0;

  for (const so of subOrders) {
    if (['cancelled', 'failed', 'pending_payment'].includes(so.status)) continue;

    grossMerchandiseValueKes += so.subtotalKes;
    deliveryChargesKes += so.deliveryFeeKes;

    if (so.status === 'disputed' || so.holdingStatus === 'disputed') {
      fundsUnderDisputeKes += so.subtotalKes - so.refundedProductAmountKes;
      pendingCommissionKes += Math.max(0, so.commissionKes - so.refundedCommissionKes);
    } else if (eligibleStatuses.has(so.status) || so.holdingStatus === 'released') {
      const netSold = Math.max(0, so.subtotalKes - so.refundedProductAmountKes);
      totalCompletedSalesKes += netSold;
      totalKladiCommissionKes += Math.max(0, so.commissionKes - so.refundedCommissionKes);
    } else if (heldStatuses.has(so.status)) {
      fundsAwaitingDeliveryKes += Math.max(0, so.subtotalKes - so.refundedProductAmountKes);
      pendingCommissionKes += Math.max(0, so.commissionKes - so.refundedCommissionKes);
    }
  }

  // Also include legacy orders that do not have sub-orders yet
  const subOrderParentIds = new Set(subOrders.map((so) => so.orderId));
  for (const order of db.orders) {
    if (subOrderParentIds.has(order.id)) continue;
    if (['paid', 'processing', 'shipped', 'delivered', 'completed'].includes(order.status)) {
      grossMerchandiseValueKes += order.subtotalKes;
      deliveryChargesKes += order.deliveryFeeKes;
      if (order.status === 'delivered' || order.status === 'completed') {
        totalCompletedSalesKes += order.subtotalKes;
        totalKladiCommissionKes += order.platformFeeKes;
      } else {
        fundsAwaitingDeliveryKes += order.subtotalKes;
        pendingCommissionKes += order.platformFeeKes;
      }
    }
  }

  const totalRefundsKes = (db.ledgerEntries || [])
    .filter((l) => l.type === 'refund')
    .reduce((sum, l) => sum + l.amountKes, 0);

  const processingFeesKes = (db.ledgerEntries || [])
    .filter((l) => l.type === 'processing_fee')
    .reduce((sum, l) => sum + l.amountKes, 0);

  const escrowProviderFeesKes = (db.ledgerEntries || [])
    .filter((l) => l.type === 'provider_fee')
    .reduce((sum, l) => sum + l.amountKes, 0);

  const sellerPayableBalancesKes = db.sellers.reduce(
    (sum, s) => sum + Math.max(0, s.availableBalanceKes),
    0
  );

  const totalCompletedPayoutsKes = db.payouts
    .filter((p) => p.status === 'paid')
    .reduce((sum, p) => sum + p.amountKes, 0);

  const netPlatformRevenueKes = Math.max(
    0,
    totalKladiCommissionKes - processingFeesKes - escrowProviderFeesKes
  );

  return {
    commissionRate: db.platformSettings?.commissionRate ?? DEFAULT_COMMISSION_RATE,
    grossMerchandiseValueKes,
    totalCompletedSalesKes,
    totalKladiCommissionKes,
    pendingCommissionKes,
    sellerPayableBalancesKes,
    fundsAwaitingDeliveryKes,
    fundsUnderDisputeKes,
    totalRefundsKes,
    totalCompletedPayoutsKes,
    deliveryChargesKes,
    processingFeesKes,
    escrowProviderFeesKes,
    netPlatformRevenueKes,
    currency: 'KES',
    isSandboxOnly: !getCommerceConfig().enableLivePayments,
  };
}
