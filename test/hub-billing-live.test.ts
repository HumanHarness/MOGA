// Waffo Pancake live personal billing (hub/billing-live.ts, hub/plans.ts, hub/space.ts live_sub, ops/hub-billing.ts):
// off until its config is complete; new checkouts only behind WAFFO_LIVE_CHECKOUT and the allowlist, while webhooks,
// cancelling and the portal keep working; the webhook verifies the raw-body signature, environment, store, server-side
// binding and mapped product, applies each event once and never lets a late one bring a canceled order back; what a
// live subscription pays for is the person's plan (the higher of it and a plan MOGA set by hand), with GRACE_DAYS after
// a failed renewal; Test Mode never reads or writes it. Ephemeral RSA keys and synthetic ids only.
import { seedPerson } from '../hub/people.ts';
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash, generateKeyPairSync, sign, verify } from 'node:crypto';
import type { Env } from '../hub/worker.ts';
import { d1, r2, serve } from '../hub/local.ts';
import { personPlan } from '../hub/plans.ts';
import { planAsk, session, type SubscriptionRecord } from '../hub/space.ts';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { toolset } from '../agent/toolset.ts';
import { tmpProject } from './helpers.ts';

const rsa = () =>
  generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });
const merchantKeys = rsa();
const webhookKeys = rsa();
const foreignKeys = rsa();

const MERCHANT = 'MER_fixtureLiveMerchant01';
const STORE = 'STO_fixtureLiveStore01';
const PRODUCTS = {
  plus_monthly: 'PROD_fixtureLivePlusM01',
  plus_yearly: 'PROD_fixtureLivePlusY01',
  pro_monthly: 'PROD_fixtureLiveProM01',
  pro_yearly: 'PROD_fixtureLiveProY01',
  studio_monthly: 'PROD_fixtureLiveStudioM01',
  studio_yearly: 'PROD_fixtureLiveStudioY01',
};

type Captured = { path: string; body: Record<string, unknown>; signatureValid: boolean };
const captured: Captured[] = [];
let seq = 0;

// a stand-in for Waffo Pancake's API: checks the API Key signature, answers create-session, cancel-order and the portal
const fakeWaffo = http.createServer(async (req, res) => {
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  const raw = Buffer.concat(chunks).toString('utf8');
  const p = new URL(req.url!, 'http://127.0.0.1').pathname;
  const ts = String(req.headers['x-timestamp'] ?? '');
  const canonical = `POST\n${p}\n${ts}\n${createHash('sha256').update(raw, 'utf8').digest('base64')}`;
  const signatureValid =
    req.headers['x-merchant-id'] === MERCHANT &&
    verify('sha256', Buffer.from(canonical, 'utf8'), merchantKeys.publicKey, Buffer.from(String(req.headers['x-signature'] ?? ''), 'base64'));
  const body = JSON.parse(raw || '{}') as Record<string, unknown>;
  captured.push({ path: p, body, signatureValid });
  const send = (status: number, v: unknown) => void res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(v));
  if (!signatureValid) return send(401, { errors: [{ message: 'Invalid signature' }] });
  if (p === '/v1/actions/checkout/create-session')
    return send(200, { data: { sessionId: `cs_live_${++seq}`, checkoutUrl: `https://checkout.waffo.ai/moga/checkout/cs_live_${seq}`, expiresAt: null } });
  if (p === '/v1/actions/subscription-order/cancel-order') return send(200, { data: { orderId: body.orderId, orderStatus: 'canceling' } });
  if (p === '/v1/actions/auth/issue-session-token') return send(200, { data: { token: 'tok_fixture', portalUrl: 'https://portal.waffo.ai/moga' } });
  send(404, { errors: [{ message: 'not found' }] });
});
await new Promise<void>((r) => fakeWaffo.listen(0, '127.0.0.1', r));
after(() => fakeWaffo.close());
const waffoUrl = `http://127.0.0.1:${(fakeWaffo.address() as { port: number }).port}`;

const tokenOf = (id: string) => `mh_${id}.${createHash('sha256').update(id).digest('hex')}`;
const LIVE: Partial<Env> = {
  WAFFO_LIVE_API: waffoUrl,
  WAFFO_LIVE_MERCHANT_ID: MERCHANT,
  WAFFO_LIVE_PRIVATE_KEY: merchantKeys.privateKey,
  WAFFO_LIVE_STORE_ID: STORE,
  WAFFO_LIVE_WEBHOOK_PUBLIC_KEY: webhookKeys.publicKey,
  WAFFO_LIVE_PRODUCTS: JSON.stringify(PRODUCTS),
  WAFFO_LIVE_CHECKOUT: 'on',
};

