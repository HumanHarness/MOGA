// Money that reached MOGA and gave an organization nothing waits for a person to look at it (hub/org-pay.ts owed,
// formal/billing/Money.tla), and old or repeated news of what was given does not.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { orgStateOf } from '../hub/org-life.ts';
import { orgAsk } from '../hub/space.ts';
import { env, inMonths, invitations, orgs, owner, refusing, unreadable } from './hub-pay.ts';

for (const newerFirst of [true, false])
  test(`two paid seat changes opened together: the one not given waits for review, newer first ${newerFirst}`, async () => {
    const o = await owner(`both${newerFirst}`);
    assert.equal(await o.send('subscription.activated', 'sub', o.first, 0, 1), 'applied');
    const three = await o.checkout({ seats: 3 });
    const five = await o.checkout({ seats: 5 });
    const change = (seats: number, again = '') => o.send('subscription.plan_changed', 'sub', seats === 3 ? three : five, seats, null, again);
    const [given, held] = newerFirst ? [5, 3] : [3, 5];
    assert.equal(await change(given), 'applied');
    assert.equal(await change(held), 'review');
    for (const again of ['', 'again']) assert.deepEqual([await change(given, again), await change(held, again)], ['duplicate', 'review']);
    assert.equal((await o.org()).seats, given);
    assert.deepEqual([await o.status(newerFirst ? three : five), await o.flagged()], ['review', true]);
  });

test('fewer seats overtaken by a newer change cost nothing and need no review', async () => {
  const o = await owner('fewer');
  assert.equal(await o.send('subscription.activated', 'sub', o.first, 0, 1), 'applied');
  assert.equal(await o.send('subscription.plan_changed', 'sub', await o.checkout({ seats: 5 }), 1), 'applied');
  const three = await o.checkout({ seats: 3 });
  assert.equal(await o.send('subscription.plan_changed', 'sub', await o.checkout({ seats: 7 }), 3), 'applied');
  assert.equal(await o.send('subscription.plan_changed', 'sub', three, 2), 'stale');
  assert.deepEqual([(await o.org()).seats, await o.flagged()], [7, false]);
});

test('MOGA gives nothing over a subscription that still charges, and one that charges anyway waits for review', async () => {
  const o = await owner('charged');
  assert.equal(await o.send('subscription.activated', 'sub', o.first, 0, 1), 'applied');
  assert.equal(await o.send('subscription.past_due', 'sub', o.first, 1), 'applied');
  await o.sub({ periodEnd: inMonths(-1) });
  assert.equal(orgStateOf(await o.org()), 'suspended');
  const refused = await o.grant();
  assert.equal(refused.status, 409);
  assert.match(refused.body.error, /subscription.*cancel/i);
  assert.equal((await o.org()).gift ?? null, null);

  // given before the Hub refused it: what its owner pays shows, and a charge is not lost
  await orgAsk(env, o.id, { op: 'org', set: { state: 'active', plan: 'team', seats: 4, gift: { until: null } } });
  assert.equal((await o.client(`/v1/orgs/${o.id}`)).body.billing?.status, 'past_due');
  assert.equal(await o.send('subscription.canceling', 'sub', o.first, 2), 'stale');
  assert.equal(await o.flagged(), false);
  assert.equal(await o.send('subscription.recovered', 'sub', o.first, 3), 'review');
  assert.equal(await o.send('subscription.renewed', 'sub', o.first, 4, 2), 'review');
  for (const again of ['', 'again']) assert.equal(await o.send('subscription.renewed', 'sub', o.first, 4, 2, again), 'review');
  assert.deepEqual([(await o.org()).seats, (await o.org()).gift, await o.flagged()], [4, { until: null }, true]);
  // the order ends, and the review stays
  await o.send('subscription.canceled', 'sub', o.first, 5);
  assert.equal(await o.flagged(), true);
});

