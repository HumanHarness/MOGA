// An organization that stopped because a charge failed is paid for again only once its old subscription is over, so that
// nobody pays twice, and its owner always has a way there: canceling it, or a card that works
// (hub/billing-pay.ts cancelOrg, docs/decisions/hub.md#lifecycle).
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { orgStateOf } from '../hub/org-life.ts';
import { orgAsk } from '../hub/space.ts';
import { env, inMonths, owner, standing } from './hub-pay.ts';

afterEach(() => void (standing.down = false));

/** An organization whose charge failed and whose days of grace are over. */
async function stopped(name: string) {
  const o = await owner(name);
  assert.equal(await o.send('subscription.activated', 'sub', o.first, 0, 1), 'applied');
  assert.equal(await o.send('subscription.past_due', 'sub', o.first, 1), 'applied');
  await o.sub({ periodEnd: inMonths(-1) });
  standing.orders.set(`${name}_sub`, 'past_due');
  return {
    ...o,
    state: async () => orgStateOf(await o.org()),
    earlier: async () => (await o.client(`/v1/orgs/${o.id}`)).body.billing?.earlier ?? null,
    pay: (body: Record<string, unknown> = { pay: 'subscription' }) => o.client(`/v1/orgs/${o.id}/checkout`, { body }),
    cancel: () => o.client(`/v1/orgs/${o.id}/cancel`, { body: {} }),
    provider: (status?: string) => (status ? void standing.orders.set(`${name}_sub`, status) : standing.orders.get(`${name}_sub`)),
  };
}

test('nothing is sold while the old subscription may still charge, and the answer says what to do', async () => {
  const o = await stopped('blocked');
  assert.equal(await o.state(), 'suspended');
  assert.equal(await o.earlier(), 'may_charge');
  for (const body of [{ pay: 'subscription' }, { pay: 'prepaid', months: 1 }]) {
    const r = await o.pay(body);
    assert.equal(r.status, 409);
    assert.match(r.body.error, /hub_org_cancel.*hub_test_portal/);
  }
});

test('canceled, it is paid for again once Waffo says the old subscription is over', async () => {
  const o = await stopped('again');
  assert.deepEqual((await o.cancel()).body.canceling, true);
  // asked for is not over: a charge on its way may still go through
  assert.equal(await o.earlier(), 'canceling');
  const early = await o.pay();
  assert.equal(early.status, 409);
  assert.match(early.body.error, /being canceled.*hub_org_cancel/);
  // late news of the same failed charge changes nothing
  assert.equal(await o.send('subscription.past_due', 'sub', o.first, 2), 'applied');
  assert.equal(await o.earlier(), 'canceling');
  assert.equal(await o.send('subscription.canceled', 'sub', o.first, 3), 'applied');
  assert.equal(await o.earlier(), null);
  // asked again from a page that has not heard
  assert.deepEqual([(await o.cancel()).body.canceling, (await o.cancel()).status], [false, 200]);
  assert.equal(await o.send('subscription.activated', 'new', await o.checkout(), 4, 1), 'applied');
  assert.deepEqual([await o.state(), (await o.org()).sub!.orderId, await o.flagged()], ['active', 'again_new', false]);
});

test('news that it is over which never comes is found out by canceling again', async () => {
  const o = await stopped('lost');
  for (let i = 0; i < 2; i++) assert.deepEqual([(await o.cancel()).body.canceling, await o.earlier()], [true, 'canceling']);
  o.provider('canceled');
  assert.equal((await o.cancel()).body.canceling, false);
  assert.deepEqual([await o.earlier(), await o.status(o.first)], [null, 'canceled']);
  const pay = await o.checkout({ pay: 'prepaid', months: 1 });
  // the news comes after all
  const before = JSON.stringify({ ...(await o.org()).sub, eventAt: null });
  await o.send('subscription.canceled', 'sub', o.first, 1);
  assert.equal(JSON.stringify({ ...(await o.org()).sub, eventAt: null }), before);
  assert.equal(await o.send('order.completed', 'once', pay, 0), 'applied');
  assert.deepEqual([await o.state(), await o.flagged()], ['active', false]);
  assert.equal((await o.cancel()).status, 409);
});

test('one Waffo ended by itself, untold, is over at the first cancel', async () => {
  const o = await stopped('untold');
  o.provider('canceled');
  assert.equal((await o.cancel()).body.canceling, false);
  assert.equal((await o.pay()).status, 201);
});

