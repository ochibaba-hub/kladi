-- =============================================================================
-- KLADI Production PostgreSQL / Supabase Migration
-- Version: 0001_kladi_schema.sql
-- Covers: Auth/Profiles, AI Stylist, 3D Avatar Engine, Marketplace,
--         Cart/Checkout/Orders, IntaSend Payments/Refunds,
--         Seller KYC (Smile ID), M-Pesa Payouts, Reviews, Notifications, Audit
-- =============================================================================

create extension if not exists "pgcrypto";

-- Enumerations
do $$ begin
  create type user_role as enum ('customer', 'seller', 'admin');
exception when duplicate_object then null; end $$;

do $$ begin
  create type seller_status as enum ('draft', 'pending_review', 'approved', 'rejected', 'suspended');
exception when duplicate_object then null; end $$;

do $$ begin
  create type verification_status as enum ('not_started', 'pending', 'verified', 'rejected');
exception when duplicate_object then null; end $$;

do $$ begin
  create type product_status as enum ('draft', 'pending_review', 'approved', 'rejected', 'archived');
exception when duplicate_object then null; end $$;

do $$ begin
  create type order_status as enum ('pending_payment', 'paid', 'processing', 'shipped', 'delivered', 'cancelled', 'refund_requested', 'refunded');
exception when duplicate_object then null; end $$;

do $$ begin
  create type payment_status as enum ('pending', 'processing', 'completed', 'failed', 'cancelled', 'refunded');
exception when duplicate_object then null; end $$;

do $$ begin
  create type payout_status as enum ('requested', 'approved', 'processing', 'paid', 'rejected', 'failed');
exception when duplicate_object then null; end $$;