type Ev = {
  eventId?: string;
  orderId: string;
  orderStatus?: string;
  externalId?: string;
  mode?: string;
  storeId?: string;
  productId?: string;
  billingPeriod?: string;
  periodNumber?: number;
  currentPeriodEnd?: string;
  timestamp?: string;
  meta?: Record<string, unknown>;
};
const envelope = (eventType: string, o: Ev) => ({
  id: o.eventId ?? `${eventType}:${o.orderId}`,
  timestamp: o.timestamp ?? '2099-03-10T08:30:00.000Z',
  eventType,
  eventId: o.eventId ?? `${eventType}:${o.orderId}`,
  storeId: o.storeId ?? STORE,
  mode: o.mode ?? 'prod',
  data: {
    orderId: o.orderId,
    ...(o.orderStatus ? { orderStatus: o.orderStatus } : {}),
    ...(o.externalId ? { orderMerchantExternalId: o.externalId } : {}),
    ...(o.productId ? { productId: o.productId } : {}),
    currency: 'USD',
    orderMetadata: o.meta ?? {},
    ...(o.billingPeriod ? { billingPeriod: o.billingPeriod } : {}),
    ...(o.periodNumber !== undefined ? { periodNumber: o.periodNumber } : {}),
    ...(o.currentPeriodEnd ? { currentPeriodStart: '2099-03-10', currentPeriodEnd: o.currentPeriodEnd } : {}),
  },
});

async function makeHub(extra: Partial<Env> = {}) {
  const env: Env = { DB: d1(), BLOBS: r2(), HUB_ADMIN_TOKEN: 'admin-secret', ...extra };
  const { server, url } = await serve(env);
  after(() => server.close());
  async function addUser(id: string) {
    await seedPerson(env, id, id, `${id}@example.com`);
    await session(env, id, 'login', createHash('sha256').update(tokenOf(id)).digest('hex'));
    await planAsk(env, id, { trial: '2020-01-01T00:00:00.000Z' });
    return (p: string, init: { body?: unknown; token?: string; method?: string } = {}) =>
      fetch(`${url}${p}`, {
        method: init.method ?? (init.body ? 'POST' : 'GET'),
        headers: { authorization: `Bearer ${init.token ?? tokenOf(id)}`, ...(init.body ? { 'content-type': 'application/json' } : {}) },
        body: init.body ? JSON.stringify(init.body) : undefined,
      }).then(async (r) => ({ status: r.status, body: (await r.json()) as any }));
  }
  function deliver(payload: Record<string, unknown>, o: { key?: string; envHeader?: string; to?: string } = {}) {
    const raw = JSON.stringify(payload);
    const t = String(Date.now());
    const v1 = sign('sha256', Buffer.from(`${t}.${raw}`, 'utf8'), o.key ?? webhookKeys.privateKey).toString('base64');
    return fetch(`${url}${o.to ?? '/v1/webhooks/waffo'}`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-waffo-signature': `t=${t},v1=${v1}`,
        'x-waffo-event': String(payload.eventType),
        'x-environment': o.envHeader ?? String(payload.mode),
      },
      body: raw,
    }).then(async (r) => ({ status: r.status, body: (await r.json()) as any }));
  }
  const send = (eventType: string, o: Ev, d?: Parameters<typeof deliver>[1]) => deliver(envelope(eventType, o), d);
  return { env, url, addUser, deliver, send };
}

const plan = async (who: Awaited<ReturnType<Awaited<ReturnType<typeof makeHub>>['addUser']>>) => (await who('/v1/me')).body.plan;

test('live billing is off until its config is complete', async () => {
  const { addUser, send } = await makeHub({ ...LIVE, WAFFO_LIVE_PRIVATE_KEY: undefined });
  const alice = await addUser('user_off1');
  const p = await plan(alice);
  assert.deepEqual([p.plan, p.checkout, p.billing], ['free', undefined, undefined]);
  assert.equal((await alice('/v1/billing/checkout', { body: { plan: 'pro', interval: 'monthly' } })).status, 503);
  assert.equal((await alice('/v1/billing/portal', { body: {} })).status, 503);
  assert.equal((await send('subscription.activated', { orderId: 'ORD_off1' })).status, 503);
  // a products map that leaves one out, or names one twice, is no config
  const half = await makeHub({ ...LIVE, WAFFO_LIVE_PRODUCTS: JSON.stringify({ ...PRODUCTS, studio_yearly: PRODUCTS.pro_yearly }) });
  assert.equal((await (await half.addUser('user_off2'))('/v1/billing/checkout', { body: { plan: 'pro', interval: 'monthly' } })).status, 503);
});

test('checkout opens only with the switch on, and only for listed accounts while a list is set', async () => {
  const closed = await makeHub({ ...LIVE, WAFFO_LIVE_CHECKOUT: 'off' });
  const a = await closed.addUser('user_sw1');
  assert.equal((await plan(a)).checkout, undefined);
  assert.equal((await a('/v1/billing/checkout', { body: { plan: 'pro', interval: 'monthly' } })).status, 403);

  const listed = await makeHub({ ...LIVE, WAFFO_LIVE_ALLOW_USERS: 'user_sw2, user_sw9' });
  const yes = await listed.addUser('user_sw2');
  const no = await listed.addUser('user_sw3');
  assert.equal((await plan(yes)).checkout, true);
  assert.equal((await plan(no)).checkout, undefined);
  assert.equal((await no('/v1/billing/checkout', { body: { plan: 'pro', interval: 'monthly' } })).status, 403);
  assert.equal((await yes('/v1/billing/checkout', { body: { plan: 'pro', interval: 'monthly' }, token: 'admin-secret' })).status, 403);
  assert.equal((await yes('/v1/billing/checkout', { body: { plan: 'team', interval: 'monthly' } })).status, 400);
  assert.equal((await yes('/v1/billing/checkout', { body: { plan: 'pro', interval: 'weekly' } })).status, 400);
  assert.equal((await yes('/v1/billing/checkout', { body: { plan: 'pro', interval: 'monthly' } })).status, 201);
});

