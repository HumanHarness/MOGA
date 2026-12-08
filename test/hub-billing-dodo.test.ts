// Dodo Payments personal subscriptions (hub/billing-dodo.ts, hub/sub-life.ts provider, hub/plans.ts): off until its
// config is complete, live_mode only when named and kept apart as `dodo:live_mode`; a new checkout goes to Dodo only behind DODO_CHECKOUT and its allowlist,
// else to Waffo; the webhook verifies the Standard Webhooks signature over the raw body, business, server-side binding
// (the checkout id in metadata, then the subscription id) and mapped product, applies each event once, never lets a
// late one bring a canceled subscription back, and a full refund ends the plan and stops the renewal at Dodo.
// Cancelling and the portal follow the provider of the person's subscription. Synthetic keys and ids only.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createHash, createHmac, randomBytes } from 'node:crypto';
import type { Env } from '../hub/worker.ts';
import { d1, r2, serve } from '../hub/local.ts';
import { dodoConfig, dodoSubEventType, verifyDodoWebhook } from '../hub/billing-dodo.ts';
import { liveSubAsk, planAsk, session } from '../hub/space.ts';

const API_KEY = 'fixture_dodo_api_key';
const SECRET_BYTES: Buffer = randomBytes(24);
const WEBHOOK_KEY = `whsec_${SECRET_BYTES.toString('base64')}`;
const BUSINESS = 'bus_fixtureBusiness01';
const PRODUCTS = {
  plus_monthly: 'pdt_fixturePlusM01',
  plus_yearly: 'pdt_fixturePlusY01',
  pro_monthly: 'pdt_fixtureProM01',
  pro_yearly: 'pdt_fixtureProY01',
  studio_monthly: 'pdt_fixtureStudioM01',
  studio_yearly: 'pdt_fixtureStudioY01',
};

type Captured = { method: string; path: string; body: Record<string, unknown>; authorized: boolean };
const captured: Captured[] = [];
const payments = new Map<string, string>();
let seq = 0;

// a stand-in for Dodo's API: checks the bearer key, answers checkouts, subscriptions, the portal and payments
const fakeDodo = http.createServer(async (req, res) => {
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  const raw = Buffer.concat(chunks).toString('utf8');
  const p = new URL(req.url!, 'http://127.0.0.1').pathname;
  const authorized = req.headers.authorization === `Bearer ${API_KEY}`;
  const body = JSON.parse(raw || '{}') as Record<string, unknown>;
  captured.push({ method: req.method!, path: p, body, authorized });
  const send = (status: number, v: unknown) => void res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(v));
  if (!authorized) return send(401, { message: 'unauthorized' });
  if (req.method === 'POST' && p === '/checkouts')
    return send(200, { session_id: `cks_${++seq}`, checkout_url: `https://test.checkout.dodopayments.com/session/cks_${seq}` });
  let m = p.match(/^\/subscriptions\/([^/]+)$/);
  if (m && req.method === 'PATCH') return send(200, { subscription_id: m[1], ...body });
  if (m && req.method === 'GET') return send(200, { subscription_id: m[1], customer: { customer_id: `cus_of_${m[1]}` } });
  m = p.match(/^\/customers\/([^/]+)\/customer-portal\/session$/);
  if (m && req.method === 'POST') return send(200, { link: `https://test.customer.dodopayments.com/session/${m[1]}` });
  m = p.match(/^\/payments\/([^/]+)$/);
  if (m && req.method === 'GET') return send(200, { payment_id: m[1], subscription_id: payments.get(m[1]) ?? null });
  send(404, { message: 'not found' });
});
await new Promise<void>((r) => fakeDodo.listen(0, '127.0.0.1', r));
after(() => fakeDodo.close());
const dodoUrl = `http://127.0.0.1:${(fakeDodo.address() as { port: number }).port}`;

const tokenOf = (id: string) => `mh_${id}.${createHash('sha256').update(id).digest('hex')}`;
const DODO: Partial<Env> = {
  DODO_API: dodoUrl,
  DODO_PAYMENTS_API_KEY: API_KEY,
  DODO_PAYMENTS_WEBHOOK_KEY: WEBHOOK_KEY,
  DODO_BUSINESS_ID: BUSINESS,
  DODO_PRODUCTS: JSON.stringify(PRODUCTS),
  DODO_CHECKOUT: 'on',
};

