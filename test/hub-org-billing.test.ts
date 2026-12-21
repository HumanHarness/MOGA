// Paying for an organization's seats, and a person's prepaid periods and plan changes, in Waffo Pancake Test Mode
// (hub/org-life.ts, hub/billing.ts, hub/orgs.ts, docs/decisions/hub.md#lifecycle): an organization opens only once
// paid, its subscription's events move it through its states, a prepaid period keeps it open until a date, its seats
// change, a person owns only so many, and deleting one stops what it pays. WorkOS and Waffo are stand-ins here.
import { orgStateOf } from '../hub/org-life.ts';
import { addMonths } from '../hub/org-pay.ts';
import { seedPerson } from '../hub/people.ts';
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import type { Env } from '../hub/worker.ts';
import { d1, r2, serve } from '../hub/local.ts';
import { devicesOf, planOf } from '../hub/plans.ts';
import { orgAsk, planAsk, session } from '../hub/space.ts';
import { prepaidUsd, prorateUsd } from '../hub/billing.ts';

const GB = 1024 ** 3;
const rsa = () =>
  generateKeyPairSync('rsa', { modulusLength: 2048, publicKeyEncoding: { type: 'spki', format: 'pem' }, privateKeyEncoding: { type: 'pkcs8', format: 'pem' } });
const merchantKeys = rsa();
const webhookKeys = rsa();
const STORE = 'STO_fixtureStore02';
const PRODUCTS = {
  plus_monthly: 'PROD_fxPlusM',
  plus_yearly: 'PROD_fxPlusY',
  pro_monthly: 'PROD_fxProM',
  pro_yearly: 'PROD_fxProY',
  studio_monthly: 'PROD_fxStudioM',
  studio_yearly: 'PROD_fxStudioY',
  team_monthly: 'PROD_fxTeamM',
  team_yearly: 'PROD_fxTeamY',
  onetime_plus: 'PROD_fxOncePlus',
  onetime_pro: 'PROD_fxOncePro',
  onetime_studio: 'PROD_fxOnceStudio',
  onetime_team: 'PROD_fxOnceTeam',
};

/** What the Hub asked Waffo for, in order. */
const asked: { path: string; body: Record<string, any> }[] = [];
let seq = 0;
const waffo = http.createServer(async (req, res) => {
  let raw = '';
  for await (const c of req) raw += c;
  const u = new URL(req.url!, 'http://x');
  const body = JSON.parse(raw || '{}');
  asked.push({ path: u.pathname, body });
  const send = (data: unknown) => res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ data }));
  if (u.pathname.endsWith('/create-session')) {
    const sid = `cs_${++seq}`;
    return send({ sessionId: sid, checkoutUrl: `https://checkout.waffo.ai/t/${sid}`, expiresAt: '2099-01-01T00:00:00.000Z' });
  }
  if (u.pathname.endsWith('/cancel-order')) return send({ orderId: body.orderId, status: 'canceling' });
  if (u.pathname.endsWith('/issue-session-token')) return send({ token: 'tok_1', portalUrl: 'https://portal.waffo.ai/s' });
  res.writeHead(404).end('{}');
});
await new Promise<void>((r) => waffo.listen(0, '127.0.0.1', r));
after(() => waffo.close());

/** WorkOS's organizations and memberships, in memory. */
const orgs = new Set<string>();
const memberships: { id: string; user_id: string; organization_id: string; status: string }[] = [];
const invitations: { id: string; email: string; organization_id: string; state: string }[] = [];
let n = 0;
let beforeInvite: (() => Promise<void>) | undefined;
const workos = http.createServer(async (req, res) => {
  let raw = '';
  for await (const c of req) raw += c;
  const b = JSON.parse(raw || '{}');
  const u = new URL(req.url!, 'http://x');
  const send = (v: unknown, status = 200) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(v));
  if (u.pathname === '/organizations' && req.method === 'POST') {
    const id = `org_${++n}`;
    orgs.add(id);
    return send({ id, name: b.name }, 201);
  }
  const org = /^\/organizations\/(org_\w+)$/.exec(u.pathname);
  if (org && req.method === 'DELETE') return orgs.delete(org[1]!) ? res.writeHead(202).end('Accepted') : send({ message: 'not found' }, 404);
  if (u.pathname === '/user_management/organization_memberships' && req.method === 'POST') {
    const m = { id: `om_${++n}`, user_id: b.user_id, organization_id: b.organization_id, status: 'active' };
    memberships.push(m);
    return send(m, 201);
  }
  if (u.pathname === '/user_management/organization_memberships')
    return send({ data: memberships.filter((m) => m.user_id === u.searchParams.get('user_id') && orgs.has(m.organization_id)) });
  const om = /^\/user_management\/organization_memberships\/(om_\w+)$/.exec(u.pathname);
  if (om && req.method === 'DELETE') {
    const at = memberships.findIndex((m) => m.id === om[1]);
    if (at < 0) return send({ message: 'not found' }, 404);
    memberships.splice(at, 1);
    return res.writeHead(202).end('Accepted');
  }
  if (u.pathname === '/user_management/invitations' && req.method === 'POST') {
    await beforeInvite?.();
    const i = { id: `inv_${++n}`, email: b.email, organization_id: b.organization_id, state: 'pending' };
    invitations.push(i);
    return send(i, 201);
  }
  if (u.pathname === '/user_management/invitations')
    return send({ data: invitations.filter((i) => i.organization_id === u.searchParams.get('organization_id')) });
  const revoke = /^\/user_management\/invitations\/(inv_\w+)\/revoke$/.exec(u.pathname);
  if (revoke)
    return send(
      Object.assign(
        invitations.find((i) => i.id === revoke[1])!,
        { state: 'revoked' },
      ),
    );
  send({ message: 'no route' }, 404);
});
await new Promise<void>((r) => workos.listen(0, '127.0.0.1', r));
after(() => workos.close());

