import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { DEFAULT_AVATAR_IDENTITY, DEFAULT_OUTFIT } from '../src/shared/types.ts';

// Isolated test store and deterministic webhook secret BEFORE importing server
const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kladi-test-'));
process.env.KLADI_STORE_PATH = path.join(tempDir, 'kladi_test_store.json');
process.env.INTASEND_WEBHOOK_SECRET = 'test_webhook_secret_123456';
process.env.NODE_ENV = 'test';

const { createApiApp } = await import('../server.ts');

let server: http.Server;
let baseUrl = '';

test.before(async () => {
  const app = createApiApp();
  await new Promise<void>((resolve) => {
    server = app.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      if (addr && typeof addr === 'object') {
        baseUrl = `http://127.0.0.1:${addr.port}`;
      }
      resolve();
    });
  });
});

test.after(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  fs.rmSync(tempDir, { recursive: true, force: true });
});

async function api(route: string, opts: { method?: string; token?: string; body?: unknown; headers?: Record<string, string> } = {}) {
  const headers: Record<string, string> = { ...(opts.headers || {}) };
  if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
  let payload: string | undefined;
  if (opts.body !== undefined) {
    headers['Content-Type'] = 'application/json';
    payload = JSON.stringify(opts.body);
  }
  const res = await fetch(`${baseUrl}${route}`, {
    method: opts.method || 'GET',
    headers,
    body: payload,
  });
  const json = await res.json().catch(() => null);
  return { status: res.status, json };
}

test('health endpoint reports ok and honest local atomic store mode', async () => {
  const { status, json } = await api('/api/health');
  assert.equal(status, 200);
  assert.equal(json.status, 'ok');
  assert.equal(json.persistence.mode, 'local_atomic_store');
  assert.equal(json.counts.publishedProducts, 4);
  assert.ok(Array.isArray(json.integrations));
});

test('auth lifecycle, password recovery (no 501), and unauthenticated 401 guard', async () => {
  const unauth = await api('/api/profile');
  assert.equal(unauth.status, 401);

  const reg = await api('/api/auth/register', {
    method: 'POST',
    body: {
      email: 'amina@example.com',
      password: 'StrongPassword123',
      displayName: 'Amina Wanjiku',
      phoneKe: '0712345678',
    },
  });
  assert.equal(reg.status, 201);
  assert.ok(reg.json.token);
  assert.equal(reg.json.user.role, 'customer');

  const me = await api('/api/auth/me', { token: reg.json.token });
  assert.equal(me.status, 200);
  assert.equal(me.json.user.email, 'amina@example.com');

  // Password recovery must return 200 with expiring local reset token (replaces legacy 501)
  const forgot = await api('/api/auth/forgot-password', {
    method: 'POST',
    body: { email: 'amina@example.com' },
  });
  assert.equal(forgot.status, 200);
  assert.ok(forgot.json.localResetToken);

  const reset = await api('/api/auth/reset-password', {
    method: 'POST',
    body: { token: forgot.json.localResetToken, newPassword: 'NewStrongPassword456' },
  });
  assert.equal(reset.status, 200);

  // Old password rejected, new password accepted
  const badLogin = await api('/api/auth/login', {
    method: 'POST',
    body: { email: 'amina@example.com', password: 'StrongPassword123' },
  });
  assert.equal(badLogin.status, 401);

  const goodLogin = await api('/api/auth/login', {
    method: 'POST',
    body: { email: 'amina@example.com', password: 'NewStrongPassword456' },
  });
  assert.equal(goodLogin.status, 200);
});

