// Waffo Pancake Test Mode billing (hub/billing.ts, hub/plans.ts, hub/space.ts, ops/hub-billing.ts):
// verifies raw-body RSA-SHA256 webhook signatures, outbound API Key signing, server-side Hub user identity binding,
// test/prod isolation, duplicate deliveries, distinct renewals, stale/out-of-order updates, canceling vs canceled vs
// natural expiry, and operation-first access through hub_test_checkout and hub_me.
// Uses ephemeral in-memory RSA keys and synthetic fixture IDs (no real credentials or vendor IDs).
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash, generateKeyPairSync, sign, verify } from 'node:crypto';
import type { Env } from '../hub/worker.ts';
import { d1, r2, serve } from '../hub/local.ts';
import { devicesOf, personPlan, planOf } from '../hub/plans.ts';
import { planAsk, session } from '../hub/space.ts';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { toolset } from '../agent/toolset.ts';
import { tmpProject } from './helpers.ts';

const GB = 1024 ** 3;
const rsa = () =>
  generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });
const merchantKeys = rsa();
const webhookKeys = rsa();
const foreignKeys = rsa();

const TEST_MERCHANT_ID = 'MER_fixtureMerchant01';
const TEST_STORE_ID = 'STO_fixtureStore01';
const TEST_PRODUCTS = {
  plus_monthly: 'PROD_fixturePlusMonthly01',
  plus_yearly: 'PROD_fixturePlusYearly01',
  pro_monthly: 'PROD_fixtureProMonthly01',
  pro_yearly: 'PROD_fixtureProYearly01',
  studio_monthly: 'PROD_fixtureStudioMonthly01',
  studio_yearly: 'PROD_fixtureStudioYearly01',
};

type Captured = { path: string; headers: http.IncomingHttpHeaders; body: Record<string, unknown>; signatureValid: boolean };
const captured: Captured[] = [];
let sessionSeq = 0;

// Local stand-in for Waffo Pancake's POST /v1/actions/checkout/create-session verifying RSA-SHA256 API Key signatures.
const fakeWaffo = http.createServer(async (req, res) => {
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  const raw = Buffer.concat(chunks).toString('utf8');
  const u = new URL(req.url!, 'http://127.0.0.1');
  const ts = String(req.headers['x-timestamp'] ?? '');
  const sig = String(req.headers['x-signature'] ?? '');
  const bodyHash = createHash('sha256').update(raw, 'utf8').digest('base64');
  const canonical = `${(req.method ?? 'POST').toUpperCase()}\n${u.pathname}\n${ts}\n${bodyHash}`;
  const signatureValid =
    req.headers['x-merchant-id'] === TEST_MERCHANT_ID &&
    /^\d+$/.test(ts) &&
    verify('sha256', Buffer.from(canonical, 'utf8'), merchantKeys.publicKey, Buffer.from(sig, 'base64'));
  captured.push({ path: u.pathname, headers: req.headers, body: JSON.parse(raw || '{}') as Record<string, unknown>, signatureValid });
  if (!signatureValid)
    return void res.writeHead(401, { 'content-type': 'application/json' }).end(JSON.stringify({ errors: [{ message: 'Invalid signature' }] }));
  const sid = `cs_fixture_${++sessionSeq}`;
  res
    .writeHead(200, { 'content-type': 'application/json' })
    .end(
      JSON.stringify({ data: { sessionId: sid, checkoutUrl: `https://checkout.waffo.ai/moga-test/checkout/${sid}`, expiresAt: '2099-01-01T00:00:00.000Z' } }),
    );
});
await new Promise<void>((r) => fakeWaffo.listen(0, '127.0.0.1', r));
after(() => fakeWaffo.close());
const waffoUrl = `http://127.0.0.1:${(fakeWaffo.address() as { port: number }).port}`;

const tokenOf = (id: string) => `mh_${id}.${createHash('sha256').update(id).digest('hex')}`;