const env: Env = {
  DB: d1(),
  BLOBS: r2(),
  HUB_ADMIN_TOKEN: 'admin-secret',
  WORKOS_API_KEY: 'sk_test',
  WORKOS_API: `http://127.0.0.1:${(workos.address() as { port: number }).port}`,
  WAFFO_TEST_MODE: '1',
  WAFFO_TEST_API: `http://127.0.0.1:${(waffo.address() as { port: number }).port}`,
  WAFFO_TEST_MERCHANT_ID: 'MER_fixtureMerchant02',
  WAFFO_TEST_PRIVATE_KEY: merchantKeys.privateKey,
  WAFFO_TEST_STORE_ID: STORE,
  WAFFO_TEST_WEBHOOK_PUBLIC_KEY: webhookKeys.publicKey,
  WAFFO_TEST_PRODUCTS: JSON.stringify(PRODUCTS),
};
const { server, url } = await serve(env);
after(() => server.close());

const tokenOf = (id: string) => `mh_${id}.${createHash('sha256').update(id).digest('hex')}`;
async function person(id: string) {
  await seedPerson(env, id, id, `${id}@example.com`);
  await session(env, id, 'login', createHash('sha256').update(tokenOf(id)).digest('hex'));
  await planAsk(env, id, { trial: '2020-01-01T00:00:00.000Z' });
  return (p: string, init: { method?: string; body?: unknown } = {}) =>
    fetch(`${url}${p}`, {
      method: init.method ?? (init.body ? 'POST' : 'GET'),
      headers: { authorization: `Bearer ${tokenOf(id)}` },
      body: init.body ? JSON.stringify(init.body) : undefined,
    }).then(async (r) => ({ status: r.status, body: (await r.json()) as any }));
}

let ev = 0;
/** A signed Waffo webhook delivery. */
function deliver(
  eventType: string,
  data: Record<string, unknown>,
  id = `evt_${++ev}`,
  timestamp = new Date(Date.now() + (eventType === 'order.completed' ? 0 : ev * 1000)).toISOString(),
) {
  const raw = JSON.stringify({
    id,
    eventId: id,
    eventType,
    timestamp,
    storeId: STORE,
    mode: 'test',
    data: { currency: 'USD', ...data },
  });
  const t = String(Date.now());
  const v1 = sign('sha256', Buffer.from(`${t}.${raw}`), webhookKeys.privateKey).toString('base64');
  return fetch(`${url}/v1/webhooks/waffo/test`, {
    method: 'POST',
    headers: { 'x-waffo-signature': `t=${t},v1=${v1}`, 'x-waffo-event': eventType },
    body: raw,
  }).then(async (r) => ({ status: r.status, body: (await r.json()) as any }));
}
const lastSession = () => asked.filter((a) => a.path.endsWith('/create-session')).at(-1)!.body;
const inMonths = (m: number) => new Date(Date.now() + m * 30 * 86_400_000).toISOString().slice(0, 10);

