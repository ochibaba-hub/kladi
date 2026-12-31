import 'dotenv/config';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import express, { type NextFunction, type Request, type Response } from 'express';
import type {
  CartItemView,
  OrderRecord,
  PublicUser,
  SellerAccountRecord,
  StylistConfig,
  UserPreferences,
  UserProfileData,
} from './src/shared/types.ts';
import {
  cartAddSchema,
  changePasswordSchema,
  forgotPasswordSchema,
  loginSchema,
  normalizeKenyaPhone,
  orderCreateSchema,
  payoutDestinationSchema,
  payoutRequestSchema,
  preferencesUpdateSchema,
  productCreateSchema,
  profileUpdateSchema,
  refundRequestSchema,
  registerSchema,
  resetPasswordSchema,
  reviewCreateSchema,
  avatarGenerateSchema,
  safeIdSchema,
  saveAvatarSchema,
  saveHairstyleSchema,
  saveOutfitSchema,
  sellerApplySchema,
  sellerVerificationSchema,
  stylistChatSchema,
  stylistConfigSchema,
  stylistTtsSchema,
  tryOnGenerateSchema,
} from './src/shared/validation.ts';
import {
  apiNoCacheHeaders,
  buildOtpAuthUri,
  clearSessionCookie,
  createMfaTicket,
  createRateLimiter,
  createSessionToken,
  buildSecurityTxt,
  createUnsubscribeToken,
  csrfOriginGuard,
  decryptPii,
  encryptPii,
  evaluateOrderFraudRisk,
  extractRequestToken,
  generateBase32Secret,
  generateOpaqueToken,
  generateRecoveryCodes,
  hashIp,
  hashPassword,
  hashToken,
  maskAccount,
  maskPhone,
  normalizeSafeEmail,
  normalizeSafeText,
  rejectPrototypePollution,
  rejectRequestSmugglingHeaders,
  resolveSafeProductUpload,
  safeTimingEqual,
  sanitizeAiUserInput,
  saveSafeUpload,
  securityHeaders,
  setSessionCookie,
  verifyFirebaseIdToken,
  verifyMfaTicket,
  verifyPassword,
  verifySignedTokenStructure,
  verifyTotpCode,
  verifyTurnstileToken,
  verifyUnsubscribeToken,
} from './server/security.ts';
import { appendAuditLog, pushNotification, store, type StoredUser } from './server/storage.ts';
import { buildRobotsTxt, buildSitemapXml } from './server/seo.ts';
import {
  getVoicePipelineStatus,
  synthesizeKokoroSpeech,
  transcribeWithWhisper,
} from './server/voicePipeline.ts';
import {
  analyzePhotoForStyling,
  generateStylistReply,
  getGroqStylistStatus,
  searchWebClothing,
} from './server/gemini.ts';
import {
  CartesiaError,
  getCartesiaStatus,
  synthesizeCartesiaSpeech,
} from './server/cartesia.ts';
import {
  FashnError,
  getFashnStatus,
  resolveSafeTryOnUpload,
  runFashnTryOn,
} from './server/fashn.ts';
import {
  fetchExternalProductFeed,
  getIntegrationStatuses,
  getPhotoTo3DStatus,
  getVirtualTryOnStatus,
  getWeatherContext,
  initiateMpesaStkPush,
  queryMpesaStkStatus,
  submitSmileIdVerification,
  verifyMpesaCallbackAuth,
} from './server/adapters.ts';
import {
  createAvaturnWebSession,
  getAvatarProviderCapabilities,
  startAvatarGeneration,
  verifyAvaturnWebhookAuth,
} from './server/avatarProvider.ts';
import {
  getGarmentAiAdapterStatus,
  resolveSafeGarmentAssetPath,
  saveValidatedGarmentAsset,
} from './server/garmentService.ts';
import type { GarmentQualityCategory } from './src/shared/types.ts';
import {
  appendLedgerEntry,
  buildAdminFinancialSummary,
  calculateCommissionBreakdown,
  calculateSellerDeliveryFee,
  DEFAULT_COMMISSION_RATE,
  getCommerceConfig,
} from './server/commerce.ts';
import { applyVerifiedOrderPayment, registerCommerceRoutes } from './server/commerceRoutes.ts';

declare global {
  namespace Express {
    interface Request {
      authUser?: StoredUser;
      authTokenHash?: string;
      rawBody?: Buffer;
    }
  }
}

const DELIVERY_FEE_NAIROBI_KES = 250;
const DELIVERY_FEE_OTHER_KES = 500;
const PLATFORM_COMMISSION_RATE = DEFAULT_COMMISSION_RATE;

function getFirebaseProjectId(): string {
  const fromEnv = process.env.FIREBASE_PROJECT_ID?.trim();
  if (fromEnv) return fromEnv;
  try {
    const raw = fs.readFileSync(path.resolve(process.cwd(), 'firebase-applet-config.json'), 'utf8');
    const cfg = JSON.parse(raw) as { projectId?: string };
    return cfg.projectId || '';
  } catch {
    return '';
  }
}

function toPublicUser(u: StoredUser): PublicUser {
  return {
    id: u.id,
    email: u.email,
    displayName: u.displayName,
    role: u.role,
    emailVerified: u.emailVerified,
    phoneKe: u.phoneKe,
    mfaEnabled: Boolean(u.mfaEnabled),
    marketingOptIn: Boolean(u.marketingOptIn),
    acceptedTermsAt: u.acceptedTermsAt ?? null,
    ageConfirmedAt: u.ageConfirmedAt ?? null,
    createdAt: u.createdAt,
  };
}

function getOrCreateProfile(db: ReturnType<typeof store.getState>, user: StoredUser): UserProfileData {
  let profile = db.profiles.find((p) => p.userId === user.id);
  if (!profile) {
    profile = {
      userId: user.id,
      displayName: user.displayName,
      bio: '',
      city: 'Nairobi',
      country: 'Kenya',
      currency: 'KES',
      updatedAt: new Date().toISOString(),
    };
    db.profiles.push(profile);
  }
  return profile;
}

function getOrCreatePreferences(db: ReturnType<typeof store.getState>, userId: string): UserPreferences {
  let prefs = db.preferences.find((p) => p.userId === userId);
  if (!prefs) {
    prefs = {
      userId,
      preferredLanguage: 'en',
      styleTags: ['Minimalist', 'Tailored'],
      preferredSizes: ['M'],
      budgetMinKes: 3000,
      budgetMaxKes: 30000,
      favoriteColors: ['Feldgrau', 'Wheat'],
      emailNotifications: true,
      orderUpdates: true,
      updatedAt: new Date().toISOString(),
    };
    db.preferences.push(prefs);
  }
  return prefs;
}

function getOrCreateStylistConfig(db: ReturnType<typeof store.getState>, userId: string): StylistConfig {
  let cfg = db.stylistConfigs.find((c) => c.userId === userId);
  if (!cfg) {
    cfg = {
      userId,
      stylistName: 'Nia',
      personality: 'editorial',
      voiceTone: 'refined',
      language: 'en',
      climateCity: 'Nairobi',
      updatedAt: new Date().toISOString(),
    };
    db.stylistConfigs.push(cfg);
  }
  return cfg;
}

function slugify(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 72);
}

function buildCartView(db: ReturnType<typeof store.getState>, userId: string): {
  items: CartItemView[];
  subtotalKes: number;
  count: number;
} {
  const rawItems = db.cartItems.filter((c) => c.userId === userId);
  const items: CartItemView[] = [];
  let subtotalKes = 0;
  let count = 0;
  for (const item of rawItems) {
    const prod = db.products.find((p) => p.id === item.productId && p.status === 'approved');
    if (!prod) continue;
    const qty = Math.min(item.quantity, Math.max(0, prod.stockQuantity));
    if (qty <= 0) continue;
    const lineTotalKes = prod.priceKes * qty;
    subtotalKes += lineTotalKes;
    count += qty;
    items.push({
      id: item.id,
      productId: prod.id,
      title: prod.title,
      image: prod.images[0] || '',
      sellerShopName: prod.sellerShopName,
      size: item.size,
      color: item.color,
      unitPriceKes: prod.priceKes,
      quantity: qty,
      stockQuantity: prod.stockQuantity,
      lineTotalKes,
    });
  }
  return { items, subtotalKes, count };
}

function attachAuth(req: Request, _res: Response, next: NextFunction): void {
  const token = extractRequestToken(req);
  if (!token) {
    next();
    return;
  }
  const parsed = verifySignedTokenStructure(token);
  if (!parsed.valid || !parsed.userId) {
    next();
    return;
  }
  const tokenHash = hashToken(token);
  const db = store.getState();
  const session = db.sessions.find((s) => s.tokenHash === tokenHash && s.expiresAt > Date.now());
  if (!session) {
    next();
    return;
  }
  const user = db.users.find((u) => u.id === session.userId && u.isActive);
  if (!user) {
    next();
    return;
  }
  req.authUser = user;
  req.authTokenHash = tokenHash;
  next();
}

function requireAuth(req: Request, res: Response, next: NextFunction): void {
  if (!req.authUser) {
    res.status(401).json({ error: 'Authentication required. Please sign in to continue.' });
    return;
  }
  next();
}

function requireAdmin(req: Request, res: Response, next: NextFunction): void {
  if (!req.authUser) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  const ownerSub = process.env.OWNER_ADMIN_GOOGLE_SUB?.trim();
  const ownerEmail = process.env.OWNER_ADMIN_EMAIL?.trim().toLowerCase();
  const matchesOwnerSub = !ownerSub || (Boolean(req.authUser.googleSub) && safeTimingEqual(req.authUser.googleSub!, ownerSub));
  const matchesOwnerEmail = !ownerEmail || safeTimingEqual(req.authUser.email.toLowerCase(), ownerEmail);

  if (req.authUser.role !== 'admin' || !matchesOwnerSub || !matchesOwnerEmail) {
    res.status(403).json({ error: 'Administrator access required.' });
    return;
  }
  if (process.env.REQUIRE_ADMIN_MFA === 'true') {
    if (!req.authUser.mfaEnabled) {
      res.status(403).json({
        error: 'Two-factor authentication (2FA) is required for administrator actions. Please enable it in your Account settings.',
        mfaSetupRequired: true,
      });
      return;
    }
    // Require fresh MFA verification for sensitive state-changing admin actions
    if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) {
      const maxFreshMinutes = Math.max(5, Number(process.env.ADMIN_FRESH_AUTH_MAX_MINUTES || 30));
      const lastMfaMs = req.authUser.lastMfaAt ? new Date(req.authUser.lastMfaAt).getTime() : 0;
      if (!lastMfaMs || Date.now() - lastMfaMs > maxFreshMinutes * 60_000) {
        res.status(401).json({
          error: `Fresh 2FA verification (within ${maxFreshMinutes} minutes) is required for this sensitive administrator action.`,
          reauthRequired: true,
        });
        return;
      }
    }
  }
  // Audit every privileged state-changing admin action
  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) {
    const actorId = req.authUser.id;
    const actionPath = req.path.slice(0, 120);
    const method = req.method;
    void store.mutate((db) => {
      appendAuditLog(db, {
        actorUserId: actorId,
        actorRole: 'admin',
        action: 'ADMIN_PRIVILEGED_ACTION',
        entityType: 'endpoint',
        entityId: `${method} ${actionPath}`,
      });
    });
  }
  next();
}

function getSellerForUser(db: ReturnType<typeof store.getState>, userId: string): SellerAccountRecord | undefined {
  return db.sellers.find((s) => s.userId === userId);
}

function computeDeliveryFee(county: string): number {
  return county.trim().toLowerCase() === 'nairobi' ? DELIVERY_FEE_NAIROBI_KES : DELIVERY_FEE_OTHER_KES;
}

