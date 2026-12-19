import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import type { NextFunction, Request, Response } from 'express';

const SESSION_COOKIE_NAME = 'kladi_session';
const DEFAULT_TTL_MS = 1000 * 60 * 60 * 24 * 7; // 7 days

function loadOrCreateSessionSecret(): string {
  if (process.env.SESSION_SECRET && process.env.SESSION_SECRET.length >= 16) {
    return process.env.SESSION_SECRET;
  }
  const secretFile = process.env.VERCEL
    ? path.join(os.tmpdir(), 'kladi_data', '.session_secret')
    : path.resolve(process.cwd(), 'data', '.session_secret');
  try {
    if (fs.existsSync(secretFile)) {
      const existing = fs.readFileSync(secretFile, 'utf8').trim();
      if (existing.length >= 32) return existing;
    }
    fs.mkdirSync(path.dirname(secretFile), { recursive: true });
    const generated = crypto.randomBytes(32).toString('hex');
    fs.writeFileSync(secretFile, generated, { mode: 0o600 });
    return generated;
  } catch {
    return crypto.randomBytes(32).toString('hex');
  }
}

const SESSION_SECRET = loadOrCreateSessionSecret();

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt:${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, originalHex] = parts;
  if (!salt || !originalHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const original = Buffer.from(originalHex, 'hex');
  if (derived.length !== original.length) return false;
  return crypto.timingSafeEqual(derived, original);
}

export function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function generateOpaqueToken(bytes = 32): string {
  return crypto.randomBytes(bytes).toString('hex');
}

export interface SessionRecord {
  tokenHash: string;
  userId: string;
  expiresAt: number;
}

export function createSessionToken(userId: string, ttlMs = DEFAULT_TTL_MS): { token: string; session: SessionRecord } {
  const nonce = crypto.randomBytes(24).toString('hex');
  const exp = Date.now() + ttlMs;
  const payload = `${userId}.${exp}.${nonce}`;
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('hex');
  const token = `${payload}.${sig}`;
  return {
    token,
    session: {
      tokenHash: hashToken(token),
      userId,
      expiresAt: exp,
    },
  };
}

export function verifySignedTokenStructure(token: string): { valid: boolean; userId?: string; exp?: number } {
  const parts = token.split('.');
  if (parts.length !== 4) return { valid: false };
  const [userId, expStr, nonce, sig] = parts;
  if (!userId || !expStr || !nonce || !sig) return { valid: false };
  const exp = Number(expStr);
  if (!Number.isFinite(exp) || Date.now() > exp) return { valid: false };
  const payload = `${userId}.${expStr}.${nonce}`;
  const expectedSig = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('hex');
  const a = Buffer.from(sig, 'hex');
  const b = Buffer.from(expectedSig, 'hex');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return { valid: false };
  return { valid: true, userId, exp };
}

export function parseCookieHeader(header: string | undefined): Record<string, string> {
  const result: Record<string, string> = {};
  if (!header) return result;
  for (const pair of header.split(';')) {
    const idx = pair.indexOf('=');
    if (idx === -1) continue;
    const k = pair.slice(0, idx).trim();
    const v = pair.slice(idx + 1).trim();
    try {
      result[k] = decodeURIComponent(v);
    } catch {
      result[k] = v;
    }
  }
  return result;
}

export function extractRequestToken(req: Request): string | null {
  const auth = req.headers.authorization;
  if (auth && auth.startsWith('Bearer ')) {
    const token = auth.slice(7).trim();
    if (token) return token;
  }
  const cookies = parseCookieHeader(req.headers.cookie);
  if (cookies[SESSION_COOKIE_NAME]) {
    return cookies[SESSION_COOKIE_NAME];
  }
  return null;
}

function shouldUseCrossSiteCookie(req?: Request): boolean {
  if (process.env.NODE_ENV === 'production') return true;
  if (process.env.APP_URL?.startsWith('https://')) return true;
  if (req) {
    const proto = String(req.headers['x-forwarded-proto'] || '');
    if (req.secure || proto.includes('https')) return true;
  }
  return false;
}

export function setSessionCookie(res: Response, token: string, req?: Request): void {
  const crossSite = shouldUseCrossSiteCookie(req);
  const maxAge = Math.floor(DEFAULT_TTL_MS / 1000);
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    `Max-Age=${maxAge}`,
  ];
  if (crossSite) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