test('an organization opens once its subscription is paid, follows its events, and changes its seats', async () => {
  const ana = await person('user_ana');
  const made = await ana('/v1/orgs', { body: { name: 'Studio A', pay: 'subscription', interval: 'monthly' } });
  assert.equal(made.status, 201);
  const org = made.body.id as string;
  assert.deepEqual(
    [made.body.state, made.body.quota, made.body.checkout.kind, made.body.checkout.seats, made.body.checkout.amount],
    ['pending', 0, 'subscription', 1, 12],
  );
  const sent = lastSession();
  assert.deepEqual([sent.productId, sent.priceSnapshot.amount, sent.metadata.moga_org_id, sent.withTrial], [PRODUCTS.team_monthly, '12.00', org, false]);
  // unpaid: nobody is invited, nothing is kept
  assert.equal((await ana(`/v1/orgs/${org}/invitations`, { body: { email: 'bo@example.com' } })).status, 402);

  const order = 'ORD_team1';
  const paid = await deliver('subscription.activated', {
    orderId: order,
    orderStatus: 'active',
    orderMerchantExternalId: made.body.checkout.checkout_id,
    billingPeriod: 'monthly',
    currentPeriodEnd: inMonths(1),
  });
  assert.deepEqual([paid.status, paid.body.state, paid.body.seats], [200, 'active', 1]);
  let v = (await ana(`/v1/orgs/${org}`)).body;
  assert.deepEqual([v.state, v.seats, v.quota, v.billing.pay, v.billing.interval], ['active', 1, 100 * GB, 'subscription', 'monthly']);
  // one seat, the owner's: an invitation needs another
  assert.equal((await ana(`/v1/orgs/${org}/invitations`, { body: { email: 'bo@example.com' } })).status, 409);

  // three seats: more now, the difference for what is left of the month
  const more = await ana(`/v1/orgs/${org}/checkout`, { body: { seats: 3 } });
  assert.equal(more.status, 201);
  const change = lastSession();
  assert.deepEqual(
    [change.originOrderId, change.changeTiming, change.productId, change.priceSnapshot.amount],
    [order, 'immediate', PRODUCTS.team_monthly, '36.00'],
  );
  const changed = await deliver('subscription.plan_changed', {
    orderId: order,
    orderStatus: 'active',
    orderMerchantExternalId: more.body.checkout_id,
    billingPeriod: 'monthly',
  });
  assert.deepEqual([changed.status, changed.body.seats], [200, 3]);
  // a renewal of the same order keeps the three seats, whichever checkout it names
  const renewed = await deliver('subscription.renewed', {
    orderId: order,
    orderStatus: 'active',
    orderMerchantExternalId: made.body.checkout.checkout_id,
    billingPeriod: 'monthly',
    currentPeriodEnd: inMonths(2),
  });
  assert.deepEqual([renewed.body.state, renewed.body.seats], ['active', 3]);
  assert.equal((await ana(`/v1/orgs/${org}/invitations`, { body: { email: 'bo@example.com' } })).status, 201);
  // never fewer seats than are taken
  assert.equal((await ana(`/v1/orgs/${org}/checkout`, { body: { seats: 1 } })).status, 409);

  // a charge fails: still usable while Waffo retries, no new invitations
  assert.equal((await deliver('subscription.past_due', { orderId: order, orderStatus: 'past_due' })).body.state, 'past_due');
  v = (await ana(`/v1/orgs/${org}`)).body;
  assert.deepEqual([v.state, v.quota > 0], ['past_due', true]);
  assert.equal((await ana(`/v1/orgs/${org}/invitations`, { body: { email: 'cy@example.com' } })).status, 402);
  assert.equal((await deliver('subscription.recovered', { orderId: order, orderStatus: 'active' })).body.state, 'active');

  // canceled by its owner: it lasts the period, then Waffo's canceled suspends it (readable, nothing new kept)
  const cancel = await ana(`/v1/orgs/${org}/cancel`, { body: {} });
  assert.equal(cancel.status, 200);
  assert.deepEqual(asked.at(-1), { path: '/v1/actions/subscription-order/cancel-order', body: { orderId: order } });
  assert.equal((await deliver('subscription.canceling', { orderId: order, orderStatus: 'canceling' })).body.state, 'canceling');
  assert.equal((await deliver('subscription.canceled', { orderId: order, orderStatus: 'canceled' })).body.state, 'suspended');
  v = (await ana(`/v1/orgs/${org}`)).body;
  assert.deepEqual([v.state, v.quota], ['suspended', 0]);
  // a late event for the canceled order changes nothing
  assert.equal((await deliver('subscription.renewed', { orderId: order, orderStatus: 'active', currentPeriodEnd: inMonths(3) })).body.outcome, 'stale');

  // paid again, by a period paid once this time
  const again = await ana(`/v1/orgs/${org}/checkout`, { body: { pay: 'prepaid', months: 3, seats: 2 } });
  assert.equal(again.status, 201);
  assert.deepEqual([lastSession().productId, lastSession().priceSnapshot.amount], [PRODUCTS.onetime_team, prepaidUsd('team', 3, 2).toFixed(2)]);
  // a subscription event on a one-time order is only a receipt
  assert.equal(
    (await deliver('subscription.activated', { orderId: 'ORD_once1', orderMerchantExternalId: again.body.checkout_id, currentPeriodEnd: inMonths(1) })).body
      .ignored,
    true,
  );
  const done = await deliver('order.completed', { orderId: 'ORD_once1', orderMerchantExternalId: again.body.checkout_id });
  assert.deepEqual([done.body.state, done.body.seats], ['active', 2]);
  v = (await ana(`/v1/orgs/${org}`)).body;
  assert.deepEqual([v.billing.pay, v.billing.interval, v.quota], ['prepaid', null, 200 * GB]);
  assert.ok(v.billing.period_end > inMonths(2.9) && v.billing.period_end < inMonths(3.2), 'three months from now');
  // while it runs, no subscription beside it; more seats cost the days left
  assert.equal((await ana(`/v1/orgs/${org}/checkout`, { body: { pay: 'subscription', interval: 'monthly' } })).status, 409);
  assert.equal((await ana(`/v1/orgs/${org}/checkout`, { body: { seats: 4 } })).status, 201);
  assert.equal(lastSession().priceSnapshot.amount, prorateUsd(24, v.billing.period_end).toFixed(2));
});

