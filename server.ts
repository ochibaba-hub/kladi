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
  safeIdSchema,
  saveAvatarSchema,
  saveOutfitSchema,
  sellerApplySchema,
  sellerVerificationSchema,
  stylistChatSchema,
  stylistConfigSchema,
} from './src/shared/validation.ts';
import {
  clearSessionCookie,
  createRateLimiter,
  createSessionToken,
  extractRequestToken,
  generateOpaqueToken,
  hashPassword,
  hashToken,
  maskAccount,
  maskPhone,
  resolveSafeProductUpload,
  saveSafeUpload,
  securityHeaders,
  setSessionCookie,
  verifyFirebaseIdToken,
  verifyPassword,
  verifySignedTokenStructure,
} from './server/security.ts';
import { appendAuditLog, pushNotification, store, type StoredUser } from './server/storage.ts';
import { analyzePhotoForStyling, generateStylistReply, searchWebClothing } from './server/gemini.ts';
import {
  fetchExternalProductFeed,
  getIntegrationStatuses,
  getPhotoTo3DStatus,
  getVirtualTryOnStatus,
  initiateIntaSendPayment,
  submitSmileIdVerification,
  verifyIntaSendWebhook,
} from './server/adapters.ts';

declare global {
  namespace Express {
    interface Request {
      authUser?: StoredUser;
      authTokenHash?: string;
      rawBody?: Buffer;
    }
  }
}

const DELIVERY_FEE_NAIROBI_KES = 350;
const DELIVERY_FEE_OTHER_KES = 600;
const PLATFORM_COMMISSION_RATE = 0.1;

