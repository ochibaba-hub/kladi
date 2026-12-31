-- =============================================================================
-- KLADI Marketplace Commerce, Escrow Architecture, Multi-Seller Orders,
-- Manual Delivery, Buyer Protection OTP, Disputes & Financial Ledger
-- Migration: 0002_kladi_commerce_escrow_delivery.sql
-- Currency: KES (Kenyan Shilling) | Default Commission: 5% (product subtotal only)
-- =============================================================================

CREATE TABLE IF NOT EXISTS platform_settings (
  id INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  commission_rate NUMERIC(5,4) NOT NULL DEFAULT 0.0500 CHECK (commission_rate >= 0 AND commission_rate <= 0.35),
  inspection_window_hours INTEGER NOT NULL DEFAULT 24,
  seller_acceptance_deadline_hours INTEGER NOT NULL DEFAULT 24,
  seller_dispatch_deadline_hours INTEGER NOT NULL DEFAULT 72,
  delivery_otp_expiry_hours INTEGER NOT NULL DEFAULT 48,
  default_nairobi_delivery_kes INTEGER NOT NULL DEFAULT 250,
  default_other_county_delivery_kes INTEGER NOT NULL DEFAULT 500,
  updated_by TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO platform_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS seller_delivery_configs (
  seller_id TEXT PRIMARY KEY REFERENCES sellers(id) ON DELETE CASCADE,
  counties_served TEXT[] NOT NULL DEFAULT ARRAY['Nairobi'],
  zones JSONB NOT NULL DEFAULT '[]'::jsonb,
  default_fee_kes INTEGER NOT NULL DEFAULT 300 CHECK (default_fee_kes >= 0),
  same_day_available BOOLEAN NOT NULL DEFAULT FALSE,
  next_day_available BOOLEAN NOT NULL DEFAULT TRUE,
  collection_available BOOLEAN NOT NULL DEFAULT FALSE,
  collection_instructions TEXT NOT NULL DEFAULT '',
  estimated_delivery_time TEXT NOT NULL DEFAULT '1-3 business days',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS seller_sub_orders (
  id TEXT PRIMARY KEY,
  sub_order_number TEXT NOT NULL UNIQUE,
  order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  buyer_id TEXT NOT NULL REFERENCES users(id),
  seller_id TEXT NOT NULL REFERENCES sellers(id),
  seller_shop_name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending_payment',
  payment_status TEXT NOT NULL DEFAULT 'pending',
  holding_status TEXT NOT NULL DEFAULT 'pending',
  delivery_status TEXT NOT NULL DEFAULT 'preparing',
  delivery_mode TEXT NOT NULL DEFAULT 'seller_manual',
  subtotal_kes INTEGER NOT NULL CHECK (subtotal_kes >= 0),
  delivery_fee_kes INTEGER NOT NULL DEFAULT 0 CHECK (delivery_fee_kes >= 0),
  tax_kes INTEGER NOT NULL DEFAULT 0 CHECK (tax_kes >= 0),
  commission_rate NUMERIC(5,4) NOT NULL DEFAULT 0.0500,
  commission_kes INTEGER NOT NULL DEFAULT 0 CHECK (commission_kes >= 0),
  seller_earnings_kes INTEGER NOT NULL DEFAULT 0 CHECK (seller_earnings_kes >= 0),
  refunded_product_amount_kes INTEGER NOT NULL DEFAULT 0,
  refunded_commission_kes INTEGER NOT NULL DEFAULT 0,
  refunded_delivery_fee_kes INTEGER NOT NULL DEFAULT 0,
  total_kes INTEGER NOT NULL CHECK (total_kes >= 0),
  acceptance_deadline_at TIMESTAMPTZ,
  dispatch_deadline_at TIMESTAMPTZ,
  accepted_at TIMESTAMPTZ,
  dispatched_at TIMESTAMPTZ,
  delivered_at TIMESTAMPTZ,
  inspection_ends_at TIMESTAMPTZ,
  buyer_confirmed_at TIMESTAMPTZ,
  released_at TIMESTAMPTZ,
  escrow_hold_ref TEXT,
  is_simulated BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_sub_orders_order ON seller_sub_orders(order_id);
CREATE INDEX IF NOT EXISTS idx_sub_orders_seller ON seller_sub_orders(seller_id);
CREATE INDEX IF NOT EXISTS idx_sub_orders_buyer ON seller_sub_orders(buyer_id);
CREATE INDEX IF NOT EXISTS idx_sub_orders_status ON seller_sub_orders(status);

CREATE TABLE IF NOT EXISTS deliveries (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  sub_order_id TEXT NOT NULL UNIQUE REFERENCES seller_sub_orders(id) ON DELETE CASCADE,
  seller_id TEXT NOT NULL REFERENCES sellers(id),
  mode TEXT NOT NULL DEFAULT 'seller_manual',
  provider_name TEXT NOT NULL DEFAULT 'Seller-Managed Delivery',
  delivery_method TEXT NOT NULL DEFAULT 'boda_boda',
  delivery_fee_kes INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'preparing',
  rider_name TEXT,
  rider_phone TEXT,
  courier_company TEXT,
  tracking_number TEXT,
  dispatch_date TIMESTAMPTZ,
  estimated_delivery_date TIMESTAMPTZ,
  delivered_date TIMESTAMPTZ,
  delivery_notes TEXT,
  proof_of_delivery_ref TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS delivery_otps (
  id TEXT PRIMARY KEY,
  sub_order_id TEXT NOT NULL REFERENCES seller_sub_orders(id) ON DELETE CASCADE,
  buyer_id TEXT NOT NULL REFERENCES users(id),
  otp_salt TEXT NOT NULL,
  otp_hash TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  max_attempts INTEGER NOT NULL DEFAULT 5,
  expires_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_delivery_otps_sub_order ON delivery_otps(sub_order_id);

CREATE TABLE IF NOT EXISTS escrow_holds (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  sub_order_id TEXT NOT NULL UNIQUE REFERENCES seller_sub_orders(id) ON DELETE CASCADE,
  provider TEXT NOT NULL,
  provider_ref TEXT NOT NULL,
  amount_kes INTEGER NOT NULL CHECK (amount_kes >= 0),
  currency TEXT NOT NULL DEFAULT 'KES',
  status TEXT NOT NULL DEFAULT 'secured',
  is_simulated BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS disputes (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  sub_order_id TEXT NOT NULL REFERENCES seller_sub_orders(id) ON DELETE CASCADE,
  buyer_id TEXT NOT NULL REFERENCES users(id),
  seller_id TEXT NOT NULL REFERENCES sellers(id),
  category TEXT NOT NULL,
  description TEXT NOT NULL,
  buyer_evidence JSONB NOT NULL DEFAULT '[]'::jsonb,
  seller_response TEXT,
  seller_evidence JSONB NOT NULL DEFAULT '[]'::jsonb,
  status TEXT NOT NULL DEFAULT 'open',
  resolution TEXT,
  refund_amount_kes INTEGER,
  resolution_notes TEXT,
  resolved_by_admin_id TEXT REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  resolved_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_disputes_sub_order ON disputes(sub_order_id);
CREATE INDEX IF NOT EXISTS idx_disputes_status ON disputes(status);

CREATE TABLE IF NOT EXISTS financial_ledger (
  id TEXT PRIMARY KEY,
  order_id TEXT REFERENCES orders(id),
  sub_order_id TEXT REFERENCES seller_sub_orders(id),
  seller_id TEXT REFERENCES sellers(id),
  buyer_id TEXT REFERENCES users(id),
  type TEXT NOT NULL,
  direction TEXT NOT NULL CHECK (direction IN ('credit', 'debit')),
  amount_kes INTEGER NOT NULL CHECK (amount_kes >= 0),
  currency TEXT NOT NULL DEFAULT 'KES',
  description TEXT NOT NULL,
  reference TEXT,
  is_simulated BOOLEAN NOT NULL DEFAULT FALSE,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ledger_order ON financial_ledger(order_id);
CREATE INDEX IF NOT EXISTS idx_ledger_seller ON financial_ledger(seller_id);
CREATE INDEX IF NOT EXISTS idx_ledger_type ON financial_ledger(type);

-- Enable Row Level Security (RLS) on all commerce, escrow, OTP & financial tables
-- (No SECURITY DEFINER views exist; direct anon/client access is denied by default.)
ALTER TABLE platform_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE seller_delivery_configs ENABLE ROW LEVEL SECURITY;
ALTER TABLE seller_sub_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE deliveries ENABLE ROW LEVEL SECURITY;
ALTER TABLE delivery_otps ENABLE ROW LEVEL SECURITY;
ALTER TABLE escrow_holds ENABLE ROW LEVEL SECURITY;
ALTER TABLE disputes ENABLE ROW LEVEL SECURITY;
ALTER TABLE financial_ledger ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Deny public platform_settings" ON platform_settings;
CREATE POLICY "Deny public platform_settings" ON platform_settings FOR ALL USING (FALSE) WITH CHECK (FALSE);
DROP POLICY IF EXISTS "Deny public delivery_otps" ON delivery_otps;
CREATE POLICY "Deny public delivery_otps" ON delivery_otps FOR ALL USING (FALSE) WITH CHECK (FALSE);
DROP POLICY IF EXISTS "Deny public escrow_holds" ON escrow_holds;
CREATE POLICY "Deny public escrow_holds" ON escrow_holds FOR ALL USING (FALSE) WITH CHECK (FALSE);
DROP POLICY IF EXISTS "Deny public financial_ledger" ON financial_ledger;
CREATE POLICY "Deny public financial_ledger" ON financial_ledger FOR ALL USING (FALSE) WITH CHECK (FALSE);