test('a person owns at most three organizations; one left unpaid goes after 7 days', async () => {
  const bo = await person('user_bo');
  const pending = (await bo('/v1/orgs', { body: { name: 'One' } })).body.id as string;
  assert.equal((await bo('/v1/orgs', { body: { name: 'Two' } })).status, 409, 'one unpaid at a time');
  // left unpaid for a week: gone, at WorkOS too
  await orgAsk(env, pending, { op: 'org', set: { created: '2020-01-01T00:00:00.000Z' } });
  assert.deepEqual((await bo('/v1/me/orgs')).body.orgs, []);
  assert.equal(orgs.has(pending), false);
  for (const name of ['A', 'B', 'C']) {
    const o = (await bo('/v1/orgs', { body: { name } })).body.id as string;
    await fetch(`${url}/v1/admin/plans/${o}`, {
      method: 'PUT',
      headers: { authorization: 'Bearer admin-secret' },
      body: JSON.stringify({ plan: 'team', seats: 1 }),
    });
  }
  const fourth = await bo('/v1/orgs', { body: { name: 'D' } });
  assert.equal(fourth.status, 409);
  assert.match(fourth.body.error, /you own 3 organizations/);
});

test('deleting an organization cancels the subscription it still renews', async () => {
  const cy = await person('user_cy');
  const made = (await cy('/v1/orgs', { body: { name: 'Gone soon', pay: 'subscription', interval: 'yearly' } })).body;
  assert.equal(lastSession().productId, PRODUCTS.team_yearly);
  await deliver('subscription.activated', {
    orderId: 'ORD_gone',
    orderStatus: 'active',
    orderMerchantExternalId: made.checkout.checkout_id,
    billingPeriod: 'yearly',
    currentPeriodEnd: inMonths(12),
  });
  assert.deepEqual((await cy(`/v1/orgs/${made.id}`, { method: 'DELETE' })).body, { id: made.id, deleted: true });
  assert.ok(asked.some((a) => a.path.endsWith('/cancel-order') && a.body.orderId === 'ORD_gone'));
  // its subscription's last events leave it deleted
  assert.equal((await deliver('subscription.canceled', { orderId: 'ORD_gone', orderStatus: 'canceled' })).body.outcome, 'stale');
  assert.equal((await orgAsk(env, made.id, { op: 'org' })).org!.owner, '');
});

test("a person's own plan: a prepaid period, an upgrade within it, and a subscription's plan change", async () => {
  const dee = await person('user_dee');
  const pre = await dee('/v1/billing/test/checkout', { body: { plan: 'pro', months: 1 } });
  assert.deepEqual([pre.status, pre.body.kind, lastSession().productId], [201, 'prepaid', PRODUCTS.onetime_pro]);
  await deliver('order.completed', { orderId: 'ORD_dee1', orderMerchantExternalId: pre.body.checkout_id });
  let p = await planOf(env, 'user_dee');
  assert.deepEqual([p.plan, p.state, p.billing?.pay], ['pro', 'active', 'prepaid']);
  // a lower plan waits for the period to end; a subscription waits too; a higher one costs the days left
  assert.equal((await dee('/v1/billing/test/checkout', { body: { plan: 'plus', months: 1 } })).status, 409);
  assert.equal((await dee('/v1/billing/test/checkout', { body: { plan: 'plus', interval: 'monthly' } })).status, 409);
  const up = await dee('/v1/billing/test/checkout', { body: { plan: 'studio', months: 1 } });
  assert.equal(up.body.kind, 'upgrade');
  await deliver('order.completed', { orderId: 'ORD_dee2', orderMerchantExternalId: up.body.checkout_id });
  const after = await planOf(env, 'user_dee');
  assert.deepEqual([after.plan, after.until], ['studio', p.until], 'the same end');
  assert.equal((await dee('/v1/billing/test/cancel', { body: {} })).status, 409, 'nothing renews to cancel');

  const eve = await person('user_eve');
  const sub = await eve('/v1/billing/test/checkout', { body: { plan: 'plus', interval: 'monthly' } });
  await deliver('subscription.activated', {
    orderId: 'ORD_eve',
    orderStatus: 'active',
    orderMerchantExternalId: sub.body.checkout_id,
    billingPeriod: 'monthly',
    currentPeriodEnd: inMonths(1),
  });
  const ch = await eve('/v1/billing/test/change', { body: { plan: 'pro', interval: 'monthly' } });
  assert.equal(ch.status, 201);
  assert.deepEqual([lastSession().originOrderId, lastSession().changeTiming, lastSession().productId], ['ORD_eve', 'immediate', PRODUCTS.pro_monthly]);
  await deliver('subscription.plan_changed', {
    orderId: 'ORD_eve',
    orderStatus: 'active',
    orderMerchantExternalId: ch.body.checkout_id,
    billingPeriod: 'monthly',
  });
  assert.equal((await planOf(env, 'user_eve')).plan, 'pro');
  await deliver('subscription.renewed', {
    orderId: 'ORD_eve',
    orderStatus: 'active',
    orderMerchantExternalId: sub.body.checkout_id,
    billingPeriod: 'monthly',
    currentPeriodEnd: inMonths(2),
  });
  assert.equal((await planOf(env, 'user_eve')).plan, 'pro', 'its renewals keep the plan it changed to');
  const portal = await eve('/v1/billing/test/portal', { body: {} });
  assert.equal(portal.body.portal_url, 'https://portal.waffo.ai/s#token=tok_1');
  assert.equal((await eve('/v1/billing/test/cancel', { body: {} })).status, 200);
});