test('a cancel that fails says why, changes nothing and may be tried again', async () => {
  const o = await stopped('refused');
  standing.down = true;
  const r = await o.cancel();
  assert.equal(r.status, 502);
  assert.match(r.body.error, /Failed to cancel subscription.*try again/);
  assert.deepEqual([await o.earlier(), (await o.pay()).status], ['may_charge', 409]);
  standing.down = false;
  assert.equal((await o.cancel()).status, 200);
});

for (const asked of [false, true])
  test(`a card that works opens it again with the subscription it had, cancel asked before ${asked}`, async () => {
    const o = await stopped(`card${asked}`);
    if (asked) assert.equal((await o.cancel()).status, 200);
    assert.equal(await o.send('subscription.recovered', 'sub', o.first, 2, 2), 'applied');
    assert.deepEqual([await o.state(), !!(await o.org()).sub!.stopping, await o.flagged()], ['active', asked, false]);
    if (!asked) return;
    // the end that was asked for takes nothing back of what that charge paid
    const { periodEnd } = (await o.org()).sub!;
    assert.equal(await o.send('subscription.canceled', 'sub', o.first, 3), 'applied');
    assert.deepEqual([await o.state(), (await o.org()).sub!.periodEnd], ['canceling', periodEnd]);
    assert.equal(orgStateOf(await o.org(), inMonths(3)), 'suspended');
  });

test('a checkout opened before, paid after the old subscription went on, waits for review', async () => {
  const o = await owner('beside');
  assert.equal(await o.send('subscription.activated', 'sub', o.first, 0, 1), 'applied');
  await o.sub({ periodEnd: inMonths(-1), status: 'canceled' });
  const open = await o.checkout();
  // as a Hub before this left it: the page was open while the charge could still go through
  await o.sub({ status: 'past_due' });
  assert.equal(await o.send('subscription.recovered', 'sub', o.first, 1, 2), 'applied');
  assert.equal(await o.send('subscription.activated', 'new', open, 2, 1), 'review');
  assert.deepEqual([(await o.org()).sub!.orderId, await o.flagged()], ['beside_sub', true]);
});

test('an old subscription that ends under a plan MOGA gave does not stand in the way later', async () => {
  const o = await stopped('gifted');
  // given before the Hub refused it
  await orgAsk(env, o.id, { op: 'org', set: { state: 'active', plan: 'team', seats: 4, gift: { until: null } } });
  assert.equal(await o.send('subscription.canceled', 'sub', o.first, 2), 'applied');
  assert.deepEqual([await o.state(), (await o.org()).seats], ['active', 4]);
  await orgAsk(env, o.id, { op: 'org', set: { gift: { until: inMonths(-1) } } });
  assert.equal(await o.state(), 'suspended');
  assert.equal((await o.pay()).status, 201);
});

test('its owner deletes it while the old subscription is being canceled', async () => {
  const o = await stopped('gone');
  await o.cancel();
  assert.equal((await o.client(`/v1/orgs/${o.id}`, { method: 'DELETE' })).status, 200);
});

test('after a plan MOGA gave runs out, nothing is sold and nothing given while the subscription before it may charge', async () => {
  const o = await stopped('after');
  // given before the Hub refused it, until yesterday
  await orgAsk(env, o.id, { op: 'org', set: { state: 'active', plan: 'team', seats: 4, gift: { until: inMonths(-1) } } });
  assert.deepEqual([await o.state(), await o.earlier()], ['suspended', 'may_charge']);
  for (const body of [{ pay: 'subscription' }, { pay: 'prepaid', months: 1 }]) assert.equal((await o.pay(body)).status, 409);
  assert.equal((await o.grant()).status, 409);
  // and none of it left a checkout to pay
  const open = await env.DB.prepare('SELECT COUNT(*) AS n FROM billing_test_checkouts WHERE org_id = ?').bind(o.id).first<{ n: number }>();
  assert.equal(open!.n, 1);
  await o.cancel();
  assert.equal(await o.send('subscription.canceled', 'sub', o.first, 5), 'applied');
  assert.equal((await o.pay()).status, 201);
});

test('canceled just before the news of a paid change, the order that change opened may still charge', async () => {
  const o = await owner('crossed');
  await o.send('subscription.activated', 'one', o.first, 0, 1);
  const more = await o.checkout({ seats: 2 });
  assert.equal((await o.client(`/v1/orgs/${o.id}/cancel`, { body: {} })).status, 200);
  await o.send('subscription.canceled', 'one', o.first, 1);
  assert.equal(await o.send('subscription.plan_changed', 'two', more, 2, 1), 'applied');
  const org = await o.org();
  assert.deepEqual([orgStateOf(org), org.sub!.orderId, org.seats], ['active', 'crossed_two', 2]);
});