test('a live subscription pays for the plan from checkout to its end, each event once', async () => {
  captured.length = 0;
  const { env, addUser, send } = await makeHub(LIVE);
  const alice = await addUser('user_life1');
  const chk = await alice('/v1/billing/checkout', { body: { plan: 'pro', interval: 'monthly', dark_mode: true, language: 'ja' } });
  assert.equal(chk.status, 201);
  assert.deepEqual([chk.body.mode, chk.body.plan, chk.body.interval, chk.body.amount], ['live', 'pro', 'monthly', 12]);
  assert.match(chk.body.checkout_id, /^moga_live_[0-9a-f]{32}$/);
  const sent = captured.at(-1)!;
  assert.equal(sent.signatureValid, true);
  assert.deepEqual([sent.body.productId, sent.body.withTrial, sent.body.language], [PRODUCTS.pro_monthly, false, 'ja-JP']);
  assert.deepEqual(sent.body.metadata, {
    moga_user_id: 'user_life1',
    moga_plan: 'pro',
    moga_interval: 'monthly',
    moga_product_id: PRODUCTS.pro_monthly,
    moga_store_id: STORE,
    moga_env: 'live',
  });
  assert.equal((await plan(alice)).plan, 'free', 'nothing changes before Waffo says it is paid');

  const base = { orderId: 'ORD_life1', externalId: chk.body.checkout_id, billingPeriod: 'monthly', meta: { moga_user_id: 'user_life1', moga_env: 'live' } };
  // receipts are acknowledged and change nothing
  assert.equal((await send('order.completed', base)).body.outcome, 'ignored');
  const on = await send('subscription.activated', { ...base, orderStatus: 'active', periodNumber: 1, currentPeriodEnd: '2099-04-10' });
  assert.deepEqual([on.status, on.body.outcome, on.body.plan], [200, 'applied', 'pro']);
  assert.equal(
    (await send('subscription.activated', { ...base, orderStatus: 'active', periodNumber: 1, currentPeriodEnd: '2099-04-10' })).body.outcome,
    'duplicate',
  );
  let p = await plan(alice);
  assert.deepEqual(
    [p.plan, p.state, p.until, p.billing.mode, p.billing.status, p.checkout],
    ['pro', 'active', '2099-04-10T23:59:59.999Z', 'live', 'active', undefined],
  );
  assert.equal((await alice('/v1/billing/checkout', { body: { plan: 'studio', interval: 'monthly' } })).status, 409, 'one subscription at a time');

  const renewed = await send('subscription.renewed', { ...base, eventId: 'ev_r2', orderStatus: 'active', periodNumber: 2, currentPeriodEnd: '2099-05-10' });
  assert.equal(renewed.body.outcome, 'applied');
  // an older renewal delivered late changes nothing
  assert.equal(
    (await send('subscription.renewed', { ...base, eventId: 'ev_r1', orderStatus: 'active', periodNumber: 1, currentPeriodEnd: '2099-04-10' })).body.outcome,
    'stale',
  );
  assert.equal((await plan(alice)).until, '2099-05-10T23:59:59.999Z');

  // cancelling: the Hub asks Waffo, which answers with canceling and, at the period's end, canceled
  const cancel = await alice('/v1/billing/cancel', { body: {} });
  assert.deepEqual([cancel.status, cancel.body.until], [200, '2099-05-10T23:59:59.999Z']);
  assert.deepEqual([captured.at(-1)!.path, captured.at(-1)!.body.orderId], ['/v1/actions/subscription-order/cancel-order', 'ORD_life1']);
  await send('subscription.canceling', { ...base, orderStatus: 'canceling', timestamp: '2099-03-20T00:00:00.000Z' });
  p = await plan(alice);
  assert.deepEqual([p.plan, p.state, p.billing.status], ['pro', 'canceling', 'canceling']);
  assert.equal((await alice('/v1/billing/cancel', { body: {} })).status, 409);
  const portal = await alice('/v1/billing/portal', { body: {} });
  assert.equal(portal.body.portal_url, 'https://portal.waffo.ai/moga#token=tok_fixture');
  assert.equal(captured.at(-1)!.body.buyerIdentity, 'user_life1@example.com');

  await send('subscription.canceled', { ...base, orderStatus: 'canceled', timestamp: '2099-05-11T00:00:00.000Z' });
  p = await plan(alice);
  assert.deepEqual([p.plan, p.billing.status, p.checkout], ['free', 'canceled', true]);
  // a late event never brings a canceled order back
  assert.equal((await send('subscription.uncanceled', { ...base, orderStatus: 'active', timestamp: '2099-05-12T00:00:00.000Z' })).body.outcome, 'stale');
  assert.equal((await plan(alice)).plan, 'free');
  const rows = await env.DB.prepare(`SELECT outcome FROM billing_live_events WHERE order_id = 'ORD_life1' ORDER BY received_at`).all<{ outcome: string }>();
  assert.ok(rows.results.length >= 6);
  assert.equal(
    (await env.DB.prepare(`SELECT status FROM billing_live_checkouts WHERE order_id = 'ORD_life1'`).first<{ status: string }>())?.status,
    'canceled',
  );
});