test('MOGA may give once the subscription is canceled', async () => {
  const o = await owner('ended');
  assert.equal(await o.send('subscription.activated', 'sub', o.first, 0, 1), 'applied');
  assert.equal(await o.send('subscription.canceled', 'sub', o.first, 1), 'applied');
  assert.equal((await o.grant()).status, 200);
  assert.equal((await o.client(`/v1/orgs/${o.id}`)).body.billing, null);
  // late and repeated news of what it had
  assert.equal(await o.send('subscription.activated', 'sub', o.first, 0, 1), 'duplicate');
  assert.equal(await o.send('subscription.activated', 'sub', o.first, 0, 1, 'again'), 'stale');
  assert.equal(await o.flagged(), false);
});

test('a charge that recovers after the organization stopped, with no period to give, waits for review', async () => {
  const o = await owner('stopped');
  assert.equal(await o.send('subscription.activated', 'sub', o.first, 0, 1), 'applied');
  await o.sub({ periodEnd: inMonths(-1) });
  assert.equal(await o.send('subscription.recovered', 'sub', o.first, 1), 'review');
  // its renewal still opens it, and does not settle the review by itself
  assert.equal(await o.send('subscription.renewed', 'sub', o.first, 2, 2), 'applied');
  assert.deepEqual([orgStateOf(await o.org()), await o.flagged()], ['active', true]);
});

test('two subscriptions paid for one organization: the second waits for review, cut off or repeated', async () => {
  const o = await owner('twice');
  const second = await o.checkout();
  assert.equal(await o.send('subscription.activated', 'one', o.first, 1, 1), 'applied');
  const activate = (again = '') => o.send('subscription.activated', 'two', second, 0, 1, again);
  assert.ok(Number(await refusing('status', () => activate())) >= 500);
  for (const again of ['', 'again']) assert.equal(await activate(again), 'review');
  assert.deepEqual([(await o.org()).sub!.orderId, await o.status(second), await o.flagged()], ['twice_one', 'review', true]);
  assert.equal(await o.send('subscription.renewed', 'two', second, 2, 2), 'review');
});

test('an activation that comes after its order was canceled does not bring it back, and waits for review', async () => {
  const o = await owner('backward');
  assert.equal(await o.send('subscription.canceled', 'sub', o.first, 1), 'stale');
  for (const again of ['', 'again']) assert.equal(await o.send('subscription.activated', 'sub', o.first, 0, 1, again), 'review');
  assert.equal(await o.send('subscription.uncanceled', 'sub', o.first, 2), 'stale');
  assert.deepEqual([orgStateOf(await o.org()), await o.flagged()], ['pending', true]);
});

test('a checkout an older Hub opened for a suspended organization, naming no order before it, still opens it', async () => {
  const o = await owner('older');
  assert.equal(await o.send('subscription.activated', 'one', o.first, 0, 1), 'applied');
  await o.sub({ periodEnd: inMonths(-1), status: 'canceled' });
  const [open, given] = [await o.checkout(), await o.checkout()];
  await env.DB.prepare('UPDATE billing_test_checkouts SET origin_order_id = NULL WHERE external_id IN (?, ?)').bind(open, given).run();
  assert.equal(await o.send('subscription.activated', 'two', open, 1, 2), 'applied');
  assert.deepEqual([(await o.org()).sub!.orderId, orgStateOf(await o.org())], ['older_two', 'active']);
  // the other one was paid as well
  assert.equal(await o.send('subscription.activated', 'three', given, 2, 2), 'review');
  // the order it replaced says nothing new, then charges again
  assert.equal(await o.send('subscription.activated', 'one', o.first, 0, 1, 'again'), 'stale');
  await o.sub({ periodEnd: inMonths(-1) });
  assert.equal(await o.send('subscription.renewed', 'one', o.first, 5, 3), 'review');
  assert.equal((await o.org()).sub!.orderId, 'older_two');
});