type SubOpts = {
  eventId?: string;
  orderId: string;
  orderStatus?: string;
  externalId?: string;
  mode?: string;
  storeId?: string;
  currency?: string;
  billingPeriod?: string;
  periodNumber?: number;
  currentPeriodStart?: string;
  currentPeriodEnd?: string;
  canceledAt?: string;
  timestamp?: string;
  orderMetadata?: Record<string, unknown>;
};

const subEnvelope = (eventType: string, o: SubOpts) => ({
  id: o.eventId ?? o.orderId,
  timestamp: o.timestamp ?? '2099-03-10T08:30:00.000Z',
  eventType,
  eventId: o.eventId ?? o.orderId,
  storeId: o.storeId ?? TEST_STORE_ID,
  storeName: 'MOGA Test Store',
  mode: o.mode ?? 'test',
  data: {
    orderId: o.orderId,
    ...(o.orderStatus !== undefined ? { orderStatus: o.orderStatus } : {}),
    buyerEmail: 'buyer@example.com',
    currency: o.currency ?? 'USD',
    orderMetadata: o.orderMetadata ?? {},
    productMetadata: {},
    ...(o.externalId !== undefined ? { orderMerchantExternalId: o.externalId } : {}),
    productName: 'Fixture Plan',
    ...(o.periodNumber !== undefined ? { periodNumber: o.periodNumber } : {}),
    ...(o.billingPeriod !== undefined ? { billingPeriod: o.billingPeriod } : {}),
    ...(o.currentPeriodStart !== undefined ? { currentPeriodStart: o.currentPeriodStart } : {}),
    ...(o.currentPeriodEnd !== undefined ? { currentPeriodEnd: o.currentPeriodEnd } : {}),
    ...(o.canceledAt !== undefined ? { canceledAt: o.canceledAt } : {}),
  },
});

async function makeHub(extra: Partial<Env> = {}) {
  const env: Env = {
    DB: d1(),
    BLOBS: r2(),
    HUB_ADMIN_TOKEN: 'admin-secret',
    WAFFO_TEST_MODE: '1',
    WAFFO_TEST_API: waffoUrl,
    WAFFO_TEST_MERCHANT_ID: TEST_MERCHANT_ID,
    WAFFO_TEST_PRIVATE_KEY: merchantKeys.privateKey,
    WAFFO_TEST_STORE_ID: TEST_STORE_ID,
    WAFFO_TEST_WEBHOOK_PUBLIC_KEY: webhookKeys.publicKey,
    WAFFO_TEST_PRODUCTS: JSON.stringify(TEST_PRODUCTS),
    ...extra,
  };
  const { server, url } = await serve(env);
  after(() => server.close());

  async function addUser(id: string, name: string, o: { expiredTrial?: boolean } = {}) {
    await env.DB.prepare(`INSERT INTO users (id, name, email, created_at, updated_at) VALUES (?, ?, ?, '', '')`).bind(id, name, `${id}@example.com`).run();
    await session(env, id, 'login', createHash('sha256').update(tokenOf(id)).digest('hex'));
    if (o.expiredTrial) await planAsk(env, id, { trial: '2020-01-01T00:00:00.000Z' });
    return (p: string, init: { method?: string; body?: unknown; token?: string } = {}) =>
      fetch(`${url}${p}`, {
        method: init.method ?? (init.body ? 'POST' : 'GET'),
        headers: { authorization: `Bearer ${init.token ?? tokenOf(id)}`, ...(init.body ? { 'content-type': 'application/json' } : {}) },
        body: init.body ? JSON.stringify(init.body) : undefined,
      }).then(async (r) => ({ status: r.status, body: (await r.json()) as any }));
  }

  function signEvent(
    payload: Record<string, unknown>,
    o: { privateKey?: string; atMs?: number; rawBody?: string; envHeader?: string; eventHeader?: string; signatureOverride?: string } = {},
  ) {
    const raw = o.rawBody ?? JSON.stringify(payload);
    const t = String(o.atMs ?? Date.now());
    const v1 = sign('sha256', Buffer.from(`${t}.${raw}`, 'utf8'), o.privateKey ?? webhookKeys.privateKey).toString('base64');
    return fetch(`${url}/v1/webhooks/waffo/test`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-waffo-signature': o.signatureOverride ?? `t=${t},v1=${v1}`,
        'x-waffo-event': o.eventHeader ?? String(payload.eventType ?? ''),
        'x-environment': o.envHeader ?? 'test',
      },
      body: raw,
    }).then(async (r) => ({ status: r.status, body: (await r.json()) as any }));
  }

  const sendSub = (eventType: string, o: SubOpts, sigOpts?: Parameters<typeof signEvent>[1]) => signEvent(subEnvelope(eventType, o), sigOpts);
  return { env, url, addUser, signEvent, sendSub };
}