test('a full refund ends the plan at once and cancels the renewal at Waffo; a partial one changes nothing', async () => {
  captured.length = 0;
  const { env, addUser, send, deliver } = await makeHub(LIVE);
  const bob = await addUser('user_ref1');
  const chk = await bob('/v1/billing/checkout', { body: { plan: 'plus', interval: 'monthly' } });
  const base = { orderId: 'ORD_ref1', externalId: chk.body.checkout_id, billingPeriod: 'monthly', meta: { moga_user_id: 'user_ref1', moga_env: 'live' } };
  await send('subscription.activated', { ...base, orderStatus: 'active', periodNumber: 1, currentPeriodEnd: '2099-04-10' });
  assert.equal((await plan(bob)).plan, 'plus');
  const refund = (eventId: string, refundedAmount: string, timestamp: string) => {
    const e = envelope('refund.succeeded', { ...base, eventId, timestamp });
    Object.assign(e.data, { refundStatus: 'succeeded', refundedAmount, originalChargedAmount: '6.00', paymentId: 'PAY_ref1' });
    return deliver(e);
  };
  // a partial refund is left to MOGA: the plan stays and nothing is cancelled
  assert.equal((await refund('REF_part1', '2.00', '2099-03-12T00:00:00.000Z')).body.outcome, 'unhandled');
  assert.equal((await plan(bob)).plan, 'plus');
  assert.ok(!captured.some((c) => c.path.endsWith('/cancel-order')));

  const full = await refund('REF_full1', '6.00', '2099-03-13T00:00:00.000Z');
  assert.deepEqual([full.status, full.body.outcome, full.body.status], [200, 'refunded', 'canceled']);
  const p = await plan(bob);
  assert.deepEqual([p.plan, p.billing.status, p.checkout], ['free', 'canceled', true]);
  assert.deepEqual([captured.at(-1)!.path, captured.at(-1)!.body.orderId], ['/v1/actions/subscription-order/cancel-order', 'ORD_ref1']);
  // Waffo's retry changes nothing and cancels nothing twice
  const n = captured.length;
  assert.equal((await refund('REF_full1', '6.00', '2099-03-13T00:00:00.000Z')).body.outcome, 'stale');
  assert.equal(captured.length, n);
  // Waffo's own canceling and canceled news that follow never bring the plan back
  assert.equal((await send('subscription.canceling', { ...base, orderStatus: 'canceling', timestamp: '2099-03-14T00:00:00.000Z' })).body.outcome, 'stale');
  await send('subscription.canceled', { ...base, orderStatus: 'canceled', timestamp: '2099-04-11T00:00:00.000Z' });
  assert.equal((await plan(bob)).plan, 'free');
  assert.equal((await env.DB.prepare(`SELECT status FROM billing_live_checkouts WHERE order_id = 'ORD_ref1'`).first<{ status: string }>())?.status, 'canceled');
});