export function createApiApp(): express.Express {
  const app = express();
  const proxyHops = Math.max(0, Math.min(3, Number(process.env.TRUST_PROXY_HOPS ?? 1) || 1));
  app.set('trust proxy', proxyHops);
  app.use(rejectRequestSmugglingHeaders);
  app.use(securityHeaders);
  app.use('/api', apiNoCacheHeaders);

  // Capture raw body for Daraja M-Pesa callback verification
  app.use(
    express.json({
      limit: '12mb',
      verify: (req: Request, _res, buf) => {
        if (
          req.originalUrl.startsWith('/api/payments/mpesa/callback') ||
          req.originalUrl.startsWith('/api/payments/intasend/webhook')
        ) {
          req.rawBody = Buffer.from(buf);
        }
      },
    })
  );
  app.use(rejectPrototypePollution);

  // Safe CORS for local / same-origin / configured origins
  app.use((req, res, next) => {
    const origin = req.headers.origin;
    const allowed = new Set<string>(['http://localhost:3000', 'http://127.0.0.1:3000']);
    if (process.env.APP_URL) allowed.add(process.env.APP_URL.replace(/\/$/, ''));
    if (process.env.VERCEL_URL) allowed.add(`https://${process.env.VERCEL_URL.replace(/\/$/, '')}`);
    if (process.env.VERCEL_PROJECT_PRODUCTION_URL) {
      allowed.add(`https://${process.env.VERCEL_PROJECT_PRODUCTION_URL.replace(/\/$/, '')}`);
    }
    if (process.env.ALLOWED_ORIGINS) {
      for (const o of process.env.ALLOWED_ORIGINS.split(',')) {
        const clean = o.trim().replace(/\/$/, '');
        if (clean) allowed.add(clean);
      }
    }
    if (origin && allowed.has(origin.replace(/\/$/, ''))) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Mpesa-Callback-Secret, X-Mpesa-Signature, X-Intasend-Signature');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
    }
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  app.use('/api', csrfOriginGuard);
  app.use('/api', attachAuth);

  const authLimiter = createRateLimiter('auth', 30, 15 * 60 * 1000);
  const aiLimiter = createRateLimiter('ai', 25, 10 * 60 * 1000);
  const checkoutLimiter = createRateLimiter('checkout', 20, 10 * 60 * 1000);

  // ---------------------------------------------------------------------------
  // Health & Uploaded Product Images
  // ---------------------------------------------------------------------------
  app.get('/api/health', (_req, res) => {
    const db = store.getState();
    res.json({
      status: 'ok',
      service: 'KLADI API',
      timestamp: new Date().toISOString(),
      persistence: store.getPersistenceInfo(),
      counts: {
        publishedProducts: db.products.filter((p) => p.status === 'approved').length,
        hasAdminAccount: db.users.some((u) => u.role === 'admin'),
      },
      integrations: getIntegrationStatuses(),
    });
  });

  app.get('/api/uploads/products/:filename', (req, res) => {
    const filePath = resolveSafeProductUpload(String(req.params.filename || ''));
    if (!filePath) {
      res.status(404).json({ error: 'Image not found.' });
      return;
    }
    res.sendFile(filePath);
  });

  // ---------------------------------------------------------------------------
  // Auth & Password Recovery (Replaces legacy HTTP 501 with real token flow)
  // ---------------------------------------------------------------------------
  app.get('/api/auth/admin-bootstrap-status', (_req, res) => {
    const db = store.getState();
    res.json({
      hasAdmin: db.users.some((u) => u.role === 'admin'),
    });
  });

  app.post('/api/auth/admin-bootstrap', authLimiter, requireAuth, async (req, res) => {
    const isProd = process.env.NODE_ENV === 'production';
    const allowBootstrap = process.env.ALLOW_ADMIN_BOOTSTRAP === 'true';
    const bootstrapSecret = process.env.OWNER_BOOTSTRAP_SECRET?.trim() || '';
    const providedSecret = String(req.headers['x-bootstrap-secret'] || '').trim();
    const secretOk = Boolean(bootstrapSecret && providedSecret && safeTimingEqual(providedSecret, bootstrapSecret));

    // Never allow ordinary users to self-promote in production or without explicit server bootstrap authorization
    if (isProd || (!allowBootstrap && !secretOk)) {
      res.status(403).json({
        error: 'Administrator provisioning is disabled on this endpoint. Configure owner admin identity server-side.',
      });
      return;
    }
    try {
      const updated = await store.mutate((db) => {
        if (db.users.some((u) => u.role === 'admin')) {
          const err = new Error('An administrator account already exists.');
          (err as { status?: number }).status = 409;
          throw err;
        }
        const user = db.users.find((u) => u.id === req.authUser!.id);
        if (!user) {
          const err = new Error('User not found.');
          (err as { status?: number }).status = 404;
          throw err;
        }
        user.role = 'admin';
        user.updatedAt = new Date().toISOString();
        appendAuditLog(db, {
          actorUserId: user.id,
          actorRole: 'admin',
          action: 'ADMIN_BOOTSTRAP_CLAIMED',
          entityType: 'user',
          entityId: user.id,
        });
        return toPublicUser(user);
      });
      res.json({ user: updated });
    } catch (err) {
      const status = (err as { status?: number }).status || 400;
      res.status(status).json({ error: err instanceof Error ? err.message : 'Unable to claim admin role.' });
    }
  });

  app.post('/api/auth/register', authLimiter, async (req, res) => {
    const parsed = registerSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid registration data.' });
      return;
    }
    if (parsed.data.acceptedTerms === false) {
      res.status(400).json({ error: 'You must accept the Terms of Service and Privacy Policy to create an account.' });
      return;
    }
    if (parsed.data.ageConfirmed === false) {
      res.status(400).json({ error: 'You must confirm you are 18+ or have parent/guardian consent to register.' });
      return;
    }
    const turnstile = await verifyTurnstileToken(parsed.data.turnstileToken, req.ip);
    if (!turnstile.ok) {
      res.status(400).json({ error: turnstile.error || 'Bot verification failed.' });
      return;
    }
    let email = '';
    try {
      email = normalizeSafeEmail(parsed.data.email);
    } catch (e) {
      res.status(400).json({ error: e instanceof Error ? e.message : 'Invalid email address.' });
      return;
    }
    const cleanDisplayName = normalizeSafeText(parsed.data.displayName, 80);
    if (cleanDisplayName.length < 2) {
      res.status(400).json({ error: 'Display name must be at least 2 visible characters.' });
      return;
    }
    try {
      const result = await store.mutate((db) => {
        if (db.users.some((u) => u.email === email)) {
          const err = new Error('An account with this email already exists.');
          (err as { status?: number }).status = 409;
          throw err;
        }
        const now = new Date().toISOString();
        const userId = `usr_${crypto.randomBytes(10).toString('hex')}`;
        const user: StoredUser = {
          id: userId,
          email,
          passwordHash: hashPassword(parsed.data.password),
          role: 'customer',
          emailVerified: false,
          displayName: cleanDisplayName,
          phoneKe: parsed.data.phoneKe ? normalizeKenyaPhone(parsed.data.phoneKe) : '',
          isActive: true,
          mfaEnabled: false,
          googleSub: null,
          acceptedTermsAt: parsed.data.acceptedTerms ? now : null,
          ageConfirmedAt: parsed.data.ageConfirmed ? now : null,
          marketingOptIn: Boolean(parsed.data.marketingOptIn),
          unsubscribedAt: parsed.data.marketingOptIn ? null : now,
          createdAt: now,
          updatedAt: now,
        };
        db.users.push(user);
        getOrCreateProfile(db, user);
        const prefs = getOrCreatePreferences(db, userId);
        prefs.emailNotifications = Boolean(parsed.data.marketingOptIn);
        getOrCreateStylistConfig(db, userId);
        const { token, session } = createSessionToken(userId);
        db.sessions.push(session);
        pushNotification(
          db,
          userId,
          'Welcome to KLADI',
          'Your personal AI stylist, 3D Avatar Studio, and marketplace account is ready.',
          'account',
          '/stylist'
        );
        appendAuditLog(db, {
          actorUserId: userId,
          actorRole: user.role,
          action: 'USER_REGISTERED',
          entityType: 'user',
          entityId: userId,
          metadata: {
            acceptedTerms: Boolean(parsed.data.acceptedTerms),
            ageConfirmed: Boolean(parsed.data.ageConfirmed),
            marketingOptIn: Boolean(parsed.data.marketingOptIn),
          },
        });
        return { user: toPublicUser(user), token };
      });
      setSessionCookie(res, result.token, req);
      res.status(201).json(result);
    } catch (err) {
      const status = (err as { status?: number }).status || 500;
      res.status(status).json({ error: err instanceof Error ? err.message : 'Registration failed.' });
    }
  });

  app.post('/api/auth/login', authLimiter, async (req, res) => {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Please provide a valid email and password.' });
      return;
    }
    const turnstile = await verifyTurnstileToken(parsed.data.turnstileToken, req.ip);
    if (!turnstile.ok) {
      res.status(400).json({ error: turnstile.error || 'Bot verification failed.' });
      return;
    }
    let email = '';
    try {
      email = normalizeSafeEmail(parsed.data.email);
    } catch {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }
    try {
      const result = await store.mutate((db) => {
        const user = db.users.find((u) => u.email === email);
        if (!user || !user.isActive || !verifyPassword(parsed.data.password, user.passwordHash)) {
          const err = new Error('Invalid email or password.');
          (err as { status?: number }).status = 401;
          throw err;
        }
        if (user.mfaEnabled && user.mfaSecretEncrypted) {
          return {
            requiresMfa: true as const,
            mfaTicket: createMfaTicket(user.id),
            email: user.email,
          };
        }
        const { token, session } = createSessionToken(user.id, undefined, { authMethod: 'password' });
        db.sessions.push(session);
        appendAuditLog(db, {
          actorUserId: user.id,
          actorRole: user.role,
          action: user.role === 'admin' ? 'ADMIN_LOGIN' : 'USER_LOGIN',
          entityType: 'user',
          entityId: user.id,
        });
        return { requiresMfa: false as const, user: toPublicUser(user), token };
      });
      if ('requiresMfa' in result && result.requiresMfa) {
        res.status(200).json(result);
        return;
      }
      setSessionCookie(res, result.token, req);
      res.json({ user: result.user, token: result.token });
    } catch (err) {
      const status = (err as { status?: number }).status || 500;
      res.status(status).json({ error: err instanceof Error ? err.message : 'Login failed.' });
    }
  });

  // ---------------------------------------------------------------------------
  // Two-Factor Authentication (RFC 6238 TOTP Authenticator App)
  // ---------------------------------------------------------------------------
  app.post('/api/auth/mfa/setup', authLimiter, requireAuth, async (req, res) => {
    try {
      const secret = generateBase32Secret(20);
      const otpauthUri = buildOtpAuthUri(req.authUser!.email, secret, 'KLADI');
      await store.mutate((db) => {
        const user = db.users.find((u) => u.id === req.authUser!.id);
        if (!user) throw new Error('Account not found.');
        user.mfaPendingSecretEncrypted = encryptPii(secret);
        user.updatedAt = new Date().toISOString();
      });
      res.json({
        secret,
        otpauthUri,
        issuer: 'KLADI',
        periodSeconds: 30,
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Could not initialize 2FA.' });
    }
  });

  app.post('/api/auth/mfa/enable', authLimiter, requireAuth, async (req, res) => {
    const code = typeof req.body?.code === 'string' ? req.body.code.trim() : '';
    if (!code) {
      res.status(400).json({ error: 'Enter the 6-digit code from your authenticator app.' });
      return;
    }
    try {
      const outcome = await store.mutate((db) => {
        const user = db.users.find((u) => u.id === req.authUser!.id);
        if (!user || !user.mfaPendingSecretEncrypted) {
          const err = new Error('Please start 2FA setup first.');
          (err as { status?: number }).status = 400;
          throw err;
        }
        const secret = decryptPii(user.mfaPendingSecretEncrypted);
        const check = verifyTotpCode(secret, code, 1, user.mfaLastUsedStep);
        if (!check.valid) {
          const err = new Error('Invalid 6-digit authenticator code.');
          (err as { status?: number }).status = 400;
          throw err;
        }
        const recovery = generateRecoveryCodes(8);
        const nowIso = new Date().toISOString();
        user.mfaSecretEncrypted = user.mfaPendingSecretEncrypted;
        user.mfaPendingSecretEncrypted = null;
        user.mfaRecoveryCodeHashes = recovery.hashes;
        user.mfaLastUsedStep = check.matchedStep ?? null;
        user.lastMfaAt = nowIso;
        user.mfaEnabled = true;
        user.updatedAt = nowIso;
        appendAuditLog(db, {
          actorUserId: user.id,
          actorRole: user.role,
          action: 'MFA_ENABLED',
          entityType: 'user',
          entityId: user.id,
        });
        return { user: toPublicUser(user), recoveryCodes: recovery.plain };
      });
      res.json({ ok: true, ...outcome });
    } catch (err) {
      const status = (err as { status?: number }).status || 400;
      res.status(status).json({ error: err instanceof Error ? err.message : 'Unable to enable 2FA.' });
    }
  });

  app.post('/api/auth/mfa/verify-login', authLimiter, async (req, res) => {
    const ticket = typeof req.body?.mfaTicket === 'string' ? req.body.mfaTicket.trim() : '';
    const code = typeof req.body?.code === 'string' ? req.body.code.trim() : '';
    const verifiedTicket = verifyMfaTicket(ticket);
    if (!verifiedTicket.valid || !verifiedTicket.userId) {
      res.status(401).json({ error: 'Your 2FA verification session expired. Please sign in again.' });
      return;
    }
    try {
      const result = await store.mutate((db) => {
        const user = db.users.find((u) => u.id === verifiedTicket.userId && u.isActive);
        if (!user || !user.mfaEnabled || !user.mfaSecretEncrypted) {
          const err = new Error('2FA is not active for this account.');
          (err as { status?: number }).status = 400;
          throw err;
        }
        const secret = decryptPii(user.mfaSecretEncrypted);
        const totpCheck = verifyTotpCode(secret, code, 1, user.mfaLastUsedStep);
        let usedRecovery = false;
        if (!totpCheck.valid) {
          const normalized = code.toUpperCase();
          const codeHash = hashToken(normalized);
          const idx = (user.mfaRecoveryCodeHashes || []).findIndex((h) => safeTimingEqual(h, codeHash));
          if (idx === -1) {
            const err = new Error('Invalid, expired, or already-used authenticator code.');
            (err as { status?: number }).status = 401;
            throw err;
          }
          user.mfaRecoveryCodeHashes?.splice(idx, 1);
          usedRecovery = true;
        } else if (typeof totpCheck.matchedStep === 'number') {
          user.mfaLastUsedStep = totpCheck.matchedStep;
        }
        const nowMs = Date.now();
        user.lastMfaAt = new Date(nowMs).toISOString();
        const { token, session } = createSessionToken(user.id, undefined, {
          authMethod: 'mfa',
          mfaVerifiedAt: nowMs,
        });
        db.sessions.push(session);
        appendAuditLog(db, {
          actorUserId: user.id,
          actorRole: user.role,
          action: user.role === 'admin'
            ? (usedRecovery ? 'ADMIN_LOGIN_MFA_RECOVERY' : 'ADMIN_LOGIN_MFA')
            : (usedRecovery ? 'USER_LOGIN_MFA_RECOVERY' : 'USER_LOGIN_MFA'),
          entityType: 'user',
          entityId: user.id,
        });
        return { user: toPublicUser(user), token, usedRecovery };
      });
      setSessionCookie(res, result.token, req);
      res.json(result);
    } catch (err) {
      const status = (err as { status?: number }).status || 401;
      res.status(status).json({ error: err instanceof Error ? err.message : '2FA verification failed.' });
    }
  });

  app.post('/api/auth/mfa/disable', authLimiter, requireAuth, async (req, res) => {
    const code = typeof req.body?.code === 'string' ? req.body.code.trim() : '';
    try {
      const updated = await store.mutate((db) => {
        const user = db.users.find((u) => u.id === req.authUser!.id);
        if (!user || !user.mfaEnabled || !user.mfaSecretEncrypted) {
          const err = new Error('2FA is not currently enabled.');
          (err as { status?: number }).status = 400;
          throw err;
        }
        const secret = decryptPii(user.mfaSecretEncrypted);
        const totpCheck = verifyTotpCode(secret, code, 1, user.mfaLastUsedStep);
        const codeHash = hashToken(code.toUpperCase());
        const recoveryOk = (user.mfaRecoveryCodeHashes || []).some((h) => safeTimingEqual(h, codeHash));
        if (!totpCheck.valid && !recoveryOk) {
          const err = new Error('Enter a valid, unused 6-digit authenticator code or recovery code to disable 2FA.');
          (err as { status?: number }).status = 400;
          throw err;
        }
        user.mfaEnabled = false;
        user.mfaSecretEncrypted = null;
        user.mfaPendingSecretEncrypted = null;
        user.mfaRecoveryCodeHashes = [];
        user.mfaLastUsedStep = null;
        user.lastMfaAt = null;
        user.updatedAt = new Date().toISOString();
        appendAuditLog(db, {
          actorUserId: user.id,
          actorRole: user.role,
          action: 'MFA_DISABLED',
          entityType: 'user',
          entityId: user.id,
        });
        return toPublicUser(user);
      });
      res.json({ ok: true, user: updated });
    } catch (err) {
      const status = (err as { status?: number }).status || 400;
      res.status(status).json({ error: err instanceof Error ? err.message : 'Unable to disable 2FA.' });
    }
  });

  app.post('/api/auth/firebase', authLimiter, async (req, res) => {
    const idToken = typeof req.body?.idToken === 'string' ? req.body.idToken.trim() : '';
    if (!idToken) {
      res.status(400).json({ error: 'Missing Firebase ID token.' });
      return;
    }
    const projectId = getFirebaseProjectId();
    if (!projectId) {
      res.status(503).json({ error: 'Firebase project configuration is missing on the server.' });
      return;
    }
    try {
      const verified = await verifyFirebaseIdToken(idToken, projectId);
      // Guard against nOAuth / non-Google provider spoofing
      if (verified.signInProvider !== 'google.com' || !verified.emailVerified) {
        res.status(403).json({
          error: 'Google Sign-In requires a verified google.com identity.',
        });
        return;
      }
      const result = await store.mutate((db) => {
        const ownerSub = process.env.OWNER_ADMIN_GOOGLE_SUB?.trim();
        const isBoundOwnerSub = Boolean(ownerSub && safeTimingEqual(verified.uid, ownerSub));
        let user = db.users.find((u) => u.googleSub && safeTimingEqual(u.googleSub, verified.uid))
          || db.users.find((u) => u.email.toLowerCase() === verified.email.toLowerCase());
        const now = new Date().toISOString();
        if (!user) {
          // Keep admin provisioning separate from ordinary Google registration:
          // ONLY exact OWNER_ADMIN_GOOGLE_SUB binding can receive admin on first verified Google sign-in.
          const userId = `usr_${crypto.randomBytes(10).toString('hex')}`;
          user = {
            id: userId,
            email: verified.email,
            passwordHash: hashPassword(generateOpaqueToken(24)),
            role: isBoundOwnerSub ? 'admin' : 'customer',
            emailVerified: true,
            displayName: verified.displayName,
            phoneKe: '',
            isActive: true,
            googleSub: verified.uid,
            createdAt: now,
            updatedAt: now,
          };
          db.users.push(user);
          getOrCreateProfile(db, user);
          getOrCreatePreferences(db, userId);
          getOrCreateStylistConfig(db, userId);
          pushNotification(
            db,
            userId,
            'Welcome to KLADI',
            'Your Google account is connected to KLADI AI Stylist, 3D Avatar Studio, and Marketplace.',
            'account',
            '/'
          );
          appendAuditLog(db, {
            actorUserId: userId,
            actorRole: user.role,
            action: isBoundOwnerSub ? 'ADMIN_PROVISIONED_GOOGLE_SUB' : 'USER_REGISTERED_GOOGLE',
            entityType: 'user',
            entityId: userId,
          });
        } else {
          if (!user.isActive) {
            const err = new Error('This account has been deactivated.');
            (err as { status?: number }).status = 403;
            throw err;
          }
          // Reject nOAuth identity mismatch if account is already bound to a different Google sub
          if (user.googleSub && !safeTimingEqual(user.googleSub, verified.uid)) {
            const err = new Error('Identity mismatch: this account is bound to a different verified Google identity.');
            (err as { status?: number }).status = 403;
            throw err;
          }
          if (!user.googleSub) {
            // Do NOT silently bind an unverified password account that is admin unless sub matches OWNER_ADMIN_GOOGLE_SUB
            if (user.role === 'admin' && ownerSub && !isBoundOwnerSub) {
              const err = new Error('Administrator identity mismatch.');
              (err as { status?: number }).status = 403;
              throw err;
            }
            user.googleSub = verified.uid;
          }
          if (verified.emailVerified && !user.emailVerified) {
            user.emailVerified = true;
          }
          user.updatedAt = now;
          appendAuditLog(db, {
            actorUserId: user.id,
            actorRole: user.role,
            action: user.role === 'admin' ? 'ADMIN_LOGIN_GOOGLE' : 'USER_LOGIN_GOOGLE',
            entityType: 'user',
            entityId: user.id,
          });
        }
        const { token, session } = createSessionToken(user.id, undefined, { authMethod: 'google' });
        db.sessions.push(session);
        return { user: toPublicUser(user), token };
      });
      setSessionCookie(res, result.token, req);
      res.json(result);
    } catch (err) {
      const status = (err as { status?: number }).status || 401;
      res.status(status).json({ error: err instanceof Error ? err.message : 'Google Sign-In verification failed.' });
    }
  });

  app.post('/api/auth/logout', async (req, res) => {
    if (req.authTokenHash) {
      await store.mutate((db) => {
        db.sessions = db.sessions.filter((s) => s.tokenHash !== req.authTokenHash);
      });
    }
    clearSessionCookie(res, req);
    res.json({ ok: true });
  });

  app.get('/api/auth/me', requireAuth, (req, res) => {
    const db = store.getState();
    const user = req.authUser!;
    const seller = getSellerForUser(db, user.id);
    res.json({
      user: toPublicUser(user),
      sellerStatus: seller?.status ?? null,
      sellerId: seller?.id ?? null,
      cartCount: buildCartView(db, user.id).count,
      unreadNotifications: db.notifications.filter((n) => n.userId === user.id && !n.isRead).length,
    });
  });

  app.post('/api/auth/verify-email', requireAuth, async (req, res) => {
    const updated = await store.mutate((db) => {
      const user = db.users.find((u) => u.id === req.authUser!.id);
      if (!user) return null;
      user.emailVerified = true;
      user.updatedAt = new Date().toISOString();
      appendAuditLog(db, {
        actorUserId: user.id,
        actorRole: user.role,
        action: 'EMAIL_VERIFIED_LOCAL',
        entityType: 'user',
        entityId: user.id,
      });
      return toPublicUser(user);
    });
    res.json({
      user: updated,
      note: 'Marked verified in local environment. Configure SMTP_HOST to send live email verification links in production.',
    });
  });

  app.post('/api/auth/forgot-password', authLimiter, async (req, res) => {
    const parsed = forgotPasswordSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Please enter a valid email address.' });
      return;
    }
    const email = parsed.data.email.toLowerCase();
    const smtpConfigured = Boolean(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS);

    const outcome = await store.mutate((db) => {
      const user = db.users.find((u) => u.email === email && u.isActive);
      if (!user) {
        return { issued: false, token: undefined as string | undefined };
      }
      // Invalidate previous unused tokens for this user
      db.passwordResetTokens = db.passwordResetTokens.filter((t) => t.userId !== user.id || t.usedAt !== null);
      const rawToken = generateOpaqueToken(24);
      const now = new Date();
      const expires = new Date(now.getTime() + 1000 * 60 * 30); // 30 minutes
      db.passwordResetTokens.push({
        id: `rst_${crypto.randomBytes(6).toString('hex')}`,
        userId: user.id,
        tokenHash: hashToken(rawToken),
        expiresAt: expires.toISOString(),
        usedAt: null,
        createdAt: now.toISOString(),
      });
      appendAuditLog(db, {
        actorUserId: user.id,
        actorRole: user.role,
        action: 'PASSWORD_RESET_REQUESTED',
        entityType: 'user',
        entityId: user.id,
      });
      return { issued: true, token: rawToken };
    });

    // Return token preview ONLY outside production when SMTP is unconfigured so the flow is testable locally
    const exposeDevToken = !smtpConfigured && process.env.NODE_ENV !== 'production' && outcome.issued;
    res.json({
      ok: true,
      message: smtpConfigured
        ? 'If an account matches that email, a password reset link has been sent.'
        : 'Reset request processed. Because SMTP is not configured in this local environment, no external email was sent.',
      ...(exposeDevToken ? { localResetToken: outcome.token, expiresInMinutes: 30 } : {}),
    });
  });

  app.post('/api/auth/reset-password', authLimiter, async (req, res) => {
    const parsed = resetPasswordSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid reset request.' });
      return;
    }
    const tokenHash = hashToken(parsed.data.token);
    try {
      await store.mutate((db) => {
        const record = db.passwordResetTokens.find((t) => t.tokenHash === tokenHash && t.usedAt === null);
        if (!record || new Date(record.expiresAt).getTime() < Date.now()) {
          const err = new Error('Reset token is invalid or has expired.');
          (err as { status?: number }).status = 400;
          throw err;
        }
        const user = db.users.find((u) => u.id === record.userId && u.isActive);
        if (!user) {
          const err = new Error('Account not found.');
          (err as { status?: number }).status = 404;
          throw err;
        }
        user.passwordHash = hashPassword(parsed.data.newPassword);
        user.updatedAt = new Date().toISOString();
        record.usedAt = new Date().toISOString();
        // Revoke all existing sessions on password reset
        db.sessions = db.sessions.filter((s) => s.userId !== user.id);
        appendAuditLog(db, {
          actorUserId: user.id,
          actorRole: user.role,
          action: 'PASSWORD_RESET_COMPLETED',
          entityType: 'user',
          entityId: user.id,
        });
      });
      res.json({ ok: true, message: 'Password updated. Please sign in with your new password.' });
    } catch (err) {
      const status = (err as { status?: number }).status || 400;
      res.status(status).json({ error: err instanceof Error ? err.message : 'Unable to reset password.' });
    }
  });

  app.post('/api/auth/change-password', requireAuth, async (req, res) => {
    const parsed = changePasswordSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid password input.' });
      return;
    }
    try {
      await store.mutate((db) => {
        const user = db.users.find((u) => u.id === req.authUser!.id);
        if (!user || !verifyPassword(parsed.data.currentPassword, user.passwordHash)) {
          const err = new Error('Current password is incorrect.');
          (err as { status?: number }).status = 401;
          throw err;
        }
        user.passwordHash = hashPassword(parsed.data.newPassword);
        user.updatedAt = new Date().toISOString();
        appendAuditLog(db, {
          actorUserId: user.id,
          actorRole: user.role,
          action: 'PASSWORD_CHANGED',
          entityType: 'user',
          entityId: user.id,
        });
      });
      res.json({ ok: true });
    } catch (err) {
      const status = (err as { status?: number }).status || 400;
      res.status(status).json({ error: err instanceof Error ? err.message : 'Could not change password.' });
    }
  });

  app.get('/api/account/export-data', requireAuth, async (req, res) => {
    const userId = req.authUser!.id;
    const exported = await store.mutate((db) => {
      const user = db.users.find((u) => u.id === userId);
      if (user) {
        user.dataExportRequestedAt = new Date().toISOString();
      }
      appendAuditLog(db, {
        actorUserId: userId,
        actorRole: req.authUser!.role,
        action: 'USER_DATA_EXPORTED',
        entityType: 'user',
        entityId: userId,
      });
      const convIds = new Set(db.conversations.filter((c) => c.userId === userId).map((c) => c.id));
      return {
        exportedAt: new Date().toISOString(),
        dataController: process.env.BUSINESS_LEGAL_NAME || 'KLADI Kenya Ltd',
        regulation: 'Kenya Data Protection Act 2019 (Right of Access / Portability)',
        account: user ? toPublicUser(user) : null,
        unsubscribeToken: createUnsubscribeToken(userId),
        profile: db.profiles.find((p) => p.userId === userId) || null,
        preferences: db.preferences.find((p) => p.userId === userId) || null,
        stylistConfig: db.stylistConfigs.find((c) => c.userId === userId) || null,
        conversations: db.conversations.filter((c) => c.userId === userId),
        messages: db.messages.filter((m) => convIds.has(m.conversationId)),
        avatars: db.avatars.filter((a) => a.ownerId === userId),
        outfits: db.outfits.filter((o) => o.ownerId === userId),
        savedHairstyles: db.savedHairstyles.filter((h) => h.ownerId === userId),
        wishlist: db.wishlist.filter((w) => w.userId === userId),
        orders: db.orders
          .filter((o) => o.buyerId === userId)
          .map((o) => ({
            id: o.id,
            orderNumber: o.orderNumber,
            status: o.status,
            totalKes: o.totalKes,
            shippingCounty: o.shippingCounty,
            createdAt: o.createdAt,
            items: o.items,
          })),
        consentLogs: db.consentLogs.filter((c) => c.userId === userId),
      };
    });
    res.setHeader('Content-Disposition', 'attachment; filename="kladi-my-data.json"');
    res.json(exported);
  });

  app.get('/api/emails/unsubscribe', async (req, res) => {
    const token = typeof req.query.token === 'string' ? req.query.token.trim() : '';
    const check = verifyUnsubscribeToken(token);
    if (!check.valid || !check.userId) {
      res.status(400).json({ error: 'Invalid or expired unsubscribe link.' });
      return;
    }
    const updated = await store.mutate((db) => {
      const user = db.users.find((u) => u.id === check.userId);
      if (!user) return false;
      user.marketingOptIn = false;
      user.unsubscribedAt = new Date().toISOString();
      user.updatedAt = user.unsubscribedAt;
      const prefs = db.preferences.find((p) => p.userId === user.id);
      if (prefs) prefs.emailNotifications = false;
      appendAuditLog(db, {
        actorUserId: user.id,
        actorRole: user.role,
        action: 'EMAIL_UNSUBSCRIBED',
        entityType: 'user',
        entityId: user.id,
      });
      return true;
    });
    if (!updated) {
      res.status(404).json({ error: 'Account not found.' });
      return;
    }
    res.json({ ok: true, message: 'You have been unsubscribed from KLADI marketing emails.' });
  });

  app.post('/api/emails/unsubscribe', async (req, res) => {
    const token = typeof req.body?.token === 'string' ? req.body.token.trim() : '';
    let targetUserId: string | null = null;
    if (token) {
      const check = verifyUnsubscribeToken(token);
      if (check.valid && check.userId) targetUserId = check.userId;
    } else if (req.authUser) {
      targetUserId = req.authUser.id;
    }
    if (!targetUserId) {
      res.status(400).json({ error: 'Provide a valid unsubscribe token or sign in to update preferences.' });
      return;
    }
    const ok = await store.mutate((db) => {
      const user = db.users.find((u) => u.id === targetUserId);
      if (!user) return false;
      user.marketingOptIn = false;
      user.unsubscribedAt = new Date().toISOString();
      user.updatedAt = user.unsubscribedAt;
      const prefs = db.preferences.find((p) => p.userId === user.id);
      if (prefs) prefs.emailNotifications = false;
      appendAuditLog(db, {
        actorUserId: user.id,
        actorRole: user.role,
        action: 'EMAIL_UNSUBSCRIBED',
        entityType: 'user',
        entityId: user.id,
      });
      return true;
    });
    if (!ok) {
      res.status(404).json({ error: 'Account not found.' });
      return;
    }
    res.json({ ok: true, message: 'Marketing emails disabled.' });
  });

  app.post('/api/consent', authLimiter, async (req, res) => {
    const preferences = Boolean(req.body?.preferences);
    const analytics = Boolean(req.body?.analytics);
    const policyVersion = typeof req.body?.policyVersion === 'string' ? req.body.policyVersion.slice(0, 20) : '2026-01';
    const record = await store.mutate((db) => {
      const entry = {
        id: `cns_${crypto.randomBytes(6).toString('hex')}`,
        userId: req.authUser?.id ?? null,
        essential: true as const,
        preferences,
        analytics,
        policyVersion,
        ipHash: hashIp(req.ip),
        createdAt: new Date().toISOString(),
      };
      db.consentLogs.unshift(entry);
      if (db.consentLogs.length > 2000) db.consentLogs.length = 2000;
      return entry;
    });
    res.status(201).json({ ok: true, consent: record });
  });

  app.get('/api/security/status', (_req, res) => {
    res.json({
      cspEnabled: true,
      hstsEnabledOnHttps: true,
      secureCookiesConfigured: true,
      pciOffloading: true,
      paymentGatewayMode: getCommerceConfig().enableLivePayments ? 'live_gateway' : 'sandbox_offloaded',
      cardCredentialsStoredOnServer: false,
      webhookSignatureVerification: true,
      turnstileConfigured: Boolean(process.env.TURNSTILE_SECRET_KEY?.trim()),
      adminMfaRequired: process.env.REQUIRE_ADMIN_MFA === 'true',
      piiEncryptionKeyConfigured: Boolean(process.env.PII_ENCRYPTION_KEY?.trim()),
      dataRetentionDays: Number(process.env.DATA_RETENTION_DAYS || 365),
      businessDetails: {
        legalName: process.env.BUSINESS_LEGAL_NAME || 'KLADI Kenya Ltd',
        email: process.env.BUSINESS_EMAIL || 'privacy@kladi.co.ke',
        address: process.env.BUSINESS_ADDRESS || 'Nairobi, Kenya',
        registrationNumber: process.env.BUSINESS_REGISTRATION_NUMBER || 'Pending filing update',
      },
      thirdPartySdks: [
        { name: 'Google Fonts', purpose: 'Typography (Cormorant Garamond, Plus Jakarta Sans)', dataShared: 'IP/Browser headers' },
        { name: 'Firebase Authentication', purpose: 'Optional Google Sign-In verification', dataShared: 'Email, Display Name, ID Token' },
        { name: 'fal.ai (FASHN v1.6)', purpose: 'Optional virtual photo try-on (server-side proxy only)', dataShared: 'User-submitted try-on photo when explicitly invoked' },
        { name: 'Groq / Gemini AI', purpose: 'Optional AI Stylist chat (server-side proxy only)', dataShared: 'Chat prompts & uploaded styling image when invoked' },
        { name: 'Safaricom Daraja / Hosted Gateway', purpose: 'Offloaded M-Pesa / payment processing', dataShared: 'Order total & M-Pesa phone number (never PIN/card)' },
        { name: 'Cloudflare Turnstile (Optional)', purpose: 'Bot protection on auth forms', dataShared: 'Challenge token when configured' },
      ],
    });
  });

  app.delete('/api/auth/delete-account', requireAuth, async (req, res) => {
    const userId = req.authUser!.id;
    await store.mutate((db) => {
      db.sessions = db.sessions.filter((s) => s.userId !== userId);
      db.users = db.users.filter((u) => u.id !== userId);
      db.profiles = db.profiles.filter((p) => p.userId !== userId);
      db.preferences = db.preferences.filter((p) => p.userId !== userId);
      db.stylistConfigs = db.stylistConfigs.filter((c) => c.userId !== userId);
      db.conversations = db.conversations.filter((c) => c.userId !== userId);
      db.messages = db.messages.filter((m) => {
        return db.conversations.some((c) => c.id === m.conversationId);
      });
      db.avatars = db.avatars.filter((a) => a.ownerId !== userId);
      db.outfits = db.outfits.filter((o) => o.ownerId !== userId);
      db.savedHairstyles = db.savedHairstyles.filter((h) => h.ownerId !== userId);
      db.avatarJobs = db.avatarJobs.filter((j) => j.ownerId !== userId);
      db.tryOnResults = db.tryOnResults.filter((t) => t.ownerId !== userId);
      db.wishlist = db.wishlist.filter((w) => w.userId !== userId);
      db.recentlyViewed = db.recentlyViewed.filter((r) => r.userId !== userId);
      db.cartItems = db.cartItems.filter((c) => c.userId !== userId);
      db.notifications = db.notifications.filter((n) => n.userId !== userId);
      db.consentLogs = db.consentLogs.filter((c) => c.userId !== userId);
      // Preserve financial ledger integrity while anonymizing personal shipping PII on retained orders
      for (const order of db.orders) {
        if (order.buyerId === userId) {
          order.buyerName = 'Deleted Account';
          order.shippingFullName = 'Redacted';
          order.shippingPhoneKe = 'Redacted';
          order.shippingAddress = 'Redacted upon account deletion';
        }
      }
      appendAuditLog(db, {
        actorUserId: userId,
        actorRole: req.authUser!.role,
        action: 'ACCOUNT_DELETED',
        entityType: 'user',
        entityId: userId,
      });
    });
    clearSessionCookie(res, req);
    res.json({ ok: true });
  });

  // ---------------------------------------------------------------------------
  // Profile, Preferences & Notifications
  // ---------------------------------------------------------------------------
  app.get('/api/profile', requireAuth, (req, res) => {
    const db = store.getState();
    const user = req.authUser!;
    res.json({
      user: toPublicUser(user),
      profile: getOrCreateProfile(db, user),
      preferences: getOrCreatePreferences(db, user.id),
    });
  });

  app.patch('/api/profile', requireAuth, async (req, res) => {
    const parsed = profileUpdateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid profile fields.' });
      return;
    }
    const data = await store.mutate((db) => {
      const user = db.users.find((u) => u.id === req.authUser!.id)!;
      const profile = getOrCreateProfile(db, user);
      if (parsed.data.displayName) {
        user.displayName = parsed.data.displayName;
        profile.displayName = parsed.data.displayName;
      }
      if (parsed.data.phoneKe !== undefined) {
        user.phoneKe = parsed.data.phoneKe ? normalizeKenyaPhone(parsed.data.phoneKe) : '';
      }
      if (parsed.data.bio !== undefined) profile.bio = parsed.data.bio;
      if (parsed.data.city !== undefined) profile.city = parsed.data.city;
      if (parsed.data.country !== undefined) profile.country = parsed.data.country;
      const now = new Date().toISOString();
      user.updatedAt = now;
      profile.updatedAt = now;
      return { user: toPublicUser(user), profile };
    });
    res.json(data);
  });

  app.get('/api/preferences', requireAuth, (req, res) => {
    const db = store.getState();
    res.json({ preferences: getOrCreatePreferences(db, req.authUser!.id) });
  });

  app.patch('/api/preferences', requireAuth, async (req, res) => {
    const parsed = preferencesUpdateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid preferences.' });
      return;
    }
    const preferences = await store.mutate((db) => {
      const p = getOrCreatePreferences(db, req.authUser!.id);
      Object.assign(p, parsed.data);
      p.updatedAt = new Date().toISOString();
      return p;
    });
    res.json({ preferences });
  });

  app.get('/api/notifications', requireAuth, (req, res) => {
    const db = store.getState();
    res.json({
      notifications: db.notifications.filter((n) => n.userId === req.authUser!.id),
    });
  });

  app.patch('/api/notifications/read-all', requireAuth, async (req, res) => {
    await store.mutate((db) => {
      for (const n of db.notifications) {
        if (n.userId === req.authUser!.id) n.isRead = true;
      }
    });
    res.json({ ok: true });
  });

  // ---------------------------------------------------------------------------
  // AI Stylist Config, Conversations, Chat & Photo Analysis
  // ---------------------------------------------------------------------------
  app.get('/api/stylist/config', requireAuth, (req, res) => {
    const db = store.getState();
    res.json({ config: getOrCreateStylistConfig(db, req.authUser!.id) });
  });

  app.patch('/api/stylist/config', requireAuth, async (req, res) => {
    const parsed = stylistConfigSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid stylist config.' });
      return;
    }
    const config = await store.mutate((db) => {
      const cfg = getOrCreateStylistConfig(db, req.authUser!.id);
      Object.assign(cfg, parsed.data);
      cfg.updatedAt = new Date().toISOString();
      return cfg;
    });
    res.json({ config });
  });

  app.get('/api/stylist/conversations', requireAuth, (req, res) => {
    const db = store.getState();
    const list = db.conversations
      .filter((c) => c.userId === req.authUser!.id && !c.isIncognito)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .map((c) => ({
        ...c,
        messageCount: db.messages.filter((m) => m.conversationId === c.id).length,
      }));
    res.json({ conversations: list });
  });

  app.get('/api/stylist/conversations/:id', requireAuth, (req, res) => {
    const db = store.getState();
    const conv = db.conversations.find((c) => c.id === req.params.id && c.userId === req.authUser!.id);
    if (!conv) {
      res.status(404).json({ error: 'Conversation not found.' });
      return;
    }
    const messages = db.messages.filter((m) => m.conversationId === conv.id);
    res.json({ conversation: conv, messages });
  });

  app.patch('/api/stylist/conversations/:id', requireAuth, async (req, res) => {
    const isSaved = typeof req.body?.isSaved === 'boolean' ? req.body.isSaved : undefined;
    const title = typeof req.body?.title === 'string' ? req.body.title.trim().slice(0, 120) : undefined;
    const updated = await store.mutate((db) => {
      const conv = db.conversations.find((c) => c.id === req.params.id && c.userId === req.authUser!.id);
      if (!conv) return null;
      if (isSaved !== undefined) conv.isSaved = isSaved;
      if (title) conv.title = title;
      conv.updatedAt = new Date().toISOString();
      return conv;
    });
    if (!updated) {
      res.status(404).json({ error: 'Conversation not found.' });
      return;
    }
    res.json({ conversation: updated });
  });

  app.delete('/api/stylist/conversations/:id', requireAuth, async (req, res) => {
    const deleted = await store.mutate((db) => {
      const idx = db.conversations.findIndex((c) => c.id === req.params.id && c.userId === req.authUser!.id);
      if (idx === -1) return false;
      const convId = db.conversations[idx]!.id;
      db.conversations.splice(idx, 1);
      db.messages = db.messages.filter((m) => m.conversationId !== convId);
      return true;
    });
    if (!deleted) {
      res.status(404).json({ error: 'Conversation not found.' });
      return;
    }
    res.json({ ok: true });
  });

  app.get('/api/weather', async (req, res) => {
    const rawLat = req.query.lat;
    const rawLon = req.query.lon;
    const rawCity = typeof req.query.city === 'string' ? req.query.city.trim().slice(0, 80) : '';

    let coords: { latitude: number; longitude: number; city?: string } | undefined;
    if (rawLat !== undefined && rawLon !== undefined) {
      const lat = Number(rawLat);
      const lon = Number(rawLon);
      if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
        res.status(400).json({ error: 'Invalid latitude or longitude coordinates.' });
        return;
      }
      coords = {
        latitude: lat,
        longitude: lon,
        city: rawCity || undefined,
      };
    }

    const city = rawCity || 'Nairobi';
    const weather = await getWeatherContext(city, coords);
    if (!weather.configured) {
      res.status(503).json({
        error: 'Live weather is temporarily unavailable for that location.',
        city: weather.city,
      });
      return;
    }
    res.json(weather);
  });

  app.post('/api/stylist/chat', aiLimiter, async (req, res) => {
    const parsed = stylistChatSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid chat request.' });
      return;
    }
    const db = store.getState();
    const userId = req.authUser?.id ?? null;
    const config: StylistConfig = userId
      ? getOrCreateStylistConfig(db, userId)
      : {
          userId: 'guest',
          stylistName: 'Kladi',
          personality: 'editorial',
          voiceTone: 'refined',
          language: parsed.data.language,
          climateCity: 'Nairobi',
          updatedAt: new Date().toISOString(),
        };
    const availableProducts = db.products.filter((p) => p.status === 'approved');
    const existingConv =
      userId && parsed.data.conversationId
        ? db.conversations.find((c) => c.id === parsed.data.conversationId && c.userId === userId)
        : undefined;
    const history = existingConv
      ? db.messages.filter((m) => m.conversationId === existingConv.id)
      : (parsed.data.history || []).map((h, i) => ({
          id: `hist_${i}`,
          conversationId: 'transient',
          role: h.role,
          content: h.content,
          recommendedProductIds: [] as string[],
          createdAt: new Date().toISOString(),
        }));

    try {
      const aiResult = await generateStylistReply({
        config,
        language: parsed.data.language,
        userMessage: sanitizeAiUserInput(parsed.data.message, 2000),
        history,
        availableProducts,
        location: parsed.data.location,
        imageBase64: parsed.data.imageBase64,
        imageMimeType: parsed.data.imageMimeType,
        voiceMode: parsed.data.voiceMode,
        voiceGender: parsed.data.voiceGender || config.voiceGender,
      });

      const now = new Date().toISOString();
      const recommendedProducts = availableProducts.filter((p) =>
        aiResult.recommendedProductIds.includes(p.id)
      );

      if (!userId || parsed.data.incognito) {
        res.json({
          incognito: true,
          guest: !userId,
          userMessage: {
            id: `msg_${crypto.randomBytes(6).toString('hex')}`,
            conversationId: userId ? 'incognito' : 'guest',
            role: 'user',
            content: parsed.data.message,
            recommendedProductIds: [],
            createdAt: now,
          },
          assistantMessage: {
            id: `msg_${crypto.randomBytes(6).toString('hex')}`,
            conversationId: userId ? 'incognito' : 'guest',
            role: 'assistant',
            content: aiResult.reply,
            recommendedProductIds: aiResult.recommendedProductIds,
            createdAt: now,
          },
          recommendedProducts,
          weatherNote: aiResult.weatherNote,
        });
        return;
      }

      const saved = await store.mutate((mutDb) => {
        let conv = parsed.data.conversationId
          ? mutDb.conversations.find((c) => c.id === parsed.data.conversationId && c.userId === userId)
          : undefined;
        if (!conv) {
          conv = {
            id: `conv_${crypto.randomBytes(8).toString('hex')}`,
            userId,
            title: parsed.data.message.slice(0, 60),
            isSaved: false,
            isIncognito: false,
            language: parsed.data.language,
            createdAt: now,
            updatedAt: now,
          };
          mutDb.conversations.unshift(conv);
        } else {
          conv.updatedAt = now;
        }
        const userMsg = {
          id: `msg_${crypto.randomBytes(6).toString('hex')}`,
          conversationId: conv.id,
          role: 'user' as const,
          content: parsed.data.message,
          recommendedProductIds: [] as string[],
          createdAt: now,
        };
        const assistantMsg = {
          id: `msg_${crypto.randomBytes(6).toString('hex')}`,
          conversationId: conv.id,
          role: 'assistant' as const,
          content: aiResult.reply,
          recommendedProductIds: aiResult.recommendedProductIds,
          createdAt: new Date(Date.now() + 1).toISOString(),
        };
        mutDb.messages.push(userMsg, assistantMsg);
        return { conversation: conv, userMessage: userMsg, assistantMessage: assistantMsg };
      });

      res.json({
        ...saved,
        recommendedProducts,
        weatherNote: aiResult.weatherNote,
      });
    } catch (err) {
      res.status(503).json({
        error: err instanceof Error ? err.message : 'Unable to reach AI stylist service.',
      });
    }
  });

  app.get('/api/stylist/voice/status', (_req, res) => {
    res.json({
      tts: getCartesiaStatus(),
      pipeline: getVoicePipelineStatus(),
      stylist: getGroqStylistStatus(),
    });
  });

  app.get('/api/voice/pipeline/status', (_req, res) => {
    res.json({
      ...getVoicePipelineStatus(),
      stylist: getGroqStylistStatus(),
    });
  });

  app.post('/api/voice/pipeline/stt', aiLimiter, async (req, res) => {
    const audioBase64 = typeof req.body?.audioBase64 === 'string' ? req.body.audioBase64 : '';
    const mimeType = typeof req.body?.mimeType === 'string' ? req.body.mimeType : 'audio/webm';
    const language = req.body?.language === 'sw' ? 'sw' : 'en';
    if (!audioBase64) {
      res.status(400).json({ error: 'Audio payload is required.' });
      return;
    }
    try {
      const result = await transcribeWithWhisper({ audioBase64, mimeType, language });
      res.json(result);
    } catch (err) {
      res.status((err as { status?: number }).status || 503).json({
        error: err instanceof Error ? err.message : 'Whisper STT unavailable.',
        provider: 'whisper',
      });
    }
  });

  app.post('/api/voice/pipeline/tts', aiLimiter, async (req, res) => {
    const parsed = stylistTtsSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid TTS request.' });
      return;
    }
    try {
      const result = await synthesizeKokoroSpeech({
        text: parsed.data.text,
        voiceGender: parsed.data.voiceGender,
        language: parsed.data.language,
      });
      res.setHeader('Content-Type', result.mimeType);
      res.setHeader('Content-Length', String(result.audioBuffer.length));
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('X-Kladi-Voice-Provider', 'kokoro');
      res.setHeader('X-Kladi-Voice-Id', result.voice);
      res.setHeader('X-Kladi-Latency-Ms', String(result.latencyMs));
      res.status(200).send(result.audioBuffer);
    } catch (err) {
      res.status((err as { status?: number }).status || 503).json({
        error: err instanceof Error ? err.message : 'Kokoro TTS unavailable.',
        provider: 'kokoro',
      });
    }
  });

  app.post('/api/stylist/tts', aiLimiter, async (req, res) => {
    const parsed = stylistTtsSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid TTS request.' });
      return;
    }
    try {
      const result = await synthesizeCartesiaSpeech({
        text: parsed.data.text,
        voiceGender: parsed.data.voiceGender,
        language: parsed.data.language,
      });
      res.setHeader('Content-Type', result.mimeType);
      res.setHeader('Content-Length', String(result.wavBuffer.length));
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('X-Kladi-Voice-Provider', result.provider);
      res.setHeader('X-Kladi-Voice-Id', result.voiceId);
      res.setHeader('X-Kladi-Tts-Model', result.modelId);
      res.status(200).send(result.wavBuffer);
    } catch (err) {
      if (err instanceof CartesiaError) {
        res.status(err.status).json({
          error: err.message,
          provider: 'cartesia',
          code: err.code,
          missingEnvVars: err.missingEnvVars || [],
          fallbackAllowed: false,
        });
        return;
      }
      const msg = err instanceof Error ? err.message : 'Cartesia voice synthesis unavailable.';
      res.status(502).json({
        error: msg,
        provider: 'cartesia',
        code: 'provider_error',
        missingEnvVars: [],
        fallbackAllowed: false,
      });
    }
  });

  // ---------------------------------------------------------------------------
  // Photographic Virtual Try-On (FASHN AI v1.6 via fal.ai)
  // ---------------------------------------------------------------------------
  app.get('/api/tryon/status', (_req, res) => {
    res.json(getFashnStatus());
  });

  app.get('/api/tryon/history', requireAuth, (req, res) => {
    const productIdFilter = typeof req.query.productId === 'string' ? req.query.productId.trim() : '';
    const db = store.getState();
    const items = (db.tryOnResults || [])
      .filter(
        (r) =>
          r.ownerId === req.authUser!.id &&
          (!productIdFilter || r.productId === productIdFilter)
      )
      .slice(0, 30);
    res.json({ results: items });
  });

  app.post('/api/tryon/generate', requireAuth, aiLimiter, async (req, res) => {
    const parsed = tryOnGenerateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid virtual try-on request.' });
      return;
    }

    const db = store.getState();
    const product = db.products.find(
      (p) => p.id === parsed.data.productId && p.status === 'approved'
    );
    if (!product) {
      res.status(404).json({ error: 'Selected marketplace product was not found.' });
      return;
    }
    const garmentImageUrl = product.images[0] || '';
    if (!garmentImageUrl) {
      res.status(400).json({ error: 'Selected product does not have a garment image available for try-on.' });
      return;
    }

    try {
      const result = await runFashnTryOn({
        personImageBase64: parsed.data.personImageBase64,
        personImageMimeType: parsed.data.personImageMimeType,
        garmentImageUrl,
        category: parsed.data.category,
        productCategorySlug: product.categorySlug,
        mode: parsed.data.mode,
      });

      const record = {
        id: `tryon_${crypto.randomBytes(8).toString('hex')}`,
        ownerId: req.authUser!.id,
        productId: product.id,
        productTitle: product.title,
        category: result.categoryUsed,
        mode: result.modeUsed,
        garmentImageUrl,
        resultImageUrl: result.resultImageUrl,
        provider: 'fashn' as const,
        status: 'completed' as const,
        createdAt: new Date().toISOString(),
      };

      await store.mutate((mutDb) => {
        if (!Array.isArray(mutDb.tryOnResults)) mutDb.tryOnResults = [];
        mutDb.tryOnResults.unshift(record);
        if (mutDb.tryOnResults.length > 500) {
          mutDb.tryOnResults.length = 500;
        }
      });

      res.status(201).json({ tryOn: record });
    } catch (err) {
      if (err instanceof FashnError) {
        res.status(err.status).json({
          error: err.message,
          provider: 'fashn',
          code: err.code,
          missingEnvVars: err.missingEnvVars || [],
        });
        return;
      }
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Virtual try-on failed.',
        provider: 'fashn',
        code: 'provider_error',
      });
    }
  });

  app.get('/api/tryon/files/:fileName', requireAuth, (req, res) => {
    const fileName = String(req.params.fileName || '');
    const expectedUrl = `/api/tryon/files/${fileName}`;
    const db = store.getState();
    const record = (db.tryOnResults || []).find((r) => r.resultImageUrl === expectedUrl);
    if (!record || (record.ownerId !== req.authUser!.id && req.authUser!.role !== 'admin')) {
      res.status(404).json({ error: 'Try-on image not found.' });
      return;
    }
    const diskPath = resolveSafeTryOnUpload(fileName);
    if (!diskPath) {
      res.status(404).json({ error: 'Try-on image file not found.' });
      return;
    }
    res.sendFile(diskPath);
  });

  app.delete('/api/tryon/:id', requireAuth, async (req, res) => {
    const id = String(req.params.id || '');
    let removed = false;
    await store.mutate((mutDb) => {
      if (!Array.isArray(mutDb.tryOnResults)) return;
      const idx = mutDb.tryOnResults.findIndex(
        (r) => r.id === id && r.ownerId === req.authUser!.id
      );
      if (idx >= 0) {
        mutDb.tryOnResults.splice(idx, 1);
        removed = true;
      }
    });
    if (!removed) {
      res.status(404).json({ error: 'Try-on record not found.' });
      return;
    }
    res.json({ deleted: true });
  });

  app.post('/api/stylist/analyze-photo', aiLimiter, requireAuth, async (req, res) => {
    const { imageBase64, imageMimeType, language } = req.body || {};
    if (
      typeof imageBase64 !== 'string' ||
      imageBase64.length < 32 ||
      !['image/jpeg', 'image/png', 'image/webp'].includes(imageMimeType)
    ) {
      res.status(400).json({ error: 'Provide a valid JPEG, PNG, or WebP image.' });
      return;
    }
    try {
      const analysis = await analyzePhotoForStyling({
        imageBase64,
        imageMimeType,
        language: language === 'sw' ? 'sw' : 'en',
      });
      res.json({ analysis });
    } catch (err) {
      res.status(503).json({ error: err instanceof Error ? err.message : 'Photo styling analysis unavailable.' });
    }
  });

  app.post('/api/stylist/analyze-photo/stream', aiLimiter, requireAuth, async (req, res) => {
    const { imageBase64, imageMimeType, language } = req.body || {};
    if (
      typeof imageBase64 !== 'string' ||
      imageBase64.length < 32 ||
      !['image/jpeg', 'image/png', 'image/webp'].includes(imageMimeType)
    ) {
      res.status(400).json({ error: 'Provide a valid JPEG, PNG, or WebP image.' });
      return;
    }

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const sendEvent = (event: string, data: unknown) => {
      if (res.writableEnded) return;
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };

    try {
      const analysis = await analyzePhotoForStyling({
        imageBase64,
        imageMimeType,
        language: language === 'sw' ? 'sw' : 'en',
        onStage: (stage, message) => sendEvent('stage', { stage, message }),
      });
      sendEvent('result', { analysis });
    } catch (err) {
      sendEvent('error', {
        error: err instanceof Error ? err.message : 'Photo styling analysis unavailable.',
      });
    } finally {
      if (!res.writableEnded) res.end();
    }
  });

  // ---------------------------------------------------------------------------
  // 3D Avatar Studio (Avatars, Outfits & Honest Adapter Status)
  // ---------------------------------------------------------------------------
  app.get('/api/avatar/capabilities', (_req, res) => {
    res.json({
      photoTo3d: getPhotoTo3DStatus(),
      virtualTryOn: getVirtualTryOnStatus(),
      provider: getAvatarProviderCapabilities(),
    });
  });

  app.post('/api/avatar/generate', aiLimiter, async (req, res) => {
    const parsed = avatarGenerateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid photo upload payload.' });
      return;
    }

    const photoCount =
      1 +
      (parsed.data.sideLeftBase64 ? 1 : 0) +
      (parsed.data.sideRightBase64 ? 1 : 0) +
      (parsed.data.fullBodyBase64 ? 1 : 0);

    try {
      const result = await startAvatarGeneration(parsed.data);
      const now = new Date().toISOString();
      const jobRecord = {
        id: `avjob_${crypto.randomBytes(6).toString('hex')}`,
        ownerId: req.authUser?.id || 'guest',
        provider: result.provider,
        status: result.status,
        externalAvatarId: result.externalAvatarId,
        glbUrl: result.glbUrl,
        bodyType: parsed.data.bodyType,
        photoCount,
        message: result.message,
        createdAt: now,
        updatedAt: now,
      };

      if (req.authUser) {
        await store.mutate((db) => {
          db.avatarJobs.unshift(jobRecord);
          if (db.avatarJobs.length > 200) db.avatarJobs.length = 200;
        });
      }

      const httpStatus =
        result.status === 'requires_credentials' || result.status === 'ready'
          ? 200
          : result.status === 'failed'
          ? 502
          : 202;
      res.status(httpStatus).json({
        job: jobRecord,
        requiresCredentials: result.status === 'requires_credentials',
        missingEnvVars: result.missingEnvVars || [],
        retryable: Boolean(result.retryable),
      });
    } catch (err) {
      res.status(503).json({
        error: err instanceof Error ? err.message : 'Unable to reach avatar generation provider.',
      });
    }
  });

  app.get('/api/avatar/jobs', requireAuth, (req, res) => {
    const db = store.getState();
    res.json({
      jobs: db.avatarJobs.filter((j) => j.ownerId === req.authUser!.id).slice(0, 20),
    });
  });

  app.get('/api/avatar/jobs/:id', requireAuth, (req, res) => {
    const idCheck = safeIdSchema.safeParse(req.params.id);
    if (!idCheck.success) {
      res.status(400).json({ error: 'Invalid job ID.' });
      return;
    }
    const db = store.getState();
    const job = db.avatarJobs.find((j) => j.id === idCheck.data && j.ownerId === req.authUser!.id);
    if (!job) {
      res.status(404).json({ error: 'Generation job not found.' });
      return;
    }
    res.json({ job });
  });

  app.post('/api/avatar/avaturn/session', requireAuth, async (req, res) => {
    try {
      const session = await createAvaturnWebSession(req.authUser!.id);
      res.json(session);
    } catch (err) {
      res.status(503).json({
        error: err instanceof Error ? err.message : 'Unable to initialize Avaturn studio session.',
      });
    }
  });

  app.post('/api/avatar/avaturn/webhook', async (req, res) => {
    const rawBody = req.rawBody || Buffer.from(JSON.stringify(req.body || {}));
    const sigHeader =
      (req.headers['x-avaturn-signature'] as string | undefined) ||
      (req.headers['x-signature'] as string | undefined);
    const tokenQuery = typeof req.query.token === 'string' ? req.query.token : undefined;

    if (!verifyAvaturnWebhookAuth({ rawBody, signatureHeader: sigHeader, tokenQuery })) {
      res.status(401).json({ error: 'Unauthorized webhook signature.' });
      return;
    }

    const payload = (req.body || {}) as {
      event?: string;
      id?: string;
      avatar_id?: string;
      url?: string;
      glb_url?: string;
    };
    const extId = payload.avatar_id || payload.id || '';
    const rawUrl = payload.glb_url || payload.url || '';
    const safeGlb = rawUrl.startsWith('https://') ? rawUrl : null;

    if (extId) {
      await store.mutate((db) => {
        const job = db.avatarJobs.find((j) => j.externalAvatarId === extId);
        if (job) {
          job.status = safeGlb ? 'ready' : 'processing';
          if (safeGlb) job.glbUrl = safeGlb;
          job.message = safeGlb
            ? 'Your Avaturn 3D avatar is ready.'
            : `Received Avaturn event: ${payload.event || 'update'}`;
          job.updatedAt = new Date().toISOString();
        }
      });
    }
    res.json({ ok: true });
  });

  app.post('/api/avatar/web-cloth-search', aiLimiter, async (req, res) => {
    const query = typeof req.body?.query === 'string' ? req.body.query.trim().slice(0, 140) : '';
    if (query.length < 2) {
      res.status(400).json({ error: 'Enter at least 2 characters to search for clothing.' });
      return;
    }
    try {
      const db = store.getState();
      const availableProducts = db.products.filter((p) => p.status === 'approved');
      const result = await searchWebClothing(query, availableProducts);
      res.json(result);
    } catch (err) {
      res.status(503).json({
        error: err instanceof Error ? err.message : 'Web clothing search is currently unavailable.',
      });
    }
  });

  app.get('/api/marketplace/seller-slots', (_req, res) => {
    const db = store.getState();
    const activeSellers = db.sellers
      .filter((s) => s.status === 'approved')
      .map((s) => ({
        id: s.id,
        shopName: s.shopName,
        slug: s.slug,
        location: s.location,
        productCount: db.products.filter((p) => p.sellerId === s.id && p.status === 'approved').length,
      }));
    // Reserve dedicated empty storefront hosting slots for upcoming independent sellers
    const totalDedicatedSlots = 8;
    const openSlots = Math.max(4, totalDedicatedSlots - activeSellers.length);
    res.json({
      activeSellers,
      openSlots,
      totalDedicatedSlots,
    });
  });

  app.get('/api/avatars', requireAuth, (req, res) => {
    const db = store.getState();
    res.json({ avatars: db.avatars.filter((a) => a.ownerId === req.authUser!.id) });
  });

  app.post('/api/avatars', requireAuth, async (req, res) => {
    const parsed = saveAvatarSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid avatar configuration.' });
      return;
    }
    const avatar = await store.mutate((db) => {
      const now = new Date().toISOString();
      const id = parsed.data.id || `av_${crypto.randomBytes(6).toString('hex')}`;
      const existing = db.avatars.find((a) => a.id === id);
      if (existing && existing.ownerId !== req.authUser!.id) {
        const err = new Error('Forbidden: avatar belongs to another user.');
        (err as { status?: number }).status = 403;
        throw err;
      }
      if (existing) {
        existing.name = parsed.data.name;
        existing.source = parsed.data.source;
        existing.identityNotes = parsed.data.identityNotes;
        existing.activeOutfitId = parsed.data.activeOutfitId ?? null;
        if (parsed.data.externalProvider) existing.externalProvider = parsed.data.externalProvider;
        if (parsed.data.externalAvatarId !== undefined) existing.externalAvatarId = parsed.data.externalAvatarId;
        if (parsed.data.glbUrl !== undefined) existing.glbUrl = parsed.data.glbUrl;
        existing.identity = parsed.data.identity;
        existing.lastOutfit = parsed.data.lastOutfit;
        existing.updatedAt = now;
        return existing;
      }
      const created = {
        id,
        ownerId: req.authUser!.id,
        name: parsed.data.name,
        source: parsed.data.source,
        identityNotes: parsed.data.identityNotes,
        activeOutfitId: parsed.data.activeOutfitId ?? null,
        externalProvider: parsed.data.externalProvider,
        externalAvatarId: parsed.data.externalAvatarId ?? null,
        glbUrl: parsed.data.glbUrl ?? null,
        identity: parsed.data.identity,
        lastOutfit: parsed.data.lastOutfit,
        createdAt: now,
        updatedAt: now,
      };
      db.avatars.unshift(created);
      return created;
    }).catch((err) => {
      res.status((err as { status?: number }).status || 400).json({ error: err.message });
      return null;
    });
    if (avatar) res.status(201).json({ avatar });
  });

  app.delete('/api/avatars/:id', requireAuth, async (req, res) => {
    const idCheck = safeIdSchema.safeParse(req.params.id);
    if (!idCheck.success) {
      res.status(400).json({ error: 'Invalid avatar ID.' });
      return;
    }
    const ok = await store.mutate((db) => {
      const idx = db.avatars.findIndex((a) => a.id === idCheck.data && a.ownerId === req.authUser!.id);
      if (idx === -1) return false;
      db.avatars.splice(idx, 1);
      return true;
    });
    if (!ok) {
      res.status(404).json({ error: 'Avatar not found.' });
      return;
    }
    res.json({ ok: true });
  });

  app.get('/api/outfits', requireAuth, (req, res) => {
    const db = store.getState();
    res.json({ outfits: db.outfits.filter((o) => o.ownerId === req.authUser!.id) });
  });

  app.get('/api/hairstyles', requireAuth, (req, res) => {
    const db = store.getState();
    res.json({ hairstyles: db.savedHairstyles.filter((h) => h.ownerId === req.authUser!.id) });
  });

  app.post('/api/hairstyles', requireAuth, async (req, res) => {
    const parsed = saveHairstyleSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid hairstyle preset.' });
      return;
    }
    const record = await store.mutate((db) => {
      const now = new Date().toISOString();
      const id = parsed.data.id || `hair_${crypto.randomBytes(6).toString('hex')}`;
      const existing = db.savedHairstyles.find((h) => h.id === id);
      if (existing && existing.ownerId !== req.authUser!.id) {
        const err = new Error('Forbidden: hairstyle belongs to another user.');
        (err as { status?: number }).status = 403;
        throw err;
      }
      if (existing) {
        existing.name = parsed.data.name;
        existing.hair = parsed.data.hair;
        if (parsed.data.isFavorite !== undefined) existing.isFavorite = parsed.data.isFavorite;
        existing.updatedAt = now;
        return existing;
      }
      const created = {
        id,
        ownerId: req.authUser!.id,
        name: parsed.data.name,
        hair: parsed.data.hair,
        isFavorite: Boolean(parsed.data.isFavorite),
        createdAt: now,
        updatedAt: now,
      };
      db.savedHairstyles.unshift(created);
      return created;
    }).catch((err) => {
      res.status((err as { status?: number }).status || 400).json({ error: err.message });
      return null;
    });
    if (record) res.status(201).json({ hairstyle: record });
  });

  app.delete('/api/hairstyles/:id', requireAuth, async (req, res) => {
    const idCheck = safeIdSchema.safeParse(req.params.id);
    if (!idCheck.success) {
      res.status(400).json({ error: 'Invalid hairstyle ID.' });
      return;
    }
    const ok = await store.mutate((db) => {
      const idx = db.savedHairstyles.findIndex((h) => h.id === idCheck.data && h.ownerId === req.authUser!.id);
      if (idx === -1) return false;
      db.savedHairstyles.splice(idx, 1);
      return true;
    });
    if (!ok) {
      res.status(404).json({ error: 'Saved hairstyle not found.' });
      return;
    }
    res.json({ ok: true });
  });

  app.post('/api/outfits', requireAuth, async (req, res) => {
    const parsed = saveOutfitSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid outfit configuration.' });
      return;
    }
    const outfit = await store.mutate((db) => {
      const now = new Date().toISOString();
      const id = parsed.data.id || `of_${crypto.randomBytes(6).toString('hex')}`;
      const existing = db.outfits.find((o) => o.id === id);
      if (existing && existing.ownerId !== req.authUser!.id) {
        const err = new Error('Forbidden: outfit belongs to another user.');
        (err as { status?: number }).status = 403;
        throw err;
      }
      if (existing) {
        existing.name = parsed.data.name;
        existing.outfit = parsed.data.outfit;
        existing.updatedAt = now;
        return existing;
      }
      const created = {
        id,
        ownerId: req.authUser!.id,
        name: parsed.data.name,
        outfit: parsed.data.outfit,
        createdAt: now,
        updatedAt: now,
      };
      db.outfits.unshift(created);
      return created;
    }).catch((err) => {
      res.status((err as { status?: number }).status || 400).json({ error: err.message });
      return null;
    });
    if (outfit) res.status(201).json({ outfit });
  });

  app.delete('/api/outfits/:id', requireAuth, async (req, res) => {
    const idCheck = safeIdSchema.safeParse(req.params.id);
    if (!idCheck.success) {
      res.status(400).json({ error: 'Invalid outfit ID.' });
      return;
    }
    const ok = await store.mutate((db) => {
      const idx = db.outfits.findIndex((o) => o.id === idCheck.data && o.ownerId === req.authUser!.id);
      if (idx === -1) return false;
      db.outfits.splice(idx, 1);
      return true;
    });
    if (!ok) {
      res.status(404).json({ error: 'Outfit not found.' });
      return;
    }
    res.json({ ok: true });
  });

  // ---------------------------------------------------------------------------
  // Public Marketplace Catalogue (strictly APPROVED products only!)
  // ---------------------------------------------------------------------------
  app.get('/api/products', (req, res) => {
    const db = store.getState();
    const q = String(req.query.q || '').trim().toLowerCase();
    const category = String(req.query.category || '').trim().toLowerCase();
    const color = String(req.query.color || '').trim().toLowerCase();
    const size = String(req.query.size || '').trim().toUpperCase();
    const sort = String(req.query.sort || 'newest');
    const minPrice = req.query.minPrice ? Number(req.query.minPrice) : 0;
    const maxPrice = req.query.maxPrice ? Number(req.query.maxPrice) : Number.MAX_SAFE_INTEGER;

    let list = db.products.filter((p) => p.status === 'approved');
    if (q) {
      list = list.filter(
        (p) =>
          p.title.toLowerCase().includes(q) ||
          p.description.toLowerCase().includes(q) ||
          p.sellerShopName.toLowerCase().includes(q) ||
          p.categorySlug.toLowerCase().includes(q)
      );
    }
    if (category && category !== 'all') {
      list = list.filter((p) => p.categorySlug.toLowerCase() === category);
    }
    if (color) {
      list = list.filter((p) => p.colors.some((c) => c.toLowerCase() === color));
    }
    if (size) {
      list = list.filter((p) => p.sizes.some((s) => s.toUpperCase() === size));
    }
    if (Number.isFinite(minPrice) && minPrice > 0) {
      list = list.filter((p) => p.priceKes >= minPrice);
    }
    if (Number.isFinite(maxPrice) && maxPrice < Number.MAX_SAFE_INTEGER) {
      list = list.filter((p) => p.priceKes <= maxPrice);
    }

    if (sort === 'price_asc') list.sort((a, b) => a.priceKes - b.priceKes);
    else if (sort === 'price_desc') list.sort((a, b) => b.priceKes - a.priceKes);
    else list.sort((a, b) => b.createdAt.localeCompare(a.createdAt));

    const withGarmentStatus = <
      T extends { garmentAssetStatus?: string | null; garmentAssetUrl?: string | null }
    >(
      p: T
    ) => ({
      ...p,
      garmentAssetStatus: p.garmentAssetStatus || (p.garmentAssetUrl ? 'ready' : 'unavailable'),
    });

    res.json({
      products: list.map(withGarmentStatus),
      total: list.length,
    });
  });

  app.get('/api/products/:id', (req, res) => {
    const db = store.getState();
    const product = db.products.find((p) => p.id === req.params.id && p.status === 'approved');
    if (!product) {
      res.status(404).json({ error: 'Product not found.' });
      return;
    }
    const reviews = db.reviews.filter((r) => r.productId === product.id && r.status === 'published');
    res.json({
      product: {
        ...product,
        garmentAssetStatus:
          product.garmentAssetStatus || (product.garmentAssetUrl ? 'ready' : 'unavailable'),
      },
      reviews,
    });
  });

  // ---------------------------------------------------------------------------
  // 3D Garment Engine Capabilities & Safe Asset Serving
  // ---------------------------------------------------------------------------
  const ALLOWED_GARMENT_CATEGORIES = new Set<string>([
    'tops', 'shirts', 'hoodies', 'sweaters', 'sweatshirts',
    'jackets', 'blazers', 'coats',
    'jeans', 'trousers', 'cargo', 'shorts', 'skirts',
    'dresses', 'jumpsuits',
    'sneakers', 'boots', 'formal_shoes', 'sandals',
    'headwear', 'bags', 'belts', 'accessories',
  ]);

  app.get('/api/garments/capabilities', (_req, res) => {
    res.json(getGarmentAiAdapterStatus());
  });

  app.get('/api/garments/assets/:filename', (req, res) => {
    const fullPath = resolveSafeGarmentAssetPath(String(req.params.filename || ''));
    if (!fullPath) {
      res.status(404).json({ error: '3D garment asset not found.' });
      return;
    }
    const isGltf = fullPath.endsWith('.gltf');
    res.setHeader('Content-Type', isGltf ? 'model/gltf+json' : 'model/gltf-binary');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.sendFile(fullPath);
  });

  app.post('/api/products/:id/reviews', requireAuth, async (req, res) => {
    const parsed = reviewCreateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid review.' });
      return;
    }
    const review = await store.mutate((db) => {
      const product = db.products.find((p) => p.id === req.params.id && p.status === 'approved');
      if (!product) return null;
      const item = {
        id: `rev_${crypto.randomBytes(6).toString('hex')}`,
        productId: product.id,
        userId: req.authUser!.id,
        authorName: req.authUser!.displayName,
        rating: parsed.data.rating,
        comment: parsed.data.comment,
        status: 'published' as const,
        createdAt: new Date().toISOString(),
      };
      db.reviews.unshift(item);
      return item;
    });
    if (!review) {
      res.status(404).json({ error: 'Product not found.' });
      return;
    }
    res.status(201).json({ review });
  });

  app.get('/api/external-feed', async (_req, res) => {
    const feed = await fetchExternalProductFeed();
    res.json(feed);
  });

  // ---------------------------------------------------------------------------
  // Wishlist & Recently Viewed
  // ---------------------------------------------------------------------------
  app.get('/api/wishlist', requireAuth, (req, res) => {
    const db = store.getState();
    const ids = new Set(db.wishlist.filter((w) => w.userId === req.authUser!.id).map((w) => w.productId));
    res.json({
      products: db.products.filter((p) => ids.has(p.id) && p.status === 'approved'),
    });
  });

  app.post('/api/wishlist/:productId', requireAuth, async (req, res) => {
    const productId = String(req.params.productId || '');
    const added = await store.mutate((db) => {
      const product = db.products.find((p) => p.id === productId && p.status === 'approved');
      if (!product) return null;
      const idx = db.wishlist.findIndex((w) => w.userId === req.authUser!.id && w.productId === productId);
      if (idx >= 0) {
        db.wishlist.splice(idx, 1);
        return false;
      }
      db.wishlist.unshift({ userId: req.authUser!.id, productId, createdAt: new Date().toISOString() });
      return true;
    });
    if (added === null) {
      res.status(404).json({ error: 'Product not found.' });
      return;
    }
    res.json({ saved: added });
  });

  app.get('/api/recently-viewed', requireAuth, (req, res) => {
    const db = store.getState();
    const entries = db.recentlyViewed
      .filter((r) => r.userId === req.authUser!.id)
      .sort((a, b) => b.viewedAt.localeCompare(a.viewedAt))
      .slice(0, 12);
    const products = entries
      .map((e) => db.products.find((p) => p.id === e.productId && p.status === 'approved'))
      .filter(Boolean);
    res.json({ products });
  });

  app.post('/api/recently-viewed/:productId', requireAuth, async (req, res) => {
    const productId = String(req.params.productId || '');
    await store.mutate((db) => {
      if (!db.products.some((p) => p.id === productId && p.status === 'approved')) return;
      db.recentlyViewed = db.recentlyViewed.filter(
        (r) => !(r.userId === req.authUser!.id && r.productId === productId)
      );
      db.recentlyViewed.unshift({
        userId: req.authUser!.id,
        productId,
        viewedAt: new Date().toISOString(),
      });
      if (db.recentlyViewed.length > 200) db.recentlyViewed.length = 200;
    });
    res.json({ ok: true });
  });

  // ---------------------------------------------------------------------------
  // Shopping Cart
  // ---------------------------------------------------------------------------
  app.get('/api/cart', requireAuth, (req, res) => {
    const db = store.getState();
    res.json(buildCartView(db, req.authUser!.id));
  });

  app.post('/api/cart', requireAuth, async (req, res) => {
    const parsed = cartAddSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid cart item.' });
      return;
    }
    try {
      const view = await store.mutate((db) => {
        const prod = db.products.find((p) => p.id === parsed.data.productId && p.status === 'approved');
        if (!prod) {
          const err = new Error('Product is not available.');
          (err as { status?: number }).status = 404;
          throw err;
        }
        const existing = db.cartItems.find(
          (c) =>
            c.userId === req.authUser!.id &&
            c.productId === prod.id &&
            c.size === parsed.data.size &&
            c.color === parsed.data.color
        );
        const nextQty = (existing?.quantity || 0) + parsed.data.quantity;
        if (nextQty > prod.stockQuantity) {
          const err = new Error(`Only ${prod.stockQuantity} unit(s) currently in stock.`);
          (err as { status?: number }).status = 409;
          throw err;
        }
        if (existing) {
          existing.quantity = nextQty;
        } else {
          db.cartItems.push({
            id: `crt_${crypto.randomBytes(6).toString('hex')}`,
            userId: req.authUser!.id,
            productId: prod.id,
            size: parsed.data.size,
            color: parsed.data.color,
            quantity: parsed.data.quantity,
            createdAt: new Date().toISOString(),
          });
        }
        return buildCartView(db, req.authUser!.id);
      });
      res.json(view);
    } catch (err) {
      res.status((err as { status?: number }).status || 400).json({
        error: err instanceof Error ? err.message : 'Could not add item to bag.',
      });
    }
  });

  app.patch('/api/cart/:itemId', requireAuth, async (req, res) => {
    const qty = Number(req.body?.quantity);
    if (!Number.isInteger(qty) || qty < 0 || qty > 20) {
      res.status(400).json({ error: 'Quantity must be an integer between 0 and 20.' });
      return;
    }
    try {
      const view = await store.mutate((db) => {
        const idx = db.cartItems.findIndex((c) => c.id === req.params.itemId && c.userId === req.authUser!.id);
        if (idx === -1) {
          const err = new Error('Cart item not found.');
          (err as { status?: number }).status = 404;
          throw err;
        }
        if (qty === 0) {
          db.cartItems.splice(idx, 1);
        } else {
          const prod = db.products.find((p) => p.id === db.cartItems[idx]!.productId);
          if (!prod || qty > prod.stockQuantity) {
            const err = new Error(`Only ${prod?.stockQuantity ?? 0} unit(s) available.`);
            (err as { status?: number }).status = 409;
            throw err;
          }
          db.cartItems[idx]!.quantity = qty;
        }
        return buildCartView(db, req.authUser!.id);
      });
      res.json(view);
    } catch (err) {
      res.status((err as { status?: number }).status || 400).json({
        error: err instanceof Error ? err.message : 'Could not update bag.',
      });
    }
  });

  app.delete('/api/cart/:itemId', requireAuth, async (req, res) => {
    const view = await store.mutate((db) => {
      db.cartItems = db.cartItems.filter((c) => !(c.id === req.params.itemId && c.userId === req.authUser!.id));
      return buildCartView(db, req.authUser!.id);
    });
    res.json(view);
  });

  // ---------------------------------------------------------------------------
  // Orders, Refunds & IntaSend Sandbox Checkout / HMAC Webhook
  // ---------------------------------------------------------------------------
  app.get('/api/orders', requireAuth, (req, res) => {
    const db = store.getState();
    const orders = db.orders
      .filter((o) => o.buyerId === req.authUser!.id)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((o) => ({
        ...o,
        payment: db.payments.find((p) => p.orderId === o.id) || null,
        subOrders: db.sellerSubOrders
          .filter((so) => so.orderId === o.id)
          .map((so) => ({
            ...so,
            delivery: db.deliveries.find((d) => d.subOrderId === so.id) || null,
            activeDisputeId:
              db.disputes.find(
                (d) => d.subOrderId === so.id && (d.status === 'open' || d.status === 'under_review')
              )?.id || null,
          })),
      }));
    res.json({ orders });
  });

  app.get('/api/orders/:id', requireAuth, (req, res) => {
    const db = store.getState();
    const order = db.orders.find((o) => o.id === req.params.id);
    if (!order) {
      res.status(404).json({ error: 'Order not found.' });
      return;
    }
    const viewerSeller = getSellerForUser(db, req.authUser!.id);
    const isSellerForOrder = Boolean(
      viewerSeller && order.items.some((item) => item.sellerId === viewerSeller.id)
    );
    const isBuyer = order.buyerId === req.authUser!.id;
    const isAdmin = req.authUser!.role === 'admin';
    if (!isBuyer && !isAdmin && !isSellerForOrder) {
      res.status(403).json({ error: 'Forbidden.' });
      return;
    }
    // Sellers see only their own sub-order and line items (never sibling sellers' items or buyer OTP)
    const visibleItems =
      isBuyer || isAdmin ? order.items : order.items.filter((i) => i.sellerId === viewerSeller?.id);
    const visibleSubOrders = db.sellerSubOrders
      .filter((so) => so.orderId === order.id && (isBuyer || isAdmin || so.sellerId === viewerSeller?.id))
      .map((so) => ({
        ...so,
        delivery: db.deliveries.find((d) => d.subOrderId === so.id) || null,
        activeDisputeId:
          db.disputes.find(
            (d) => d.subOrderId === so.id && (d.status === 'open' || d.status === 'under_review')
          )?.id || null,
      }));
    res.json({
      order: {
        ...order,
        items: visibleItems,
        subOrders: visibleSubOrders,
        payment: db.payments.find((p) => p.orderId === order.id) || null,
      },
    });
  });

  app.post('/api/orders', checkoutLimiter, requireAuth, async (req, res) => {
    const parsed = orderCreateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid checkout information.' });
      return;
    }
    const phoneKe = normalizeKenyaPhone(parsed.data.shippingPhoneKe);
    const paymentMethod = parsed.data.paymentMethod || 'mpesa_stk';
    const commerceCfg = getCommerceConfig();

    try {
      const createdOrder = await store.mutate((db) => {
        // Idempotency protection: return existing order if key already processed for this buyer
        const existingOrder = db.orders.find((o) => o.idempotencyKey === parsed.data.idempotencyKey);
        if (existingOrder) {
          if (existingOrder.buyerId !== req.authUser!.id) {
            const err = new Error('Idempotency key conflict.');
            (err as { status?: number }).status = 409;
            throw err;
          }
          return {
            order: existingOrder,
            subOrders: db.sellerSubOrders.filter((so) => so.orderId === existingOrder.id),
            payment: db.payments.find((p) => p.orderId === existingOrder.id) || null,
            deduplicated: true,
          };
        }

        const cartRows = db.cartItems.filter((c) => c.userId === req.authUser!.id);
        if (cartRows.length === 0) {
          const err = new Error('Your shopping bag is empty.');
          (err as { status?: number }).status = 400;
          throw err;
        }

        // Verify stock atomically before deducting
        let subtotalKes = 0;
        const orderItems: OrderRecord['items'] = [];
        for (const row of cartRows) {
          const prod = db.products.find((p) => p.id === row.productId && p.status === 'approved');
          if (!prod) {
            const err = new Error('One or more items in your bag are no longer available.');
            (err as { status?: number }).status = 409;
            throw err;
          }
          if (row.quantity > prod.stockQuantity) {
            const err = new Error(`Insufficient stock for "${prod.title}" (${prod.stockQuantity} left).`);
            (err as { status?: number }).status = 409;
            throw err;
          }
          const lineTotal = prod.priceKes * row.quantity;
          subtotalKes += lineTotal;
          orderItems.push({
            id: `oi_${crypto.randomBytes(6).toString('hex')}`,
            productId: prod.id,
            sellerId: prod.sellerId,
            sellerShopName: prod.sellerShopName,
            titleSnapshot: prod.title,
            imageSnapshot: prod.images[0] || '',
            unitPriceKes: prod.priceKes,
            size: row.size,
            color: row.color,
            quantity: row.quantity,
            lineTotalKes: lineTotal,
            fulfilmentStatus: 'pending',
          });
        }

        // Deduct inventory atomically
        for (const oi of orderItems) {
          const prod = db.products.find((p) => p.id === oi.productId)!;
          prod.stockQuantity -= oi.quantity;
          prod.updatedAt = new Date().toISOString();
        }

        const now = new Date().toISOString();
        const orderId = `ord_${crypto.randomBytes(8).toString('hex')}`;
        const orderNumber = `KLD-${new Date().getFullYear()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
        const commissionRateSnapshot = db.platformSettings?.commissionRate ?? PLATFORM_COMMISSION_RATE;
        const taxKes = 0;

        // Split parent order into independent per-seller sub-orders
        const itemsBySeller = new Map<string, OrderRecord['items']>();
        for (const oi of orderItems) {
          const arr = itemsBySeller.get(oi.sellerId) || [];
          arr.push(oi);
          itemsBySeller.set(oi.sellerId, arr);
        }

        let totalDeliveryFeeKes = 0;
        let totalPlatformFeeKes = 0;
        const createdSubOrders: import('./src/shared/types.ts').SellerSubOrder[] = [];
        let sellerIdx = 1;

        for (const [sellerId, sellerItems] of itemsBySeller.entries()) {
          const subSubtotal = sellerItems.reduce((s, i) => s + i.lineTotalKes, 0);
          const deliveryConfig = db.sellerDeliveryConfigs.find((dc) => dc.sellerId === sellerId);
          const deliveryQuote = calculateSellerDeliveryFee({
            deliveryConfig,
            county: parsed.data.shippingCounty,
            settings: db.platformSettings,
          });
          // Commission applies STRICTLY to product subtotal (delivery fee & taxes excluded!)
          const breakdown = calculateCommissionBreakdown({
            productSubtotalKes: subSubtotal,
            deliveryFeeKes: deliveryQuote.feeKes,
            taxKes: 0,
            commissionRate: commissionRateSnapshot,
          });

          totalDeliveryFeeKes += deliveryQuote.feeKes;
          totalPlatformFeeKes += breakdown.commissionKes;

          const subOrderId = `sub_${crypto.randomBytes(6).toString('hex')}`;
          const subOrderNumber = `${orderNumber}-S${sellerIdx}`;
          sellerIdx += 1;

          const subOrder: import('./src/shared/types.ts').SellerSubOrder = {
            id: subOrderId,
            orderId,
            orderNumber,
            subOrderNumber,
            buyerId: req.authUser!.id,
            buyerName: req.authUser!.displayName,
            sellerId,
            sellerShopName: sellerItems[0]?.sellerShopName || 'KLADI Seller',
            status: 'pending_payment',
            paymentStatus: 'pending',
            holdingStatus: 'pending',
            deliveryMode: 'seller_manual',
            deliveryStatus: 'preparing',
            subtotalKes: breakdown.productSubtotalKes,
            deliveryFeeKes: breakdown.deliveryFeeKes,
            taxKes: 0,
            commissionRate: breakdown.commissionRate,
            commissionKes: breakdown.commissionKes,
            sellerEarningsKes: breakdown.sellerProductEarningsKes,
            totalKes: breakdown.totalPayableKes,
            refundedProductAmountKes: 0,
            refundedCommissionKes: 0,
            refundedDeliveryFeeKes: 0,
            escrowHoldRef: null,
            isSimulated: !commerceCfg.enableLivePayments,
            acceptanceDeadlineAt: null,
            dispatchDeadlineAt: null,
            acceptedAt: null,
            dispatchedAt: null,
            deliveredAt: null,
            inspectionEndsAt: null,
            buyerConfirmedAt: null,
            releasedAt: null,
            activeDisputeId: null,
            items: sellerItems,
            createdAt: now,
            updatedAt: now,
          };
          db.sellerSubOrders.unshift(subOrder);
          createdSubOrders.push(subOrder);

          db.deliveries.unshift({
            id: `del_${crypto.randomBytes(6).toString('hex')}`,
            orderId,
            subOrderId,
            sellerId,
            mode: 'seller_manual',
            providerName: 'Seller-Managed Delivery',
            deliveryMethod: 'boda_boda',
            deliveryFeeKes: deliveryQuote.feeKes,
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
          });
        }

        const totalKes = subtotalKes + totalDeliveryFeeKes + taxKes;
        const clientIpHash = hashIp(req.ip);
        const fifteenMinAgo = Date.now() - 15 * 60 * 1000;
        const recentUserOrders15Min = db.orders.filter(
          (o) => o.buyerId === req.authUser!.id && new Date(o.createdAt).getTime() >= fifteenMinAgo
        ).length;
        const recentIpOrders15Min = db.orders.filter(
          (o) => o.clientIpHash === clientIpHash && new Date(o.createdAt).getTime() >= fifteenMinAgo
        ).length;
        const userProfile = db.profiles.find((p) => p.userId === req.authUser!.id);
        const totalQuantity = orderItems.reduce((sum, i) => sum + i.quantity, 0);
        const fraud = evaluateOrderFraudRisk({
          subtotalKes,
          totalQuantity,
          shippingCounty: parsed.data.shippingCounty,
          userCity: userProfile?.city || '',
          recentUserOrders15Min,
          recentIpOrders15Min,
        });

        const order: OrderRecord = {
          id: orderId,
          orderNumber,
          buyerId: req.authUser!.id,
          buyerName: req.authUser!.displayName,
          idempotencyKey: parsed.data.idempotencyKey,
          status: 'pending_payment',
          currency: 'KES',
          subtotalKes,
          deliveryFeeKes: totalDeliveryFeeKes,
          platformFeeKes: totalPlatformFeeKes,
          commissionRateSnapshot,
          taxKes,
          totalKes,
          shippingFullName: parsed.data.shippingFullName,
          shippingPhoneKe: phoneKe,
          shippingCounty: parsed.data.shippingCounty,
          shippingAddress: parsed.data.shippingAddress,
          trackingCode: null,
          isSandbox: !commerceCfg.enableLivePayments,
          fraudScore: fraud.score,
          fraudFlags: fraud.flags,
          fraudStatus: fraud.status,
          clientIpHash,
          items: orderItems,
          createdAt: now,
          updatedAt: now,
        };

        db.orders.unshift(order);
        if (fraud.status === 'review') {
          appendAuditLog(db, {
            actorUserId: req.authUser!.id,
            actorRole: req.authUser!.role,
            action: 'ORDER_FRAUD_REVIEW',
            entityType: 'order',
            entityId: order.id,
            metadata: { fraudScore: fraud.score, fraudFlags: fraud.flags },
          });
        }
        db.cartItems = db.cartItems.filter((c) => c.userId !== req.authUser!.id);
        pushNotification(
          db,
          req.authUser!.id,
          `Order ${order.orderNumber} created`,
          commerceCfg.enableLivePayments
            ? 'Complete payment to verify your order and unlock seller dispatch.'
            : 'Sandbox order created. Simulate payment in Orders to test the full buyer-protection flow.',
          'order',
          '/orders'
        );
        appendAuditLog(db, {
          actorUserId: req.authUser!.id,
          actorRole: req.authUser!.role,
          action: 'ORDER_CREATED',
          entityType: 'order',
          entityId: order.id,
          metadata: {
            orderNumber: order.orderNumber,
            totalKes,
            subOrderCount: createdSubOrders.length,
            commissionRateSnapshot,
            paymentMethod,
          },
        });
        return { order, subOrders: createdSubOrders, payment: null, deduplicated: false };
      });

      if (createdOrder.deduplicated) {
        res.json(createdOrder);
        return;
      }

      let init: {
        provider: 'mpesa_daraja' | 'intasend' | 'sandbox_mock';
        providerEnv: 'sandbox' | 'live';
        providerRef: string;
        merchantRequestId: string | null;
        status: 'pending' | 'processing';
        message: string;
        liveBlockedReason?: string | null;
        isSimulated: boolean;
      };

      if (paymentMethod === 'mpesa_stk') {
        const stk = await initiateMpesaStkPush({
          orderNumber: createdOrder.order.orderNumber,
          amountKes: createdOrder.order.totalKes,
          phoneKe,
        });
        init = {
          provider: 'mpesa_daraja',
          providerEnv: stk.providerEnv,
          providerRef: stk.providerRef,
          merchantRequestId: stk.merchantRequestId,
          status: stk.status,
          message: stk.message,
          liveBlockedReason: stk.liveBlockedReason ?? null,
          isSimulated: stk.providerEnv !== 'live' || !commerceCfg.enableLivePayments,
        };
      } else {
        const prefix = paymentMethod === 'intasend' ? 'SBX-INTASEND' : paymentMethod === 'bank_transfer' ? 'SBX-BANK' : 'SBX-MOCK';
        init = {
          provider: paymentMethod === 'intasend' ? 'intasend' : 'sandbox_mock',
          providerEnv: 'sandbox',
          providerRef: `${prefix}-${crypto.randomBytes(6).toString('hex').toUpperCase()}`,
          merchantRequestId: null,
          status: 'pending',
          message:
            paymentMethod === 'intasend'
              ? 'IntaSend sandbox checkout recorded. Live payment collection awaits provider approval & INTASEND_API_KEY configuration.'
              : paymentMethod === 'bank_transfer'
              ? 'Bank transfer reference recorded in sandbox mode. No real transfer verification is active yet.'
              : 'Sandbox mock payment created. Use "Simulate Paid" or "Simulate Failed" on Orders to test the full workflow.',
          liveBlockedReason: commerceCfg.livePaymentsBlockedReason,
          isSimulated: true,
        };
      }

      const payment = await store.mutate((db) => {
        const now = new Date().toISOString();
        const record = {
          id: `pay_${crypto.randomBytes(8).toString('hex')}`,
          orderId: createdOrder.order.id,
          provider: init.provider,
          providerEnv: init.providerEnv,
          providerRef: init.providerRef,
          merchantRequestId: init.merchantRequestId,
          mpesaReceiptNumber: null,
          idempotencyKey: parsed.data.idempotencyKey,
          method: paymentMethod,
          phoneKe: maskPhone(phoneKe),
          amountKes: createdOrder.order.totalKes,
          status: init.status,
          verificationStatus: 'unverified' as const,
          holdingStatus: 'pending' as const,
          refundStatus: 'none' as const,
          isSimulated: init.isSimulated,
          paidAt: null,
          createdAt: now,
          updatedAt: now,
        };
        db.payments.unshift(record);
        return record;
      });

      res.status(201).json({
        order: createdOrder.order,
        subOrders: createdOrder.subOrders,
        payment,
        paymentNotice: init.message,
        liveBlockedReason: init.liveBlockedReason ?? null,
      });
    } catch (err) {
      res.status((err as { status?: number }).status || 400).json({
        error: err instanceof Error ? err.message : 'Unable to complete checkout.',
      });
    }
  });

  app.post('/api/orders/:id/cancel', requireAuth, async (req, res) => {
    try {
      const order = await store.mutate((db) => {
        const o = db.orders.find((x) => x.id === req.params.id && x.buyerId === req.authUser!.id);
        if (!o) {
          const err = new Error('Order not found.');
          (err as { status?: number }).status = 404;
          throw err;
        }
        if (o.status !== 'pending_payment') {
          const err = new Error('Only unpaid pending orders can be cancelled directly. Request a refund instead.');
          (err as { status?: number }).status = 409;
          throw err;
        }
        o.status = 'cancelled';
        o.updatedAt = new Date().toISOString();
        // Restore inventory
        for (const item of o.items) {
          const prod = db.products.find((p) => p.id === item.productId);
          if (prod) prod.stockQuantity += item.quantity;
          item.fulfilmentStatus = 'cancelled';
        }
        for (const so of db.sellerSubOrders) {
          if (so.orderId === o.id && so.status === 'pending_payment') {
            so.status = 'cancelled';
            so.holdingStatus = 'pending';
            so.updatedAt = o.updatedAt;
          }
        }
        const payment = db.payments.find((p) => p.orderId === o.id);
        if (payment) {
          payment.status = 'cancelled';
          payment.updatedAt = new Date().toISOString();
        }
        appendAuditLog(db, {
          actorUserId: req.authUser!.id,
          actorRole: req.authUser!.role,
          action: 'ORDER_CANCELLED',
          entityType: 'order',
          entityId: o.id,
        });
        return o;
      });
      res.json({ order });
    } catch (err) {
      res.status((err as { status?: number }).status || 400).json({
        error: err instanceof Error ? err.message : 'Unable to cancel order.',
      });
    }
  });

  app.post('/api/orders/:id/refund', requireAuth, async (req, res) => {
    const parsed = refundRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Please state a refund reason.' });
      return;
    }
    try {
      const refund = await store.mutate((db) => {
        const order = db.orders.find((o) => o.id === req.params.id && o.buyerId === req.authUser!.id);
        if (!order) {
          const err = new Error('Order not found.');
          (err as { status?: number }).status = 404;
          throw err;
        }
        if (!['paid', 'processing', 'shipped', 'delivered'].includes(order.status)) {
          const err = new Error('Refunds can only be requested for paid orders.');
          (err as { status?: number }).status = 409;
          throw err;
        }
        if (db.refunds.some((r) => r.orderId === order.id && r.status === 'requested')) {
          const err = new Error('A refund request is already open for this order.');
          (err as { status?: number }).status = 409;
          throw err;
        }
        const record = {
          id: `rfd_${crypto.randomBytes(6).toString('hex')}`,
          orderId: order.id,
          orderNumber: order.orderNumber,
          requestedBy: req.authUser!.id,
          amountKes: order.totalKes,
          reason: parsed.data.reason,
          status: 'requested' as const,
          adminNotes: null,
          createdAt: new Date().toISOString(),
          resolvedAt: null,
        };
        order.status = 'refund_requested';
        order.updatedAt = new Date().toISOString();
        db.refunds.unshift(record);
        appendAuditLog(db, {
          actorUserId: req.authUser!.id,
          actorRole: req.authUser!.role,
          action: 'REFUND_REQUESTED',
          entityType: 'refund',
          entityId: record.id,
        });
        return record;
      });
      res.status(201).json({ refund });
    } catch (err) {
      res.status((err as { status?: number }).status || 400).json({
        error: err instanceof Error ? err.message : 'Unable to request refund.',
      });
    }
  });

  app.get('/api/payments/mpesa/status/:ref', requireAuth, async (req, res) => {
    const ref = String(req.params.ref || '');
    const db = store.getState();
    const payment = db.payments.find((p) => p.providerRef === ref);
    if (!payment) {
      res.status(404).json({ error: 'Payment record not found.' });
      return;
    }
    const order = db.orders.find((o) => o.id === payment.orderId);
    if (order && order.buyerId !== req.authUser!.id && req.authUser!.role !== 'admin') {
      res.status(403).json({ error: 'Forbidden.' });
      return;
    }

    let darajaStatus: { configured: boolean; resultCode?: number; resultDesc?: string } | null = null;
    if (req.query.refresh === '1' && payment.status === 'processing') {
      try {
        darajaStatus = await queryMpesaStkStatus(payment.providerRef);
        if (darajaStatus.resultCode !== undefined && darajaStatus.resultCode !== 0) {
          await store.mutate((mutDb) => {
            const p = mutDb.payments.find((x) => x.id === payment.id);
            if (p && p.status === 'processing') {
              p.status = darajaStatus?.resultCode === 1032 ? 'cancelled' : 'failed';
              p.updatedAt = new Date().toISOString();
            }
          });
        }
      } catch {
        // Leave current recorded status unchanged if Daraja query times out
      }
    }

    const latestDb = store.getState();
    const latestPayment = latestDb.payments.find((p) => p.id === payment.id) || payment;
    const latestOrder = latestDb.orders.find((o) => o.id === payment.orderId);
    res.json({
      payment: latestPayment,
      orderStatus: latestOrder?.status ?? null,
      darajaStatus,
    });
  });

  // Safaricom Daraja M-Pesa STK Push callback webhook with secret/HMAC verification,
  // amount check, replay deduplication, and seller balance crediting
  app.post('/api/payments/mpesa/callback', async (req, res) => {
    const rawBody = req.rawBody || Buffer.from(JSON.stringify(req.body || {}));
    const queryToken = typeof req.query.token === 'string' ? req.query.token : undefined;
    const headerSecret = req.headers['x-mpesa-callback-secret'] as string | undefined;
    const signatureHeader = req.headers['x-mpesa-signature'] as string | undefined;

    const verification = verifyMpesaCallbackAuth({
      rawBody,
      queryToken,
      headerSecret,
      signatureHeader,
    });
    if (!verification.verified) {
      res.status(401).json({ error: verification.reason || 'Callback authentication failed.' });
      return;
    }

    const stk = req.body?.Body?.stkCallback;
    const checkoutRequestId = String(stk?.CheckoutRequestID || req.body?.CheckoutRequestID || '').trim();
    const resultCode = stk?.ResultCode !== undefined ? Number(stk.ResultCode) : undefined;
    const resultDesc = String(stk?.ResultDesc || '');

    if (!checkoutRequestId || resultCode === undefined || !Number.isFinite(resultCode)) {
      res.status(400).json({ error: 'Invalid Daraja STK callback payload.' });
      return;
    }

    const metadataItems: Array<{ Name?: string; Value?: unknown }> = Array.isArray(
      stk?.CallbackMetadata?.Item
    )
      ? stk.CallbackMetadata.Item
      : [];
    const getMeta = (name: string) => metadataItems.find((i) => i.Name === name)?.Value;
    const callbackAmountRaw = getMeta('Amount');
    const callbackAmount = callbackAmountRaw !== undefined ? Number(callbackAmountRaw) : null;
    const receiptNumberRaw = getMeta('MpesaReceiptNumber');
    const mpesaReceiptNumber =
      typeof receiptNumberRaw === 'string' && receiptNumberRaw.trim()
        ? receiptNumberRaw.trim().slice(0, 64)
        : null;

    const eventHash = crypto.createHash('sha256').update(rawBody).digest('hex');

    const outcome = await store.mutate((db) => {
      if (db.webhookEvents.some((e) => e.eventHash === eventHash)) {
        return { deduplicated: true, updated: false, amountMismatch: false };
      }
      db.webhookEvents.unshift({
        id: `wh_${crypto.randomBytes(6).toString('hex')}`,
        eventHash,
        providerRef: checkoutRequestId,
        processedAt: new Date().toISOString(),
      });

      const payment = db.payments.find((p) => p.providerRef === checkoutRequestId);
      if (!payment) return { deduplicated: false, updated: false, amountMismatch: false };

      const targetOrder = db.orders.find((o) => o.id === payment.orderId);
      const now = new Date().toISOString();

      if (resultCode === 0) {
        if (
          callbackAmount === null ||
          !Number.isFinite(callbackAmount) ||
          Math.abs(callbackAmount - payment.amountKes) > 1
        ) {
          appendAuditLog(db, {
            actorUserId: null,
            actorRole: 'webhook',
            action: 'MPESA_AMOUNT_MISMATCH',
            entityType: 'payment',
            entityId: payment.id,
            metadata: { expected: payment.amountKes, received: callbackAmount, checkoutRequestId },
          });
          return { deduplicated: false, updated: false, amountMismatch: true };
        }

        if (!['completed', 'secured', 'paid'].includes(payment.status)) {
          const applied = applyVerifiedOrderPayment(db, {
            orderId: payment.orderId,
            providerRef: checkoutRequestId,
            receiptRef: mpesaReceiptNumber,
            isSimulated: !getCommerceConfig().enableLivePayments || payment.providerEnv !== 'live',
            actorRole: 'mpesa_webhook',
          });
          appendAuditLog(db, {
            actorUserId: null,
            actorRole: 'webhook',
            action: 'MPESA_PAYMENT_CONFIRMED_HELD',
            entityType: 'payment',
            entityId: payment.id,
            metadata: {
              checkoutRequestId,
              mpesaReceiptNumber,
              resultCode,
              subOrdersUpdated: applied.subOrdersUpdated,
            },
          });
        }
        return { deduplicated: false, updated: true, amountMismatch: false };
      }

      if (payment.status !== 'completed') {
        payment.status = resultCode === 1032 ? 'cancelled' : 'failed';
        payment.updatedAt = now;
        appendAuditLog(db, {
          actorUserId: null,
          actorRole: 'webhook',
          action: 'MPESA_PAYMENT_FAILED',
          entityType: 'payment',
          entityId: payment.id,
          metadata: { checkoutRequestId, resultCode, resultDesc: resultDesc.slice(0, 120) },
        });
      }
      return { deduplicated: false, updated: true, amountMismatch: false };
    });

    if (outcome.amountMismatch) {
      res.status(400).json({ ResultCode: 1, ResultDesc: 'Amount mismatch rejected.' });
      return;
    }

    res.json({ ResultCode: 0, ResultDesc: 'Accepted', ...outcome });
  });

  // ---------------------------------------------------------------------------
  // Seller Hub: Application, KYC (Smile ID), Products, Orders, Analytics, Payouts
  // ---------------------------------------------------------------------------
  app.get('/api/seller/me', requireAuth, (req, res) => {
    const db = store.getState();
    const seller = getSellerForUser(db, req.authUser!.id);
    if (!seller) {
      res.json({
        seller: null,
        verifications: [],
        destinations: [],
        payouts: [],
        products: [],
        orders: [],
        subOrders: [],
        disputes: [],
        deliveryConfig: null,
      });
      return;
    }
    const products = db.products.filter((p) => p.sellerId === seller.id);
    const verifications = db.verifications.filter((v) => v.sellerId === seller.id);
    const destinations = db.payoutDestinations
      .filter((d) => d.sellerId === seller.id)
      .map(({ mpesaPhoneKe: _m, bankAccountNumber: _b, ...safe }) => safe);
    const payouts = db.payouts.filter((p) => p.sellerId === seller.id);
    // Strict security: sellers only see paid/actionable sub-orders and NEVER buyer Delivery OTPs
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
    const orders = db.orders
      .filter((o) => o.status !== 'pending_payment' && o.items.some((i) => i.sellerId === seller.id))
      .map((o) => ({
        ...o,
        items: o.items.filter((i) => i.sellerId === seller.id),
      }));
    const disputes = db.disputes.filter((d) => d.sellerId === seller.id);
    const deliveryConfig = db.sellerDeliveryConfigs.find((dc) => dc.sellerId === seller.id) || null;

    const heldPendingKes = subOrders
      .filter((so) => so.holdingStatus === 'secured')
      .reduce((acc, so) => acc + so.sellerEarningsKes + so.deliveryFeeKes, 0);
    const underDisputeKes = subOrders
      .filter((so) => so.holdingStatus === 'disputed')
      .reduce((acc, so) => acc + so.sellerEarningsKes + so.deliveryFeeKes, 0);
    const completedSalesKes = subOrders
      .filter((so) => so.status === 'completed')
      .reduce((acc, so) => acc + so.subtotalKes, 0);
    const grossSalesKes = subOrders
      .filter((so) => !['cancelled', 'rejected', 'refunded'].includes(so.status))
      .reduce((acc, so) => acc + so.subtotalKes, 0);
    const commissionRate = db.platformSettings?.commissionRate ?? DEFAULT_COMMISSION_RATE;

    res.json({
      seller: {
        ...seller,
        commissionRate,
      },
      verifications,
      destinations,
      payouts,
      products,
      orders,
      subOrders,
      disputes,
      deliveryConfig,
      analytics: {
        grossSalesKes,
        completedSalesKes,
        heldPendingKes,
        underDisputeKes,
        netAfterCommissionKes: Math.round(grossSalesKes * (1 - commissionRate)),
        commissionRate,
        orderCount: subOrders.length,
        publishedProductCount: products.filter((p) => p.status === 'approved').length,
        lowStockCount: products.filter((p) => p.stockQuantity <= 3).length,
      },
    });
  });

  app.post('/api/seller/apply', requireAuth, async (req, res) => {
    const parsed = sellerApplySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid seller application.' });
      return;
    }
    try {
      const seller = await store.mutate((db) => {
        if (db.sellers.some((s) => s.userId === req.authUser!.id)) {
          const err = new Error('You have already submitted a seller application.');
          (err as { status?: number }).status = 409;
          throw err;
        }
        const now = new Date().toISOString();
        const created: SellerAccountRecord = {
          id: `sel_${crypto.randomBytes(6).toString('hex')}`,
          userId: req.authUser!.id,
          shopName: parsed.data.shopName,
          slug: slugify(parsed.data.shopName) || `shop-${Date.now()}`,
          description: parsed.data.description,
          location: parsed.data.location,
          businessType: parsed.data.businessType,
          registrationNumber: parsed.data.registrationNumber,
          kraPin: parsed.data.kraPin,
          instagramUrl: parsed.data.instagramUrl,
          status: 'pending_review',
          verificationStatus: 'not_started',
          commissionRate: db.platformSettings?.commissionRate ?? PLATFORM_COMMISSION_RATE,
          availableBalanceKes: 0,
          pendingBalanceKes: 0,
          createdAt: now,
          updatedAt: now,
        };
        db.sellers.unshift(created);
        appendAuditLog(db, {
          actorUserId: req.authUser!.id,
          actorRole: req.authUser!.role,
          action: 'SELLER_APPLIED',
          entityType: 'seller',
          entityId: created.id,
        });
        return created;
      });
      res.status(201).json({ seller });
    } catch (err) {
      res.status((err as { status?: number }).status || 400).json({
        error: err instanceof Error ? err.message : 'Unable to submit application.',
      });
    }
  });

  app.post('/api/seller/verification', requireAuth, async (req, res) => {
    const parsed = sellerVerificationSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid verification document.' });
      return;
    }
    const db = store.getState();
    const seller = getSellerForUser(db, req.authUser!.id);
    if (!seller) {
      res.status(404).json({ error: 'Apply as a seller first before uploading KYC documents.' });
      return;
    }
    try {
      const savedFile = saveSafeUpload('kyc', parsed.data.documentBase64, parsed.data.documentMimeType);
      const smile = await submitSmileIdVerification({ sellerId: seller.id, idType: parsed.data.idType });
      const record = await store.mutate((mutDb) => {
        const s = mutDb.sellers.find((x) => x.id === seller.id)!;
        s.verificationStatus = 'pending';
        s.updatedAt = new Date().toISOString();
        const ver = {
          id: `ver_${crypto.randomBytes(6).toString('hex')}`,
          sellerId: seller.id,
          provider: 'smile_id' as const,
          providerJobId: smile.providerJobId,
          idType: parsed.data.idType,
          documentRef: savedFile.relativeUrl,
          documentName: parsed.data.documentName,
          status: 'pending' as const,
          reviewerNotes: smile.note,
          submittedAt: new Date().toISOString(),
          verifiedAt: null,
        };
        mutDb.verifications.unshift(ver);
        appendAuditLog(mutDb, {
          actorUserId: req.authUser!.id,
          actorRole: req.authUser!.role,
          action: 'SELLER_KYC_SUBMITTED',
          entityType: 'verification',
          entityId: ver.id,
        });
        return ver;
      });
      res.status(201).json({ verification: record, note: smile.note });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to upload verification document.' });
    }
  });

  app.post('/api/seller/products', requireAuth, async (req, res) => {
    const parsed = productCreateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid product details.' });
      return;
    }
    try {
      let uploadedUrl: string | null = null;
      if (parsed.data.imageUploadBase64 && parsed.data.imageUploadMimeType) {
        const saved = saveSafeUpload('products', parsed.data.imageUploadBase64, parsed.data.imageUploadMimeType);
        uploadedUrl = saved.relativeUrl;
      }
      const product = await store.mutate((db) => {
        const seller = getSellerForUser(db, req.authUser!.id);
        if (!seller) {
          const err = new Error('Seller account required to list products.');
          (err as { status?: number }).status = 403;
          throw err;
        }
        if (seller.status !== 'approved') {
          const err = new Error('Your seller account must be approved before publishing products.');
          (err as { status?: number }).status = 403;
          throw err;
        }
        const images = uploadedUrl ? [uploadedUrl, ...parsed.data.images] : parsed.data.images;
        const now = new Date().toISOString();
        const created = {
          id: `prod_${crypto.randomBytes(8).toString('hex')}`,
          sellerId: seller.id,
          sellerShopName: seller.shopName,
          sku: parsed.data.sku.toUpperCase(),
          title: parsed.data.title,
          slug: slugify(parsed.data.title),
          description: parsed.data.description,
          categorySlug: parsed.data.categorySlug,
          priceKes: parsed.data.priceKes,
          compareAtPriceKes: parsed.data.compareAtPriceKes ?? null,
          colors: parsed.data.colors,
          sizes: parsed.data.sizes,
          materials: parsed.data.materials,
          stockQuantity: parsed.data.stockQuantity,
          status: 'pending_review' as const, // Strict moderation: never publicly visible until approved
          images,
          avatarOutfitPatch: null,
          isSampleCatalogue: false,
          createdAt: now,
          updatedAt: now,
        };
        db.products.unshift(created);
        appendAuditLog(db, {
          actorUserId: req.authUser!.id,
          actorRole: req.authUser!.role,
          action: 'PRODUCT_CREATED_PENDING',
          entityType: 'product',
          entityId: created.id,
        });
        return created;
      });
      res.status(201).json({ product });
    } catch (err) {
      res.status((err as { status?: number }).status || 400).json({
        error: err instanceof Error ? err.message : 'Unable to create product.',
      });
    }
  });

  app.patch('/api/seller/products/:id', requireAuth, async (req, res) => {
    const { stockQuantity, priceKes, title, description } = req.body || {};
    const updated = await store.mutate((db) => {
      const seller = getSellerForUser(db, req.authUser!.id);
      if (!seller) return null;
      const prod = db.products.find((p) => p.id === req.params.id && p.sellerId === seller.id);
      if (!prod) return null;
      if (Number.isInteger(stockQuantity) && stockQuantity >= 0 && stockQuantity <= 10000) {
        prod.stockQuantity = stockQuantity;
      }
      if (typeof priceKes === 'number' && priceKes >= 50 && priceKes <= 2_000_000) {
        prod.priceKes = priceKes;
      }
      if (typeof title === 'string' && title.trim().length >= 2) {
        prod.title = title.trim().slice(0, 120);
      }
      if (typeof description === 'string' && description.trim().length >= 10) {
        prod.description = description.trim().slice(0, 3000);
      }
      prod.updatedAt = new Date().toISOString();
      return prod;
    });
    if (!updated) {
      res.status(404).json({ error: 'Seller product not found.' });
      return;
    }
    res.json({ product: updated });
  });

  app.delete('/api/seller/products/:id', requireAuth, async (req, res) => {
    const ok = await store.mutate((db) => {
      const seller = getSellerForUser(db, req.authUser!.id);
      if (!seller) return false;
      const idx = db.products.findIndex((p) => p.id === req.params.id && p.sellerId === seller.id);
      if (idx === -1) return false;
      db.products.splice(idx, 1);
      return true;
    });
    if (!ok) {
      res.status(404).json({ error: 'Product not found.' });
      return;
    }
    res.json({ ok: true });
  });

  const handleGarmentAssetUpload = async (req: Request, res: Response, isAdminOverride: boolean) => {
    const fileName = typeof req.body?.fileName === 'string' ? req.body.fileName.trim() : '';
    const base64Data = typeof req.body?.base64Data === 'string' ? req.body.base64Data : '';
    const categoryRaw = typeof req.body?.category === 'string' ? req.body.category.trim().toLowerCase() : '';
    const qualityNotes = typeof req.body?.qualityNotes === 'string' ? req.body.qualityNotes.trim() : undefined;
    const isTestAsset = Boolean(req.body?.isTestAsset);

    if (!fileName || (!fileName.toLowerCase().endsWith('.glb') && !fileName.toLowerCase().endsWith('.gltf'))) {
      res.status(400).json({ error: 'Please upload a valid .glb or .gltf garment file.' });
      return;
    }
    if (!base64Data || base64Data.length < 32) {
      res.status(400).json({ error: 'Missing 3D garment file payload.' });
      return;
    }
    const category = (ALLOWED_GARMENT_CATEGORIES.has(categoryRaw)
      ? categoryRaw
      : 'jackets') as GarmentQualityCategory;

    // Verify ownership/existence BEFORE writing file to disk
    const snapshot = store.getState();
    const targetProduct = snapshot.products.find((p) => p.id === req.params.id);
    if (!targetProduct) {
      res.status(404).json({ error: 'Product not found.' });
      return;
    }
    if (!isAdminOverride) {
      const seller = getSellerForUser(snapshot, req.authUser!.id);
      if (!seller || targetProduct.sellerId !== seller.id) {
        res.status(403).json({ error: 'You do not have permission to attach 3D assets to this product.' });
        return;
      }
    }

    let asset;
    try {
      asset = saveValidatedGarmentAsset({
        base64Data,
        fileName,
        category,
        qualityNotes,
        isTestAsset,
      });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid 3D garment file.' });
      return;
    }

    const updated = await store.mutate((db) => {
      const prod = db.products.find((p) => p.id === req.params.id);
      if (!prod) return null;
      prod.garmentAsset = asset;
      prod.garmentAssetUrl = asset.url;
      prod.garmentAssetStatus = asset.status;
      prod.garmentCategory = category;
      prod.updatedAt = new Date().toISOString();
      appendAuditLog(db, {
        actorUserId: req.authUser!.id,
        actorRole: isAdminOverride ? 'admin' : 'seller',
        action: 'GARMENT_ASSET_UPLOADED',
        entityType: 'product',
        entityId: prod.id,
        metadata: { status: asset.status, format: asset.format, triangles: asset.triangleCount },
      });
      return prod;
    });

    res.json({ product: updated, garmentAsset: asset });
  };

  app.post('/api/seller/products/:id/garment-asset', requireAuth, async (req, res) => {
    await handleGarmentAssetUpload(req, res, req.authUser?.role === 'admin');
  });

  app.delete('/api/seller/products/:id/garment-asset', requireAuth, async (req, res) => {
    const result = await store.mutate((db) => {
      const prod = db.products.find((p) => p.id === req.params.id);
      if (!prod) return 'not_found' as const;
      const isAdminUser = req.authUser!.role === 'admin';
      if (!isAdminUser) {
        const seller = getSellerForUser(db, req.authUser!.id);
        if (!seller || prod.sellerId !== seller.id) return 'forbidden' as const;
      }
      delete prod.garmentAsset;
      delete prod.garmentAssetUrl;
      prod.garmentAssetStatus = 'unavailable';
      prod.updatedAt = new Date().toISOString();
      return prod;
    });
    if (result === 'not_found') {
      res.status(404).json({ error: 'Product not found.' });
      return;
    }
    if (result === 'forbidden') {
      res.status(403).json({ error: 'You do not have permission to modify this product.' });
      return;
    }
    res.json({ product: result });
  });

  app.patch('/api/seller/orders/:orderId/fulfilment', requireAuth, async (req, res) => {
    const status = String(req.body?.status || '');
    const trackingCode = typeof req.body?.trackingCode === 'string' ? req.body.trackingCode.trim().slice(0, 64) : null;
    if (!['packed', 'shipped', 'delivered'].includes(status)) {
      res.status(400).json({ error: 'Status must be packed, shipped, or delivered.' });
      return;
    }
    const updated = await store.mutate((db) => {
      const seller = getSellerForUser(db, req.authUser!.id);
      if (!seller) return null;
      const order = db.orders.find((o) => o.id === req.params.orderId);
      if (!order) return null;
      let touched = false;
      for (const item of order.items) {
        if (item.sellerId === seller.id) {
          item.fulfilmentStatus = status as 'packed' | 'shipped' | 'delivered';
          touched = true;
        }
      }
      if (!touched) return null;
      if (trackingCode) order.trackingCode = trackingCode;
      if (status === 'shipped') order.status = 'shipped';
      else if (status === 'delivered') order.status = 'delivered';
      else if (status === 'packed' && order.status === 'paid') order.status = 'processing';
      order.updatedAt = new Date().toISOString();
      pushNotification(
        db,
        order.buyerId,
        `Order ${order.orderNumber} updated`,
        `Your order status is now "${status}".${trackingCode ? ` Tracking: ${trackingCode}` : ''}`,
        'order',
        '/orders'
      );
      return order;
    });
    if (!updated) {
      res.status(404).json({ error: 'Order not found for this seller.' });
      return;
    }
    res.json({ order: updated });
  });

  app.post('/api/seller/payout-destinations', requireAuth, async (req, res) => {
    const parsed = payoutDestinationSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid payout destination.' });
      return;
    }
    const dest = await store.mutate((db) => {
      const seller = getSellerForUser(db, req.authUser!.id);
      if (!seller) return null;
      const masked =
        parsed.data.method === 'mpesa'
          ? `M-Pesa ${maskPhone(parsed.data.mpesaPhoneKe || '')}`
          : `${parsed.data.bankName || 'Bank'} ${maskAccount(parsed.data.bankAccountNumber || '')}`;
      for (const d of db.payoutDestinations) {
        if (d.sellerId === seller.id) d.isDefault = false;
      }
      const record = {
        id: `pd_${crypto.randomBytes(6).toString('hex')}`,
        sellerId: seller.id,
        method: parsed.data.method,
        accountLabel: parsed.data.accountLabel,
        maskedDestination: masked,
        mpesaPhoneKe: parsed.data.mpesaPhoneKe ? normalizeKenyaPhone(parsed.data.mpesaPhoneKe) : undefined,
        bankName: parsed.data.bankName,
        bankAccountNumber: parsed.data.bankAccountNumber,
        isDefault: true,
        createdAt: new Date().toISOString(),
      };
      db.payoutDestinations.unshift(record);
      return {
        id: record.id,
        sellerId: record.sellerId,
        method: record.method,
        accountLabel: record.accountLabel,
        maskedDestination: record.maskedDestination,
        isDefault: record.isDefault,
        createdAt: record.createdAt,
      };
    });
    if (!dest) {
      res.status(404).json({ error: 'Seller account not found.' });
      return;
    }
    res.status(201).json({ destination: dest });
  });

  app.post('/api/seller/payouts', requireAuth, async (req, res) => {
    const parsed = payoutRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid payout request.' });
      return;
    }
    try {
      const payout = await store.mutate((db) => {
        const seller = getSellerForUser(db, req.authUser!.id);
        if (!seller || seller.status !== 'approved') {
          const err = new Error('Approved seller account required.');
          (err as { status?: number }).status = 403;
          throw err;
        }
        const duplicate = db.payouts.find((p) => p.idempotencyKey === parsed.data.idempotencyKey);
        if (duplicate) return duplicate;

        const dest = db.payoutDestinations.find(
          (d) => d.id === parsed.data.destinationId && d.sellerId === seller.id
        );
        if (!dest) {
          const err = new Error('Payout destination not found.');
          (err as { status?: number }).status = 404;
          throw err;
        }
        if (parsed.data.amountKes > seller.availableBalanceKes) {
          const err = new Error('Requested amount exceeds available seller balance.');
          (err as { status?: number }).status = 409;
          throw err;
        }
        const feeKes = 50;
        const netAmountKes = Math.max(0, parsed.data.amountKes - feeKes);
        seller.availableBalanceKes -= parsed.data.amountKes;
        seller.pendingBalanceKes += parsed.data.amountKes;
        const record = {
          id: `po_${crypto.randomBytes(6).toString('hex')}`,
          sellerId: seller.id,
          sellerShopName: seller.shopName,
          destinationId: dest.id,
          maskedDestination: dest.maskedDestination,
          idempotencyKey: parsed.data.idempotencyKey,
          amountKes: parsed.data.amountKes,
          feeKes,
          netAmountKes,
          status: 'requested' as const,
          providerReference: null,
          adminNotes: null,
          requestedAt: new Date().toISOString(),
          processedAt: null,
        };
        db.payouts.unshift(record);
        appendAuditLog(db, {
          actorUserId: req.authUser!.id,
          actorRole: req.authUser!.role,
          action: 'PAYOUT_REQUESTED',
          entityType: 'payout',
          entityId: record.id,
          metadata: { amountKes: parsed.data.amountKes },
        });
        return record;
      });
      res.status(201).json({ payout });
    } catch (err) {
      res.status((err as { status?: number }).status || 400).json({
        error: err instanceof Error ? err.message : 'Unable to request payout.',
      });
    }
  });

  // ---------------------------------------------------------------------------
  // Admin Console (Strictly RBAC-protected on server)
  // ---------------------------------------------------------------------------
  app.get('/api/admin/overview', requireAdmin, (_req, res) => {
    const db = store.getState();
    const financialSummary = buildAdminFinancialSummary(db);
    res.json({
      stats: {
        users: db.users.length,
        sellers: db.sellers.length,
        pendingSellers: db.sellers.filter((s) => s.status === 'pending_review').length,
        products: db.products.length,
        pendingProducts: db.products.filter((p) => p.status === 'pending_review').length,
        orders: db.orders.length,
        pendingRefunds: db.refunds.filter((r) => r.status === 'requested').length,
        pendingPayouts: db.payouts.filter((p) => p.status === 'requested').length,
        openDisputes: db.disputes.filter((d) => d.status === 'open' || d.status === 'under_review').length,
        gmvKes: financialSummary.grossMerchandiseValueKes,
      },
      financialSummary,
      platformSettings: db.platformSettings,
      commerceConfig: getCommerceConfig(),
      disputes: db.disputes,
      integrations: getIntegrationStatuses(),
      persistence: store.getPersistenceInfo(),
      sellers: db.sellers,
      verifications: db.verifications,
      products: db.products,
      orders: db.orders,
      refunds: db.refunds,
      payouts: db.payouts,
      users: db.users.map(toPublicUser),
      auditLogs: db.auditLogs.slice(0, 100),
    });
  });

  app.patch('/api/admin/sellers/:id/review', requireAdmin, async (req, res) => {
    const decision = String(req.body?.status || '');
    const notes = typeof req.body?.notes === 'string' ? req.body.notes.trim().slice(0, 400) : '';
    if (!['approved', 'rejected', 'suspended'].includes(decision)) {
      res.status(400).json({ error: 'Decision must be approved, rejected, or suspended.' });
      return;
    }
    const seller = await store.mutate((db) => {
      const s = db.sellers.find((x) => x.id === req.params.id);
      if (!s) return null;
      s.status = decision as 'approved' | 'rejected' | 'suspended';
      s.reviewNotes = notes || null;
      s.updatedAt = new Date().toISOString();
      const user = db.users.find((u) => u.id === s.userId);
      if (user && decision === 'approved' && user.role === 'customer') {
        user.role = 'seller';
      }
      pushNotification(
        db,
        s.userId,
        `Seller application ${decision}`,
        notes || `Your shop "${s.shopName}" status is now ${decision}.`,
        'seller',
        '/seller'
      );
      appendAuditLog(db, {
        actorUserId: req.authUser!.id,
        actorRole: 'admin',
        action: `SELLER_${decision.toUpperCase()}`,
        entityType: 'seller',
        entityId: s.id,
        metadata: { notes },
      });
      return s;
    });
    if (!seller) {
      res.status(404).json({ error: 'Seller not found.' });
      return;
    }
    res.json({ seller });
  });

  app.patch('/api/admin/verifications/:id/review', requireAdmin, async (req, res) => {
    const decision = String(req.body?.status || '');
    const notes = typeof req.body?.notes === 'string' ? req.body.notes.trim().slice(0, 400) : '';
    if (!['verified', 'rejected'].includes(decision)) {
      res.status(400).json({ error: 'Status must be verified or rejected.' });
      return;
    }
    const ver = await store.mutate((db) => {
      const v = db.verifications.find((x) => x.id === req.params.id);
      if (!v) return null;
      v.status = decision as 'verified' | 'rejected';
      v.reviewerNotes = notes || null;
      v.verifiedAt = decision === 'verified' ? new Date().toISOString() : null;
      const seller = db.sellers.find((s) => s.id === v.sellerId);
      if (seller) {
        seller.verificationStatus = v.status;
        seller.updatedAt = new Date().toISOString();
      }
      appendAuditLog(db, {
        actorUserId: req.authUser!.id,
        actorRole: 'admin',
        action: `KYC_${decision.toUpperCase()}`,
        entityType: 'verification',
        entityId: v.id,
      });
      return v;
    });
    if (!ver) {
      res.status(404).json({ error: 'Verification record not found.' });
      return;
    }
    res.json({ verification: ver });
  });

  app.patch('/api/admin/products/:id/moderate', requireAdmin, async (req, res) => {
    const status = String(req.body?.status || '');
    if (!['approved', 'rejected', 'archived'].includes(status)) {
      res.status(400).json({ error: 'Status must be approved, rejected, or archived.' });
      return;
    }
    const product = await store.mutate((db) => {
      const p = db.products.find((x) => x.id === req.params.id);
      if (!p) return null;
      p.status = status as 'approved' | 'rejected' | 'archived';
      p.updatedAt = new Date().toISOString();
      appendAuditLog(db, {
        actorUserId: req.authUser!.id,
        actorRole: 'admin',
        action: `PRODUCT_${status.toUpperCase()}`,
        entityType: 'product',
        entityId: p.id,
      });
      return p;
    });
    if (!product) {
      res.status(404).json({ error: 'Product not found.' });
      return;
    }
    res.json({ product });
  });

  app.post('/api/admin/products/:id/garment-asset', requireAdmin, async (req, res) => {
    await handleGarmentAssetUpload(req, res, true);
  });

  app.patch('/api/admin/refunds/:id/resolve', requireAdmin, async (req, res) => {
    const decision = String(req.body?.status || '');
    const notes = typeof req.body?.notes === 'string' ? req.body.notes.trim().slice(0, 400) : '';
    if (!['approved', 'rejected'].includes(decision)) {
      res.status(400).json({ error: 'Decision must be approved or rejected.' });
      return;
    }
    const refund = await store.mutate((db) => {
      const r = db.refunds.find((x) => x.id === req.params.id);
      if (!r) return null;
      r.status = decision === 'approved' ? 'completed' : 'rejected';
      r.adminNotes = notes || null;
      r.resolvedAt = new Date().toISOString();
      const order = db.orders.find((o) => o.id === r.orderId);
      if (order) {
        order.status = decision === 'approved' ? 'refunded' : 'paid';
        order.updatedAt = new Date().toISOString();
        pushNotification(
          db,
          order.buyerId,
          `Refund ${decision} for ${order.orderNumber}`,
          notes || `Refund status: ${r.status}.`,
          'order',
          '/orders'
        );
      }
      appendAuditLog(db, {
        actorUserId: req.authUser!.id,
        actorRole: 'admin',
        action: `REFUND_${decision.toUpperCase()}`,
        entityType: 'refund',
        entityId: r.id,
      });
      return r;
    });
    if (!refund) {
      res.status(404).json({ error: 'Refund not found.' });
      return;
    }
    res.json({ refund });
  });

  app.patch('/api/admin/payouts/:id/resolve', requireAdmin, async (req, res) => {
    const decision = String(req.body?.status || '');
    const notes = typeof req.body?.notes === 'string' ? req.body.notes.trim().slice(0, 400) : '';
    if (!['approved', 'paid', 'rejected'].includes(decision)) {
      res.status(400).json({ error: 'Decision must be approved, paid, or rejected.' });
      return;
    }
    const isSimulated = !getCommerceConfig().enableSellerPayouts;
    const payout = await store.mutate((db) => {
      const p = db.payouts.find((x) => x.id === req.params.id);
      if (!p) return null;
      if (p.status === 'paid' || p.status === 'rejected') {
        return p;
      }
      const seller = db.sellers.find((s) => s.id === p.sellerId);
      if (decision === 'rejected') {
        if (seller) {
          seller.pendingBalanceKes = Math.max(0, seller.pendingBalanceKes - p.amountKes);
          seller.availableBalanceKes += p.amountKes;
          seller.updatedAt = new Date().toISOString();
        }
        appendLedgerEntry(db, {
          orderId: null,
          sellerId: p.sellerId,
          type: 'adjustment',
          direction: 'credit',
          amountKes: p.amountKes,
          description: `Payout ${p.id} rejected/failed — funds restored to seller available balance`,
          reference: p.id,
          isSimulated,
        });
      } else if (decision === 'paid') {
        if (seller) {
          seller.pendingBalanceKes = Math.max(0, seller.pendingBalanceKes - p.amountKes);
          seller.updatedAt = new Date().toISOString();
        }
        p.providerReference = isSimulated
          ? `SIM-PAYOUT-${Date.now()}`
          : `PAYOUT-${Date.now()}`;
        appendLedgerEntry(db, {
          orderId: null,
          sellerId: p.sellerId,
          type: 'payout',
          direction: 'debit',
          amountKes: p.amountKes,
          description: isSimulated
            ? `Simulated sandbox payout (${p.maskedDestination}) — no real transfer executed`
            : `Seller payout processed (${p.maskedDestination})`,
          reference: p.providerReference,
          isSimulated,
        });
      }
      p.status = decision as 'approved' | 'paid' | 'rejected';
      p.adminNotes = notes || (isSimulated && decision === 'paid' ? 'Simulated sandbox payout (ENABLE_SELLER_PAYOUTS=false).' : null);
      p.processedAt = new Date().toISOString();
      appendAuditLog(db, {
        actorUserId: req.authUser!.id,
        actorRole: 'admin',
        action: `PAYOUT_${decision.toUpperCase()}`,
        entityType: 'payout',
        entityId: p.id,
        metadata: { isSimulated, providerReference: p.providerReference },
      });
      return p;
    });
    if (!payout) {
      res.status(404).json({ error: 'Payout not found.' });
      return;
    }
    res.json({ payout, isSimulated });
  });

  app.get('/api/admin/security-overview', requireAdmin, (_req, res) => {
    const db = store.getState();
    const admins = db.users
      .filter((u) => u.role === 'admin')
      .map((u) => ({
        id: u.id,
        displayName: u.displayName,
        mfaEnabled: Boolean(u.mfaEnabled),
      }));
    const flaggedOrders = db.orders
      .filter((o) => o.fraudStatus === 'review' || (o.fraudScore || 0) >= 45)
      .slice(0, 50)
      .map((o) => ({
        id: o.id,
        orderNumber: o.orderNumber,
        totalKes: o.totalKes,
        shippingCounty: o.shippingCounty,
        fraudScore: o.fraudScore || 0,
        fraudFlags: o.fraudFlags || [],
        status: o.status,
        createdAt: o.createdAt,
      }));
    res.json({
      controls: {
        cspHeader: true,
        hstsOnHttps: true,
        secureCookies: true,
        rateLimiting: true,
        turnstileConfigured: Boolean(process.env.TURNSTILE_SECRET_KEY?.trim()),
        piiEncryptionKeyConfigured: Boolean(process.env.PII_ENCRYPTION_KEY?.trim()),
        requireAdminMfa: process.env.REQUIRE_ADMIN_MFA === 'true',
        webhookSignatureVerification: true,
        cardDataStoredOnServer: false,
      },
      admins,
      flaggedOrders,
      totalConsentLogs: db.consentLogs.length,
      recentSecurityEvents: db.auditLogs
        .filter((a) =>
          ['MFA_ENABLED', 'MFA_DISABLED', 'USER_LOGIN_MFA', 'USER_LOGIN_MFA_RECOVERY', 'ORDER_FRAUD_REVIEW', 'ACCOUNT_DELETED', 'ADMIN_BACKUP_EXPORTED'].includes(
            a.action
          )
        )
        .slice(0, 20),
    });
  });

  app.post('/api/admin/backups/export', requireAdmin, async (req, res) => {
    const snapshot = await store.mutate((db) => {
      const payload = JSON.stringify({
        exportedAt: new Date().toISOString(),
        schemaVersion: db.schemaVersion,
        counts: {
          users: db.users.length,
          products: db.products.length,
          orders: db.orders.length,
          ledgerEntries: db.ledgerEntries.length,
          consentLogs: db.consentLogs.length,
        },
        orders: db.orders,
        ledgerEntries: db.ledgerEntries,
        products: db.products,
        auditLogs: db.auditLogs.slice(0, 200),
      });
      const encryptedPayload = encryptPii(payload);
      appendAuditLog(db, {
        actorUserId: req.authUser!.id,
        actorRole: 'admin',
        action: 'ADMIN_BACKUP_EXPORTED',
        entityType: 'system',
        metadata: { encryptedBytes: encryptedPayload.length },
      });
      return {
        exportedAt: new Date().toISOString(),
        cipher: 'AES-256-GCM',
        sha256: crypto.createHash('sha256').update(encryptedPayload).digest('hex'),
        counts: {
          users: db.users.length,
          products: db.products.length,
          orders: db.orders.length,
          ledgerEntries: db.ledgerEntries.length,
          consentLogs: db.consentLogs.length,
        },
        encryptedPayload,
      };
    });
    res.setHeader('Content-Disposition', 'attachment; filename="kladi-encrypted-backup.json"');
    res.json(snapshot);
  });

  // Register KLADI Commerce, Multi-Seller Escrow, Delivery OTP, Disputes & Finance routes
  registerCommerceRoutes(app, { requireAuth, requireAdmin });

  // Public SEO endpoints (registered before static/SPA fallback)
  app.get('/sitemap.xml', (_req, res) => {
    const db = store.getState();
    const xml = buildSitemapXml(db.products);
    res.setHeader('Content-Type', 'application/xml; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.status(200).send(xml);
  });

  app.get('/robots.txt', (_req, res) => {
    const txt = buildRobotsTxt();
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.status(200).send(txt);
  });

  app.get('/.well-known/security.txt', (req, res) => {
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.status(200).send(buildSecurityTxt(req));
  });

  // Unknown API route JSON 404
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  // Safe error handler — never leak stack traces or internal file paths to clients
  app.use((err: unknown, req: Request, res: Response, next: express.NextFunction) => {
    if (res.headersSent) {
      next(err);
      return;
    }
    const status =
      typeof (err as { status?: unknown })?.status === 'number' &&
      (err as { status: number }).status >= 400 &&
      (err as { status: number }).status < 600
        ? (err as { status: number }).status
        : 500;
    if (status >= 500) {
      console.error(`[KLADI API Error] ${req.method} ${req.originalUrl}:`, err instanceof Error ? err.message : 'Unexpected error');
    }
    res.status(status).json({
      error: status < 500 && err instanceof Error ? err.message : 'An unexpected error occurred. Please try again.',
    });
  });

  return app;
}

async function startServer() {
  const app = createApiApp();
  const port = Number(process.env.PORT || 3000);
  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.use((_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(500).send('Application build missing. Run npm run build.');
      }
    });
  }

  app.listen(port, '0.0.0.0', () => {
    console.log(`KLADI server listening on http://localhost:${port}`);
  });
}

// Only start listener when executed directly (allows test suite to import createApiApp cleanly)
const isMainModule = process.argv[1]?.endsWith('server.ts') || process.argv[1]?.endsWith('server.js');
if (isMainModule) {
  startServer().catch((err) => {
    console.error('Failed to start KLADI server:', err);
    process.exit(1);
  });
}