for (const pay of ['subscription', 'prepaid'])
  for (const first of ['gift', 'payment']) {
    test(`in-flight ${pay} survives staff action, ${first} first`, async () => {
      const tag = pay + first;
      const owner = await person('user_' + tag);
      const made = await owner('/v1/orgs', { body: { name: tag, pay: 'subscription' } });
      const id = made.body.id;
      const checkout = async (body: unknown) => {
        const r = await owner('/v1/orgs/' + id + '/checkout', { body });
        assert.equal(r.status, 201);
        return r.body.checkout_id;
      };
      const profile = async () => (await orgAsk(env, id, { op: 'org' })).org!;
      const activate = (name: string, external: string) =>
        deliver('subscription.activated', { orderId: tag + name, orderMerchantExternalId: external, currentPeriodEnd: inMonths(2) });
      const expire = async () => {
        const sub = (await profile()).sub!;
        await orgAsk(env, id, { op: 'org', set: { sub: { ...sub, periodEnd: inMonths(-1) } } });
      };
      assert.equal((await activate('older', made.body.checkout.checkout_id)).body.outcome, 'applied');
      await expire();
      assert.equal((await activate('old', await checkout({ pay: 'subscription' }))).body.outcome, 'applied');
      const change = await checkout({ seats: 6 });
      await expire();
      const external = await checkout({ pay, seats: 3 });
      const until = new Date(Date.now() + 86400000).toISOString();
      const grant = () =>
        fetch(url + '/v1/admin/plans/' + id, {
          method: 'PUT',
          headers: { authorization: 'Bearer admin-secret' },
          body: JSON.stringify({ plan: 'team', seats: 4, until }),
        });
      const complete = () =>
        deliver(
          pay === 'prepaid' ? 'order.completed' : 'subscription.activated',
          { orderId: tag + 'new', orderMerchantExternalId: external, currentPeriodEnd: inMonths(2) },
          tag,
        );
      if (first === 'gift') {
        assert.equal((await grant()).status, 200);
        assert.equal((await profile()).gift?.until, until);
      }
      assert.equal((await complete()).body.outcome, 'applied');
      if (first === 'payment') assert.equal((await grant()).status, 409);
      assert.equal((await complete()).body.outcome, 'duplicate');
      const paid = await profile();
      assert.deepEqual([paid.sub?.orderId, paid.seats, paid.gift, orgStateOf(paid, until)], [tag + 'new', 3, null, 'active']);
      assert.equal((await deliver('subscription.plan_changed', { orderId: tag + 'old', orderMerchantExternalId: change })).body.outcome, 'stale');
      await expire();
      for (const name of ['old', 'older'])
        assert.equal((await deliver('subscription.renewed', { orderId: tag + name, currentPeriodEnd: inMonths(3) })).body.outcome, 'stale');
      assert.equal((await profile()).sub?.orderId, tag + 'new');
    });
  }

for (const reverse of [true, false])
  test('two paid extensions each add one period, reverse=' + reverse, async () => {
    const tag = reverse ? 'backward' : 'forward';
    const owner = await person('user_' + tag);
    const made = await owner('/v1/orgs', { body: { name: tag, pay: 'prepaid' } });
    const id = made.body.id;
    const complete = (ext: string, key = ext) => deliver('order.completed', { orderId: 'ORD' + ext, orderMerchantExternalId: ext }, key);
    const initial = await complete(made.body.checkout.checkout_id);
    assert.equal(initial.body.outcome, 'applied');
    const buy = async () => (await owner('/v1/orgs/' + id + '/checkout', { body: { months: 1 } })).body.checkout_id as string;
    const orders = [await buy(), await buy()];
    assert.notEqual(orders[0], orders[1]);
    if (reverse) orders.reverse();
    let until = initial.body.until;
    for (const ext of orders) {
      const results = await Promise.all([complete(ext), complete(ext)]);
      assert.deepEqual(results.map((r) => r.body.outcome).sort(), ['applied', 'duplicate']);
      until = addMonths(until, 1);
      assert.ok(results.every((r) => r.body.until === until));
    }
    for (const ext of orders) {
      assert.equal((await complete(ext)).body.outcome, 'duplicate');
      assert.equal((await complete(ext, ext + '-replay')).body.outcome, 'duplicate');
    }
    assert.equal((await orgAsk(env, id, { op: 'org' })).org!.sub!.periodEnd, until);
  });