test('the webhook refuses what it cannot verify or bind', async () => {
  const { addUser, send, deliver } = await makeHub(LIVE);
  const alice = await addUser('user_sec1');
  const chk = await alice('/v1/billing/checkout', { body: { plan: 'plus', interval: 'yearly' } });
  const ok = { orderId: 'ORD_sec1', externalId: chk.body.checkout_id, orderStatus: 'active', periodNumber: 1, currentPeriodEnd: '2100-03-10' };
  assert.equal((await send('subscription.activated', ok, { key: foreignKeys.privateKey })).status, 401);
  assert.equal((await send('subscription.activated', { ...ok, mode: 'test' })).status, 403, 'a Test Mode event is not live');
  assert.equal((await send('subscription.activated', ok, { envHeader: 'test' })).status, 403);
  assert.equal((await send('subscription.activated', { ...ok, storeId: 'STO_foreign01' })).status, 403);
  assert.equal((await send('subscription.activated', { ...ok, externalId: undefined, orderId: 'ORD_unbound' })).status, 403);
  assert.equal((await send('subscription.activated', { ...ok, externalId: 'moga_live_forged' })).status, 403);
  assert.equal((await send('subscription.activated', { ...ok, productId: PRODUCTS.studio_yearly })).status, 403);
  assert.equal((await send('subscription.activated', { ...ok, billingPeriod: 'monthly' })).status, 403);
  assert.equal((await send('subscription.activated', { ...ok, meta: { moga_user_id: 'user_other' } })).status, 403);
  assert.equal((await send('subscription.activated', { ...ok, meta: { moga_env: 'test' } })).status, 403);
  assert.equal((await send('subscription.activated', { ...ok, orderStatus: 'canceled' })).status, 400);
  assert.equal((await send('subscription.activated', { ...ok, currentPeriodEnd: undefined })).status, 400);
  // a Test Mode delivery to the test route never reaches a live order
  assert.equal((await deliver(envelope('subscription.activated', { ...ok, mode: 'test' }), { to: '/v1/webhooks/waffo/test' })).status, 503);
  assert.equal((await plan(alice)).plan, 'free');
  // refunds and changes made outside MOGA are acknowledged and recorded for MOGA to act on
  assert.equal((await send('refund.succeeded', { orderId: 'ORD_sec1' })).body.outcome, 'unhandled');
  assert.equal((await send('subscription.plan_changed', { ...ok, eventId: 'ev_pc' })).body.outcome, 'unhandled');
  // the bound order, once verified, sticks to its checkout
  assert.equal((await send('subscription.activated', ok)).body.outcome, 'applied');
  assert.equal((await send('subscription.renewed', { ...ok, orderId: 'ORD_other', eventId: 'ev_x' })).status, 403);
  assert.equal((await plan(alice)).plan, 'plus');
});

test('closing sales keeps what was sold working; a test Hub rehearses with mode test', async () => {
  const { env, addUser, send } = await makeHub({ ...LIVE, WAFFO_LIVE_ENV: 'test' });
  const alice = await addUser('user_uat1');
  const chk = await alice('/v1/billing/checkout', { body: { plan: 'studio', interval: 'monthly' } });
  const ok = { orderId: 'ORD_uat1', externalId: chk.body.checkout_id, orderStatus: 'active', periodNumber: 1, currentPeriodEnd: '2099-04-10' };
  assert.equal((await send('subscription.activated', ok)).status, 403, 'a prod event on a test Hub');
  env.WAFFO_LIVE_CHECKOUT = 'off';
  assert.equal((await send('subscription.activated', { ...ok, mode: 'test' })).body.outcome, 'applied');
  assert.equal((await plan(alice)).plan, 'studio');
  assert.equal((await alice('/v1/billing/portal', { body: {} })).status, 200);
  assert.equal((await alice('/v1/billing/cancel', { body: {} })).status, 200);
  assert.equal((await alice('/v1/billing/checkout', { body: { plan: 'plus', interval: 'monthly' } })).status, 403);
});

test('a test Hub borrows its Test Mode credentials; a prod Hub never does', async () => {
  const test_ = {
    WAFFO_TEST_API: waffoUrl,
    WAFFO_TEST_MERCHANT_ID: MERCHANT,
    WAFFO_TEST_PRIVATE_KEY: merchantKeys.privateKey,
    WAFFO_TEST_STORE_ID: STORE,
    WAFFO_TEST_WEBHOOK_PUBLIC_KEY: webhookKeys.publicKey,
    WAFFO_TEST_PRODUCTS: JSON.stringify(PRODUCTS),
    WAFFO_LIVE_CHECKOUT: 'on',
  };
  const uat = await makeHub({ ...test_, WAFFO_LIVE_ENV: 'test' });
  const a = await uat.addUser('user_borrow1');
  const chk = await a('/v1/billing/checkout', { body: { plan: 'plus', interval: 'monthly' } });
  assert.equal(chk.status, 201);
  assert.match(chk.body.checkout_id, /^moga_live_/);
  const on = await uat.send('subscription.activated', {
    mode: 'test',
    orderId: 'ORD_b1',
    externalId: chk.body.checkout_id,
    orderStatus: 'active',
    currentPeriodEnd: '2099-04-10',
  });
  assert.equal(on.body.outcome, 'applied');
  assert.equal((await plan(a)).billing.mode, 'live');
  const prod = await makeHub(test_);
  assert.equal((await (await prod.addUser('user_borrow2'))('/v1/billing/checkout', { body: { plan: 'plus', interval: 'monthly' } })).status, 503);
});

test('the higher of a plan set by hand and a live subscription counts; Test Mode never touches either', async () => {
  const { env, addUser, send } = await makeHub({ ...LIVE, WAFFO_TEST_MODE: '1' });
  const alice = await addUser('user_mix1');
  await planAsk(env, 'user_mix1', { plan: 'pro', until: null });
  const chk = await alice('/v1/billing/checkout', { body: { plan: 'plus', interval: 'monthly' } });
  assert.equal(chk.status, 201, 'a person on a plan MOGA set may still subscribe');
  await send('subscription.activated', { orderId: 'ORD_mix1', externalId: chk.body.checkout_id, orderStatus: 'active', currentPeriodEnd: '2099-04-10' });
  let p = await plan(alice);
  assert.deepEqual([p.plan, p.until, p.billing.mode, p.billing.plan, p.test_checkout], ['pro', null, 'live', 'plus', undefined]);
  await planAsk(env, 'user_mix1', { plan: 'free' });
  p = await plan(alice);
  assert.deepEqual([p.plan, p.billing.mode, p.test_checkout], ['plus', 'live', undefined]);
});

