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
  authMethod?: 'password' | 'google' | 'mfa';
  mfaVerifiedAt?: number | null;
  createdAt?: number;
}

export function createSessionToken(
  userId: string,
  ttlMs = DEFAULT_TTL_MS,
  meta?: { authMethod?: 'password' | 'google' | 'mfa'; mfaVerifiedAt?: number | null }
): { token: string; session: SessionRecord } {
  const nonce = crypto.randomBytes(24).toString('hex');
  const now = Date.now();
  const exp = now + ttlMs;
  const payload = `${userId}.${exp}.${nonce}`;
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('hex');
  const token = `${payload}.${sig}`;
  return {
    token,
    session: {
      tokenHash: hashToken(token),
      userId,
      expiresAt: exp,
      authMethod: meta?.authMethod ?? 'password',
      mfaVerifiedAt: meta?.mfaVerifiedAt ?? null,
      createdAt: now,
    },
  };
}

export function safeTimingEqual(a: string, b: string): boolean {
  const digestA = crypto.createHash('sha256').update(a, 'utf8').digest();
  const digestB = crypto.createHash('sha256').update(b, 'utf8').digest();
  return crypto.timingSafeEqual(digestA, digestB);
}

// Strip invisible bidi/zero-width/control chars and apply NFKC to prevent Unicode spoofing
export function normalizeSafeText(input: string, maxLength = 120): string {
  return input
    .normalize('NFKC')
    .replace(/[\u0000-\u001F\u007F-\u009F\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g, '')
    .trim()
    .slice(0, maxLength);
}

export function normalizeSafeEmail(email: string): string {
  const normalized = normalizeSafeText(email, 160).toLowerCase();
  // Reject non-ASCII homograph characters in email addresses
  if (!/^[\x21-\x7E]+@[\x21-\x7E]+\.[\x21-\x7E]+$/.test(normalized)) {
    throw new Error('Email address must contain valid standard ASCII characters.');
  }
  return normalized;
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
  authTime: number;
  signInProvider: string;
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

  let header: { alg?: string; kid?: string; typ?: string };
  let payload: {
    aud?: string;
    iss?: string;
    sub?: string;
    exp?: number;
    iat?: number;
    auth_time?: number;
    email?: string;
    email_verified?: boolean;
    name?: string;
    firebase?: { sign_in_provider?: string };
  };
  try {
    header = JSON.parse(Buffer.from(headerB64, 'base64url').toString('utf8'));
    payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
  } catch {
    throw new Error('Unable to decode Firebase ID token.');
  }

  // Strict algorithm allow-list prevents JWT algorithm confusion (alg: none / HS256 downgrade)
  if (header.alg !== 'RS256' || !header.kid || typeof header.kid !== 'string') {
    throw new Error('Unsupported Firebase token signing algorithm.');
  }

  let keys = await fetchFirebaseJwks(false);
  let jwk = keys.find((k) => k.kid === header.kid);
  if (!jwk) {
    keys = await fetchFirebaseJwks(true);
    jwk = keys.find((k) => k.kid === header.kid);
  }
  if (!jwk || jwk.kty !== 'RSA') {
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
  if (typeof payload.auth_time !== 'number' || payload.auth_time > nowSec + 300) {
    throw new Error('Firebase ID token auth_time is invalid.');
  }
  if (payload.aud !== expectedProjectId) {
    throw new Error('Firebase ID token audience does not match this project.');
  }
  if (payload.iss !== `https://securetoken.google.com/${expectedProjectId}`) {
    throw new Error('Firebase ID token issuer does not match this project.');
  }
  if (!payload.sub || typeof payload.sub !== 'string' || payload.sub.length > 128) {
    throw new Error('Firebase ID token is missing user subject.');
  }
  if (!payload.email || typeof payload.email !== 'string') {
    throw new Error('Google account did not provide an email address.');
  }

  const cleanEmail = normalizeSafeEmail(payload.email);
  const signInProvider = String(payload.firebase?.sign_in_provider || 'unknown');

  return {
    uid: payload.sub,
    email: cleanEmail,
    emailVerified: Boolean(payload.email_verified),
    displayName: normalizeSafeText(payload.name || cleanEmail.split('@')[0] || 'KLADI Member', 80),
    authTime: payload.auth_time,
    signInProvider,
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
export function securityHeaders(req: Request, res: Response, next: NextFunction): void {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(self), microphone=(self), geolocation=(self)');
  res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');

  const cspDirectives = [
    "default-src 'self'",
    "script-src 'self' 'unsafe-inline' https://apis.google.com https://challenges.cloudflare.com https://www.gstatic.com",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com data:",
    "img-src 'self' data: blob: https:",
    "media-src 'self' data: blob: https:",
    "connect-src 'self' https: wss:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    'frame-src https://accounts.google.com https://*.firebaseapp.com https://challenges.cloudflare.com',
  ];
  res.setHeader('Content-Security-Policy', cspDirectives.join('; '));

  const proto = String(req.headers['x-forwarded-proto'] || '');
  if (req.secure || proto.includes('https') || process.env.NODE_ENV === 'production') {
    res.setHeader('Strict-Transport-Security', 'max-age=63072000; includeSubDomains; preload');
  }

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

// -----------------------------------------------------------------------------
// AES-256-GCM Encryption at Rest (PII Backups & TOTP Secrets)
// -----------------------------------------------------------------------------
function getPiiKey(): Buffer {
  const raw = process.env.PII_ENCRYPTION_KEY?.trim() || SESSION_SECRET;
  return crypto.createHash('sha256').update(`kladi-pii-v1:${raw}`).digest();
}

export function encryptPii(plaintext: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', getPiiKey(), iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1:${iv.toString('base64')}:${tag.toString('base64')}:${encrypted.toString('base64')}`;
}

export function decryptPii(payload: string): string {
  const parts = payload.split(':');
  if (parts.length !== 4 || parts[0] !== 'v1') {
    throw new Error('Invalid encrypted payload format.');
  }
  const [, ivB64, tagB64, dataB64] = parts;
  const decipher = crypto.createDecipheriv('aes-256-gcm', getPiiKey(), Buffer.from(ivB64, 'base64'));
  decipher.setAuthTag(Buffer.from(tagB64, 'base64'));
  const decrypted = Buffer.concat([decipher.update(Buffer.from(dataB64, 'base64')), decipher.final()]);
  return decrypted.toString('utf8');
}

export function hashIp(ip: string | undefined): string {
  const firstHop = String(ip || 'unknown').split(',')[0]?.trim().slice(0, 64) || 'unknown';
  return crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(firstHop)
    .digest('hex')
    .slice(0, 24);
}

// -----------------------------------------------------------------------------
// RFC 6238 TOTP Two-Factor Authentication (Authenticator App — zero extra deps)
// -----------------------------------------------------------------------------
const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function generateBase32Secret(byteLength = 20): string {
  const bytes = crypto.randomBytes(byteLength);
  let bits = 0;
  let value = 0;
  let output = '';
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return output;
}

function decodeBase32(secret: string): Buffer {
  const clean = secret.toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const ch of clean) {
    const idx = BASE32_ALPHABET.indexOf(ch);
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

export function computeTotp(secretBase32: string, counter: number, digits = 6): string {
  const key = decodeBase32(secretBase32);
  const counterBuf = Buffer.alloc(8);
  let c = Math.floor(counter);
  for (let i = 7; i >= 0; i--) {
    counterBuf[i] = c & 0xff;
    c = Math.floor(c / 256);
  }
  const hmac = crypto.createHmac('sha1', key).update(counterBuf).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const code =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);
  return String(code % 10 ** digits).padStart(digits, '0');
}

export function verifyTotpCode(
  secretBase32: string,
  code: string,
  windowSteps = 1,
  lastUsedStep?: number | null
): { valid: boolean; matchedStep?: number } {
  const cleanCode = code.replace(/\s+/g, '');
  if (!/^\d{6}$/.test(cleanCode)) return { valid: false };
  const currentStep = Math.floor(Date.now() / 30_000);
  for (let delta = -windowSteps; delta <= windowSteps; delta++) {
    const candidateStep = currentStep + delta;
    const expected = computeTotp(secretBase32, candidateStep);
    if (
      expected.length === cleanCode.length &&
      crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(cleanCode))
    ) {
      // Prevent 2FA TOTP code replay within the validity window
      if (typeof lastUsedStep === 'number' && candidateStep <= lastUsedStep) {
        return { valid: false };
      }
      return { valid: true, matchedStep: candidateStep };
    }
  }
  return { valid: false };
}

export function buildOtpAuthUri(email: string, secretBase32: string, issuer = 'KLADI'): string {
  const label = encodeURIComponent(`${issuer}:${email}`);
  const params = new URLSearchParams({
    secret: secretBase32,
    issuer,
    algorithm: 'SHA1',
    digits: '6',
    period: '30',
  });
  return `otpauth://totp/${label}?${params.toString()}`;
}

export function generateRecoveryCodes(count = 8): { plain: string[]; hashes: string[] } {
  const plain: string[] = [];
  const hashes: string[] = [];
  for (let i = 0; i < count; i++) {
    const code = `${crypto.randomBytes(2).toString('hex').toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
    plain.push(code);
    hashes.push(hashToken(code));
  }
  return { plain, hashes };
}

export function createMfaTicket(userId: string, ttlMs = 5 * 60 * 1000): string {
  const exp = Date.now() + ttlMs;
  const nonce = crypto.randomBytes(12).toString('hex');
  const payload = `mfa.${userId}.${exp}.${nonce}`;
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('hex');
  return `${payload}.${sig}`;
}

export function verifyMfaTicket(ticket: string): { valid: boolean; userId?: string } {
  const parts = ticket.split('.');
  if (parts.length !== 5 || parts[0] !== 'mfa') return { valid: false };
  const [prefix, userId, expStr, nonce, sig] = parts;
  const exp = Number(expStr);
  if (!userId || !Number.isFinite(exp) || Date.now() > exp || !nonce || !sig) return { valid: false };
  const payload = `${prefix}.${userId}.${expStr}.${nonce}`;
  const expected = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('hex');
  const a = Buffer.from(sig, 'hex');
  const b = Buffer.from(expected, 'hex');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return { valid: false };
  return { valid: true, userId };
}

// -----------------------------------------------------------------------------
// Signed Email Unsubscribe Token
// -----------------------------------------------------------------------------
export function createUnsubscribeToken(userId: string): string {
  const payload = `unsub.${userId}`;
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('hex').slice(0, 32);
  return Buffer.from(`${payload}.${sig}`, 'utf8').toString('base64url');
}

export function verifyUnsubscribeToken(token: string): { valid: boolean; userId?: string } {
  try {
    const decoded = Buffer.from(token, 'base64url').toString('utf8');
    const parts = decoded.split('.');
    if (parts.length !== 3 || parts[0] !== 'unsub') return { valid: false };
    const [, userId, sig] = parts;
    if (!userId || !sig) return { valid: false };
    const expected = crypto
      .createHmac('sha256', SESSION_SECRET)
      .update(`unsub.${userId}`)
      .digest('hex')
      .slice(0, 32);
    const a = Buffer.from(sig, 'hex');
    const b = Buffer.from(expected, 'hex');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return { valid: false };
    return { valid: true, userId };
  } catch {
    return { valid: false };
  }
}

// -----------------------------------------------------------------------------
// Cloudflare Turnstile Bot Protection Adapter
// -----------------------------------------------------------------------------
export async function verifyTurnstileToken(
  token: string | undefined,
  remoteIp?: string
): Promise<{ ok: boolean; mode: 'enforced' | 'unconfigured'; error?: string }> {
  const secret = process.env.TURNSTILE_SECRET_KEY?.trim();
  if (!secret) {
    return { ok: true, mode: 'unconfigured' };
  }
  if (!token || token.trim().length < 10) {
    return { ok: false, mode: 'enforced', error: 'Please complete the bot verification challenge.' };
  }
  try {
    const form = new URLSearchParams({ secret, response: token.trim() });
    if (remoteIp) form.set('remoteip', remoteIp);
    const resp = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: form.toString(),
      signal: AbortSignal.timeout(6000),
    });
    const data = (await resp.json()) as { success?: boolean; 'error-codes'?: string[] };
    if (!data.success) {
      return { ok: false, mode: 'enforced', error: 'Bot verification failed. Please retry.' };
    }
    return { ok: true, mode: 'enforced' };
  } catch {
    return { ok: false, mode: 'enforced', error: 'Unable to verify bot challenge right now.' };
  }
}

// -----------------------------------------------------------------------------
// Fraud Scoring & Order Velocity Evaluation
// -----------------------------------------------------------------------------
export interface FraudCheckResult {
  score: number;
  flags: string[];
  status: 'clear' | 'review';
}

export function evaluateOrderFraudRisk(params: {
  subtotalKes: number;
  totalQuantity: number;
  shippingCounty: string;
  userCity: string;
  recentUserOrders15Min: number;
  recentIpOrders15Min: number;
}): FraudCheckResult {
  let score = 0;
  const flags: string[] = [];

  if (params.totalQuantity >= 10) {
    score += 35;
    flags.push('high_quantity_spike');
  } else if (params.totalQuantity >= 6) {
    score += 15;
    flags.push('elevated_quantity');
  }

  if (params.subtotalKes >= 150_000) {
    score += 35;
    flags.push('high_order_value_kes');
  } else if (params.subtotalKes >= 75_000) {
    score += 15;
    flags.push('elevated_order_value_kes');
  }

  if (params.recentUserOrders15Min >= 3) {
    score += 35;
    flags.push('rapid_user_order_velocity');
  } else if (params.recentUserOrders15Min >= 2) {
    score += 15;
    flags.push('repeat_user_order_burst');
  }

  if (params.recentIpOrders15Min >= 4) {
    score += 35;
    flags.push('rapid_ip_order_velocity');
  }

  const cleanCounty = params.shippingCounty.trim().toLowerCase();
  const cleanCity = params.userCity.trim().toLowerCase();
  if (cleanCity && cleanCounty && !cleanCounty.includes(cleanCity) && !cleanCity.includes(cleanCounty)) {
    score += 10;
    flags.push('profile_location_mismatch');
  }

  const clamped = Math.min(100, score);
  return {
    score: clamped,
    flags,
    status: clamped >= 45 ? 'review' : 'clear',
  };
}

// -----------------------------------------------------------------------------
// API Request Hygiene: Prototype Pollution, Smuggling & Cache Poisoning Guards
// -----------------------------------------------------------------------------
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function containsForbiddenKey(value: unknown, depth = 0): boolean {
  if (depth > 16 || value === null || typeof value !== 'object') return false;
  if (Array.isArray(value)) {
    return value.some((item) => containsForbiddenKey(item, depth + 1));
  }
  for (const key of Object.keys(value as Record<string, unknown>)) {
    if (FORBIDDEN_KEYS.has(key)) return true;
    if (containsForbiddenKey((value as Record<string, unknown>)[key], depth + 1)) return true;
  }
  return false;
}

export function rejectPrototypePollution(req: Request, res: Response, next: NextFunction): void {
  if (
    containsForbiddenKey(req.body) ||
    containsForbiddenKey(req.query) ||
    containsForbiddenKey(req.params)
  ) {
    res.status(400).json({ error: 'Rejected unsafe object property in request payload.' });
    return;
  }
  next();
}

export function rejectRequestSmugglingHeaders(req: Request, res: Response, next: NextFunction): void {
  const hasTE = req.headers['transfer-encoding'] !== undefined;
  const hasCL = req.headers['content-length'] !== undefined;
  if (hasTE && hasCL) {
    res.status(400).json({ error: 'Malformed request headers.' });
    return;
  }
  next();
}

export function apiNoCacheHeaders(_req: Request, res: Response, next: NextFunction): void {
  res.setHeader('Cache-Control', 'no-store, private');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Vary', 'Origin, Authorization, Cookie');
  next();
}

export function sanitizeAiUserInput(input: string, maxLength = 2000): string {
  return normalizeSafeText(input, maxLength)
    .replace(/<\s*\/?\s*(system|assistant|developer|tool_call|instructions)\s*>/gi, '[filtered-tag]');
}

// -----------------------------------------------------------------------------
// CSRF Origin Guard (Cookie-Authenticated State-Changing API Requests)
// -----------------------------------------------------------------------------
const STATE_CHANGING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const CSRF_EXEMPT_PREFIXES = [
  '/api/payments/mpesa/callback',
  '/api/payments/intasend/webhook',
];

function extractHost(urlOrHost: string): string | null {
  try {
    const parsed = urlOrHost.includes('://') ? new URL(urlOrHost) : new URL(`https://${urlOrHost}`);
    return parsed.host.toLowerCase();
  } catch {
    return null;
  }
}

export function csrfOriginGuard(req: Request, res: Response, next: NextFunction): void {
  if (!STATE_CHANGING_METHODS.has(req.method.toUpperCase())) {
    next();
    return;
  }
  const url = req.originalUrl || req.url || '';
  if (CSRF_EXEMPT_PREFIXES.some((prefix) => url.startsWith(prefix))) {
    next();
    return;
  }
  // Bearer-token requests are not automatically attached by browsers (immune to CSRF).
  const auth = req.headers.authorization;
  if (auth && auth.startsWith('Bearer ')) {
    next();
    return;
  }
  const cookies = parseCookieHeader(req.headers.cookie);
  if (!cookies[SESSION_COOKIE_NAME]) {
    next();
    return;
  }

  // Build trusted host set from reverse-proxy / server headers + configured app URLs
  const allowedHosts = new Set<string>(['localhost:3000', '127.0.0.1:3000']);
  const reqHost = extractHost(String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim());
  if (reqHost) allowedHosts.add(reqHost);
  const directHost = extractHost(String(req.headers.host || '').trim());
  if (directHost) allowedHosts.add(directHost);

  for (const envVal of [
    process.env.APP_URL,
    process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : '',
    process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : '',
  ]) {
    if (envVal) {
      const h = extractHost(envVal);
      if (h) allowedHosts.add(h);
    }
  }
  if (process.env.ALLOWED_ORIGINS) {
    for (const raw of process.env.ALLOWED_ORIGINS.split(',')) {
      const h = extractHost(raw.trim());
      if (h) allowedHosts.add(h);
    }
  }

  const secFetchSite = String(req.headers['sec-fetch-site'] || '').toLowerCase();
  const originHeader = typeof req.headers.origin === 'string' ? req.headers.origin.trim() : '';
  const refererHeader = typeof req.headers.referer === 'string' ? req.headers.referer.trim() : '';

  if (originHeader) {
    if (originHeader === 'null') {
      res.status(403).json({ error: 'Cross-origin request blocked by CSRF protection.' });
      return;
    }
    const originHost = extractHost(originHeader);
    if (!originHost || !allowedHosts.has(originHost)) {
      res.status(403).json({ error: 'Cross-origin request blocked by CSRF protection.' });
      return;
    }
    next();
    return;
  }

  if (refererHeader) {
    const refererHost = extractHost(refererHeader);
    if (!refererHost || !allowedHosts.has(refererHost)) {
      res.status(403).json({ error: 'Cross-origin request blocked by CSRF protection.' });
      return;
    }
    next();
    return;
  }

  if (secFetchSite === 'cross-site') {
    res.status(403).json({ error: 'Cross-site request blocked by CSRF protection.' });
    return;
  }

  next();
}

// -----------------------------------------------------------------------------
// RFC 9116 Vulnerability Disclosure (/.well-known/security.txt)
// -----------------------------------------------------------------------------
export function buildSecurityTxt(req?: Request): string {
  const email = normalizeSafeText(process.env.BUSINESS_CONTACT_EMAIL || 'security@kladi.co.ke', 120);
  const proto = String(req?.headers['x-forwarded-proto'] || '').split(',')[0].trim() || (req?.secure ? 'https' : 'https');
  const host = String(req?.headers['x-forwarded-host'] || req?.headers.host || '').split(',')[0].trim();
  const baseUrl = (
    process.env.APP_URL ||
    (host ? `${proto}://${host}` : 'https://kladi.co.ke')
  ).replace(/\/$/, '');
  const expires = new Date(Date.now() + 1000 * 60 * 60 * 24 * 365).toISOString();
  return [
    `Contact: mailto:${email}`,
    `Expires: ${expires}`,
    `Policy: ${baseUrl}/business`,
    `Preferred-Languages: en`,
    `Canonical: ${baseUrl}/.well-known/security.txt`,
    '',
  ].join('\n');
}



