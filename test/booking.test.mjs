import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import Stripe from 'stripe';
import { createApp } from '../server/app.mjs';
import { createStore } from '../server/store.mjs';
import { createStripeCard } from '../server/stripe.mjs';

const migration = await readFile(new URL('../server/migrations/001-bookings.sql', import.meta.url), 'utf8');
const origin = 'https://test.example';
const adminToken = 'test-secret-token-for-local-reservations';
const webhookSecret = 'whsec_local_test';
const fakeKey = 'sk_test_local_nonproduction';
const stripeForSignature = new Stripe(fakeKey);
const weekId = '2099-06-06';

async function setup(t, overrides = {}) {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(migration);
  const store = createStore(db);
  await store.saveWeek({ id: weekId, totalCents: 160000, depositCents: 40000, enabled: true });
  const stripe = createStripeCard({ secretKey: fakeKey, webhookSecret });
  const sessions = new Map();
  const card = {
    ...stripe,
    async checkout(booking) {
      const id = `cs_local_${booking.id}`;
      const result = { id, status: 'open', url: `https://checkout.stripe.test/${id}`, expiresAt: new Date(Date.now() + 2_700_000).toISOString() };
      sessions.set(id, result);
      return result;
    },
    async retrieve(id) { return sessions.get(id); },
    async findStaleSession() { return undefined; },
    ...overrides,
  };
  const app = createApp({ store, card, adminToken, origin, transferInstructions: 'Virement de test.',
    terms: 'Conditions de test.', privacy: 'Confidentialité de test.' });
  const call = (path, data, headers) => app.handle(new Request(origin + path, data === undefined ? { headers } : {
    method: 'POST', headers: { 'content-type': 'application/json', origin, ...headers },
    body: typeof data === 'string' ? data : JSON.stringify(data),
  }));
  const admin = (body) => call('/api/admin', body, { authorization: `Bearer ${adminToken}` });
  const { policies } = await (await call('/api/availability')).json();
  const reserve = (method, fields = {}) => ({
    requestId: randomUUID(), weekId, guests: 4, name: 'Voyageur test', email: 'demo@example.test',
    method, termsVersion: policies.version, expectedTotalCents: 160000, expectedDepositCents: 40000, ...fields,
  });
  function webhook(booking, { type = 'checkout.session.completed', amount = 40000, id = `cs_local_${booking.requestId}`, signature = true } = {}) {
    const body = JSON.stringify({ type, data: { object: {
      id, status: type.endsWith('expired') ? 'expired' : 'complete',
      payment_status: type.endsWith('expired') ? 'unpaid' : 'paid', currency: 'eur',
      amount_total: amount, expires_at: Math.floor(Date.now() / 1000), metadata: { villa_booking: booking.requestId },
    } } });
    return call('/api/stripe/webhook', body, { 'stripe-signature': signature
      ? stripeForSignature.webhooks.generateTestHeaderString({ payload: body, secret: webhookSecret }) : 'invalid' });
  }
  return { db, store, app, call, reserve, admin, webhook };
}

test('a concurrent card hold or transfer approval cannot double-book a week', async (t) => {
  const { call, reserve, admin } = await setup(t);
  const wire = reserve('transfer');
  assert.equal((await call('/api/bookings', wire)).status, 201);
  const attempts = await Promise.all([
    call('/api/bookings', reserve('card')),
    call('/api/bookings', reserve('card')),
    admin({ action: 'approveTransfer', id: wire.requestId }),
  ]);
  assert.equal(attempts.filter((attempt) => attempt.ok).length, 1);
  assert.equal(attempts.filter((attempt) => attempt.status === 409).length, 2);
  assert.equal((await (await call('/api/availability')).json()).weeks[0].available, false);
});

test('transfer approval gates instructions, confirmation and admin details', async (t) => {
  const { call, reserve, admin } = await setup(t);
  const wire = reserve('transfer');
  assert.equal((await call('/api/admin')).status, 401);
  const initial = await (await call('/api/bookings', wire)).json();
  assert.equal(initial.status, 'requested');
  assert.equal(initial.transferInstructions, undefined);
  assert.equal((await (await call('/api/availability')).json()).weeks[0].available, true);
  assert.equal((await admin({ action: 'approveTransfer', id: wire.requestId })).status, 200);
  const held = await (await call(`/api/bookings/${wire.requestId}`)).json();
  assert.equal(held.status, 'transfer_pending');
  assert.equal(held.transferInstructions, 'Virement de test.');
  assert.equal(held.email, undefined);
  assert.equal(held.name, undefined);
  assert.equal((await call('/api/bookings', reserve('card'))).status, 409);
  assert.equal((await admin({ action: 'confirmTransfer', id: wire.requestId })).status, 200);
  assert.equal((await (await call(`/api/bookings/${wire.requestId}`)).json()).status, 'confirmed');
});