const signed = (id: string, ts: string, raw: string, key = SECRET_BYTES) => `v1,${createHmac('sha256', key).update(`${id}.${ts}.${raw}`).digest('base64')}`;

async function makeHub(extra: Partial<Env> = {}) {
  const env: Env = { DB: d1(), BLOBS: r2(), HUB_ADMIN_TOKEN: 'admin-secret', ...extra };
  const { server, url } = await serve(env);
  after(() => server.close());
  async function addUser(id: string) {
    await env.DB.prepare(`INSERT INTO users (id, name, email, created_at, updated_at) VALUES (?, ?, ?, '', '')`).bind(id, id, `${id}@example.com`).run();
    await session(env, id, 'login', createHash('sha256').update(tokenOf(id)).digest('hex'));
    await planAsk(env, id, { trial: '2020-01-01T00:00:00.000Z' });
    return (p: string, init: { body?: unknown; token?: string } = {}) =>
      fetch(`${url}${p}`, {
        method: init.body ? 'POST' : 'GET',
        headers: { authorization: `Bearer ${init.token ?? tokenOf(id)}`, ...(init.body ? { 'content-type': 'application/json' } : {}) },
        body: init.body ? JSON.stringify(init.body) : undefined,
      }).then(async (r) => ({ status: r.status, body: (await r.json()) as any }));
  }
  let n = 0;
  function deliver(type: string, data: Record<string, unknown>, o: { id?: string; business?: string; key?: Buffer; ts?: string; timestamp?: string } = {}) {
    const raw = JSON.stringify({
      business_id: o.business ?? BUSINESS,
      type,
      timestamp: o.timestamp ?? `2099-03-10T08:30:${String(n % 60).padStart(2, '0')}.000Z`,
      data,
    });
    const id = o.id ?? `msg_${++n}`;
    const ts = o.ts ?? String(Math.floor(Date.now() / 1000));
    return fetch(`${url}/v1/webhooks/dodo`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'webhook-id': id, 'webhook-timestamp': ts, 'webhook-signature': signed(id, ts, raw, o.key) },
      body: raw,
    }).then(async (r) => ({ status: r.status, body: (await r.json()) as any }));
  }
  return { env, url, addUser, deliver };
}
type Who = Awaited<ReturnType<Awaited<ReturnType<typeof makeHub>>['addUser']>>;
const plan = async (who: Who) => (await who('/v1/me')).body.plan;

/** a subscription as Dodo's webhooks carry it */
const subData = (id: string, o: Record<string, unknown> = {}) => ({
  payload_type: 'Subscription',
  subscription_id: id,
  product_id: PRODUCTS.pro_monthly,
  currency: 'USD',
  status: 'active',
  cancel_at_next_billing_date: false,
  previous_billing_date: '2099-03-10T08:30:00Z',
  next_billing_date: '2099-04-10T08:30:00Z',
  customer: { customer_id: `cus_of_${id}`, email: 'x@example.com' },
  metadata: {},
  ...o,
});

test('Dodo is off until its config is complete; live_mode only when named, with its own env and API', () => {
  const test = dodoConfig({ ...DODO, DODO_PAYMENTS_ENVIRONMENT: undefined, DODO_API: undefined } as Env);
  assert.equal(test?.env, 'dodo:test_mode');
  assert.equal(test?.apiBase, 'https://test.dodopayments.com');
  const live = dodoConfig({ ...DODO, DODO_PAYMENTS_ENVIRONMENT: 'live_mode', DODO_API: undefined } as Env);
  assert.equal(live?.mode, 'live_mode');
  assert.equal(live?.env, 'dodo:live_mode');
  assert.equal(live?.apiBase, 'https://live.dodopayments.com');
  assert.equal(dodoConfig({ ...DODO, DODO_PAYMENTS_ENVIRONMENT: 'production' } as Env), null);
  assert.equal(dodoConfig({ ...DODO, DODO_PAYMENTS_WEBHOOK_KEY: 'not-a-secret' } as Env), null);
  assert.equal(dodoConfig({ ...DODO, DODO_BUSINESS_ID: undefined } as Env), null);
  assert.equal(dodoConfig({ ...DODO, DODO_PRODUCTS: JSON.stringify({ ...PRODUCTS, studio_yearly: PRODUCTS.pro_yearly }) } as Env), null);
  assert.equal(dodoConfig({ ...DODO, DODO_PRODUCTS: JSON.stringify({ ...PRODUCTS, plus_monthly: 'PROD_waffo1' }) } as Env), null);
});