export function clearSessionCookie(res: Response, req?: Request): void {
  const crossSite = shouldUseCrossSiteCookie(req);
  const parts = [`${SESSION_COOKIE_NAME}=`, 'Path=/', 'HttpOnly', 'Max-Age=0'];
  if (crossSite) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

// -----------------------------------------------------------------------------
// Firebase ID Token Verification (RS256 via Google Public JWKS — no IAM needed)
// -----------------------------------------------------------------------------
interface JwkKey {
  kid: string;
  kty: string;
  n: string;
  e: string;
  alg?: string;
  use?: string;
}

let cachedFirebaseJwks: { keys: JwkKey[]; expiresAt: number } | null = null;

async function fetchFirebaseJwks(force = false): Promise<JwkKey[]> {
  if (!force && cachedFirebaseJwks && cachedFirebaseJwks.expiresAt > Date.now()) {
    return cachedFirebaseJwks.keys;
  }
  const res = await fetch('https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com', {
    signal: AbortSignal.timeout(6000),
  });
  if (!res.ok) {
    throw new Error(`Unable to fetch Google signing keys (HTTP ${res.status}).`);
  }
  const body = (await res.json()) as { keys?: JwkKey[] };
  const keys = Array.isArray(body.keys) ? body.keys : [];
  cachedFirebaseJwks = { keys, expiresAt: Date.now() + 1000 * 60 * 60 }; // 1 hour cache
  return keys;
}

export interface VerifiedFirebaseUser {
  uid: string;
  email: string;
  emailVerified: boolean;
  displayName: string;
}

export async function verifyFirebaseIdToken(
  idToken: string,
  expectedProjectId: string
): Promise<VerifiedFirebaseUser> {
  const parts = idToken.split('.');
  if (parts.length !== 3) {
    throw new Error('Invalid Firebase ID token format.');
  }
  const [headerB64, payloadB64, sigB64] = parts;
  if (!headerB64 || !payloadB64 || !sigB64) {
    throw new Error('Malformed Firebase ID token.');
  }

  let header: { alg?: string; kid?: string };
  let payload: {
    aud?: string;
    iss?: string;
    sub?: string;
    exp?: number;
    iat?: number;
    email?: string;
    email_verified?: boolean;
    name?: string;
  };
  try {
    header = JSON.parse(Buffer.from(headerB64, 'base64url').toString('utf8'));
    payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
  } catch {
    throw new Error('Unable to decode Firebase ID token.');
  }

  if (header.alg !== 'RS256' || !header.kid) {
    throw new Error('Unsupported Firebase token signing algorithm.');
  }

  let keys = await fetchFirebaseJwks(false);
  let jwk = keys.find((k) => k.kid === header.kid);
  if (!jwk) {
    keys = await fetchFirebaseJwks(true);
    jwk = keys.find((k) => k.kid === header.kid);
  }
  if (!jwk) {
    throw new Error('Firebase token signing key not recognized.');
  }

  const publicKey = crypto.createPublicKey({ key: jwk as unknown as crypto.JsonWebKey, format: 'jwk' });
  const signedData = Buffer.from(`${headerB64}.${payloadB64}`, 'utf8');
  const signature = Buffer.from(sigB64, 'base64url');
  const validSig = crypto.verify('RSA-SHA256', signedData, publicKey, signature);
  if (!validSig) {
    throw new Error('Firebase ID token signature verification failed.');
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (typeof payload.exp !== 'number' || payload.exp <= nowSec) {
    throw new Error('Firebase ID token has expired. Please sign in again.');
  }
  if (typeof payload.iat !== 'number' || payload.iat > nowSec + 300) {
    throw new Error('Firebase ID token issued-at time is invalid.');
  }
  if (payload.aud !== expectedProjectId) {
    throw new Error('Firebase ID token audience does not match this project.');
  }
  if (payload.iss !== `https://securetoken.google.com/${expectedProjectId}`) {
    throw new Error('Firebase ID token issuer does not match this project.');
  }
  if (!payload.sub || typeof payload.sub !== 'string') {
    throw new Error('Firebase ID token is missing user subject.');
  }
  if (!payload.email || typeof payload.email !== 'string') {
    throw new Error('Google account did not provide an email address.');
  }

  return {
    uid: payload.sub,
    email: payload.email.toLowerCase(),
    emailVerified: Boolean(payload.email_verified),
    displayName: (payload.name || payload.email.split('@')[0] || 'KLADI Member').slice(0, 80),
  };
}

export function verifyHmacSignature(rawBody: Buffer, providedSignature: string | undefined, secret: string): boolean {
  if (!providedSignature || !secret) return false;
  const cleanSig = providedSignature.replace(/^sha256=/i, '').trim();
  const computedHex = crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
  const a = Buffer.from(cleanSig, 'utf8');
  const b = Buffer.from(computedHex, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

// -----------------------------------------------------------------------------
// Security Headers (preserving AI Studio iframe compatibility: no X-Frame-Options)
// -----------------------------------------------------------------------------
export function securityHeaders(_req: Request, res: Response, next: NextFunction): void {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(self), microphone=(self), geolocation=()');
  res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
  res.removeHeader('X-Powered-By');
  next();
}

// -----------------------------------------------------------------------------
// Lightweight In-Memory Rate Limiter (Per-IP + Bucket)
// -----------------------------------------------------------------------------
interface BucketEntry {
  count: number;
  resetAt: number;
}

const rateBuckets = new Map<string, BucketEntry>();

export function createRateLimiter(bucket: string, maxRequests: number, windowMs: number) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const key = `${bucket}:${ip}`;
    const now = Date.now();
    const existing = rateBuckets.get(key);
    if (!existing || now > existing.resetAt) {
      rateBuckets.set(key, { count: 1, resetAt: now + windowMs });
      next();
      return;
    }
    if (existing.count >= maxRequests) {
      const retryAfter = Math.ceil((existing.resetAt - now) / 1000);
      res.setHeader('Retry-After', String(retryAfter));
      res.status(429).json({
        error: 'Too many requests. Please wait a moment and try again.',
        retryAfterSeconds: retryAfter,
      });
      return;
    }
    existing.count += 1;
    next();
  };
}

// -----------------------------------------------------------------------------
// Safe Binary Upload Storage (magic-byte check + path confinement)
// -----------------------------------------------------------------------------
const UPLOADS_ROOT = process.env.VERCEL
  ? path.join(os.tmpdir(), 'kladi_uploads')
  : path.resolve(process.cwd(), 'uploads');

function matchesMagicBytes(buffer: Buffer, mimeType: string): boolean {
  if (buffer.length < 4) return false;
  if (mimeType === 'image/jpeg') {
    return buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  }
  if (mimeType === 'image/png') {
    return buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47;
  }
  if (mimeType === 'image/webp') {
    return (
      buffer.length >= 12 &&
      buffer.toString('ascii', 0, 4) === 'RIFF' &&
      buffer.toString('ascii', 8, 12) === 'WEBP'
    );
  }
  if (mimeType === 'application/pdf') {
    return buffer.toString('ascii', 0, 4) === '%PDF';
  }
  return false;
}

const MIME_TO_EXT: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'application/pdf': '.pdf',
};

export function saveSafeUpload(
  subdir: 'products' | 'kyc',
  base64Data: string,
  mimeType: string,
  maxBytes = 3_500_000
): { filename: string; relativeUrl: string; diskPath: string } {
  const cleanB64 = base64Data.includes(',') ? base64Data.split(',')[1] || '' : base64Data;
  const buffer = Buffer.from(cleanB64, 'base64');
  if (buffer.length === 0 || buffer.length > maxBytes) {
    throw new Error('Uploaded file is empty or exceeds the maximum size limit (3.5 MB).');
  }
  const ext = MIME_TO_EXT[mimeType];
  if (!ext || !matchesMagicBytes(buffer, mimeType)) {
    throw new Error('File content does not match the declared file type.');
  }
  const dir = path.resolve(UPLOADS_ROOT, subdir);
  if (!dir.startsWith(UPLOADS_ROOT + path.sep)) {
    throw new Error('Invalid upload target directory.');
  }
  fs.mkdirSync(dir, { recursive: true });
  const filename = `${Date.now()}-${crypto.randomBytes(12).toString('hex')}${ext}`;
  const diskPath = path.resolve(dir, filename);
  if (!diskPath.startsWith(dir + path.sep)) {
    throw new Error('Resolved path escapes uploads directory.');
  }
  fs.writeFileSync(diskPath, buffer);
  return {
    filename,
    relativeUrl: subdir === 'products' ? `/api/uploads/products/${filename}` : `private://kyc/${filename}`,
    diskPath,
  };
}

export function resolveSafeProductUpload(filename: string): string | null {
  if (!/^[a-zA-Z0-9_\-]+\.(jpg|jpeg|png|webp)$/.test(filename)) return null;
  const dir = path.resolve(UPLOADS_ROOT, 'products');
  const full = path.resolve(dir, filename);
  if (!full.startsWith(dir + path.sep)) return null;
  return fs.existsSync(full) ? full : null;
}

export function maskPhone(phone: string): string {
  const clean = phone.replace(/[^\d]/g, '');
  if (clean.length < 6) return '***';
  return `${clean.slice(0, 4)}***${clean.slice(-3)}`;
}

export function maskAccount(account: string): string {
  const clean = account.replace(/\s+/g, '');
  if (clean.length <= 4) return '****';
  return `${'*'.repeat(Math.max(4, clean.length - 4))}${clean.slice(-4)}`;
}