test('a failed renewal keeps the plan for GRACE_DAYS after the period; a cancelled one ends with it', () => {
  const sub = (o: Partial<SubscriptionRecord>): SubscriptionRecord => ({
    mode: 'live',
    provider: 'waffo',
    storeId: STORE,
    orderId: 'ORD_g',
    externalId: 'moga_live_g',
    productId: PRODUCTS.pro_monthly,
    plan: 'pro',
    interval: 'monthly',
    status: 'active',
    periodNumber: 1,
    periodStart: null,
    periodEnd: '2099-04-10T23:59:59.999Z',
    canceledAt: null,
    lastEventAt: '',
    lastEventType: '',
    updatedAt: '',
    ...o,
  });
  const at = (iso: string, s: SubscriptionRecord) => personPlan(null, iso, { liveSub: s, checkout: true });
  assert.deepEqual(
    [at('2099-04-12T00:00:00.000Z', sub({ status: 'past_due' })).plan, at('2099-04-12T00:00:00.000Z', sub({ status: 'past_due' })).state],
    ['pro', 'past_due'],
  );
  assert.equal(at('2099-04-12T00:00:00.000Z', sub({})).billing?.status, 'past_due', 'a renewal whose news is late');
  assert.equal(at('2099-04-18T00:00:00.000Z', sub({ status: 'past_due' })).plan, 'free');
  assert.equal(at('2099-04-11T00:00:00.000Z', sub({ status: 'canceling' })).plan, 'free');
  assert.equal(at('2099-04-11T00:00:00.000Z', sub({ status: 'canceling' })).checkout, true);
  assert.equal(at('2099-04-01T00:00:00.000Z', sub({ mode: 'test' })).plan, 'free', 'a Test Mode record never pays for a plan here');
});