test('Stripe rejects forged and mismatched events and safely repeats confirmation', async (t) => {
  const { call, reserve, webhook } = await setup(t);
  const card = reserve('card');
  const checkout = await (await call('/api/bookings', card)).json();
  assert.equal(checkout.status, 'checkout');
  assert.equal((await (await call('/api/bookings', card)).json()).checkoutUrl, checkout.checkoutUrl);
  assert.equal((await webhook(card, { signature: false })).status, 400);
  assert.equal((await webhook(card, { amount: 39900 })).status, 409);
  assert.equal((await webhook(card, { id: 'cs_other' })).status, 409);
  assert.equal((await webhook(card)).status, 200);
  assert.equal((await webhook(card)).status, 200);
  assert.equal((await webhook(card, { type: 'checkout.session.expired' })).status, 200);
  assert.equal((await (await call(`/api/bookings/${card.requestId}`)).json()).status, 'confirmed');
});

test('only authoritative payment expiry releases a card hold', async (t) => {
  const { call, reserve, webhook } = await setup(t);
  const card = reserve('card');
  assert.equal((await call('/api/bookings', card)).status, 201);
  assert.equal((await (await call(`/api/bookings/${card.requestId}`)).json()).status, 'card_pending');
  assert.equal((await call('/api/bookings', reserve('card'))).status, 409);
  assert.equal((await webhook(card, { type: 'checkout.session.expired' })).status, 200);
  assert.equal((await call('/api/bookings', reserve('card'))).status, 201);
});

test('outdated terms or price must be accepted again before any hold', async (t) => {
  const { call, reserve, admin } = await setup(t);
  assert.equal((await call('/api/bookings', reserve('card', { termsVersion: 'old' }))).status, 412);
  assert.equal((await admin({ action: 'saveWeek', id: weekId, totalCents: 180000, depositCents: 45000, enabled: true })).status, 200);
  assert.equal((await call('/api/bookings', reserve('card'))).status, 409);
  assert.equal((await (await call('/api/availability')).json()).weeks[0].available, true);
  assert.equal((await call('/api/bookings', reserve('card', { expectedTotalCents: 180000, expectedDepositCents: 45000 }))).status, 201);
});

test('a confirmed stay can be downloaded and can be reopened without duplicate webhook effects', async (t) => {
  const { call, reserve, admin, webhook } = await setup(t);
  const card = reserve('card');
  assert.equal((await call('/api/bookings', card)).status, 201);
  const path = `/api/bookings/${card.requestId}/confirmation`;
  assert.equal((await call(path)).status, 409);
  assert.equal((await webhook(card)).status, 200);
  const file = await call(path);
  assert.match(file.headers.get('content-disposition'), /attachment/u);
  assert.match(await file.text(), /Conditions de test\./u);
  assert.equal((await admin({ action: 'cancelConfirmed', id: card.requestId })).status, 200);
  assert.equal((await webhook(card)).status, 200);
  assert.equal((await call(path)).status, 409);
  assert.equal((await (await call(`/api/bookings/${card.requestId}`)).json()).status, 'cancelled');
  assert.equal((await (await call('/api/availability')).json()).weeks[0].available, true);
});

test('a late wire cannot confirm an expired hold or displace a new booking', async (t) => {
  const { db, call, reserve, admin } = await setup(t);
  const wire = reserve('transfer');
  assert.equal((await call('/api/bookings', wire)).status, 201);
  assert.equal((await admin({ action: 'approveTransfer', id: wire.requestId })).status, 200);
  await db.query(`UPDATE villa_bookings SET expires_at = clock_timestamp() - interval '1 second' WHERE id = $1`, [wire.requestId]);
  assert.equal((await admin({ action: 'confirmTransfer', id: wire.requestId })).status, 409);
  assert.equal((await call('/api/bookings', reserve('card'))).status, 201);
  assert.equal((await (await call(`/api/bookings/${wire.requestId}`)).json()).status, 'expired');
});

test('an uncertain Stripe creation keeps the hold until authoritative reconciliation', async (t) => {
  let authoritative = false;
  const { app, call, reserve } = await setup(t, {
    async checkout() { throw new Error('Stripe connection timed out'); },
    async findStaleSession() { return authoritative ? null : undefined; },
  });
  const card = reserve('card');
  assert.equal((await call('/api/bookings', card)).status, 503);
  await app.reconcileCardHolds();
  assert.equal((await (await call('/api/availability')).json()).weeks[0].available, false);
  authoritative = true;
  await app.reconcileCardHolds();
  assert.equal((await (await call('/api/availability')).json()).weeks[0].available, true);
});