for (const tag of ['reverse', 'reverseGift', 'equal', 'late'])
  test('subscription delivery ' + tag, async () => {
    const owner = await person('user_' + tag);
    const made = await owner('/v1/orgs', { body: { name: tag, pay: 'subscription' } });
    const id = made.body.id;
    const now = Date.now();
    const until = new Date(now + 86400000).toISOString();
    const profile = async () => (await orgAsk(env, id, { op: 'org' })).org!;
    const send = async (type: string, months: number, key: string, seconds = 0) => {
      const r = await deliver(
        'subscription.' + type,
        { orderId: tag, orderMerchantExternalId: made.body.checkout.checkout_id, currentPeriodEnd: inMonths(months) },
        tag + key,
        new Date(now + seconds * 1000).toISOString(),
      );
      assert.equal(r.status, 200);
      return r.body;
    };
    if (tag === 'reverseGift' || tag === 'late') {
      const r = await fetch(url + '/v1/admin/plans/' + id, {
        method: 'PUT',
        headers: { authorization: 'Bearer admin-secret' },
        body: JSON.stringify({ plan: 'team', seats: 4, until }),
      });
      assert.equal(r.status, 200);
    }
    if (tag === 'late') {
      assert.equal((await send('activated', -1, 'late', -60)).outcome, 'stale');
      const kept = await profile();
      assert.deepEqual([kept.gift?.until, kept.seats, orgStateOf(kept)], [until, 4, 'active']);
      assert.equal((await send('renewed', 2, 'renew')).outcome, 'applied');
      return;
    }
    if (tag === 'equal') assert.equal((await send('activated', 1, 'start')).outcome, 'applied');
    const renewal = await send('renewed', 2, 'renew');
    assert.equal(renewal.outcome, 'applied');
    assert.equal((await send('activated', 1, 'short', tag === 'equal' ? 0 : -60)).outcome, 'stale');
    assert.equal((await send('renewed', 2, 'renew')).outcome, 'duplicate');
    const paid = await profile();
    assert.deepEqual([paid.gift, orgStateOf(paid, until), paid.sub?.periodEnd], [null, 'active', renewal.until]);
    assert.equal((await send('canceling', 2, 'stop', 1)).state, 'canceling');
    assert.equal((await send('canceled', 2, 'end', 2)).state, 'suspended');
  });

for (const reverse of [true, false])
  for (const scenario of ['pending', 'seats', 'legacy']) {
    test(`overlapping prepaid orders ${scenario}, reverse=${reverse}`, async (t) => {
      const tag = scenario + (reverse ? 'Back' : 'Front');
      const owner = await person('user_' + tag);
      const made = await owner('/v1/orgs', { body: { name: tag, pay: 'prepaid' } });
      const id = made.body.id;
      const path = '/v1/orgs/' + id;
      const buy = async (body: unknown) => {
        const r = await owner(path + '/checkout', { body });
        assert.equal(r.status, 201);
        return r.body.checkout_id as string;
      };
      const send = async (x: string, suffix = '') => (await deliver('order.completed', { orderId: 'ORD' + x, orderMerchantExternalId: x }, x + suffix)).body;
      const initial = made.body.checkout.checkout_id as string;
      let end: string | undefined;
      if (scenario !== 'pending') end = (await send(initial)).until;
      const orders = [scenario === 'pending' ? initial : await buy({ seats: 5 }), await buy({ months: 1 })];
      assert.notEqual(orders[0], orders[1]);
      if (scenario === 'legacy') {
        // A payment credited before the space kept order IDs has only its D1 receipt.
        for (const body of [{ months: 1 }, { seats: 8 }]) {
          const paid = await buy(body);
          await env.DB.prepare("UPDATE billing_test_checkouts SET order_id=?,origin_order_id=NULL,status='paid' WHERE external_id=?")
            .bind('ORD' + paid, paid)
            .run();
          assert.equal((await send(paid, '-redelivered')).outcome, 'duplicate');
        }
        const unchanged = (await owner(path)).body;
        assert.deepEqual([unchanged.seats, unchanged.billing.period_end], [1, end]);
        for (const x of orders)
          await env.DB.prepare('UPDATE billing_test_checkouts SET origin_order_id=NULL,seat_base=NULL,seat_end=NULL WHERE external_id=?').bind(x).run();
      }
      if (reverse) orders.reverse();
      for (const x of orders) {
        const paid = await send(x);
        assert.equal(paid.outcome, 'applied');
        end ??= paid.until;
      }
      for (const x of orders) {
        assert.equal((await send(x)).outcome, 'duplicate');
        assert.equal((await send(x, '-again')).outcome, 'duplicate');
      }
      const before = (await owner(path)).body;
      const current = scenario === 'pending' ? 1 : 5;
      assert.deepEqual(
        [before.seats, before.billing.seats, before.quota, before.billing.period_end],
        [current, current, current * GB * 100, addMonths(end!, 1)],
      );
      t.mock.timers.enable({ apis: ['Date'], now: Date.parse(end!) });
      const after = (await owner(path)).body;
      assert.deepEqual([after.seats, after.billing.seats, after.quota, after.state], [1, 1, GB * 100, 'active']);
    });
  }