-- Helper trigger for updated_at
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- -----------------------------------------------------------------------------
-- 1. Users, Profiles, Preferences & Password Reset Tokens
-- -----------------------------------------------------------------------------
create table if not exists public.users (
  id uuid primary key default gen_random_uuid(),
  email text not null unique check (position('@' in email) > 1),
  password_hash text not null,
  role user_role not null default 'customer',
  email_verified boolean not null default false,
  display_name text not null check (char_length(display_name) between 1 and 80),
  phone_ke text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger trg_users_updated_at before update on public.users
  for each row execute function public.set_updated_at();

create table if not exists public.profiles (
  user_id uuid primary key references public.users(id) on delete cascade,
  display_name text not null check (char_length(display_name) between 1 and 80),
  bio text not null default '' check (char_length(bio) <= 400),
  city text not null default 'Nairobi',
  country text not null default 'Kenya',
  currency text not null default 'KES',
  avatar_url text,
  updated_at timestamptz not null default now()
);

create table if not exists public.user_preferences (
  user_id uuid primary key references public.users(id) on delete cascade,
  preferred_language text not null default 'en' check (preferred_language in ('en', 'sw')),
  style_tags text[] not null default '{}',
  preferred_sizes text[] not null default '{}',
  budget_min_kes integer not null default 0 check (budget_min_kes >= 0),
  budget_max_kes integer not null default 50000 check (budget_max_kes >= budget_min_kes),
  favorite_colors text[] not null default '{}',
  email_notifications boolean not null default true,
  order_updates boolean not null default true,
  updated_at timestamptz not null default now()
);

create table if not exists public.password_reset_tokens (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  token_hash text not null unique,
  expires_at timestamptz not null,
  used_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists idx_password_reset_user on public.password_reset_tokens(user_id, expires_at);

-- -----------------------------------------------------------------------------
-- 2. AI Stylist Config, Conversations & Messages
-- -----------------------------------------------------------------------------
create table if not exists public.stylist_configs (
  user_id uuid primary key references public.users(id) on delete cascade,
  stylist_name text not null default 'Nia' check (char_length(stylist_name) between 1 and 40),
  personality text not null default 'editorial' check (personality in ('editorial', 'warm', 'minimalist', 'bold', 'streetwear')),
  voice_tone text not null default 'refined' check (voice_tone in ('refined', 'casual', 'direct', 'playful')),
  language text not null default 'en' check (language in ('en', 'sw')),
  climate_city text not null default 'Nairobi',
  updated_at timestamptz not null default now()
);

create table if not exists public.conversations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 120),
  is_saved boolean not null default false,
  is_incognito boolean not null default false,
  language text not null default 'en' check (language in ('en', 'sw')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_conversations_user on public.conversations(user_id, updated_at desc);

create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  user_id uuid not null references public.users(id) on delete cascade,
  role text not null check (role in ('user', 'assistant')),
  content text not null,
  attachment_url text,
  recommended_product_ids text[] not null default '{}',
  created_at timestamptz not null default now()
);
create index if not exists idx_messages_conversation on public.messages(conversation_id, created_at asc);

-- -----------------------------------------------------------------------------
-- 3. 3D Avatar Studio (Mirrors firebase-blueprint.json & firestore.rules)
-- -----------------------------------------------------------------------------
create table if not exists public.saved_outfits (
  id text primary key check (id ~ '^[a-zA-Z0-9_\-]{1,128}$'),
  owner_id uuid not null references public.users(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 48),
  outfit jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_saved_outfits_owner on public.saved_outfits(owner_id, updated_at desc);

create table if not exists public.saved_avatars (
  id text primary key check (id ~ '^[a-zA-Z0-9_\-]{1,128}$'),
  owner_id uuid not null references public.users(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 48),
  source text not null check (source in ('default', 'photo', 'custom', 'template')),
  identity_notes text not null default '' check (char_length(identity_notes) <= 500),
  active_outfit_id text references public.saved_outfits(id) on delete set null,
  identity jsonb not null,
  last_outfit jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_saved_avatars_owner on public.saved_avatars(owner_id, updated_at desc);

-- -----------------------------------------------------------------------------
-- 4. Sellers, KYC Verifications & Payouts
-- -----------------------------------------------------------------------------
create table if not exists public.seller_accounts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references public.users(id) on delete cascade,
  shop_name text not null unique check (char_length(shop_name) between 2 and 80),
  slug text not null unique check (slug ~ '^[a-z0-9\-]{2,80}$'),
  description text not null default '' check (char_length(description) <= 1000),
  location text not null default 'Nairobi, Kenya',
  status seller_status not null default 'pending_review',
  verification_status verification_status not null default 'not_started',
  commission_rate numeric(5,4) not null default 0.1000 check (commission_rate between 0 and 0.50),
  available_balance_kes numeric(12,2) not null default 0 check (available_balance_kes >= 0),
  pending_balance_kes numeric(12,2) not null default 0 check (pending_balance_kes >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.seller_applications (
  id uuid primary key default gen_random_uuid(),
  seller_id uuid not null references public.seller_accounts(id) on delete cascade,
  user_id uuid not null references public.users(id) on delete cascade,
  business_type text not null check (business_type in ('independent_designer', 'boutique', 'tailor_atelier', 'registered_brand')),
  registration_number text,
  kra_pin text,
  instagram_url text,
  notes text not null default '',
  status seller_status not null default 'pending_review',
  reviewed_by uuid references public.users(id) on delete set null,
  review_notes text,
  reviewed_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.seller_verifications (
  id uuid primary key default gen_random_uuid(),
  seller_id uuid not null references public.seller_accounts(id) on delete cascade,
  provider text not null default 'smile_id',
  provider_job_id text,
  id_type text not null check (id_type in ('national_id', 'passport', 'business_cert')),
  document_ref text not null,
  status verification_status not null default 'pending',
  reviewer_notes text,
  submitted_at timestamptz not null default now(),
  verified_at timestamptz
);

create table if not exists public.payout_destinations (
  id uuid primary key default gen_random_uuid(),
  seller_id uuid not null references public.seller_accounts(id) on delete cascade,
  method text not null check (method in ('mpesa', 'bank_ke')),
  account_label text not null,
  masked_destination text not null,
  mpesa_phone_ke text,
  bank_name text,
  bank_account_number text,
  is_default boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.seller_payouts (
  id uuid primary key default gen_random_uuid(),
  seller_id uuid not null references public.seller_accounts(id) on delete cascade,
  destination_id uuid not null references public.payout_destinations(id),
  idempotency_key text not null unique,
  amount_kes numeric(12,2) not null check (amount_kes > 0),
  fee_kes numeric(12,2) not null default 0 check (fee_kes >= 0),
  net_amount_kes numeric(12,2) not null check (net_amount_kes > 0),
  status payout_status not null default 'requested',
  provider_reference text,
  admin_notes text,
  requested_at timestamptz not null default now(),
  processed_at timestamptz
);

-- -----------------------------------------------------------------------------
-- 5. Marketplace Catalogue, Images, Inventory, Wishlist & Recently Viewed
-- -----------------------------------------------------------------------------
create table if not exists public.products (
  id uuid primary key default gen_random_uuid(),
  seller_id uuid not null references public.seller_accounts(id) on delete cascade,
  sku text not null unique,
  title text not null check (char_length(title) between 2 and 120),
  slug text not null,
  description text not null check (char_length(description) <= 3000),
  category_slug text not null,
  price_kes numeric(12,2) not null check (price_kes >= 0),
  compare_at_price_kes numeric(12,2),
  colors text[] not null default '{}',
  sizes text[] not null default '{}',
  materials text not null default '',
  stock_quantity integer not null default 0 check (stock_quantity >= 0),
  status product_status not null default 'pending_review',
  avatar_slot text,
  avatar_preset_json jsonb,
  is_sample_catalogue boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_products_status_cat on public.products(status, category_slug, created_at desc);
create index if not exists idx_products_seller on public.products(seller_id, updated_at desc);

create table if not exists public.product_images (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products(id) on delete cascade,
  url text not null,
  alt_text text not null default '',
  sort_order integer not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists public.inventory_adjustments (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products(id) on delete cascade,
  actor_user_id uuid references public.users(id) on delete set null,
  delta integer not null,
  reason text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.wishlist_items (
  user_id uuid not null references public.users(id) on delete cascade,
  product_id uuid not null references public.products(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, product_id)
);

create table if not exists public.recently_viewed (
  user_id uuid not null references public.users(id) on delete cascade,
  product_id uuid not null references public.products(id) on delete cascade,
  viewed_at timestamptz not null default now(),
  primary key (user_id, product_id)
);

-- -----------------------------------------------------------------------------
-- 6. Carts, Orders, Payments & Refunds
-- -----------------------------------------------------------------------------
create table if not exists public.carts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references public.users(id) on delete cascade,
  updated_at timestamptz not null default now()
);

create table if not exists public.cart_items (
  id uuid primary key default gen_random_uuid(),
  cart_id uuid not null references public.carts(id) on delete cascade,
  product_id uuid not null references public.products(id) on delete cascade,
  size text not null default 'M',
  color text not null default 'Feldgrau',
  quantity integer not null check (quantity between 1 and 20),
  created_at timestamptz not null default now(),
  unique (cart_id, product_id, size, color)
);

create table if not exists public.orders (
  id uuid primary key default gen_random_uuid(),
  order_number text not null unique,
  buyer_id uuid not null references public.users(id) on delete restrict,
  idempotency_key text unique,
  status order_status not null default 'pending_payment',
  currency text not null default 'KES',
  subtotal_kes numeric(12,2) not null check (subtotal_kes >= 0),
  delivery_fee_kes numeric(12,2) not null default 0 check (delivery_fee_kes >= 0),
  platform_fee_kes numeric(12,2) not null default 0 check (platform_fee_kes >= 0),
  total_kes numeric(12,2) not null check (total_kes >= 0),
  shipping_full_name text not null,
  shipping_phone_ke text not null,
  shipping_county text not null,
  shipping_address text not null,
  tracking_code text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_orders_buyer on public.orders(buyer_id, created_at desc);

create table if not exists public.order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  product_id uuid not null references public.products(id) on delete restrict,
  seller_id uuid not null references public.seller_accounts(id) on delete restrict,
  title_snapshot text not null,
  unit_price_kes numeric(12,2) not null,
  size text not null,
  color text not null,
  quantity integer not null check (quantity >= 1),
  line_total_kes numeric(12,2) not null,
  fulfilment_status text not null default 'pending' check (fulfilment_status in ('pending', 'packed', 'shipped', 'delivered', 'cancelled'))
);

create table if not exists public.payments (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  provider text not null default 'intasend',
  provider_env text not null default 'sandbox',
  provider_ref text unique,
  idempotency_key text not null unique,
  method text not null default 'mpesa_stk',
  phone_ke text,
  amount_kes numeric(12,2) not null check (amount_kes > 0),
  status payment_status not null default 'pending',
  raw_event_hash text,
  paid_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.refunds (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  payment_id uuid references public.payments(id) on delete set null,
  requested_by uuid not null references public.users(id),
  amount_kes numeric(12,2) not null check (amount_kes > 0),
  reason text not null check (char_length(reason) between 5 and 500),
  status text not null default 'requested' check (status in ('requested', 'approved', 'rejected', 'completed')),
  admin_notes text,
  created_at timestamptz not null default now(),
  resolved_at timestamptz
);

-- -----------------------------------------------------------------------------
-- 7. Reviews, Notifications & Security Audit Logs
-- -----------------------------------------------------------------------------
create table if not exists public.reviews (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products(id) on delete cascade,
  user_id uuid not null references public.users(id) on delete cascade,
  rating integer not null check (rating between 1 and 5),
  comment text not null check (char_length(comment) <= 1000),
  status text not null default 'published' check (status in ('published', 'hidden', 'flagged')),
  created_at timestamptz not null default now()
);
create index if not exists idx_reviews_product on public.reviews(product_id, status, created_at desc);

create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  title text not null,
  body text not null,
  category text not null default 'general',
  is_read boolean not null default false,
  link_path text,
  created_at timestamptz not null default now()
);
create index if not exists idx_notifications_user on public.notifications(user_id, is_read, created_at desc);

create table if not exists public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  actor_user_id uuid references public.users(id) on delete set null,
  actor_role text,
  action text not null,
  entity_type text not null,
  entity_id text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists idx_audit_logs_created on public.audit_logs(created_at desc);

-- -----------------------------------------------------------------------------
-- 8. Row Level Security (RLS) Baseline
-- -----------------------------------------------------------------------------
alter table public.users enable row level security;
alter table public.profiles enable row level security;
alter table public.user_preferences enable row level security;
alter table public.stylist_configs enable row level security;
alter table public.conversations enable row level security;
alter table public.messages enable row level security;
alter table public.saved_avatars enable row level security;
alter table public.saved_outfits enable row level security;
alter table public.wishlist_items enable row level security;
alter table public.recently_viewed enable row level security;
alter table public.carts enable row level security;
alter table public.cart_items enable row level security;
alter table public.orders enable row level security;
alter table public.order_items enable row level security;
alter table public.payments enable row level security;
alter table public.refunds enable row level security;
alter table public.seller_accounts enable row level security;
alter table public.products enable row level security;
alter table public.notifications enable row level security;
alter table public.reviews enable row level security;
alter table public.audit_logs enable row level security;

-- Public catalogue read ONLY for approved products
create policy "Public read approved products" on public.products
  for select using (status = 'approved');

create policy "Public read published reviews" on public.reviews
  for select using (status = 'published');

-- Owner-scoped policies (Supabase Auth JWT sub = user_id)
create policy "Owner read own profile" on public.profiles
  for select using (auth.uid() = user_id);
create policy "Owner update own profile" on public.profiles
  for update using (auth.uid() = user_id);

create policy "Owner manage avatars" on public.saved_avatars
  for all using (auth.uid() = owner_id) with check (auth.uid() = owner_id);

create policy "Owner manage outfits" on public.saved_outfits
  for all using (auth.uid() = owner_id) with check (auth.uid() = owner_id);

create policy "Owner manage conversations" on public.conversations
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

create policy "Owner manage messages" on public.messages
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

create policy "Owner read own orders" on public.orders
  for select using (auth.uid() = buyer_id);

create policy "Owner read own notifications" on public.notifications
  for select using (auth.uid() = user_id);

-- Audit logs: service role / admin only (no direct public access)
create policy "No public audit log access" on public.audit_logs
  for all using (false);