function getFirebaseProjectId(): string {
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
  if (req.authUser.role !== 'admin') {
    res.status(403).json({ error: 'Administrator access required.' });
    return;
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
  app.set('trust proxy', 1);
  app.use(securityHeaders);

  // Capture raw body for IntaSend HMAC webhook verification
  app.use(
    express.json({
      limit: '8mb',
      verify: (req: Request, _res, buf) => {
        if (req.originalUrl.startsWith('/api/payments/intasend/webhook')) {
          req.rawBody = Buffer.from(buf);
        }
      },
    })
  );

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
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-IntaSend-Signature');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
    }
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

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
    const email = parsed.data.email.toLowerCase();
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
          displayName: parsed.data.displayName,
          phoneKe: parsed.data.phoneKe ? normalizeKenyaPhone(parsed.data.phoneKe) : '',
          isActive: true,
          createdAt: now,
          updatedAt: now,
        };
        db.users.push(user);
        getOrCreateProfile(db, user);
        getOrCreatePreferences(db, userId);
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
    const email = parsed.data.email.toLowerCase();
    try {
      const result = await store.mutate((db) => {
        const user = db.users.find((u) => u.email === email);
        if (!user || !user.isActive || !verifyPassword(parsed.data.password, user.passwordHash)) {
          const err = new Error('Invalid email or password.');
          (err as { status?: number }).status = 401;
          throw err;
        }
        const { token, session } = createSessionToken(user.id);
        db.sessions.push(session);
        appendAuditLog(db, {
          actorUserId: user.id,
          actorRole: user.role,
          action: 'USER_LOGIN',
          entityType: 'user',
          entityId: user.id,
        });
        return { user: toPublicUser(user), token };
      });
      setSessionCookie(res, result.token, req);
      res.json(result);
    } catch (err) {
      const status = (err as { status?: number }).status || 500;
      res.status(status).json({ error: err instanceof Error ? err.message : 'Login failed.' });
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
      const result = await store.mutate((db) => {
        let user = db.users.find((u) => u.email === verified.email);
        const now = new Date().toISOString();
        if (!user) {
          const userId = `usr_${crypto.randomBytes(10).toString('hex')}`;
          user = {
            id: userId,
            email: verified.email,
            passwordHash: hashPassword(generateOpaqueToken(24)),
            role: 'customer',
            emailVerified: verified.emailVerified,
            displayName: verified.displayName,
            phoneKe: '',
            isActive: true,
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
            action: 'USER_REGISTERED_GOOGLE',
            entityType: 'user',
            entityId: userId,
          });
        } else {
          if (!user.isActive) {
            const err = new Error('This account has been deactivated.');
            (err as { status?: number }).status = 403;
            throw err;
          }
          if (verified.emailVerified && !user.emailVerified) {
            user.emailVerified = true;
          }
          user.updatedAt = now;
          appendAuditLog(db, {
            actorUserId: user.id,
            actorRole: user.role,
            action: 'USER_LOGIN_GOOGLE',
            entityType: 'user',
            entityId: user.id,
          });
        }
        const { token, session } = createSessionToken(user.id);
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
      db.wishlist = db.wishlist.filter((w) => w.userId !== userId);
      db.recentlyViewed = db.recentlyViewed.filter((r) => r.userId !== userId);
      db.cartItems = db.cartItems.filter((c) => c.userId !== userId);
      db.notifications = db.notifications.filter((n) => n.userId !== userId);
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
        userMessage: parsed.data.message,
        history,
        availableProducts,
        imageBase64: parsed.data.imageBase64,
        imageMimeType: parsed.data.imageMimeType,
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

  // ---------------------------------------------------------------------------
  // 3D Avatar Studio (Avatars, Outfits & Honest Adapter Status)
  // ---------------------------------------------------------------------------
  app.get('/api/avatar/capabilities', (_req, res) => {
    res.json({
      photoTo3d: getPhotoTo3DStatus(),
      virtualTryOn: getVirtualTryOnStatus(),
    });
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

    res.json({
      products: list,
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
    res.json({ product, reviews });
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
    const isSellerForOrder = order.items.some((item) => {
      const seller = db.sellers.find((s) => s.id === item.sellerId);
      return seller?.userId === req.authUser!.id;
    });
    if (order.buyerId !== req.authUser!.id && req.authUser!.role !== 'admin' && !isSellerForOrder) {
      res.status(403).json({ error: 'Forbidden.' });
      return;
    }
    res.json({
      order: {
        ...order,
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

        const deliveryFeeKes = computeDeliveryFee(parsed.data.shippingCounty);
        const platformFeeKes = Math.round(subtotalKes * PLATFORM_COMMISSION_RATE);
        const totalKes = subtotalKes + deliveryFeeKes;
        const now = new Date().toISOString();
        const orderNumber = `KLD-${new Date().getFullYear()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;

        const order: OrderRecord = {
          id: `ord_${crypto.randomBytes(8).toString('hex')}`,
          orderNumber,
          buyerId: req.authUser!.id,
          buyerName: req.authUser!.displayName,
          idempotencyKey: parsed.data.idempotencyKey,
          status: 'pending_payment',
          currency: 'KES',
          subtotalKes,
          deliveryFeeKes,
          platformFeeKes,
          totalKes,
          shippingFullName: parsed.data.shippingFullName,
          shippingPhoneKe: phoneKe,
          shippingCounty: parsed.data.shippingCounty,
          shippingAddress: parsed.data.shippingAddress,
          trackingCode: null,
          items: orderItems,
          createdAt: now,
          updatedAt: now,
        };

        db.orders.unshift(order);
        db.cartItems = db.cartItems.filter((c) => c.userId !== req.authUser!.id);
        pushNotification(
          db,
          req.authUser!.id,
          `Order ${order.orderNumber} created`,
          'Complete payment via the IntaSend sandbox/checkout prompt to confirm fulfilment.',
          'order',
          '/orders'
        );
        appendAuditLog(db, {
          actorUserId: req.authUser!.id,
          actorRole: req.authUser!.role,
          action: 'ORDER_CREATED',
          entityType: 'order',
          entityId: order.id,
          metadata: { orderNumber: order.orderNumber, totalKes },
        });
        return { order, payment: null, deduplicated: false };
      });

      if (createdOrder.deduplicated) {
        res.json(createdOrder);
        return;
      }

      // Initiate IntaSend payment request (sandbox-ready)
      const init = await initiateIntaSendPayment({
        orderNumber: createdOrder.order.orderNumber,
        amountKes: createdOrder.order.totalKes,
        phoneKe,
        email: req.authUser!.email,
        method: parsed.data.paymentMethod,
        idempotencyKey: parsed.data.idempotencyKey,
      });

      const payment = await store.mutate((db) => {
        const now = new Date().toISOString();
        const record = {
          id: `pay_${crypto.randomBytes(8).toString('hex')}`,
          orderId: createdOrder.order.id,
          provider: 'intasend' as const,
          providerEnv: init.providerEnv,
          providerRef: init.providerRef,
          idempotencyKey: parsed.data.idempotencyKey,
          method: parsed.data.paymentMethod,
          phoneKe: maskPhone(phoneKe),
          amountKes: createdOrder.order.totalKes,
          status: init.status,
          paidAt: null,
          createdAt: now,
          updatedAt: now,
        };
        db.payments.unshift(record);
        return record;
      });

      res.status(201).json({
        order: createdOrder.order,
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

  app.get('/api/payments/intasend/status/:ref', requireAuth, (req, res) => {
    const db = store.getState();
    const payment = db.payments.find((p) => p.providerRef === req.params.ref);
    if (!payment) {
      res.status(404).json({ error: 'Payment record not found.' });
      return;
    }
    const order = db.orders.find((o) => o.id === payment.orderId);
    if (order && order.buyerId !== req.authUser!.id && req.authUser!.role !== 'admin') {
      res.status(403).json({ error: 'Forbidden.' });
      return;
    }
    res.json({ payment, orderStatus: order?.status ?? null });
  });

  // IntaSend HMAC-verified webhook with idempotency & seller balance crediting
  app.post('/api/payments/intasend/webhook', async (req, res) => {
    const rawBody = req.rawBody || Buffer.from(JSON.stringify(req.body || {}));
    const sigHeader = (req.headers['x-intasend-signature'] || req.headers['x-webhook-signature']) as
      | string
      | undefined;

    const verification = verifyIntaSendWebhook(rawBody, sigHeader);
    if (!verification.verified) {
      res.status(401).json({ error: verification.reason || 'Webhook signature verification failed.' });
      return;
    }

    const eventHash = crypto.createHash('sha256').update(rawBody).digest('hex');
    const invoiceId = String(req.body?.invoice_id || req.body?.provider_ref || req.body?.api_ref || '');
    const state = String(req.body?.state || req.body?.status || '').toUpperCase();
    if (!invoiceId) {
      res.status(400).json({ error: 'Missing invoice reference.' });
      return;
    }

    const outcome = await store.mutate((db) => {
      if (db.webhookEvents.some((e) => e.eventHash === eventHash)) {
        return { deduplicated: true, updated: false };
      }
      db.webhookEvents.unshift({
        id: `wh_${crypto.randomBytes(6).toString('hex')}`,
        eventHash,
        providerRef: invoiceId,
        processedAt: new Date().toISOString(),
      });

      const order = db.orders.find((o) => o.orderNumber === invoiceId);
      const payment = db.payments.find(
        (p) => p.providerRef === invoiceId || (order && p.orderId === order.id)
      );
      if (!payment) return { deduplicated: false, updated: false };

      const targetOrder = db.orders.find((o) => o.id === payment.orderId);
      const now = new Date().toISOString();

      if (state === 'COMPLETE' || state === 'COMPLETED' || state === 'PAID') {
        if (payment.status !== 'completed') {
          payment.status = 'completed';
          payment.paidAt = now;
          payment.updatedAt = now;
          if (targetOrder && targetOrder.status === 'pending_payment') {
            targetOrder.status = 'paid';
            targetOrder.updatedAt = now;
            // Credit seller pending balances net of platform commission
            for (const item of targetOrder.items) {
              const seller = db.sellers.find((s) => s.id === item.sellerId);
              if (seller) {
                const net = Math.round(item.lineTotalKes * (1 - seller.commissionRate));
                seller.availableBalanceKes += net;
                seller.updatedAt = now;
              }
            }
            pushNotification(
              db,
              targetOrder.buyerId,
              `Payment confirmed for ${targetOrder.orderNumber}`,
              'Your order is now queued for seller fulfilment.',
              'order',
              '/orders'
            );
          }
          appendAuditLog(db, {
            actorUserId: null,
            actorRole: 'webhook',
            action: 'INTASEND_PAYMENT_CONFIRMED',
            entityType: 'payment',
            entityId: payment.id,
            metadata: { providerRef: invoiceId, state },
          });
        }
        return { deduplicated: false, updated: true };
      }

      if (state === 'FAILED' || state === 'CANCELLED') {
        payment.status = state === 'FAILED' ? 'failed' : 'cancelled';
        payment.updatedAt = now;
        return { deduplicated: false, updated: true };
      }

      return { deduplicated: false, updated: false };
    });

    res.json({ ok: true, ...outcome });
  });

  // ---------------------------------------------------------------------------
  // Seller Hub: Application, KYC (Smile ID), Products, Orders, Analytics, Payouts
  // ---------------------------------------------------------------------------
  app.get('/api/seller/me', requireAuth, (req, res) => {
    const db = store.getState();
    const seller = getSellerForUser(db, req.authUser!.id);
    if (!seller) {
      res.json({ seller: null, verifications: [], destinations: [], payouts: [], products: [], orders: [] });
      return;
    }
    const products = db.products.filter((p) => p.sellerId === seller.id);
    const verifications = db.verifications.filter((v) => v.sellerId === seller.id);
    const destinations = db.payoutDestinations
      .filter((d) => d.sellerId === seller.id)
      .map(({ mpesaPhoneKe: _m, bankAccountNumber: _b, ...safe }) => safe);
    const payouts = db.payouts.filter((p) => p.sellerId === seller.id);
    const orders = db.orders
      .filter((o) => o.items.some((i) => i.sellerId === seller.id))
      .map((o) => ({
        ...o,
        items: o.items.filter((i) => i.sellerId === seller.id),
      }));

    const grossSalesKes = orders
      .filter((o) => ['paid', 'processing', 'shipped', 'delivered'].includes(o.status))
      .reduce((acc, o) => acc + o.items.reduce((s, i) => s + i.lineTotalKes, 0), 0);

    res.json({
      seller,
      verifications,
      destinations,
      payouts,
      products,
      orders,
      analytics: {
        grossSalesKes,
        netAfterCommissionKes: Math.round(grossSalesKes * (1 - seller.commissionRate)),
        orderCount: orders.length,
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
          commissionRate: PLATFORM_COMMISSION_RATE,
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
        gmvKes: db.orders
          .filter((o) => ['paid', 'processing', 'shipped', 'delivered'].includes(o.status))
          .reduce((s, o) => s + o.totalKes, 0),
      },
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
    const payout = await store.mutate((db) => {
      const p = db.payouts.find((x) => x.id === req.params.id);
      if (!p) return null;
      const seller = db.sellers.find((s) => s.id === p.sellerId);
      if (decision === 'rejected' && p.status !== 'rejected' && p.status !== 'paid') {
        if (seller) {
          seller.pendingBalanceKes = Math.max(0, seller.pendingBalanceKes - p.amountKes);
          seller.availableBalanceKes += p.amountKes;
        }
      } else if (decision === 'paid' && p.status !== 'paid') {
        if (seller) {
          seller.pendingBalanceKes = Math.max(0, seller.pendingBalanceKes - p.amountKes);
        }
        p.providerReference = `MPESA-SIM-${Date.now()}`;
      }
      p.status = decision as 'approved' | 'paid' | 'rejected';
      p.adminNotes = notes || null;
      p.processedAt = new Date().toISOString();
      appendAuditLog(db, {
        actorUserId: req.authUser!.id,
        actorRole: 'admin',
        action: `PAYOUT_${decision.toUpperCase()}`,
        entityType: 'payout',
        entityId: p.id,
      });
      return p;
    });
    if (!payout) {
      res.status(404).json({ error: 'Payout not found.' });
      return;
    }
    res.json({ payout });
  });

  // Unknown API route JSON 404
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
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