async function prepaidOrg(tag: string, seats: number) {
  const owner = await person('user_' + tag);
  const made = await owner('/v1/orgs', { body: { name: tag, pay: 'prepaid', seats } });
  const id: string = made.body.id;
  const path = '/v1/orgs/' + id;
  const buy = async (body: unknown) => {
    const r = await owner(path + '/checkout', { body });
    assert.equal(r.status, 201);
    return String(r.body.checkout_id);
  };
  const pay = (external: string, orderId: string, data: Record<string, unknown> = {}) =>
    deliver('order.completed', { orderMerchantExternalId: external, orderId: tag + orderId, ...data });
  const initial = await pay(made.body.checkout.checkout_id, 'root');
  assert.equal(initial.body.outcome, 'applied');
  const end: string = initial.body.until;
  const invite = (email: string) => owner(path + '/invitations', { body: { email } });
  const read = async () => (await owner(path)).body;
  return { owner, path, id, buy, pay, end, invite, read };
}

for (const reverse of [false, true])
  for (const tie of [false, true]) {
    test('100 seats for a year then one seat for a month, reverse=' + reverse + ' tie=' + tie, async (t) => {
      const tag = 'sizes' + Number(reverse) + Number(tie);
      const { buy, pay, end, read, invite, id } = await prepaidOrg(tag, 1);
      const year = await buy({ months: 12, seats: 100 });
      const month = await buy({ months: 1, seats: 1 });
      const upgrade = await buy({ seats: 5 });
      const first = new Date().toISOString();
      const second = new Date(Date.parse(first) + (tie ? 0 : 1000)).toISOString();
      t.mock.timers.enable({ apis: ['Date'], now: Date.parse(second) + 1000 });
      const orders = [
        [year, tie ? 'a' : 'z', first],
        [month, tie ? 'z' : 'a', second],
      ] as const;
      for (const [x, key, paidAt] of reverse ? [...orders].reverse() : orders) {
        assert.equal((await pay(x, key, { paidAt })).body.outcome, 'applied');
        assert.equal((await pay(x, key)).body.outcome, 'duplicate');
      }
      assert.equal((await pay(upgrade, 'extra')).body.outcome, 'applied');
      const last = addMonths(end, 12);
      const until = addMonths(last, 1);
      assert.deepEqual((await read()).billing.scheduled, [
        { since: end, seats: 100 },
        { since: last, seats: 1 },
      ]);
      const snapshot = await orgAsk(env, id, { op: 'org' });
      const join = await orgAsk(env, id, {
        op: 'member',
        user: 'user_outside',
        role: 'member',
        membership: 'om_outside',
        join: true,
        revision: snapshot.revision,
        invitations: 0,
      });
      assert.equal(join.ok, false);
      assert.ok(join.reason?.includes(last));
      const blocked = await invite(tag + '@example.com');
      assert.equal(blocked.status, 409);
      assert.ok(blocked.body.error.includes(last));
      assert.match(blocked.body.error, /Withdraw/);
      assert.deepEqual(
        (await orgAsk(env, id, { op: 'org' })).org!.sub!.periods!.map((p) => [p.until, p.seats]),
        [
          [end, 5],
          [last, 100],
          [until, 1],
        ],
      );
      for (const [time, n] of [
        [Date.parse(end) - 1, 5],
        [Date.parse(end), 100],
        [Date.parse(last) - 1, 100],
        [Date.parse(last), 1],
      ] as const) {
        t.mock.timers.setTime(time);
        const o = await read();
        assert.equal(await devicesOf(env, id), 3 * n);
        assert.deepEqual([o.seats, o.quota, o.billing.period_end, o.state], [n, n * 100 * GB, until, 'active']);
      }
    });
  }