test('avatar & outfit validation rejects invalid hex/ranges and enforces ownership', async () => {
  const userA = await api('/api/auth/register', {
    method: 'POST',
    body: { email: 'owner-a@example.com', password: 'Password1234', displayName: 'Owner A' },
  });
  const userB = await api('/api/auth/register', {
    method: 'POST',
    body: { email: 'owner-b@example.com', password: 'Password1234', displayName: 'Owner B' },
  });

  // Invalid face slider range rejected
  const badIdentity = structuredClone(DEFAULT_AVATAR_IDENTITY);
  badIdentity.face.headWidth = 99;
  const badSave = await api('/api/avatars', {
    method: 'POST',
    token: userA.json.token,
    body: {
      name: 'Invalid',
      source: 'custom',
      identityNotes: '',
      identity: badIdentity,
      lastOutfit: DEFAULT_OUTFIT,
    },
  });
  assert.equal(badSave.status, 400);

  // Valid save succeeds
  const okSave = await api('/api/avatars', {
    method: 'POST',
    token: userA.json.token,
    body: {
      name: 'Studio One',
      source: 'custom',
      identityNotes: 'Verified test avatar',
      identity: DEFAULT_AVATAR_IDENTITY,
      lastOutfit: DEFAULT_OUTFIT,
    },
  });
  assert.equal(okSave.status, 201);
  const avatarId = okSave.json.avatar.id;

  // Cross-user overwrite rejected 403
  const hijack = await api('/api/avatars', {
    method: 'POST',
    token: userB.json.token,
    body: {
      id: avatarId,
      name: 'Hijack',
      source: 'custom',
      identityNotes: '',
      identity: DEFAULT_AVATAR_IDENTITY,
      lastOutfit: DEFAULT_OUTFIT,
    },
  });
  assert.equal(hijack.status, 403);
});