test('a paid organization whose seats could not be counted is not deleted as unpaid', async () => {
  const o = await owner('unread', 'prepaid');
  unreadable.invitations = true;
  try {
    assert.equal(await o.send('order.completed', 'once', o.first, 0), 503);
  } finally {
    unreadable.invitations = false;
  }
  await orgAsk(env, o.id, { op: 'org', set: { created: inMonths(-1) } });
  await o.client('/v1/me/orgs');
  assert.ok(orgs.has(o.id));
  assert.equal(orgStateOf(await o.org()), 'pending');
  // one nobody paid for goes, as before
  const unpaid = await owner('unpaid', 'prepaid');
  await orgAsk(env, unpaid.id, { op: 'org', set: { created: inMonths(-1) } });
  await unpaid.client('/v1/me/orgs');
  assert.equal(orgs.has(unpaid.id), false);
  assert.equal(invitations.length, 0);
});

test('news of a failed charge that comes once the organization stopped still says it may be charged', async () => {
  const o = await owner('lapsed');
  assert.equal(await o.send('subscription.activated', 'sub', o.first, 0, 1), 'applied');
  await o.sub({ periodEnd: inMonths(-1) });
  assert.equal(orgStateOf(await o.org()), 'suspended');
  assert.equal(await o.send('subscription.past_due', 'sub', o.first, 1), 'applied');
  assert.equal((await o.org()).sub!.status, 'past_due');
  assert.equal((await o.grant()).status, 409);
});

test('a failed charge that goes through is not overtaken by a seat change', async () => {
  const o = await owner('overtaken');
  assert.equal(await o.send('subscription.activated', 'sub', o.first, 0, 1), 'applied');
  assert.equal(await o.send('subscription.past_due', 'sub', o.first, 1), 'applied');
  assert.equal(await o.send('subscription.plan_changed', 'sub', await o.checkout({ seats: 3 }), 3), 'applied');
  assert.equal(await o.send('subscription.recovered', 'sub', o.first, 2), 'applied');
  assert.deepEqual([orgStateOf(await o.org()), (await o.org()).seats, await o.flagged()], ['active', 3, false]);
});

test('a recovery with no period, told again after its subscription ended, needs no review', async () => {
  const o = await owner('retold');
  assert.equal(await o.send('subscription.activated', 'sub', o.first, 0, 1), 'applied');
  assert.equal(await o.send('subscription.past_due', 'sub', o.first, 1), 'applied');
  assert.equal(await o.send('subscription.recovered', 'sub', o.first, 2), 'applied');
  assert.equal(await o.send('subscription.canceled', 'sub', o.first, 3), 'applied');
  assert.equal(await o.send('subscription.recovered', 'sub', o.first, 2, null, 'again'), 'stale');
  assert.equal(await o.flagged(), false);
});

test('a charge told after the end of its order, which D1 never heard of, does not bring it back', async () => {
  const o = await owner('unheard');
  assert.equal(await o.send('subscription.activated', 'sub', o.first, 0, 1), 'applied');
  await refusing('status', () => o.send('subscription.canceled', 'sub', o.first, 1));
  assert.equal(await o.send('subscription.renewed', 'sub', o.first, 2, 2), 'review');
  assert.equal(orgStateOf(await o.org()), 'suspended');
});

test('a first payment D1 did not hear of, whose order a seat change then replaced, is told once redelivered', async () => {
  const o = await owner('told');
  const activate = () => o.send('subscription.activated', 'one', o.first, 0, 1);
  assert.ok(Number(await refusing('status', activate)) >= 500);
  // Waffo has a change open an order of its own
  assert.equal(await o.send('subscription.plan_changed', 'two', await o.checkout({ seats: 3 }), 1, 1), 'applied');
  assert.deepEqual([(await o.org()).sub!.orderId, await o.status(o.first)], ['told_two', 'pending']);
  assert.equal(await activate(), 'duplicate');
  assert.deepEqual([await o.status(o.first), (await o.org()).seats, await o.flagged()], ['active', 3, false]);
});