test('an agreed period takes priority, an overlap or ambiguous paid checkout stays under review', async () => {
  const { buy, pay, end, read } = await prepaidOrg('fixed', 3);
  const fixed = await buy({ months: 1, seats: 2 });
  const other = await buy({ months: 3, seats: 4 });
  const conflict = await buy({ months: 1, seats: 1 });
  const missing = await buy({ months: 1, seats: 3 });
  assert.equal((await pay(other, 'other')).body.outcome, 'applied');
  const agreed = { currentPeriodStart: end, currentPeriodEnd: addMonths(end, 1) };
  assert.equal((await pay(fixed, 'fixed', agreed)).body.outcome, 'applied');
  const before = await read();
  assert.equal(before.billing.period_end, addMonths(agreed.currentPeriodEnd, 3));
  await env.DB.prepare('UPDATE billing_test_checkouts SET months=NULL WHERE external_id=?').bind(missing).run();
  for (const x of [missing, conflict]) {
    assert.equal((await pay(x, x, x === conflict ? agreed : {})).body.outcome, 'review');
    assert.equal((await pay(x, x)).body.outcome, 'review');
    assert.equal((await env.DB.prepare('SELECT status FROM billing_test_checkouts WHERE external_id=?').bind(x).first())?.status, 'review');
  }
  assert.deepEqual((await read()).billing, before.billing);
  assert.equal((await read()).payment_review, true);
});

test('invitation overlaps a paid reduction, conflicting orders stay under review even after retry', async () => {
  const { owner, path, buy, pay, invite, read } = await prepaidOrg('racing', 3);
  const less = await buy({ months: 1, seats: 1 });
  let enter!: () => void;
  let release!: () => void;
  const entered = new Promise<void>((resolve) => {
    enter = resolve;
  });
  const resume = new Promise<void>((resolve) => {
    release = resolve;
  });
  beforeInvite = async () => {
    enter();
    await resume;
  };
  const sending = invite('racing@example.com');
  try {
    await entered;
    assert.equal((await pay(less, 'less')).status, 503);
    assert.equal((await invite('another@example.com')).status, 409);
  } finally {
    beforeInvite = undefined;
    release();
  }
  assert.equal((await sending).status, 201);
  assert.equal((await owner(path + '/checkout', { body: { months: 1, seats: 1 } })).status, 409);
  for (let i = 0; i < 2; i++) assert.equal((await pay(less, 'less')).body.outcome, 'review');
  const v = await read();
  assert.deepEqual([v.taken, v.seats, v.quota], [2, 3, 300 * GB]);
});

test('a second quote on the old seat count cannot silently consume a payment', async () => {
  const { buy, pay, read } = await prepaidOrg('quotes', 1);
  const a = await buy({ seats: 4 }),
    b = await buy({ seats: 6 });
  assert.equal((await pay(a, 'a')).body.outcome, 'applied');
  assert.equal((await pay(b, 'b')).body.outcome, 'review');
  assert.equal((await read()).seats, 4);
});

test('an early confirmation of fewer subscription seats protects this period and reserves the next', async (t) => {
  const owner = await person('user_fewer');
  const made = await owner('/v1/orgs', { body: { name: 'fewer', pay: 'subscription', seats: 4 } });
  const path = '/v1/orgs/' + made.body.id;
  const orderId = 'ORD_fewer';
  const end = new Date(Date.now() + 24 * 3600_000).toISOString();
  await deliver('subscription.activated', { orderId, orderMerchantExternalId: made.body.checkout.checkout_id, currentPeriodEnd: end });
  const less = await owner(path + '/checkout', { body: { seats: 1 } });
  assert.equal(lastSession().changeTiming, 'next_period');
  const result = await deliver('subscription.plan_changed', { orderId, orderMerchantExternalId: less.body.checkout_id });
  assert.equal(result.body.outcome, 'applied');
  assert.equal((await owner(path)).body.quota, 400 * GB);
  const invite = await owner(path + '/invitations', { body: { email: 'later@example.com' } });
  assert.equal(invite.status, 409);
  assert.ok(invite.body.error.includes(end));
  await deliver('subscription.renewed', { orderId, currentPeriodEnd: addMonths(end, 1) });
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse(end) - 1 });
  assert.equal((await owner(path)).body.quota, 400 * GB);
  t.mock.timers.setTime(Date.parse(end));
  assert.equal((await owner(path)).body.quota, 100 * GB);
});

test('a first payment under review stays visible without opening the organization or deleting it after a week', async () => {
  const owner = await person('user_unresolved');
  const made = (await owner('/v1/orgs', { body: { name: 'unresolved', pay: 'prepaid' } })).body;
  const orderMerchantExternalId = made.checkout.checkout_id;
  const payment = await deliver('order.completed', { orderId: 'ORD_unresolved', orderMerchantExternalId, paidAt: 'unknown' });
  assert.equal(payment.body.outcome, 'review');
  await orgAsk(env, made.id, { op: 'org', set: { created: '2020-01-01T00:00:00.000Z' } });
  assert.equal((await owner('/v1/me/orgs')).body.orgs[0].id, made.id);
  const v = (await owner('/v1/orgs/' + made.id)).body;
  assert.deepEqual([v.payment_review, v.state, v.quota, orgs.has(made.id)], [true, 'pending', 0, true]);
});