test('hub_checkout, hub_cancel_plan and hub_billing_portal run through registry.run and are not agent tools', async () => {
  const { url, addUser, send } = await makeHub(LIVE);
  await addUser('user_op1');
  const ts = toolset(registry.operations.map((o) => ({ name: o.name, description: o.description, inputSchema: o.input })));
  for (const n of ['hub_checkout', 'hub_cancel_plan', 'hub_billing_portal']) {
    assert.ok(
      registry.operations.some((o) => o.name === n),
      n,
    );
    assert.equal(ts.has(n), false, `${n} is the person's`);
  }
  const prev = { home: process.env.MOGA_HOME, url: process.env.MOGA_HUB_URL, tok: process.env.MOGA_HUB_TOKEN };
  after(() => {
    for (const [k, v] of [
      ['MOGA_HOME', prev.home],
      ['MOGA_HUB_URL', prev.url],
      ['MOGA_HUB_TOKEN', prev.tok],
    ] as const) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  });
  process.env.MOGA_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-billing-live-'));
  process.env.MOGA_HUB_URL = url;
  delete process.env.MOGA_HUB_TOKEN;
  fs.writeFileSync(
    path.join(process.env.MOGA_HOME, 'hub.json'),
    JSON.stringify({ hub: url, token: tokenOf('user_op1'), user: { id: 'user_op1', name: 'Op' } }),
  );
  const ctx = createContext(tmpProject());
  const run = (name: string, input: Record<string, unknown> = {}): Promise<any> => registry.run(name, input, ctx);

  assert.equal((await run('hub_me')).user.plan.checkout, true);
  const chk = await run('hub_checkout', { plan: 'pro', interval: 'yearly' });
  assert.deepEqual([chk.mode, chk.amount], ['live', 120]);
  await send('subscription.activated', { orderId: 'ORD_op1', externalId: chk.checkout_id, orderStatus: 'active', currentPeriodEnd: '2100-03-10' });
  assert.deepEqual([(await run('hub_me')).user.plan.plan, (await run('hub_me')).user.plan.billing.interval], ['pro', 'yearly']);
  assert.match((await run('hub_billing_portal')).portal_url, /^https:\/\/portal\.waffo\.ai\//);
  assert.equal((await run('hub_cancel_plan')).canceling, true);
});

test('each payment is compared with the price quoted; one that is off is recorded, told once, and changes no plan', async () => {
  const mail: { to: string; subject: string; text: string }[] = [];
  const { env, addUser, send, deliver } = await makeHub({ ...LIVE, STAFF_EMAIL: 'staff@example.com', MAIL: { send: async (m) => void mail.push(m) } });
  const alice = await addUser('user_pay1');
  const chk = await alice('/v1/billing/checkout', { body: { plan: 'pro', interval: 'monthly' } });
  const base = { orderId: 'ORD_pay1', externalId: chk.body.checkout_id };
  let n = 0;
  const pay = async (data: Record<string, unknown>, eventId = `PAY_${++n}`) => {
    const e = envelope('subscription.payment_succeeded', { ...base, eventId });
    Object.assign(e.data, { paymentId: eventId, paymentStatus: 'succeeded' }, data);
    const before = mail.length;
    const r = await deliver(e);
    assert.equal(r.status, 200);
    return [r.body.outcome, mail.length - before];
  };
  const list = (total: string, more: Record<string, unknown> = {}) => ({ total, subtotal: '12.00', taxAmount: '0.00', taxRate: 0, ...more });
  const quiet = ['paid', 0];
  const told = ['amount_mismatch', 1];

  // Waffo sends the first payment and the activation in either order
  assert.deepEqual(await pay({ chargedAmount: '12.00', listPrice: list('12.00', { listTotal: '12.00', discountAmount: '0.00' }) }), quiet);
  await send('subscription.activated', { ...base, orderStatus: 'active', periodNumber: 1, currentPeriodEnd: '2099-04-10' });

  assert.deepEqual(await pay({ chargedAmount: '12.00' }), quiet, 'no list price, the exact amount');
  assert.deepEqual(await pay({ chargedAmount: '12.99', listPrice: list('12.99', { taxAmount: '0.99', taxRate: 8.25 }) }), quiet, 'tax added');
  assert.deepEqual(
    await pay({ chargedAmount: '12.00', listPrice: list('12.00', { subtotal: '10.91', taxAmount: '1.09', taxRate: 10 }) }),
    quiet,
    'tax included',
  );
  assert.deepEqual(
    await pay({ chargedAmount: '6.60', listPrice: list('6.60', { taxAmount: '0.60', taxRate: 10, listTotal: '13.20', discountAmount: '6.60' }) }),
    quiet,
    'a coupon, with tax added',
  );

  assert.deepEqual(await pay({ chargedAmount: '1.00', listPrice: list('12.00') }, 'PAY_low'), told, 'less than Waffo expected');
  assert.deepEqual(await pay({ chargedAmount: '1.00', listPrice: list('12.00') }, 'PAY_low'), ['duplicate', 0], 'delivered again');
  assert.deepEqual(await pay({ chargedAmount: '24.00', listPrice: list('12.00') }), told, 'more');
  assert.deepEqual(await pay({ chargedAmount: '0.00', listPrice: list('12.00') }), told, 'nothing');
  assert.deepEqual(await pay({ listPrice: list('12.00') }), told, 'no charged amount');
  assert.deepEqual(await pay({ chargedAmount: '6.00', listPrice: list('6.00', { subtotal: '6.00' }) }), told, 'the product is priced wrong');
  assert.deepEqual(await pay({ chargedAmount: '50.00', listPrice: list('50.00') }), told, 'more than its tax explains');
  assert.deepEqual(await pay({ chargedAmount: '12.00', currency: 'EUR', listPrice: list('12.00') }), told, 'another currency');

  const row = await env.DB.prepare(`SELECT user_id, price, expected, charged FROM billing_live_events WHERE event_id = 'PAY_low'`).first();
  assert.deepEqual({ ...row }, { user_id: 'user_pay1', price: '12.00', expected: '12.00', charged: '1.00' });
  assert.equal(mail[0].to, 'staff@example.com');
  for (const said of ['ORD_pay1', 'PAY_low', 'user_pay1', '12.00', '1.00']) assert.ok(mail[0].text.includes(said), said);
  assert.ok(!mail[0].text.includes('user_pay1@example.com'));
  const p = await plan(alice);
  assert.deepEqual([p.plan, p.billing.status, p.until], ['pro', 'active', '2099-04-10T23:59:59.999Z']);

  // a renewal is compared with what its own checkout quoted, whatever the plan costs now
  await env.DB.prepare(`UPDATE billing_live_checkouts SET price = '9.00' WHERE order_id = 'ORD_pay1'`).run();
  assert.deepEqual(await pay({ periodNumber: 2, chargedAmount: '9.00', listPrice: list('9.00', { subtotal: '9.00' }) }), quiet);
  assert.deepEqual(await pay({ periodNumber: 3, chargedAmount: '12.00', listPrice: list('12.00') }), told);

  // an order that is no checkout's stays a receipt
  assert.equal((await send('subscription.payment_succeeded', { orderId: 'ORD_nobody', eventId: 'PAY_nobody' })).body.outcome, 'ignored');
});

test('a payment that is off is kept when its email cannot be sent', async (t) => {
  t.mock.method(console, 'error', () => {});
  const failing: Partial<Env> = { STAFF_EMAIL: 'staff@example.com', MAIL: { send: () => Promise.reject(new Error('not verified')) } };
  for (const [i, extra] of [failing, {}].entries()) {
    const { env, addUser, deliver } = await makeHub({ ...LIVE, ...extra });
    const who = await addUser(`user_mail${i}`);
    const chk = await who('/v1/billing/checkout', { body: { plan: 'plus', interval: 'yearly' } });
    const e = envelope('subscription.payment_succeeded', { orderId: `ORD_mail${i}`, externalId: chk.body.checkout_id });
    Object.assign(e.data, { chargedAmount: '6.00' });
    assert.deepEqual([(await deliver(e)).status, (await deliver(e)).body.outcome], [200, 'duplicate']);
    const row = await env.DB.prepare(`SELECT outcome, price FROM billing_live_events WHERE order_id = ?`).bind(`ORD_mail${i}`).first();
    assert.deepEqual({ ...row }, { outcome: 'amount_mismatch', price: '60.00' });
  }
});

test('monkey: payments among a subscription’s events, in any order, again and at once, never move the plan and are told once', async () => {
  for (let seed = 1; seed <= 12; seed++) {
    let s = seed;
    const rand = (n: number) => (s = (s * 48271) % 2147483647) % n; // the same walk for the same seed
    const mail: string[] = [];
    // two Hubs hear the same subscription in the same order; only the first hears of payments
    const paid = await makeHub({ ...LIVE, STAFF_EMAIL: 'staff@example.com', MAIL: { send: async (m) => void mail.push(m.text) } });
    const bare = await makeHub(LIVE);
    const id = `user_monkey${seed}`;
    const people = [await paid.addUser(id), await bare.addUser(id)];
    const orderId = `ORD_monkey${seed}`;
    const ext = await Promise.all(people.map(async (p) => (await p('/v1/billing/checkout', { body: { plan: 'plus', interval: 'monthly' } })).body.checkout_id));
    const month = (n: number) => `2099-${String(3 + n).padStart(2, '0')}-10`;
    const news = [
      ...[1, 2, 3].map((n) => ({
        type: n === 1 ? 'subscription.activated' : 'subscription.renewed',
        o: { orderStatus: 'active', periodNumber: n, currentPeriodEnd: month(n + 1), timestamp: `${month(n)}T08:00:00.000Z`, eventId: `sub_${n}` },
      })),
      { type: 'subscription.past_due', o: { orderStatus: 'past_due', timestamp: `${month(2)}T07:00:00.000Z`, eventId: 'due_2' } },
      { type: 'subscription.canceling', o: { orderStatus: 'canceling', timestamp: `${month(3)}T09:00:00.000Z`, eventId: 'going' } },
      ...(rand(2) ? [{ type: 'subscription.canceled', o: { orderStatus: 'canceled', timestamp: `${month(4)}T09:00:00.000Z`, eventId: 'gone' } }] : []),
    ];
    // Plus is 6.00, with no tax or 10% added: a charge is right when it is what its tax makes it
    const payments = Array.from({ length: 6 }, (_, i) => {
      const taxed = rand(2) === 1;
      const total = taxed ? '6.60' : '6.00';
      const charged = ['6.00', '6.60', '0.00', '12.00', undefined][rand(5)];
      const e = envelope('subscription.payment_succeeded', { orderId, externalId: ext[0], eventId: `PAY_${seed}_${i}` });
      const listPrice = { total, subtotal: '6.00', taxAmount: taxed ? '0.60' : '0.00', taxRate: taxed ? 10 : 0 };
      Object.assign(e.data, { listPrice, ...(charged ? { chargedAmount: charged } : {}) });
      return { e, off: charged !== total };
    });
    // everything comes at least once, in any order, with some of it again
    const walk = [...news, ...payments];
    for (let i = 0; i < 8; i++) walk.push(walk[rand(walk.length)]);
    for (let i = walk.length - 1; i > 0; i--) {
      const j = rand(i + 1);
      [walk[i], walk[j]] = [walk[j], walk[i]];
    }
    for (const step of walk) {
      if ('type' in step) {
        const [a, b] = await Promise.all([
          paid.send(step.type, { orderId, externalId: ext[0], ...step.o }),
          bare.send(step.type, { orderId, externalId: ext[1], ...step.o }),
        ]);
        assert.deepEqual([a.status, a.body.outcome], [b.status, b.body.outcome], `seed ${seed}`);
      } else {
        const twice = await Promise.all(Array.from({ length: 1 + rand(2) }, () => paid.deliver(step.e)));
        assert.ok(
          twice.every((r) => r.status === 200),
          `seed ${seed}`,
        );
      }
      const [a, b] = await Promise.all(people.map(plan));
      for (const k of ['plan', 'state', 'until', 'checkout']) assert.deepEqual(a[k], b[k], `seed ${seed}: ${k}`);
      assert.equal(a.billing?.status, b.billing?.status, `seed ${seed}`);
    }
    const kept = await paid.env.DB.prepare(`SELECT event_id, outcome FROM billing_live_events WHERE event_type = 'subscription.payment_succeeded'`).all<{
      event_id: string;
      outcome: string;
    }>();
    assert.deepEqual(
      Object.fromEntries(kept.results.map((r) => [r.event_id, r.outcome])),
      Object.fromEntries(payments.map((p) => [p.e.eventId, p.off ? 'amount_mismatch' : 'paid'])),
      `seed ${seed}`,
    );
    for (const p of payments) assert.equal(mail.filter((m) => m.includes(p.e.eventId)).length, p.off ? 1 : 0, `seed ${seed}: ${p.e.eventId}`);
  }
});