test('the Standard Webhooks signature: over id, timestamp and raw body, any v1 signature, within five minutes', () => {
  const raw = '{"a":1}';
  const ts = '4000000000';
  const at = 4_000_000_000_000;
  const ok = { id: 'msg_1', timestamp: ts, signature: signed('msg_1', ts, raw) };
  assert.equal(verifyDodoWebhook(raw, ok, SECRET_BYTES, at), true);
  assert.equal(verifyDodoWebhook(raw, { ...ok, signature: `v1,AAAA ${ok.signature}` }, SECRET_BYTES, at), true);
  assert.equal(verifyDodoWebhook('{"a":2}', ok, SECRET_BYTES, at), false);
  assert.equal(verifyDodoWebhook(raw, { ...ok, id: 'msg_2' }, SECRET_BYTES, at), false);
  assert.equal(verifyDodoWebhook(raw, ok, randomBytes(24), at), false);
  assert.equal(verifyDodoWebhook(raw, ok, SECRET_BYTES, at + 301_000), false);
  assert.equal(verifyDodoWebhook(raw, { ...ok, signature: ok.signature.replace('v1,', 'v2,') }, SECRET_BYTES, at), false);
  assert.equal(verifyDodoWebhook(raw, { ...ok, timestamp: null }, SECRET_BYTES, at), false);
});

test("what a Dodo subscription's state does to MOGA's record", () => {
  const at = '2099-03-20T00:00:00.000Z';
  const s = (o: Record<string, unknown>) => subData('sub_x', o);
  assert.equal(dodoSubEventType('subscription.active', s({}), at), 'subscription.activated');
  assert.equal(dodoSubEventType('subscription.renewed', s({}), at), 'subscription.renewed');
  assert.equal(dodoSubEventType('subscription.updated', s({}), at), 'subscription.activated');
  assert.equal(dodoSubEventType('subscription.plan_changed', s({}), at), 'subscription.uncanceled');
  assert.equal(dodoSubEventType('subscription.plan_changed', s({ cancel_at_next_billing_date: true }), at), 'subscription.canceling');
  assert.equal(dodoSubEventType('subscription.cancelled', s({ status: 'cancelled', cancel_at_next_billing_date: true }), at), 'subscription.canceling');
  assert.equal(dodoSubEventType('subscription.cancelled', s({ status: 'cancelled' }), at), 'subscription.canceled');
  assert.equal(
    dodoSubEventType('subscription.cancelled', s({ status: 'cancelled', cancel_at_next_billing_date: true }), '2099-05-01T00:00:00.000Z'),
    'subscription.canceled',
  );
  assert.equal(dodoSubEventType('subscription.expired', s({ status: 'expired' }), at), 'subscription.canceled');
  assert.equal(dodoSubEventType('subscription.failed', s({ status: 'failed' }), at), 'subscription.canceled');
  assert.equal(dodoSubEventType('subscription.past_due', s({ status: 'past_due' }), at), 'subscription.past_due');
  assert.equal(dodoSubEventType('subscription.on_hold', s({ status: 'on_hold' }), at), 'subscription.past_due');
  assert.equal(dodoSubEventType('subscription.paused', s({ status: 'paused' }), at), null);
  assert.equal(dodoSubEventType('subscription.updated', s({ status: 'pending' }), at), null);
});

test('a checkout goes to Dodo only with its switch on and for listed accounts; else Waffo serves it', async () => {
  const closed = await makeHub({ ...DODO, DODO_CHECKOUT: 'off' });
  const a = await closed.addUser('user_dsw1');
  assert.equal((await plan(a)).checkout, undefined);
  // no Waffo either: nothing serves it
  assert.equal((await a('/v1/billing/checkout', { body: { plan: 'pro', interval: 'monthly' } })).status, 503);

  const listed = await makeHub({ ...DODO, DODO_ALLOW_USERS: 'user_dsw2' });
  const yes = await listed.addUser('user_dsw2');
  const no = await listed.addUser('user_dsw3');
  assert.equal((await plan(yes)).checkout, true);
  assert.equal((await plan(no)).checkout, undefined);
  assert.equal((await no('/v1/billing/checkout', { body: { plan: 'pro', interval: 'monthly' } })).status, 503);
  assert.equal((await yes('/v1/billing/checkout', { body: { plan: 'team', interval: 'monthly' } })).status, 400);
  assert.equal((await yes('/v1/billing/checkout', { body: { plan: 'pro', interval: 'weekly' } })).status, 400);
  const ok = await yes('/v1/billing/checkout', { body: { plan: 'pro', interval: 'monthly' } });
  assert.equal(ok.status, 201);
  assert.match(ok.body.checkout_id, /^moga_dodo_[0-9a-f]{32}$/);
});