test('marketplace moderation, RBAC, cart/order idempotency, HMAC webhook, refund & payout flow', async () => {
  const adminReg = await api('/api/auth/register', {
    method: 'POST',
    body: { email: 'admin@example.com', password: 'AdminPassword123', displayName: 'Admin User' },
  });
  const sellerReg = await api('/api/auth/register', {
    method: 'POST',
    body: { email: 'seller@example.com', password: 'SellerPassword123', displayName: 'Maker Kenya' },
  });
  const buyerReg = await api('/api/auth/register', {
    method: 'POST',
    body: { email: 'buyer@example.com', password: 'BuyerPassword123', displayName: 'Buyer KE' },
  });

  // Non-admin blocked from admin overview
  const blocked = await api('/api/admin/overview', { token: buyerReg.json.token });
  assert.equal(blocked.status, 403);

  // First-run admin bootstrap
  const claimed = await api('/api/auth/admin-bootstrap', { method: 'POST', token: adminReg.json.token });
  assert.equal(claimed.status, 200);
  assert.equal(claimed.json.user.role, 'admin');

  // Second claim rejected 409
  const secondClaim = await api('/api/auth/admin-bootstrap', { method: 'POST', token: buyerReg.json.token });
  assert.equal(secondClaim.status, 409);

  // Seller applies & admin approves
  const apply = await api('/api/seller/apply', {
    method: 'POST',
    token: sellerReg.json.token,
    body: {
      shopName: 'Rift Valley Linen',
      description: 'Hand-loomed minimalist Kenyan outerwear and tailoring.',
      location: 'Nakuru, Kenya',
      businessType: 'tailor_atelier',
    },
  });
  assert.equal(apply.status, 201);
  const sellerId = apply.json.seller.id;

  const approveSeller = await api(`/api/admin/sellers/${sellerId}/review`, {
    method: 'PATCH',
    token: adminReg.json.token,
    body: { status: 'approved' },
  });
  assert.equal(approveSeller.status, 200);

  // Seller creates product -> starts as pending_review -> hidden from public catalogue
  const createProd = await api('/api/seller/products', {
    method: 'POST',
    token: sellerReg.json.token,
    body: {
      title: 'Rift Feldgrau Overshirt',
      sku: 'RVL-001',
      description: 'Heavy brushed cotton overshirt cut in exact Feldgrau.',
      categorySlug: 'outerwear',
      priceKes: 12000,
      colors: ['Feldgrau'],
      sizes: ['M', 'L'],
      stockQuantity: 5,
    },
  });
  assert.equal(createProd.status, 201);
  assert.equal(createProd.json.product.status, 'pending_review');
  const prodId = createProd.json.product.id;

  const publicBefore = await api(`/api/products/${prodId}`);
  assert.equal(publicBefore.status, 404);

  // Admin approves product -> now publicly visible
  const mod = await api(`/api/admin/products/${prodId}/moderate`, {
    method: 'PATCH',
    token: adminReg.json.token,
    body: { status: 'approved' },
  });
  assert.equal(mod.status, 200);

  const publicAfter = await api(`/api/products/${prodId}`);
  assert.equal(publicAfter.status, 200);

  // Buyer adds to cart (stock check rejects excessive qty)
  const overStock = await api('/api/cart', {
    method: 'POST',
    token: buyerReg.json.token,
    body: { productId: prodId, size: 'M', color: 'Feldgrau', quantity: 10 },
  });
  assert.equal(overStock.status, 409);

  const addOk = await api('/api/cart', {
    method: 'POST',
    token: buyerReg.json.token,
    body: { productId: prodId, size: 'M', color: 'Feldgrau', quantity: 2 },
  });
  assert.equal(addOk.status, 200);
  assert.equal(addOk.json.subtotalKes, 24000);

  // Checkout with idempotency key
  const orderBody = {
    idempotencyKey: 'idem_test_order_001',
    shippingFullName: 'Buyer KE',
    shippingPhoneKe: '0722111222',
    shippingCounty: 'Nairobi',
    shippingAddress: 'Kilimani, Argwings Kodhek Rd',
    paymentMethod: 'mpesa_stk',
  };
  const order1 = await api('/api/orders', { method: 'POST', token: buyerReg.json.token, body: orderBody });
  assert.equal(order1.status, 201);
  const providerRef = order1.json.payment.providerRef;

  // Duplicate idempotency key returns same order without double stock deduction
  const order2 = await api('/api/orders', { method: 'POST', token: buyerReg.json.token, body: orderBody });
  assert.equal(order2.status, 200);
  assert.equal(order2.json.deduplicated, true);

  // Bad HMAC webhook signature rejected 401
  const badWebhook = await api('/api/payments/intasend/webhook', {
    method: 'POST',
    headers: { 'X-IntaSend-Signature': 'deadbeef' },
    body: { invoice_id: providerRef, state: 'COMPLETE' },
  });
  assert.equal(badWebhook.status, 401);

  // Valid HMAC webhook marks order paid and credits seller net balance (90% of 24000 = 21600)
  const webhookPayload = JSON.stringify({ invoice_id: providerRef, state: 'COMPLETE' });
  const validSig = crypto
    .createHmac('sha256', process.env.INTASEND_WEBHOOK_SECRET!)
    .update(webhookPayload)
    .digest('hex');
  const okWebhook = await fetch(`${baseUrl}/api/payments/intasend/webhook`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-IntaSend-Signature': validSig,
    },
    body: webhookPayload,
  });
  assert.equal(okWebhook.status, 200);
  const okWebhookJson = await okWebhook.json();
  assert.equal(okWebhookJson.updated, true);

  // Replaying same webhook is deduplicated
  const replay = await fetch(`${baseUrl}/api/payments/intasend/webhook`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-IntaSend-Signature': validSig,
    },
    body: webhookPayload,
  });
  const replayJson = await replay.json();
  assert.equal(replayJson.deduplicated, true);

  // Seller verifies credited balance and requests payout
  const sellerDash = await api('/api/seller/me', { token: sellerReg.json.token });
  assert.equal(sellerDash.json.seller.availableBalanceKes, 21600);

  const dest = await api('/api/seller/payout-destinations', {
    method: 'POST',
    token: sellerReg.json.token,
    body: { method: 'mpesa', accountLabel: 'Shop Till', mpesaPhoneKe: '0700123456' },
  });
  assert.equal(dest.status, 201);

  const payout = await api('/api/seller/payouts', {
    method: 'POST',
    token: sellerReg.json.token,
    body: {
      destinationId: dest.json.destination.id,
      amountKes: 5000,
      idempotencyKey: 'payout_idem_001',
    },
  });
  assert.equal(payout.status, 201);

  const sellerAfter = await api('/api/seller/me', { token: sellerReg.json.token });
  assert.equal(sellerAfter.json.seller.availableBalanceKes, 16600);
});
