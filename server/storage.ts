import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import type {
  AvatarGenerationJobRecord,
  AuditLogRecord,
  CookieConsentRecord,
  DeliveryRecord,
  DisputeRecord,
  EscrowHoldRecord,
  FinancialLedgerEntry,
  NotificationRecord,
  OrderRecord,
  PaymentRecord,
  PayoutDestinationRecord,
  PlatformCommerceSettings,
  ProductRecord,
  ProductReview,
  RefundRecord,
  SavedAvatarRecord,
  SavedHairstyleRecord,
  SavedOutfitRecord,
  SellerAccountRecord,
  SellerDeliveryConfig,
  SellerPayoutRecord,
  SellerSubOrder,
  SellerVerificationRecord,
  StylistConfig,
  StylistConversation,
  StylistMessage,
  TryOnRecord,
  UserPreferences,
  UserProfileData,
  UserRole,
} from '../src/shared/types.ts';
import { hashPassword, type SessionRecord } from './security.ts';
import { createDefaultPlatformSettings } from './commerce.ts';

export interface StoredUser {
  id: string;
  email: string;
  passwordHash: string;
  role: UserRole;
  emailVerified: boolean;
  displayName: string;
  phoneKe: string;
  isActive: boolean;
  mfaEnabled?: boolean;
  mfaSecretEncrypted?: string | null;
  mfaPendingSecretEncrypted?: string | null;
  mfaRecoveryCodeHashes?: string[];
  mfaLastUsedStep?: number | null;
  lastMfaAt?: string | null;
  googleSub?: string | null;
  acceptedTermsAt?: string | null;
  ageConfirmedAt?: string | null;
  marketingOptIn?: boolean;
  unsubscribedAt?: string | null;
  dataExportRequestedAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface StoredPasswordResetToken {
  id: string;
  userId: string;
  tokenHash: string;
  expiresAt: string;
  usedAt: string | null;
  createdAt: string;
}

export interface StoredCartItem {
  id: string;
  userId: string;
  productId: string;
  size: string;
  color: string;
  quantity: number;
  createdAt: string;
}

export interface StoredPayoutDestination extends PayoutDestinationRecord {
  mpesaPhoneKe?: string;
  bankName?: string;
  bankAccountNumber?: string;
}

export interface WebhookEventRecord {
  id: string;
  eventHash: string;
  providerRef: string;
  processedAt: string;
}

export interface StoredDeliveryOtp {
  id: string;
  subOrderId: string;
  buyerId: string;
  otpSalt: string;
  otpHash: string;
  /** Visible ONLY to the buyer in-app fallback; never exposed to sellers. */
  buyerPlainOtpForInApp?: string | null;
  attempts: number;
  maxAttempts: number;
  expiresAt: string;
  usedAt: string | null;
  createdAt: string;
}

export interface KladiDatabase {
  schemaVersion: number;
  users: StoredUser[];
  profiles: UserProfileData[];
  preferences: UserPreferences[];
  sessions: SessionRecord[];
  passwordResetTokens: StoredPasswordResetToken[];
  stylistConfigs: StylistConfig[];
  conversations: StylistConversation[];
  messages: StylistMessage[];
  avatars: SavedAvatarRecord[];
  outfits: SavedOutfitRecord[];
  savedHairstyles: SavedHairstyleRecord[];
  avatarJobs: AvatarGenerationJobRecord[];
  tryOnResults: TryOnRecord[];
  sellers: SellerAccountRecord[];
  verifications: SellerVerificationRecord[];
  payoutDestinations: StoredPayoutDestination[];
  payouts: SellerPayoutRecord[];
  products: ProductRecord[];
  reviews: ProductReview[];
  wishlist: { userId: string; productId: string; createdAt: string }[];
  recentlyViewed: { userId: string; productId: string; viewedAt: string }[];
  cartItems: StoredCartItem[];
  orders: OrderRecord[];
  payments: PaymentRecord[];
  refunds: RefundRecord[];
  webhookEvents: WebhookEventRecord[];
  notifications: NotificationRecord[];
  auditLogs: AuditLogRecord[];
  platformSettings: PlatformCommerceSettings;
  sellerDeliveryConfigs: SellerDeliveryConfig[];
  sellerSubOrders: SellerSubOrder[];
  deliveries: DeliveryRecord[];
  deliveryOtps: StoredDeliveryOtp[];
  escrowHolds: EscrowHoldRecord[];
  disputes: DisputeRecord[];
  ledgerEntries: FinancialLedgerEntry[];
  consentLogs: CookieConsentRecord[];
}

function getStorePath(): string {
  if (process.env.KLADI_STORE_PATH) {
    return path.resolve(process.env.KLADI_STORE_PATH);
  }
  if (process.env.VERCEL) {
    return path.join(os.tmpdir(), 'kladi_data', 'kladi_store.json');
  }
  return path.resolve(process.cwd(), 'data', 'kladi_store.json');
}

function createInitialCatalogueSeed(): {
  sellers: SellerAccountRecord[];
  products: ProductRecord[];
} {
  const now = new Date().toISOString();
  const sampleSellerId = 'seller_nairobi_atelier_sample';
  const sampleSeller: SellerAccountRecord = {
    id: sampleSellerId,
    userId: 'system_sample_catalogue',
    shopName: 'Savannah Tailoring House (Sample Atelier)',
    slug: 'savannah-tailoring-house',
    description:
      'Sample Kenyan atelier catalogue seeded for local preview. Real sellers register and undergo verification via the Seller Hub.',
    location: 'Westlands, Nairobi, Kenya',
    businessType: 'tailor_atelier',
    registrationNumber: '',
    kraPin: '',
    instagramUrl: '',
    status: 'approved',
    verificationStatus: 'verified',
    commissionRate: 0.05,
    availableBalanceKes: 0,
    pendingBalanceKes: 0,
    reviewNotes: 'Initial sample catalogue seed',
    createdAt: now,
    updatedAt: now,
  };

  const products: ProductRecord[] = [
    {
      id: 'prod_kladi_linen_trench',
      sellerId: sampleSellerId,
      sellerShopName: sampleSeller.shopName,
      sku: 'KLD-OTR-001',
      title: 'Feldgrau Linen Trench Coat',
      slug: 'feldgrau-linen-trench-coat',
      description:
        'Relaxed double-breasted trench cut from breathable East African cotton-linen blend in signature KLADI Feldgrau. Unlined sleeves and horn buttons tailored for Nairobi evenings.',
      categorySlug: 'outerwear',
      priceKes: 18500,
      compareAtPriceKes: 21000,
      colors: ['Feldgrau', 'Charcoal'],
      sizes: ['XS', 'S', 'M', 'L', 'XL'],
      materials: '65% Linen, 35% Organic Cotton',
      stockQuantity: 14,
      status: 'approved',
      images: ['/src/assets/images/kladi_product_trench_1797616626383.jpg'],
      avatarOutfitPatch: {
        outerwear: 'jacket',
        outerwearColor: '#3A4B41',
        outerwearSecondaryColor: '#2B3830',
      },
      isSampleCatalogue: true,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'prod_kladi_wheat_knit',
      sellerId: sampleSellerId,
      sellerShopName: sampleSeller.shopName,
      sku: 'KLD-KNT-002',
      title: 'Wheat Ribbed Merino Crewneck',
      slug: 'wheat-ribbed-merino-crewneck',
      description:
        'Fine-gauge textured crewneck sweater knitted in exact KLADI Wheat (#E6CFA7). Designed to layer smoothly beneath structured Feldgrau tailoring.',
      categorySlug: 'knitwear',
      priceKes: 9800,
      compareAtPriceKes: null,
      colors: ['Wheat', 'Feldgrau'],
      sizes: ['S', 'M', 'L', 'XL'],
      materials: '80% Merino Wool, 20% Recycled Nylon',
      stockQuantity: 22,
      status: 'approved',
      images: ['/src/assets/images/kladi_product_knit_1797616627188.jpg'],
      avatarOutfitPatch: {
        innerTop: 'sweater',
        innerTopColor: '#E6CFA7',
      },
      isSampleCatalogue: true,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'prod_kladi_feldgrau_trousers',
      sellerId: sampleSellerId,
      sellerShopName: sampleSeller.shopName,
      sku: 'KLD-TRS-003',
      title: 'Feldgrau Pleated Wide-Leg Trousers',
      slug: 'feldgrau-pleated-wide-leg-trousers',
      description:
        'High-waisted double-pleat trousers with a fluid drape in signature Feldgrau. Finished with deep slant pockets and adjustable waist tabs.',
      categorySlug: 'trousers',
      priceKes: 11200,
      compareAtPriceKes: 12900,
      colors: ['Feldgrau', 'Wheat'],
      sizes: ['28', '30', '32', '34', '36'],
      materials: '72% Tencel Twill, 28% Cotton',
      stockQuantity: 18,
      status: 'approved',
      images: ['/src/assets/images/kladi_product_trousers_1797616627777.jpg'],
      avatarOutfitPatch: {
        bottom: 'trousers',
        bottomColor: '#3A4B41',
      },
      isSampleCatalogue: true,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'prod_kladi_espresso_boots',
      sellerId: sampleSellerId,
      sellerShopName: sampleSeller.shopName,
      sku: 'KLD-FTW-004',
      title: 'Espresso Full-Grain Chelsea Boots',
      slug: 'espresso-full-grain-chelsea-boots',
      description:
        'Hand-lasted minimalist Chelsea boots crafted from full-grain leather with tonal elastic gussets and durable storm-welt soles built for city wear.',
      categorySlug: 'footwear',
      priceKes: 16400,
      compareAtPriceKes: null,
      colors: ['Espresso', 'Black'],
      sizes: ['38', '39', '40', '41', '42', '43', '44'],
      materials: '100% Full-Grain Leather Upper, Rubber Outsole',
      stockQuantity: 9,
      status: 'approved',
      images: ['/src/assets/images/kladi_product_boots_1797616626393.jpg'],
      avatarOutfitPatch: {
        shoes: 'boots',
        shoeColor: '#3D2B22',
        shoeAccentColor: '#1E1612',
      },
      isSampleCatalogue: true,
      createdAt: now,
      updatedAt: now,
    },
  ];

  return { sellers: [sampleSeller], products };
}

function createEmptyDb(): KladiDatabase {
  const { sellers, products } = createInitialCatalogueSeed();
  const db: KladiDatabase = {
    schemaVersion: 1,
    users: [],
    profiles: [],
    preferences: [],
    sessions: [],
    passwordResetTokens: [],
    stylistConfigs: [],
    conversations: [],
    messages: [],
    avatars: [],
    outfits: [],
    savedHairstyles: [],
    avatarJobs: [],
    tryOnResults: [],
    sellers,
    verifications: [],
    payoutDestinations: [],
    payouts: [],
    products,
    reviews: [],
    wishlist: [],
    recentlyViewed: [],
    cartItems: [],
    orders: [],
    payments: [],
    refunds: [],
    webhookEvents: [],
    notifications: [],
    auditLogs: [],
    platformSettings: createDefaultPlatformSettings(),
    sellerDeliveryConfigs: [],
    sellerSubOrders: [],
    deliveries: [],
    deliveryOtps: [],
    escrowHolds: [],
    disputes: [],
    ledgerEntries: [],
    consentLogs: [],
  };

  // Optional env-configured admin bootstrap (no unreachable random boot passwords)
  const adminEmail = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  const adminPass = process.env.ADMIN_PASSCODE?.trim();
  if (adminEmail && adminPass && adminPass.length >= 8) {
    const now = new Date().toISOString();
    const id = 'user_env_admin';
    db.users.push({
      id,
      email: adminEmail,
      passwordHash: hashPassword(adminPass),
      role: 'admin',
      emailVerified: true,
      displayName: 'KLADI Administrator',
      phoneKe: '',
      isActive: true,
      createdAt: now,
      updatedAt: now,
    });
    db.profiles.push({
      userId: id,
      displayName: 'KLADI Administrator',
      bio: '',
      city: 'Nairobi',
      country: 'Kenya',
      currency: 'KES',
      updatedAt: now,
    });
  }

  return db;
}

class AtomicStore {
  private cache: KladiDatabase | null = null;
  private writeQueue: Promise<void> = Promise.resolve();