test('test billing stays completely off on a production Hub without WAFFO_TEST_MODE', async () => {
  const { url, addUser, sendSub } = await makeHub({ WAFFO_TEST_MODE: undefined });
  const alice = await addUser('user_prod1', 'Alice', { expiredTrial: true });

  const me = await alice('/v1/me');
  assert.equal(me.status, 200);
  assert.deepEqual([me.body.plan.plan, me.body.plan.test_checkout, me.body.plan.billing], ['free', undefined, undefined]);
  assert.equal((await alice('/v1/billing/test/checkout', { body: { plan: 'pro', interval: 'monthly' } })).status, 503);
  assert.equal((await sendSub('subscription.activated', { orderId: 'ORD_1', orderStatus: 'active', currentPeriodEnd: '2099-04-10' })).status, 503);
  assert.equal((await fetch(`${url}/v1/billing/test/checkout`, { method: 'POST' })).status, 503);
});

test('outbound checkout signs with API Key RSA-SHA256, disables Pancake trial, binds Hub identity, and validates inputs', async () => {
  captured.length = 0;
  const { addUser } = await makeHub();
  const alice = await addUser('user_chk1', 'Alice', { expiredTrial: true });

  assert.equal((await alice('/v1/me')).body.plan.test_checkout, true);
  assert.equal((await alice('/v1/billing/test/checkout', { body: { plan: 'team', interval: 'monthly' } })).status, 400);
  assert.equal((await alice('/v1/billing/test/checkout', { body: { plan: 'plus', interval: 'weekly' } })).status, 400);
  assert.equal(
    (await alice('/v1/billing/test/checkout', { body: { plan: 'plus', interval: 'monthly', success_url: 'http://insecure.example/done' } })).status,
    400,
  );
  assert.equal((await alice('/v1/billing/test/checkout', { body: { plan: 'plus', interval: 'monthly' }, token: 'admin-secret' })).status, 403);

  const res = await alice('/v1/billing/test/checkout', {
    body: { plan: 'pro', interval: 'monthly', success_url: 'https://app.trymoga.app/billing/done', dark_mode: true, language: 'zh' },
  });
  assert.equal(res.status, 201);
  assert.deepEqual([res.body.mode, res.body.plan, res.body.interval, res.body.currency, res.body.amount], ['test', 'pro', 'monthly', 'USD', 12]);
  assert.match(res.body.checkout_id, /^moga_test_[0-9a-f]{32}$/);
  assert.match(res.body.checkout_url, /^https:\/\/checkout\.waffo\.ai\//);
  assert.deepEqual([res.body.productId, res.body.storeId, res.body.merchantId], [undefined, undefined, undefined]);

  assert.equal(captured.length, 1);
  const sent = captured[0]!;
  assert.equal(sent.signatureValid, true, 'outbound Waffo RSA-SHA256 request signature verified');
  assert.equal(sent.headers['x-environment'], undefined, 'API Key auth must not send X-Environment');
  assert.equal(sent.body.productId, TEST_PRODUCTS.pro_monthly);
  assert.equal(sent.body.currency, 'USD');
  assert.equal(sent.body.withTrial, false, 'MOGA owns the 14-day Plus trial; never create a Pancake trial');
  assert.equal(sent.body.orderMerchantExternalId, res.body.checkout_id);
  assert.equal(sent.body.language, 'zh-Hans');
  assert.equal((sent.body.metadata as Record<string, string>).moga_user_id, 'user_chk1');
});

test('invalid signature, tampered raw body, expired timestamp, foreign environment and wrong store are rejected', async () => {
  const { addUser, signEvent } = await makeHub();
  const alice = await addUser('user_sec1', 'Alice', { expiredTrial: true });
  const chk = await alice('/v1/billing/test/checkout', { body: { plan: 'plus', interval: 'monthly' } });
  assert.equal(chk.status, 201);

  const valid = subEnvelope('subscription.activated', {
    orderId: 'ORD_sec1',
    orderStatus: 'active',
    externalId: chk.body.checkout_id,
    billingPeriod: 'monthly',
    periodNumber: 1,
    currentPeriodStart: '2099-03-10',
    currentPeriodEnd: '2099-04-10',
    orderMetadata: { moga_user_id: 'user_sec1', moga_product_id: TEST_PRODUCTS.plus_monthly, moga_env: 'test' },
  });

  // Missing signature, wrong key, tampered raw body, expired >45m -> 401
  assert.equal((await signEvent(valid, { signatureOverride: '' })).status, 401);
  assert.equal((await signEvent(valid, { privateKey: foreignKeys.privateKey })).status, 401);
  const compact = JSON.stringify(valid);
  const t = String(Date.now());
  const sigOnCompact = sign('sha256', Buffer.from(`${t}.${compact}`, 'utf8'), webhookKeys.privateKey).toString('base64');
  assert.equal((await signEvent(valid, { rawBody: `${compact} `, signatureOverride: `t=${t},v1=${sigOnCompact}` })).status, 401);
  assert.equal((await signEvent(valid, { atMs: Date.now() - 46 * 60 * 1000 })).status, 401);

  // Foreign environment, wrong store -> 403; event header mismatch -> 400
  assert.equal((await signEvent({ ...valid, mode: 'prod' })).status, 403);
  assert.equal((await signEvent(valid, { envHeader: 'prod' })).status, 403);
  assert.equal((await signEvent({ ...valid, storeId: 'STO_foreign999' })).status, 403);
  assert.equal((await signEvent(valid, { eventHeader: 'subscription.renewed' })).status, 400);
  assert.equal((await alice('/v1/me')).body.plan.plan, 'free');

  // Legitimate retry 35 minutes after first delivery (within Waffo's 45-minute window) succeeds
  const retry = await signEvent(valid, { atMs: Date.now() - 35 * 60 * 1000 });
  assert.equal(retry.status, 200);
  assert.equal(retry.body.outcome, 'applied');
  assert.equal((await alice('/v1/me')).body.plan.plan, 'plus');
});

test('identity binding rejects unbound orders, cross-user tampering, unmapped products and wrong billing period/currency', async () => {
  const { env, addUser, sendSub } = await makeHub();
  const alice = await addUser('user_bindA', 'Alice', { expiredTrial: true });
  const bob = await addUser('user_bindB', 'Bob', { expiredTrial: true });

  const chk = await alice('/v1/billing/test/checkout', { body: { plan: 'studio', interval: 'yearly' } });
  const ext = chk.body.checkout_id;

  // Unbound order, cross-user metadata tamper, wrong currency, wrong billingPeriod -> 403
  assert.equal(
    (
      await sendSub('subscription.activated', {
        orderId: 'ORD_unbound',
        orderStatus: 'active',
        externalId: 'moga_test_unknown',
        billingPeriod: 'yearly',
        currentPeriodEnd: '2100-03-10',
        orderMetadata: { moga_user_id: 'user_bindA' },
      })
    ).status,
    403,
  );
  assert.equal(
    (
      await sendSub('subscription.activated', {
        orderId: 'ORD_tamper1',
        orderStatus: 'active',
        externalId: ext,
        billingPeriod: 'yearly',
        currentPeriodEnd: '2100-03-10',
        orderMetadata: { moga_user_id: 'user_bindB' },
      })
    ).status,
    403,
  );
  assert.equal(
    (
      await sendSub('subscription.activated', {
        orderId: 'ORD_cur1',
        orderStatus: 'active',
        externalId: ext,
        currency: 'EUR',
        billingPeriod: 'yearly',
        currentPeriodEnd: '2100-03-10',
      })
    ).status,
    403,
  );
  assert.equal(
    (
      await sendSub('subscription.activated', {
        orderId: 'ORD_per1',
        orderStatus: 'active',
        externalId: ext,
        billingPeriod: 'monthly',
        currentPeriodEnd: '2099-04-10',
      })
    ).status,
    403,
  );

  // Valid activation binds ORD_alice1 -> Studio for Alice only
  const ok = await sendSub('subscription.activated', {
    orderId: 'ORD_alice1',
    orderStatus: 'active',
    externalId: ext,
    billingPeriod: 'yearly',
    periodNumber: 1,
    currentPeriodStart: '2099-03-10',
    currentPeriodEnd: '2100-03-10',
    orderMetadata: { moga_user_id: 'user_bindA', moga_product_id: TEST_PRODUCTS.studio_yearly, moga_env: 'test' },
  });
  assert.equal(ok.status, 200);
  assert.deepEqual([(await alice('/v1/me')).body.plan.plan, (await bob('/v1/me')).body.plan.plan], ['studio', 'free']);

  // Conflicting orderId for bound externalId -> 403
  assert.equal(
    (
      await sendSub('subscription.renewed', {
        eventId: 'ORD_other-renewed-2101-03-10',
        orderId: 'ORD_other',
        orderStatus: 'active',
        externalId: ext,
        billingPeriod: 'yearly',
        periodNumber: 2,
        currentPeriodEnd: '2101-03-10',
      })
    ).status,
    403,
  );

  // Unmapped product ID in binding -> 403
  await env.DB.prepare(`UPDATE billing_test_checkouts SET product_id = 'PROD_unmapped999' WHERE external_id = ?`).bind(ext).run();
  assert.equal(
    (
      await sendSub('subscription.renewed', {
        eventId: 'ORD_alice1-renewed-2101-03-10',
        orderId: 'ORD_alice1',
        orderStatus: 'active',
        billingPeriod: 'yearly',
        periodNumber: 2,
        currentPeriodEnd: '2101-03-10',
      })
    ).status,
    403,
  );
});

test('activation, duplicates, distinct renewals, stale updates, canceling vs canceled, expiry, and re-subscription', async () => {
  const { env, addUser, sendSub } = await makeHub();
  const alice = await addUser('user_life1', 'Alice', { expiredTrial: true });
  const chk1 = await alice('/v1/billing/test/checkout', { body: { plan: 'pro', interval: 'monthly' } });

  // Pure payment receipt does not grant entitlement
  const pay1 = await sendSub('subscription.payment_succeeded', {
    eventId: 'PAY_1',
    orderId: 'ORD_life1',
    externalId: chk1.body.checkout_id,
    periodNumber: 1,
    timestamp: '2099-03-10T08:29:59.000Z',
  });
  assert.deepEqual([pay1.status, pay1.body.ignored, (await alice('/v1/me')).body.plan.plan], [200, true, 'free']);

  // 1. Activate Pro monthly -> 100 GB quota, 5 live-sync devices
  const actPayload: SubOpts = {
    orderId: 'ORD_life1',
    orderStatus: 'active',
    externalId: chk1.body.checkout_id,
    billingPeriod: 'monthly',
    periodNumber: 1,
    currentPeriodStart: '2099-03-10',
    currentPeriodEnd: '2099-04-10',
    timestamp: '2099-03-10T08:30:00.000Z',
  };
  assert.equal((await sendSub('subscription.activated', actPayload)).body.outcome, 'applied');
  const p1 = await planOf(env, 'user_life1');
  assert.deepEqual([p1.plan, p1.quota, p1.devices, p1.until, await devicesOf(env, 'user_life1')], ['pro', 100 * GB, 5, '2099-04-10T23:59:59.999Z', 5]);

  // 2. Duplicate activation -> 200 duplicate
  assert.equal((await sendSub('subscription.activated', actPayload)).body.duplicate, true);

  // 3. Distinct renewal Period 2 + duplicate of Period 2
  const ren2Opts: SubOpts = {
    eventId: 'ORD_life1-renewed-2099-05-10',
    orderId: 'ORD_life1',
    orderStatus: 'active',
    billingPeriod: 'monthly',
    periodNumber: 2,
    currentPeriodStart: '2099-04-10',
    currentPeriodEnd: '2099-05-10',
    timestamp: '2099-04-10T08:30:00.000Z',
  };
  assert.equal((await sendSub('subscription.renewed', ren2Opts)).body.outcome, 'applied');
  assert.equal((await planOf(env, 'user_life1')).until, '2099-05-10T23:59:59.999Z');
  assert.equal((await sendSub('subscription.renewed', ren2Opts)).body.duplicate, true);

  // 4. Subsequent distinct renewal Period 3
  assert.equal(
    (
      await sendSub('subscription.renewed', {
        eventId: 'ORD_life1-renewed-2099-06-10',
        orderId: 'ORD_life1',
        orderStatus: 'active',
        billingPeriod: 'monthly',
        periodNumber: 3,
        currentPeriodStart: '2099-05-10',
        currentPeriodEnd: '2099-06-10',
        timestamp: '2099-05-10T08:30:00.000Z',
      })
    ).body.outcome,
    'applied',
  );
  assert.equal((await planOf(env, 'user_life1')).until, '2099-06-10T23:59:59.999Z');

  // 5. Out-of-order stale Period 2 event cannot regress Period 3
  const stalePast = await sendSub('subscription.past_due', {
    eventId: 'ORD_life1-2099-04-11T08:30:00.000Z',
    orderId: 'ORD_life1',
    orderStatus: 'past_due',
    billingPeriod: 'monthly',
    periodNumber: 2,
    currentPeriodStart: '2099-04-10',
    currentPeriodEnd: '2099-05-10',
    timestamp: '2099-04-11T08:30:00.000Z',
  });
  assert.equal(stalePast.body.outcome, 'stale');
  assert.equal((await planOf(env, 'user_life1')).until, '2099-06-10T23:59:59.999Z');

  // 6. plan_change_failed carries orderStatus: 'canceled' on a failed candidate order; must NOT revoke active Pro
  const pcf = await sendSub('subscription.plan_change_failed', {
    eventId: 'ORD_failed',
    orderId: 'ORD_failed',
    orderStatus: 'canceled',
    timestamp: '2099-05-12T08:30:00.000Z',
  });
  assert.deepEqual([pcf.status, pcf.body.ignored, (await planOf(env, 'user_life1')).plan], [200, true, 'pro']);

  // 7. Canceled-at-end (canceling) keeps paid Pro access through currentPeriodEnd
  const canceling = await sendSub('subscription.canceling', {
    eventId: 'ORD_life1-2099-05-15T10:00:00.000Z',
    orderId: 'ORD_life1',
    orderStatus: 'canceling',
    billingPeriod: 'monthly',
    periodNumber: 3,
    currentPeriodStart: '2099-05-10',
    currentPeriodEnd: '2099-06-10',
    canceledAt: '2099-05-15T10:00:00.000Z',
    timestamp: '2099-05-15T10:00:00.000Z',
  });
  assert.equal(canceling.body.outcome, 'applied');
  const duringCancel = await planOf(env, 'user_life1');
  assert.deepEqual([duringCancel.plan, duringCancel.until, duringCancel.billing?.status], ['pro', '2099-06-10T23:59:59.999Z', 'canceling']);

  // Natural expiry past currentPeriodEnd falls back to Free (1 GB, 1 device)
  const rawState = await planAsk(env, 'user_life1');
  const expiredView = personPlan(rawState.plan, '2099-06-11T00:00:00.000Z', { testSub: rawState.testSub });
  assert.deepEqual([expiredView.plan, expiredView.quota, expiredView.devices, expiredView.billing?.status], ['free', 1 * GB, 1, 'canceled']);

  // 8. Uncanceled restores active; delayed earlier canceling is stale
  await sendSub('subscription.uncanceled', {
    eventId: 'ORD_life1-2099-05-16T10:00:00.000Z',
    orderId: 'ORD_life1',
    orderStatus: 'active',
    billingPeriod: 'monthly',
    periodNumber: 3,
    currentPeriodStart: '2099-05-10',
    currentPeriodEnd: '2099-06-10',
    timestamp: '2099-05-16T10:00:00.000Z',
  });
  assert.equal((await planOf(env, 'user_life1')).billing?.status, 'active');
  const staleCancel = await sendSub('subscription.canceling', {
    eventId: 'ORD_life1-2099-05-15T12:00:00.000Z',
    orderId: 'ORD_life1',
    orderStatus: 'canceling',
    billingPeriod: 'monthly',
    periodNumber: 3,
    currentPeriodStart: '2099-05-10',
    currentPeriodEnd: '2099-06-10',
    canceledAt: '2099-05-15T12:00:00.000Z',
    timestamp: '2099-05-15T12:00:00.000Z',
  });
  assert.equal(staleCancel.body.outcome, 'stale');
  assert.equal((await planOf(env, 'user_life1')).billing?.status, 'active');

  // 9. Terminal subscription.canceled ends paid entitlement -> Free; delayed renewal cannot resurrect it
  const ended = await sendSub('subscription.canceled', {
    orderId: 'ORD_life1',
    orderStatus: 'canceled',
    billingPeriod: 'monthly',
    periodNumber: 3,
    currentPeriodStart: '2099-05-10',
    currentPeriodEnd: '2099-06-10',
    canceledAt: '2099-06-10T00:00:00.000Z',
    timestamp: '2099-06-10T00:05:00.000Z',
  });
  assert.equal(ended.body.outcome, 'applied');
  const afterEnd = await planOf(env, 'user_life1');
  assert.deepEqual([afterEnd.plan, afterEnd.quota, afterEnd.devices, afterEnd.until, afterEnd.billing?.status], ['free', 1 * GB, 1, null, 'canceled']);

  const zombie = await sendSub('subscription.renewed', {
    eventId: 'ORD_life1-renewed-2099-07-10',
    orderId: 'ORD_life1',
    orderStatus: 'active',
    billingPeriod: 'monthly',
    periodNumber: 4,
    currentPeriodStart: '2099-06-10',
    currentPeriodEnd: '2099-07-10',
    timestamp: '2099-06-10T08:30:00.000Z',
  });
  assert.deepEqual([zombie.body.outcome, (await planOf(env, 'user_life1')).plan], ['stale', 'free']);

  // 10. Re-subscribing with new order activates Studio; delayed cancel on another older order cannot revoke it
  const chk2 = await alice('/v1/billing/test/checkout', { body: { plan: 'studio', interval: 'yearly' } });
  // a second checkout opened before the first is paid (once one renews, another is refused: change its plan instead)
  const chk3 = await alice('/v1/billing/test/checkout', { body: { plan: 'plus', interval: 'monthly' } });
  assert.equal(
    (
      await sendSub('subscription.activated', {
        orderId: 'ORD_life2',
        orderStatus: 'active',
        externalId: chk2.body.checkout_id,
        billingPeriod: 'yearly',
        periodNumber: 1,
        currentPeriodStart: '2099-06-12',
        currentPeriodEnd: '2100-06-12',
        timestamp: '2099-06-12T08:30:00.000Z',
      })
    ).status,
    200,
  );
  assert.deepEqual([(await planOf(env, 'user_life1')).plan, await devicesOf(env, 'user_life1')], ['studio', 10]);

  assert.equal((await alice('/v1/billing/test/checkout', { body: { plan: 'plus', interval: 'monthly' } })).status, 409);
  const lateCancel = await sendSub('subscription.canceled', {
    orderId: 'ORD_life_old',
    orderStatus: 'canceled',
    externalId: chk3.body.checkout_id,
    billingPeriod: 'monthly',
    periodNumber: 1,
    timestamp: '2099-06-11T08:30:00.000Z',
  });
  assert.deepEqual([lateCancel.body.outcome, (await planOf(env, 'user_life1')).plan], ['stale', 'studio']);
});

test('test events cannot alter a live/production paid plan, and disabling WAFFO_TEST_MODE hides test state', async () => {
  const { env, addUser, sendSub } = await makeHub();
  const alice = await addUser('user_live1', 'Alice', { expiredTrial: true });
  const chk = await alice('/v1/billing/test/checkout', { body: { plan: 'plus', interval: 'monthly' } });

  await alice('/v1/admin/plans/user_live1', { method: 'PUT', token: 'admin-secret', body: { plan: 'pro', until: '2099-12-31T00:00:00.000Z' } });
  assert.equal((await alice('/v1/billing/test/checkout', { body: { plan: 'plus', interval: 'monthly' } })).status, 409);
  assert.equal(
    (
      await sendSub('subscription.activated', {
        orderId: 'ORD_live_clash',
        orderStatus: 'active',
        externalId: chk.body.checkout_id,
        billingPeriod: 'monthly',
        periodNumber: 1,
        currentPeriodEnd: '2099-04-10',
      })
    ).status,
    409,
  );
  assert.equal((await planOf(env, 'user_live1')).plan, 'pro');

  // Disabling WAFFO_TEST_MODE hides test_sub completely so production planOf never honors test state
  const bob = await addUser('user_live2', 'Bob', { expiredTrial: true });
  const chkBob = await bob('/v1/billing/test/checkout', { body: { plan: 'studio', interval: 'monthly' } });
  await sendSub('subscription.activated', {
    orderId: 'ORD_bob1',
    orderStatus: 'active',
    externalId: chkBob.body.checkout_id,
    billingPeriod: 'monthly',
    periodNumber: 1,
    currentPeriodEnd: '2099-04-10',
  });
  assert.equal((await planOf(env, 'user_live2')).plan, 'studio');
  const prodView = await planOf({ ...env, WAFFO_TEST_MODE: undefined }, 'user_live2');
  assert.deepEqual([prodView.plan, prodView.billing, prodView.test_checkout], ['free', undefined, undefined]);
});

test('operation-first hub_test_checkout and hub_me work through registry.run, and hub_test_checkout stays STUDIO_ONLY', async () => {
  const { url, addUser, sendSub } = await makeHub({ WAFFO_TEST_ALLOW_USERS: 'user_op1' });
  await addUser('user_op1', 'OpUser', { expiredTrial: true });
  const other = await addUser('user_op2', 'Other', { expiredTrial: true });

  assert.equal((await other('/v1/billing/test/checkout', { body: { plan: 'plus', interval: 'monthly' } })).status, 403);
  assert.equal((await other('/v1/me')).body.plan.test_checkout, undefined);

  const ts = toolset(registry.operations.map((o) => ({ name: o.name, description: o.description, inputSchema: o.input })));
  assert.equal(ts.has('hub_test_checkout'), false);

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

  process.env.MOGA_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-billing-'));
  process.env.MOGA_HUB_URL = url;
  delete process.env.MOGA_HUB_TOKEN;
  fs.writeFileSync(
    path.join(process.env.MOGA_HOME, 'hub.json'),
    JSON.stringify({ hub: url, token: tokenOf('user_op1'), user: { id: 'user_op1', name: 'OpUser' } }),
  );

  const ctx = createContext(tmpProject());
  const run = (name: string, input: Record<string, unknown> = {}): Promise<any> => registry.run(name, input, ctx);

  const before = await run('hub_me');
  assert.deepEqual([before.user.plan.plan, before.user.plan.test_checkout], ['free', true]);

  const checkout = await run('hub_test_checkout', { plan: 'plus', interval: 'yearly' });
  assert.deepEqual([checkout.mode, checkout.amount], ['test', 60]);
  assert.match(checkout.checkout_url, /^https:\/\/checkout\.waffo\.ai\//);

  assert.equal(
    (
      await sendSub('subscription.activated', {
        orderId: 'ORD_op1',
        orderStatus: 'active',
        externalId: checkout.checkout_id,
        billingPeriod: 'yearly',
        periodNumber: 1,
        currentPeriodStart: '2099-03-10',
        currentPeriodEnd: '2100-03-10',
      })
    ).status,
    200,
  );
  const afterMe = await run('hub_me');
  assert.deepEqual(
    [afterMe.user.plan.plan, afterMe.user.plan.devices, afterMe.user.plan.quota, afterMe.user.plan.billing.interval, afterMe.user.plan.billing.status],
    ['plus', 3, 10 * GB, 'yearly', 'active'],
  );
});