test('a Dodo subscription pays for the plan from checkout to its end, each event once', async () => {
  captured.length = 0;
  const { env, addUser, deliver } = await makeHub(DODO);
  const alice = await addUser('user_dlife1');
  const chk = await alice('/v1/billing/checkout', { body: { plan: 'pro', interval: 'monthly', dark_mode: true, success_url: 'https://trymoga.app/paid' } });
  assert.equal(chk.status, 201);
  assert.deepEqual([chk.body.mode, chk.body.plan, chk.body.interval, chk.body.amount], ['live', 'pro', 'monthly', 12]);
  assert.match(chk.body.checkout_url, /^https:\/\/test\.checkout\.dodopayments\.com\//);
  const sent = captured.at(-1)!;
  assert.deepEqual([sent.method, sent.path, sent.authorized], ['POST', '/checkouts', true]);
  assert.deepEqual(sent.body.product_cart, [{ product_id: PRODUCTS.pro_monthly, quantity: 1 }]);
  assert.deepEqual(sent.body.customer, { email: 'user_dlife1@example.com' });
  assert.deepEqual(sent.body.customization, { theme: 'dark' });
  assert.equal(sent.body.return_url, 'https://trymoga.app/paid');
  const meta = {
    moga_checkout_id: chk.body.checkout_id,
    moga_user_id: 'user_dlife1',
    moga_plan: 'pro',
    moga_interval: 'monthly',
    moga_product_id: PRODUCTS.pro_monthly,
    moga_env: 'dodo:test_mode',
  };
  assert.deepEqual(sent.body.metadata, meta);
  // a subscription event before anything binds it, and without the checkout id: Dodo is asked to deliver it again
  assert.equal((await deliver('subscription.active', subData('sub_life1'))).status, 409);
  // the first payment binds the subscription to the checkout
  const paid = await deliver('payment.succeeded', { payload_type: 'Payment', payment_id: 'pay_life1', subscription_id: 'sub_life1', metadata: meta });
  assert.deepEqual([paid.status, paid.body.outcome], [200, 'bound']);
  const on = await deliver('subscription.active', subData('sub_life1'), { id: 'msg_active1' });
  assert.deepEqual([on.status, on.body.outcome, on.body.plan, on.body.status], [200, 'applied', 'pro', 'active']);
  // the same delivery again changes nothing
  assert.equal((await deliver('subscription.active', subData('sub_life1'), { id: 'msg_active1' })).body.outcome, 'duplicate');
  let p = await plan(alice);
  assert.deepEqual([p.plan, p.billing.status, p.billing.period_end], ['pro', 'active', '2099-04-10T08:30:00.000Z']);
  assert.equal((await alice('/v1/billing/checkout', { body: { plan: 'plus', interval: 'monthly' } })).status, 409);

  const renewed = await deliver(
    'subscription.renewed',
    subData('sub_life1', { previous_billing_date: '2099-04-10T08:30:00Z', next_billing_date: '2099-05-10T08:30:00Z' }),
    {
      timestamp: '2099-04-10T08:31:00.000Z',
    },
  );
  assert.equal(renewed.body.outcome, 'applied');
  assert.equal((await plan(alice)).until, '2099-05-10T08:30:00.000Z');

  // the portal: for the subscription's own customer
  const portal = await alice('/v1/billing/portal', { body: {} });
  assert.deepEqual([portal.status, portal.body.portal_url], [200, 'https://test.customer.dodopayments.com/session/cus_of_sub_life1']);

  // cancelling: Dodo stops the renewal, its webhook makes it canceling, and it lasts its paid period
  const cancel = await alice('/v1/billing/cancel', { body: {} });
  assert.deepEqual([cancel.status, cancel.body.canceling, cancel.body.until], [200, true, '2099-05-10T08:30:00.000Z']);
  assert.deepEqual(
    [captured.at(-1)!.method, captured.at(-1)!.path, captured.at(-1)!.body],
    ['PATCH', '/subscriptions/sub_life1', { cancel_at_next_billing_date: true }],
  );
  const canceling = await deliver(
    'subscription.plan_changed',
    subData('sub_life1', { cancel_at_next_billing_date: true, previous_billing_date: '2099-04-10T08:30:00Z', next_billing_date: '2099-05-10T08:30:00Z' }),
    { timestamp: '2099-04-12T00:00:00.000Z' },
  );
  assert.deepEqual([canceling.body.outcome, canceling.body.status], ['applied', 'canceling']);
  p = await plan(alice);
  assert.deepEqual([p.plan, p.billing.status], ['pro', 'canceling']);
  assert.equal((await alice('/v1/billing/cancel', { body: {} })).status, 409);

  // the term ends; a late event never brings it back
  const ended = await deliver('subscription.expired', subData('sub_life1', { status: 'expired', next_billing_date: '2099-05-10T08:30:00Z' }), {
    timestamp: '2099-05-10T08:31:00.000Z',
  });
  assert.deepEqual([ended.body.outcome, ended.body.status], ['applied', 'canceled']);
  assert.equal((await plan(alice)).plan, 'free');
  assert.equal((await deliver('subscription.active', subData('sub_life1'), { timestamp: '2099-05-11T00:00:00.000Z' })).body.outcome, 'stale');

  const rows = await env.DB.prepare(`SELECT mode, store_id, outcome FROM billing_live_events WHERE order_id = 'sub_life1'`).all<{
    mode: string;
    store_id: string;
    outcome: string;
  }>();
  assert.ok(rows.results.every((r) => r.mode === 'dodo:test_mode' && r.store_id === BUSINESS));
  assert.ok(rows.results.some((r) => r.outcome === 'stale'));
});

test('a renewal on hold keeps the plan for the grace days; a subscription carrying the checkout id binds itself', async () => {
  const { addUser, deliver } = await makeHub(DODO);
  const bob = await addUser('user_dhold1');
  const chk = await bob('/v1/billing/checkout', { body: { plan: 'plus', interval: 'yearly' } });
  const meta = { moga_checkout_id: chk.body.checkout_id, moga_user_id: 'user_dhold1', moga_env: 'dodo:test_mode' };
  const data = (o: Record<string, unknown>) => subData('sub_hold1', { product_id: PRODUCTS.plus_yearly, metadata: meta, ...o });
  assert.equal((await deliver('subscription.active', data({}))).body.outcome, 'applied');
  const held = await deliver('subscription.on_hold', data({ status: 'on_hold' }), { timestamp: '2099-04-10T09:00:00.000Z' });
  assert.deepEqual([held.body.outcome, held.body.status], ['applied', 'past_due']);
  assert.equal((await plan(bob)).plan, 'plus');
  // dunning recovered: active again
  assert.equal(
    (await deliver('subscription.active', data({ next_billing_date: '2100-04-10T08:30:00Z' }), { timestamp: '2099-04-11T00:00:00.000Z' })).body.status,
    'active',
  );
});

test('a full refund ends the plan at once and stops the renewal at Dodo; a partial one changes nothing', async () => {
  captured.length = 0;
  const { addUser, deliver } = await makeHub(DODO);
  const carol = await addUser('user_dref1');
  const chk = await carol('/v1/billing/checkout', { body: { plan: 'pro', interval: 'monthly' } });
  const meta = { moga_checkout_id: chk.body.checkout_id, moga_user_id: 'user_dref1' };
  await deliver('subscription.active', subData('sub_ref1', { metadata: meta }));
  payments.set('pay_ref1', 'sub_ref1');
  const refund = (id: string, partial: boolean) =>
    deliver(
      'refund.succeeded',
      { payload_type: 'Refund', refund_id: id, payment_id: 'pay_ref1', status: 'succeeded', is_partial: partial, business_id: BUSINESS },
      { timestamp: '2099-03-12T00:00:00.000Z' },
    );
  assert.equal((await refund('ref_part1', true)).body.outcome, 'unhandled');
  assert.equal((await plan(carol)).plan, 'pro');
  const full = await refund('ref_full1', false);
  assert.deepEqual([full.status, full.body.outcome], [200, 'refunded']);
  assert.deepEqual([captured.at(-1)!.method, captured.at(-1)!.path, captured.at(-1)!.body], ['PATCH', '/subscriptions/sub_ref1', { status: 'cancelled' }]);
  assert.equal((await plan(carol)).plan, 'free');
});

test('the Dodo webhook refuses what it cannot verify or bind', async () => {
  const { addUser, deliver } = await makeHub(DODO);
  const dan = await addUser('user_dsec1');
  const chk = await dan('/v1/billing/checkout', { body: { plan: 'pro', interval: 'monthly' } });
  const meta = { moga_checkout_id: chk.body.checkout_id, moga_user_id: 'user_dsec1' };
  const ok = subData('sub_sec1', { metadata: meta });
  assert.equal((await deliver('subscription.active', ok, { key: randomBytes(24) })).status, 401);
  assert.equal((await deliver('subscription.active', ok, { ts: String(Math.floor(Date.now() / 1000) - 3600) })).status, 401);
  assert.equal((await deliver('subscription.active', ok, { business: 'bus_someoneElse1' })).status, 403);
  assert.equal((await deliver('subscription.active', { ...ok, metadata: { ...meta, moga_user_id: 'user_other' } })).status, 403);
  assert.equal((await deliver('subscription.active', { ...ok, metadata: { ...meta, moga_checkout_id: 'moga_dodo_unknown' } })).status, 409);
  // a plan changed outside MOGA, a dispute: acknowledged, left to MOGA
  assert.equal((await deliver('subscription.plan_changed', { ...ok, product_id: PRODUCTS.studio_monthly })).body.outcome, 'unhandled');
  assert.equal((await deliver('dispute.opened', { payload_type: 'Dispute', dispute_id: 'dsp_1' })).body.outcome, 'unhandled');
  assert.equal((await deliver('payout.success', { payload_type: 'Payout' })).body.outcome, 'ignored');
  assert.equal((await deliver('subscription.active', ok)).body.outcome, 'applied');
  // a second subscription claiming the same checkout is refused
  assert.equal((await deliver('subscription.active', subData('sub_sec2', { metadata: meta }))).status, 403);
});

test('cancelling and the portal follow the provider: a Waffo subscription never reaches Dodo', async () => {
  const { env, addUser } = await makeHub(DODO);
  const eve = await addUser('user_dprov1');
  // eve pays through Waffo: the record its webhook writes
  await liveSubAsk(env, 'user_dprov1', {
    dedupKey: 'live:prod:STO_x:subscription.activated:ev_1',
    eventType: 'subscription.activated',
    storeId: 'STO_fixtureStore1',
    orderId: 'ORD_prov1',
    externalId: 'moga_live_prov1',
    productId: 'PROD_fixtureProM1',
    plan: 'pro',
    interval: 'monthly',
    periodNumber: 1,
    periodStart: '2099-03-10T00:00:00.000Z',
    periodEnd: '2099-04-10T23:59:59.999Z',
    canceledAt: null,
    eventAt: '2099-03-10T00:00:00.000Z',
    now: new Date().toISOString(),
  });
  assert.equal((await planAsk(env, 'user_dprov1')).liveSub?.provider, 'waffo');
  captured.length = 0;
  // this Hub has no Waffo config, so Waffo's routes answer that payments are not set up; Dodo is never called
  assert.equal((await eve('/v1/billing/cancel', { body: {} })).status, 503);
  assert.equal((await eve('/v1/billing/portal', { body: {} })).status, 503);
  assert.equal(captured.length, 0);
});

test('a subscription starting sends active, updated and renewed at the same time, in any order: none is stale', async () => {
  const { env, addUser, deliver } = await makeHub(DODO);
  const fay = await addUser('user_dstart1');
  const chk = await fay('/v1/billing/checkout', { body: { plan: 'plus', interval: 'monthly' } });
  const data = subData('sub_start1', { product_id: PRODUCTS.plus_monthly, metadata: { moga_checkout_id: chk.body.checkout_id } });
  const at = { timestamp: '2099-03-10T09:00:53.334Z' };
  // the order UAT saw: updated landed before active
  const outcomes = [];
  for (const type of ['subscription.updated', 'subscription.active', 'subscription.renewed']) outcomes.push((await deliver(type, data, at)).body.outcome);
  assert.deepEqual(outcomes, ['applied', 'applied', 'applied']);
  assert.equal((await plan(fay)).plan, 'plus');
  const rows = await env.DB.prepare(`SELECT outcome FROM billing_live_events WHERE order_id = 'sub_start1' AND outcome = 'stale'`).all();
  assert.equal(rows.results.length, 0);
});

test("cancelling at once in Dodo's portal still keeps the paid period; a full refund alone ends it at once", async () => {
  const { addUser, deliver } = await makeHub(DODO);
  const gus = await addUser('user_dnow1');
  const chk = await gus('/v1/billing/checkout', { body: { plan: 'pro', interval: 'monthly' } });
  const meta = { moga_checkout_id: chk.body.checkout_id };
  await deliver('subscription.active', subData('sub_now1', { metadata: meta }), { timestamp: '2099-03-10T08:30:00.000Z' });
  // Dodo's next_billing_date still ahead: kept until then
  const now1 = await deliver('subscription.cancelled', subData('sub_now1', { status: 'cancelled', cancelled_at: '2099-03-12T00:00:00Z' }), {
    timestamp: '2099-03-12T00:00:00.000Z',
  });
  assert.deepEqual([now1.body.outcome, now1.body.status, now1.body.until], ['applied', 'canceling', '2099-04-10T08:30:00.000Z']);
  const p = await plan(gus);
  assert.deepEqual([p.plan, p.billing.status], ['pro', 'canceling']);

  // no next_billing_date at all: the period the record already holds
  const hal = await addUser('user_dnow2');
  const chk2 = await hal('/v1/billing/checkout', { body: { plan: 'plus', interval: 'monthly' } });
  const d2 = (o: Record<string, unknown>) =>
    subData('sub_now2', { product_id: PRODUCTS.plus_monthly, metadata: { moga_checkout_id: chk2.body.checkout_id }, ...o });
  await deliver('subscription.active', d2({}), { timestamp: '2099-03-10T08:30:00.000Z' });
  const now2 = await deliver('subscription.cancelled', d2({ status: 'cancelled', next_billing_date: null }), { timestamp: '2099-03-12T00:00:00.000Z' });
  assert.deepEqual([now2.body.status, now2.body.until], ['canceling', '2099-04-10T08:30:00.000Z']);
  assert.equal((await plan(hal)).plan, 'plus');
  // the term's end makes it canceled
  assert.equal((await deliver('subscription.expired', d2({ status: 'expired' }), { timestamp: '2099-04-10T08:31:00.000Z' })).body.status, 'canceled');
});

test('a full refund stops the subscription at Dodo even while it is set to end with its period', async () => {
  const { addUser, deliver } = await makeHub(DODO);
  const ivy = await addUser('user_dref2');
  const chk = await ivy('/v1/billing/checkout', { body: { plan: 'pro', interval: 'monthly' } });
  const meta = { moga_checkout_id: chk.body.checkout_id };
  await deliver('subscription.active', subData('sub_ref2', { metadata: meta }), { timestamp: '2099-03-10T08:30:00.000Z' });
  await deliver('subscription.updated', subData('sub_ref2', { metadata: meta, cancel_at_next_billing_date: true }), { timestamp: '2099-03-11T00:00:00.000Z' });
  assert.equal((await plan(ivy)).billing.status, 'canceling');
  payments.set('pay_ref2', 'sub_ref2');
  captured.length = 0;
  const full = await deliver(
    'refund.succeeded',
    { payload_type: 'Refund', refund_id: 'ref_full2', payment_id: 'pay_ref2', status: 'succeeded', is_partial: false },
    { timestamp: '2099-03-12T00:00:00.000Z' },
  );
  assert.equal(full.body.outcome, 'refunded');
  assert.deepEqual(
    captured.map((c) => [c.method, c.path, c.body.status]),
    [
      ['GET', '/payments/pay_ref2', undefined],
      ['PATCH', '/subscriptions/sub_ref2', 'cancelled'],
    ],
  );
  assert.equal((await plan(ivy)).plan, 'free');
});