  private loadFromDisk(): KladiDatabase {
    const file = getStorePath();
    if (!fs.existsSync(file)) {
      const initial = createEmptyDb();
      this.writeSync(initial);
      return initial;
    }
    try {
      const raw = fs.readFileSync(file, 'utf8');
      const parsed = JSON.parse(raw) as KladiDatabase;
      if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.users)) {
        throw new Error('Corrupt store format');
      }
      if (!Array.isArray(parsed.savedHairstyles)) parsed.savedHairstyles = [];
      if (!Array.isArray(parsed.avatarJobs)) parsed.avatarJobs = [];
      if (!Array.isArray(parsed.tryOnResults)) parsed.tryOnResults = [];
      if (!parsed.platformSettings) parsed.platformSettings = createDefaultPlatformSettings();
      if (!Array.isArray(parsed.sellerDeliveryConfigs)) parsed.sellerDeliveryConfigs = [];
      if (!Array.isArray(parsed.sellerSubOrders)) parsed.sellerSubOrders = [];
      if (!Array.isArray(parsed.deliveries)) parsed.deliveries = [];
      if (!Array.isArray(parsed.deliveryOtps)) parsed.deliveryOtps = [];
      if (!Array.isArray(parsed.escrowHolds)) parsed.escrowHolds = [];
      if (!Array.isArray(parsed.disputes)) parsed.disputes = [];
      if (!Array.isArray(parsed.ledgerEntries)) parsed.ledgerEntries = [];
      if (!Array.isArray(parsed.consentLogs)) parsed.consentLogs = [];
      return parsed;
    } catch {
      // Preserve corrupt file for recovery inspection and re-init cleanly
      const backupPath = `${file}.corrupt-${Date.now()}`;
      try {
        fs.copyFileSync(file, backupPath);
      } catch {
        // Ignore backup error
      }
      const initial = createEmptyDb();
      this.writeSync(initial);
      return initial;
    }
  }

  private writeSync(db: KladiDatabase): void {
    const file = getStorePath();
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = `${file}.${process.pid}.${crypto.randomBytes(6).toString('hex')}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(db, null, 2), 'utf8');
    fs.renameSync(tmp, file);
  }

  public getState(): KladiDatabase {
    if (!this.cache) {
      this.cache = this.loadFromDisk();
    }
    return this.cache;
  }

  public async mutate<T>(fn: (db: KladiDatabase) => T | Promise<T>): Promise<T> {
    let result!: T;
    let err: unknown = null;
    this.writeQueue = this.writeQueue.then(async () => {
      try {
        const db = this.getState();
        result = await fn(db);
        // Prune expired sessions opportunistically
        const now = Date.now();
        db.sessions = db.sessions.filter((s) => s.expiresAt > now);
        this.writeSync(db);
      } catch (e) {
        err = e;
      }
    });
    await this.writeQueue;
    if (err) throw err;
    return result;
  }

  public reload(): void {
    this.cache = this.loadFromDisk();
  }

  public getPersistenceInfo(): {
    mode: 'local_atomic_store' | 'supabase_postgres';
    supabaseConfigured: boolean;
    note: string;
  } {
    const supabaseConfigured = Boolean(
      process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY && process.env.DATABASE_URL
    );
    return {
      mode: supabaseConfigured ? 'supabase_postgres' : 'local_atomic_store',
      supabaseConfigured,
      note: supabaseConfigured
        ? 'Supabase credentials detected. Run /supabase/migrations/0001_kladi_schema.sql and connect pooler for full cloud persistence.'
        : 'Running on local mutex-serialized atomic JSON store (data/kladi_store.json). Configure Supabase PostgreSQL migrations for production multi-instance deployment.',
    };
  }
}

export const store = new AtomicStore();

export function appendAuditLog(
  db: KladiDatabase,
  entry: {
    actorUserId: string | null;
    actorRole: string | null;
    action: string;
    entityType: string;
    entityId?: string | null;
    metadata?: Record<string, unknown>;
  }
): void {
  db.auditLogs.unshift({
    id: `aud_${crypto.randomBytes(8).toString('hex')}`,
    actorUserId: entry.actorUserId,
    actorRole: entry.actorRole,
    action: entry.action,
    entityType: entry.entityType,
    entityId: entry.entityId ?? null,
    metadata: entry.metadata ?? {},
    createdAt: new Date().toISOString(),
  });
  // Bound log growth inside local atomic store
  if (db.auditLogs.length > 1000) {
    db.auditLogs.length = 1000;
  }
}

export function pushNotification(
  db: KladiDatabase,
  userId: string,
  title: string,
  body: string,
  category: string,
  linkPath: string | null = null
): void {
  db.notifications.unshift({
    id: `ntf_${crypto.randomBytes(8).toString('hex')}`,
    userId,
    title,
    body,
    category,
    isRead: false,
    linkPath,
    createdAt: new Date().toISOString(),
  });
  if (db.notifications.length > 500) {
    db.notifications.length = 500;
  }
}
