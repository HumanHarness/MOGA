// Money that reached MOGA and gave an organization nothing waits for a person to look at it (hub/org-pay.ts owed,
// formal/money/Money.tla), and old or repeated news of what was given does not.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { paymentsWaiting } from '../hub/billing-review.ts';
import { orgStateOf } from '../hub/org-life.ts';
import { recoverOrgs } from '../hub/org-recovery.ts';
import { orgAsk } from '../hub/space.ts';
import { asked, deliver, env, inMonths, invitations, orgs, owner, PRODUCTS, refusing, standing, unreadable } from './hub-pay.ts';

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
  // it charges no more; the one that pays goes on
  assert.deepEqual([standing.orders.get('twice_two'), standing.orders.get('twice_one')], ['canceling', undefined]);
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

/** A month later its owner looks at their organizations, and after that buys another. */
async function monthLater(o: Awaited<ReturnType<typeof owner>>) {
  await orgAsk(env, o.id, { op: 'org', set: { created: inMonths(-1) } });
  const mine = (await o.client('/v1/me/orgs')).body.orgs as { id: string }[];
  const another = await o.client('/v1/orgs', { body: { name: 'another' } });
  return { kept: orgs.has(o.id), listed: mine.some((x) => x.id === o.id), another: another.status };
}

test('a first payment under review is not deleted as unpaid, however often its owner looks', async () => {
  const o = await owner('reviewed');
  assert.equal(await o.send('subscription.canceled', 'sub', o.first, 1), 'stale');
  assert.equal(await o.send('subscription.activated', 'sub', o.first, 0, 1), 'review');
  for (let i = 0; i < 2; i++) assert.deepEqual(await monthLater(o), { kept: true, listed: true, another: 409 });
  assert.deepEqual([orgStateOf(await o.org()), await o.flagged()], ['pending', true]);
});

test('a payment its space could not take, whose subscription ended later, is not deleted as unpaid', async () => {
  const o = await owner('spaceless');
  const spaces = env.SPACES;
  const down = { fetch: () => Promise.reject(new Error('space down')) };
  env.SPACES = { ...spaces!, get: (id: never) => (String(id) === String(spaces!.idFromName(o.id)) ? down : spaces!.get(id)) } as unknown as typeof spaces;
  try {
    assert.ok(Number(await o.send('subscription.activated', 'sub', o.first, 0, 1)) >= 500);
  } finally {
    env.SPACES = spaces;
  }
  const row = await env.DB.prepare('SELECT order_id, status FROM billing_test_checkouts WHERE external_id = ?').bind(o.first).first();
  assert.deepEqual({ ...row }, { order_id: 'spaceless_sub', status: 'pending' });
  assert.equal(await o.send('subscription.canceled', 'sub', o.first, 1), 'stale');
  assert.deepEqual(await monthLater(o), { kept: true, listed: true, another: 409 });
});

/** Runs `then` once, just before a request to WorkOS whose address has `at`, or an ask to a space whose text has it. */
async function justBefore(at: string, then: () => Promise<unknown>, during: () => Promise<unknown>) {
  const { fetch: real } = globalThis;
  const spaces = env.SPACES!;
  let done = false;
  const first = async (what: string) => {
    if (done || !what.includes(at)) return;
    done = true;
    await then();
  };
  globalThis.fetch = (async (...a: Parameters<typeof fetch>) => (await first(String(a[0])), real(...a))) as typeof fetch;
  env.SPACES = {
    ...spaces,
    idFromName: (name: string) => spaces.idFromName(name),
    get: (id: never) => ({ fetch: async (r: Request) => (await first(await r.clone().text()), spaces.get(id).fetch(r)) }),
  } as unknown as typeof spaces;
  try {
    await during();
  } finally {
    globalThis.fetch = real;
    env.SPACES = spaces;
  }
  assert.ok(done, `the Hub asked for ${at}`);
}
const MARKS = '"change":{"state":"deleted"';

test('looking at an unpaid organization never deletes it, and a payment opens it a year later', async () => {
  const o = await owner('years');
  await orgAsk(env, o.id, { op: 'org', set: { created: inMonths(-12) } });
  const before = JSON.stringify(await o.org());
  for (let i = 0; i < 2; i++) {
    const mine = (await o.client('/v1/me/orgs')).body.orgs as { id: string; state: string }[];
    assert.deepEqual(
      mine.filter((x) => x.id === o.id).map((x) => x.state),
      ['pending'],
    );
  }
  // it stands in the way of nothing, the same name again included
  assert.equal((await o.client('/v1/orgs', { body: { name: 'years' } })).status, 201);
  assert.deepEqual([JSON.stringify(await o.org()), orgs.has(o.id)], [before, true]);
  assert.equal(await o.send('subscription.activated', 'sub', o.first, 0, 1), 'applied');
  assert.equal(orgStateOf(await o.org()), 'active');
});

test('an unpaid organization goes when its owner deletes it', async () => {
  const o = await owner('unwanted');
  await orgAsk(env, o.id, { op: 'org', set: { created: inMonths(-1) } });
  assert.equal((await o.client(`/v1/orgs/${o.id}`, { method: 'DELETE' })).status, 200);
  assert.deepEqual([orgs.has(o.id), (await o.client('/v1/me/orgs')).body.orgs], [false, []]);
  // its checkout was still open, and is paid
  assert.equal(await o.send('subscription.activated', 'sub', o.first, 0, 1), 'review');
  assert.equal(await o.status(o.first), 'review');
});

test('a payment that comes just before its owner deletes the organization stops the deletion', async () => {
  const o = await owner('first');
  await justBefore(
    MARKS,
    () => o.send('subscription.activated', 'sub', o.first, 0, 1),
    async () => assert.equal((await o.client(`/v1/orgs/${o.id}`, { method: 'DELETE' })).status, 409),
  );
  assert.deepEqual([orgStateOf(await o.org()), orgs.has(o.id)], ['active', true]);
});

test('a payment that comes while its owner deletes the organization waits for review', async () => {
  const o = await owner('crossed');
  let said: unknown;
  await justBefore(
    '/user_management/invitations',
    async () => (said = await o.send('subscription.activated', 'sub', o.first, 0, 1)),
    () => o.client(`/v1/orgs/${o.id}`, { method: 'DELETE' }),
  );
  assert.deepEqual([said, await o.status(o.first), orgStateOf(await o.org()), orgs.has(o.id)], ['review', 'review', 'deleted', false]);
  assert.equal(await o.send('subscription.activated', 'sub', o.first, 0, 1), 'review');
});

test('deleting an organization cancels every subscription that may still charge for it, or does not delete it', async () => {
  const o = await owner('pair');
  const second = await o.checkout();
  assert.equal(await o.send('subscription.activated', 'one', o.first, 1, 1), 'applied');
  assert.equal(await o.send('subscription.activated', 'two', second, 0, 1), 'review');
  const remove = () => o.client(`/v1/orgs/${o.id}`, { method: 'DELETE' });
  const canceled = () => asked.filter((a) => a.path.endsWith('/cancel-order') && a.body.orderId.startsWith('pair_')).map((a) => a.body.orderId);
  standing.down = true;
  try {
    assert.equal((await remove()).status, 502);
  } finally {
    standing.down = false;
  }
  assert.deepEqual([orgStateOf(await o.org()), orgs.has(o.id)], ['active', true]);
  asked.length = 0;
  assert.equal((await remove()).status, 200);
  assert.deepEqual(canceled().sort(), ['pair_one', 'pair_two']);
  assert.equal(orgs.has(o.id), false);
});

const deletions = async (id: string) =>
  (await env.DB.prepare('SELECT count(*) AS n FROM org_creates WHERE token = ?').bind(`delete:${id}`).first<{ n: number }>())!.n;
const tomorrow = () => recoverOrgs(env, Date.now() + 2 * 86_400_000);

for (const [at, what] of [
  ['/organization_memberships/om_', 'a membership'],
  ['/organizations/org_', 'the organization'],
] as const)
  test(`a deletion WorkOS stopped at ${what} stays deleted, and goes on by itself the next day`, async () => {
    const o = await owner(`halfway${at.length}`);
    assert.equal(await o.send('subscription.activated', 'sub', o.first, 0, 1), 'applied');
    const stopped = (during: () => Promise<unknown>) => justBefore(at, () => Promise.reject(new Error('WorkOS down')), during);
    await stopped(async () => assert.equal((await o.client(`/v1/orgs/${o.id}`, { method: 'DELETE' })).status, 200));
    assert.deepEqual([orgStateOf(await o.org()), orgs.has(o.id), await deletions(o.id)], ['deleted', true, 1]);
    // its owner sees it no more, so nothing they do can finish it
    assert.deepEqual((await o.client('/v1/me/orgs')).body.orgs, []);
    await recoverOrgs(env, Date.now() + 3600_000);
    assert.equal(orgs.has(o.id), true, 'not before a day');
    // and fails again
    await stopped(tomorrow);
    assert.deepEqual([orgs.has(o.id), await deletions(o.id)], [true, 1]);
    await recoverOrgs(env, Date.now() + 4 * 86_400_000);
    assert.deepEqual([orgs.has(o.id), await deletions(o.id), (await o.org()).owner], [false, 0, '']);
  });

test('a deletion that goes on the next day first cancels a subscription paid for meanwhile', async () => {
  const o = await owner('meanwhile');
  await justBefore(
    '/organizations/org_',
    () => Promise.reject(new Error('WorkOS down')),
    () => o.client(`/v1/orgs/${o.id}`, { method: 'DELETE' }),
  );
  assert.equal(await o.send('subscription.activated', 'sub', o.first, 0, 1), 'review');
  asked.length = 0;
  standing.down = true;
  try {
    await tomorrow();
  } finally {
    standing.down = false;
  }
  assert.deepEqual([orgs.has(o.id), await deletions(o.id)], [true, 1]);
  await recoverOrgs(env, Date.now() + 4 * 86_400_000);
  assert.ok(asked.some((a) => a.path.endsWith('/cancel-order') && a.body.orderId === 'meanwhile_sub'));
  assert.deepEqual([orgs.has(o.id), await deletions(o.id), await o.status(o.first)], [false, 0, 'review']);
});

test('a deletion that stopped before it marked the organization leaves it to its owner', async () => {
  const o = await owner('unmarked');
  await justBefore(
    MARKS,
    () => Promise.reject(new Error('space down')),
    async () => assert.ok((await o.client(`/v1/orgs/${o.id}`, { method: 'DELETE' })).status >= 500),
  );
  assert.equal(await deletions(o.id), 1);
  await tomorrow();
  assert.deepEqual([orgStateOf(await o.org()), orgs.has(o.id), await deletions(o.id)], ['pending', true, 0]);
});

test('an organization is not deleted while Waffo answers 503', async () => {
  const o = await owner('busy');
  assert.equal(await o.send('subscription.activated', 'sub', o.first, 0, 1), 'applied');
  const before = { ...(await o.org()) };
  standing.down = 503;
  try {
    assert.equal((await o.client(`/v1/orgs/${o.id}`, { method: 'DELETE' })).status, 502);
  } finally {
    standing.down = false;
  }
  assert.deepEqual({ ...(await o.org()), deleted: undefined }, { ...before, deleted: undefined });
  assert.deepEqual([orgs.has(o.id), await deletions(o.id)], [true, 0]);
});

type Owner = Awaited<ReturnType<typeof owner>>;
/** While payments are not set up on the Hub, as far as `missing` says. */
async function unset<T>(missing: 'WAFFO_TEST_MODE' | 'WAFFO_TEST_PRIVATE_KEY', during: () => Promise<T>): Promise<T> {
  const was = env[missing];
  env[missing] = undefined;
  try {
    return await during();
  } finally {
    env[missing] = was;
  }
}
const CHARGING: [string, (o: Owner) => Promise<unknown>][] = [
  ['works', (o) => o.send('subscription.activated', 'sub', o.first, 0, 1)],
  [
    'failed a charge',
    async (o) => {
      await o.send('subscription.activated', 'sub', o.first, 0, 1);
      await o.send('subscription.past_due', 'sub', o.first, 1);
    },
  ],
  ['reached D1 and not its space', (o) => refusing('status', () => o.send('subscription.past_due', 'sub', o.first, 0))],
  [
    'was canceled and taken back, under review',
    async (o) => {
      const second = await o.checkout();
      await o.send('subscription.activated', 'one', o.first, 1, 1);
      await o.send('subscription.activated', 'sub', second, 0, 1);
      await o.send('subscription.canceled', 'one', o.first, 2);
      await o.send('subscription.canceling', 'sub', second, 3);
      await o.send('subscription.uncanceled', 'sub', second, 4);
    },
  ],
];
for (const [i, [what, pay]] of CHARGING.entries())
  for (const missing of ['WAFFO_TEST_MODE', 'WAFFO_TEST_PRIVATE_KEY'] as const)
    test(`with payments not set up (${missing}), an organization whose subscription ${what} is not deleted, and nothing changes`, async () => {
      const o = await owner(`unset${i}${missing === 'WAFFO_TEST_MODE' ? 'a' : 'b'}`);
      await pay(o);
      const all = async () => [
        JSON.stringify(await orgAsk(env, o.id, { op: 'org' })),
        (await env.DB.prepare('SELECT * FROM billing_test_checkouts WHERE org_id = ?').bind(o.id).all()).results,
        orgs.has(o.id),
        await deletions(o.id),
      ];
      const before = await all();
      const remove = () => o.client(`/v1/orgs/${o.id}`, { method: 'DELETE' });
      const r = await unset(missing, remove);
      assert.equal(r.status, 409);
      assert.match(r.body.error, /not deleted.*may still charge.*cannot reach the payment provider/);
      assert.doesNotMatch(r.body.error, /WAFFO|config|set up/i);
      assert.deepEqual(await all(), before);
      assert.equal((await remove()).status, 200, 'and once they are set up it is');
      assert.ok(asked.some((a) => a.path.endsWith('/cancel-order') && a.body.orderId.startsWith(`unset${i}`)));
    });

const OVER: [string, 'subscription' | 'prepaid', (o: Owner) => Promise<unknown>][] = [
  ['nothing paid', 'subscription', async () => {}],
  ['a prepaid period', 'prepaid', (o) => o.send('order.completed', 'sub', o.first, 0)],
  [
    'a subscription that ended',
    'subscription',
    async (o) => {
      await o.send('subscription.activated', 'sub', o.first, 0, 1);
      await o.send('subscription.canceled', 'sub', o.first, 1);
    },
  ],
  [
    'a canceled subscription, until its period ends',
    'subscription',
    async (o) => {
      await o.send('subscription.activated', 'sub', o.first, 0, 1);
      await o.send('subscription.canceling', 'sub', o.first, 1);
    },
  ],
  [
    'a first payment under review whose subscription ended',
    'subscription',
    async (o) => {
      await o.send('subscription.canceled', 'sub', o.first, 1);
      assert.equal(await o.send('subscription.activated', 'sub', o.first, 0, 1), 'review');
    },
  ],
  [
    'a second subscription under review, canceled',
    'subscription',
    async (o) => {
      const second = await o.checkout();
      await o.send('subscription.activated', 'one', o.first, 1, 1);
      assert.equal(await o.send('subscription.activated', 'two', second, 0, 1), 'review');
      await o.send('subscription.canceled', 'one', o.first, 2);
      await o.send('subscription.canceling', 'two', second, 3);
    },
  ],
];
for (const [i, [what, pay, does]] of OVER.entries())
  test(`with payments not set up, an organization with ${what} is deleted`, async () => {
    const o = await owner(`over${i}`, pay);
    await does(o);
    const r = await unset('WAFFO_TEST_MODE', () => o.client(`/v1/orgs/${o.id}`, { method: 'DELETE' }));
    assert.deepEqual([r.status, orgs.has(o.id), orgStateOf(await o.org()), await deletions(o.id)], [200, false, 'deleted', 0], r.body.error);
  });

test('a deletion that goes on the next day waits for payments to be set up when one was paid meanwhile', async () => {
  const o = await owner('unsetlater');
  await justBefore(
    '/organizations/org_',
    () => Promise.reject(new Error('WorkOS down')),
    () => o.client(`/v1/orgs/${o.id}`, { method: 'DELETE' }),
  );
  assert.equal(await o.send('subscription.activated', 'sub', o.first, 0, 1), 'review');
  await unset('WAFFO_TEST_MODE', tomorrow);
  assert.deepEqual([orgs.has(o.id), await deletions(o.id)], [true, 1]);
  await recoverOrgs(env, Date.now() + 4 * 86_400_000);
  assert.deepEqual([orgs.has(o.id), await deletions(o.id)], [false, 0]);
});

test('news of an order that comes while its cancellation fails does not keep the organization marked deleted', async () => {
  const o = await owner('noisy');
  const second = await o.checkout();
  assert.equal(await o.send('subscription.activated', 'one', o.first, 1, 1), 'applied');
  assert.equal(await o.send('subscription.activated', 'two', second, 0, 1), 'review');
  await justBefore(
    '/cancel-order',
    async () => {
      await orgAsk(env, o.id, { op: 'org', set: { name: 'renamed meanwhile' } });
      standing.down = true;
    },
    async () => assert.equal((await o.client(`/v1/orgs/${o.id}`, { method: 'DELETE' })).status, 502),
  ).finally(() => (standing.down = false));
  assert.deepEqual([orgStateOf(await o.org()), (await o.org()).name, await deletions(o.id)], ['active', 'renamed meanwhile', 0]);
});

test('an end D1 never heard of keeps a late first payment from opening an unpaid organization', async () => {
  const o = await owner('unopened');
  assert.ok(Number(await refusing('status', () => o.send('subscription.canceled', 'sub', o.first, 1))) >= 500);
  assert.equal(await o.status(o.first), 'pending');
  for (const again of ['', 'again']) assert.equal(await o.send('subscription.activated', 'sub', o.first, 0, 1, again), 'review');
  assert.deepEqual([orgStateOf(await o.org()), await o.flagged()], ['pending', true]);
});

test('deleting an organization cancels the order a change of seats opened, under review too', async () => {
  const o = await owner('moved');
  assert.equal(await o.send('subscription.activated', 'one', o.first, 0, 1), 'applied');
  const three = await o.checkout({ seats: 3 });
  const five = await o.checkout({ seats: 5 });
  assert.equal(await o.send('subscription.plan_changed', 'one', five, 2), 'applied');
  assert.equal(await o.send('subscription.plan_changed', 'two', three, 1), 'review');
  asked.length = 0;
  assert.equal((await o.client(`/v1/orgs/${o.id}`, { method: 'DELETE' })).status, 200);
  assert.deepEqual(
    asked
      .filter((a) => a.path.endsWith('/cancel-order'))
      .map((a) => a.body.orderId)
      .sort(),
    ['moved_one', 'moved_two'],
  );
});

test('paid on the last page after the seventh day, before MOGA heard of it: looking keeps it, and the news opens it', async () => {
  const o = await owner('late');
  assert.deepEqual(await monthLater(o), { kept: true, listed: true, another: 201 });
  assert.equal(await o.send('subscription.activated', 'sub', o.first, 0, 1), 'applied');
  assert.deepEqual([orgStateOf(await o.org()), orgs.has(o.id)], ['active', true]);
});

test('a payment that comes while its owner looks opens the organization, which is kept', async () => {
  for (const [at, name] of [
    ['/user_management/organization_memberships', 'looked'],
    ['"op":"org"', 'looking'],
  ] as const) {
    const o = await owner(name);
    await orgAsk(env, o.id, { op: 'org', set: { created: inMonths(-1) } });
    let said: unknown;
    await justBefore(
      at,
      async () => (said = await o.send('subscription.activated', 'sub', o.first, 0, 1)),
      () => o.client('/v1/me/orgs'),
    );
    assert.deepEqual([said, orgStateOf(await o.org()), orgs.has(o.id)], ['applied', 'active', true], name);
  }
});

/** News of a first payment the Hub refuses before it binds the order: what it was refused for, and what puts it right. */
const REFUSALS: { name: string; status: number; wrong?: Record<string, unknown>; set?: Partial<typeof env> }[] = [
  { name: 'product', status: 403, set: { WAFFO_TEST_PRODUCTS: JSON.stringify({ ...PRODUCTS, team_monthly: 'PROD_fxOther' }) } },
  { name: 'payer', status: 403, set: { WAFFO_TEST_ALLOW_USERS: 'somebody_else' } },
  { name: 'currency', status: 403, wrong: { currency: 'EUR' } },
  { name: 'interval', status: 403, wrong: { billingPeriod: 'yearly' } },
  { name: 'undated', status: 400, wrong: { currentPeriodEnd: undefined } },
];
for (const { name, status, wrong, set } of REFUSALS)
  test(`a payment refused for its ${name} before its order is known does not cost the organization, and opens it once put right`, async () => {
    const o = await owner(`refused${name}`);
    const pay = (more: Record<string, unknown> = {}) =>
      deliver(
        'subscription.activated',
        { orderId: `refused${name}`, orderMerchantExternalId: o.first, currentPeriodEnd: inMonths(1), ...more },
        `refused:${name}`,
      );
    const was = Object.fromEntries(Object.keys(set ?? {}).map((k) => [k, env[k as keyof typeof env]]));
    Object.assign(env, set);
    try {
      assert.equal((await pay(wrong)).status, status);
      const row = await env.DB.prepare('SELECT order_id FROM billing_test_checkouts WHERE external_id = ?').bind(o.first).first<{ order_id: string | null }>();
      assert.equal(row!.order_id, null, 'nothing in D1 says it was paid');
      await orgAsk(env, o.id, { op: 'org', set: { created: inMonths(-1) } });
      for (let i = 0; i < 2; i++) assert.equal((await o.client('/v1/me/orgs')).body.orgs.length, 1);
    } finally {
      Object.assign(env, was);
    }
    assert.equal(orgs.has(o.id), true);
    assert.equal((await pay()).body.outcome, 'applied');
    assert.equal(orgStateOf(await o.org()), 'active');
  });

test('a first payment that reached MOGA and opened nothing yet sells nothing more, and its owner is told', async () => {
  const o = await owner('arrived', 'prepaid');
  unreadable.invitations = true;
  try {
    assert.equal(await o.send('order.completed', 'once', o.first, 0), 503);
  } finally {
    unreadable.invitations = false;
  }
  assert.equal(await o.flagged(), true);
  for (const body of [{ pay: 'subscription' }, { pay: 'prepaid', months: 1 }]) {
    const r = await o.client(`/v1/orgs/${o.id}/checkout`, { body });
    assert.equal(r.status, 409);
    assert.match(r.body.error, /payment.*reached MOGA.*Do not pay again/);
  }
  // the next delivery opens it, and there is nothing to be told any more
  assert.equal(await o.send('order.completed', 'once', o.first, 0), 'applied');
  assert.deepEqual([orgStateOf(await o.org()), await o.flagged()], ['active', false]);
});

/** A first payment its space kept while D1 could not write that, so its checkout still says pending. */
async function cutOff(name: string) {
  const o = await owner(name);
  assert.ok(Number(await refusing('status', () => o.send('subscription.activated', 'sub', o.first, 0, 1))) >= 500);
  assert.deepEqual([await o.status(o.first), orgStateOf(await o.org())], ['pending', 'active']);
  return { ...o, again: (id = 'again') => o.send('subscription.activated', 'sub', o.first, 0, 1, id) };
}

test('a first payment D1 did not hear of is told once redelivered under another id, with a second one under review', async () => {
  const o = await owner('retold2');
  const second = await o.checkout();
  assert.ok(Number(await refusing('status', () => o.send('subscription.activated', 'one', o.first, 0, 1))) >= 500);
  assert.equal(await o.status(o.first), 'pending');
  const before = JSON.stringify(await o.org());
  assert.equal(await o.send('subscription.activated', 'one', o.first, 0, 1, 'again'), 'stale');
  assert.equal(await o.status(o.first), 'active');
  assert.equal(await o.send('subscription.activated', 'two', second, 0, 1), 'review');
  assert.equal(await o.send('subscription.activated', 'one', o.first, 0, 1, 'more'), 'stale');
  assert.deepEqual([await o.status(o.first), await o.status(second), JSON.stringify(await o.org())], ['active', 'review', before]);
});

test('told late, it does not take back a cancellation D1 heard', async () => {
  for (const [type, status] of [
    ['subscription.canceling', 'canceling'],
    ['subscription.canceled', 'canceled'],
    ['subscription.past_due', 'past_due'],
  ] as const) {
    const o = await cutOff(`latex${status.replace('_', '')}`);
    assert.equal(await o.send(type, 'sub', o.first, 1), 'applied');
    assert.equal(await o.status(o.first), status);
    assert.equal(await o.again(), 'stale');
    assert.equal(await o.status(o.first), status);
  }
});

test('told late, D1 gets the cancellation only the space heard, not the payment before it', async () => {
  for (const [type, status] of [
    ['subscription.canceling', 'canceling'],
    ['subscription.canceled', 'canceled'],
  ] as const) {
    const o = await cutOff(`latey${status}`);
    assert.ok(Number(await refusing('status', () => o.send(type, 'sub', o.first, 1))) >= 500);
    assert.equal(await o.status(o.first), 'pending');
    assert.equal(await o.again(), 'stale');
    assert.equal(await o.status(o.first), status);
  }
});

test('told late, an order that ended before another took its place is canceled in D1, and the other is left alone', async () => {
  const o = await cutOff('latereplaced');
  assert.ok(Number(await refusing('status', () => o.send('subscription.canceled', 'sub', o.first, 1))) >= 500);
  const second = await o.checkout();
  assert.equal(await o.send('subscription.activated', 'two', second, 2, 2), 'applied');
  assert.equal(await o.again(), 'stale');
  assert.deepEqual([await o.status(o.first), await o.status(second), (await o.org()).sub!.orderId], ['canceled', 'active', 'latereplaced_two']);
});

test('told late, it changes nothing after a newer renewal', async () => {
  const o = await cutOff('laterenewed');
  assert.equal(await o.send('subscription.renewed', 'sub', o.first, 1, 2), 'applied');
  const row = () => env.DB.prepare('SELECT * FROM billing_test_checkouts WHERE external_id = ?').bind(o.first).first();
  const before = [JSON.stringify(await row()), JSON.stringify(await o.org())];
  assert.equal(await o.again(), 'stale');
  assert.deepEqual([JSON.stringify(await row()), JSON.stringify(await o.org())], before);
});

test('a cancellation written while the late news is read is not taken back', async () => {
  const o = await cutOff('laterace');
  let said: unknown;
  await justBefore(
    '"dedupKey"',
    async () => {
      // D1 hears of the end between the late news reading the checkout and writing it
      said = await o.send('subscription.canceled', 'sub', o.first, 1);
    },
    () => o.again(),
  );
  assert.deepEqual([said, await o.status(o.first), orgStateOf(await o.org())], ['applied', 'canceled', 'suspended']);
});

test('told late, news of a refund stays as it was recorded, and the checkout says what the organization has', async () => {
  const o = await cutOff('laterefund');
  const refund = await deliver('refund.succeeded', { orderId: 'laterefund_sub', orderMerchantExternalId: o.first }, 'laterefund:refund');
  assert.deepEqual([refund.status, refund.body.outcome], [200, 'look']);
  const kept = () => env.DB.prepare("SELECT * FROM billing_test_events WHERE event_id = 'laterefund:refund'").first();
  const before = [JSON.stringify(await kept()), JSON.stringify(await o.org())];
  assert.equal(await o.again(), 'stale');
  assert.deepEqual([JSON.stringify(await kept()), JSON.stringify(await o.org())], before);
  assert.equal(await o.status(o.first), (await o.org()).sub!.status);
});

test('late news that does not fit the checkout writes nothing', async () => {
  const o = await cutOff('latewrong');
  const other = await cutOff('lateother');
  const good = { orderId: 'latewrong_sub', orderMerchantExternalId: o.first, currentPeriodEnd: inMonths(1) };
  const rows = async () =>
    JSON.stringify(
      (await env.DB.prepare('SELECT * FROM billing_test_checkouts WHERE org_id IN (?, ?) ORDER BY external_id').bind(o.id, other.id).all()).results,
    );
  const before = [await rows(), JSON.stringify(await o.org()), JSON.stringify(await other.org())];
  for (const [i, wrong] of [
    { orderId: 'lateother_sub' }, // another organization's order
    { orderMerchantExternalId: other.first }, // another organization's checkout
    { orderId: 'latewrong_unknown' },
    { orderMetadata: { moga_org_id: other.id } },
    { currency: 'EUR' },
    { billingPeriod: 'yearly' },
  ].entries())
    assert.equal((await deliver('subscription.activated', { ...good, ...wrong }, `latewrong:${i}`)).status, 403, JSON.stringify(wrong));
  assert.deepEqual([await rows(), JSON.stringify(await o.org()), JSON.stringify(await other.org())], before);
  // a longer period than was given is money to look at, never that payment told again
  assert.equal(
    (await deliver('subscription.activated', { ...good, currentPeriodEnd: inMonths(3) }, 'latewrong:longer', new Date(0).toISOString())).body.outcome,
    'review',
  );
  assert.equal(await o.status(o.first), 'review');
});

test('news of no payment that comes first does not have D1 say the checkout was paid', async () => {
  for (const type of ['subscription.canceling', 'subscription.past_due', 'subscription.uncanceled']) {
    const o = await owner(`latenone${type.length}`);
    assert.equal(await o.send(type, 'sub', o.first, 0), 'stale');
    assert.deepEqual([await o.status(o.first), orgStateOf(await o.org())], ['pending', 'pending']);
  }
});

test('fewer seats told once the organization stopped hold when a charge opens it again', async () => {
  const o = await owner('lateless');
  await o.send('subscription.activated', 'sub', await o.checkout({ pay: 'subscription', seats: 3 }), 0, 1);
  const less = await o.checkout({ seats: 1 });
  await o.sub({ periodEnd: inMonths(-1) });
  assert.equal(await o.send('subscription.plan_changed', 'sub', less, 1), 'applied');
  assert.equal(orgStateOf(await o.org()), 'suspended');
  assert.equal(await o.send('subscription.renewed', 'sub', less, 2, 2), 'applied');
  assert.deepEqual([orgStateOf(await o.org()), (await o.org()).seats, await o.flagged()], ['active', 1, false]);
});

for (const [name, at] of [
  ['with', 1],
  ['after', 2],
] as const)
  test(`a change of seats told ${name} a renewal never shortens what either paid for`, async () => {
    const o = await owner(`ends${name}`);
    await o.send('subscription.activated', 'sub', o.first, 0, 1);
    const short = await o.checkout({ seats: 2 });
    assert.equal(await o.send('subscription.renewed', 'sub', o.first, at, 2), 'applied');
    const { periodEnd } = (await o.org()).sub!;
    assert.equal(await o.send('subscription.plan_changed', 'sub', short, 1, 1), 'applied');
    assert.deepEqual([(await o.org()).sub!.periodEnd, (await o.org()).seats], [periodEnd, 2]);
    // one that starts a longer period, told after the renewal
    const longer = await owner(`longer${name}`);
    await longer.send('subscription.activated', 'sub', longer.first, 0, 1);
    const change = await longer.checkout({ seats: 2 });
    await longer.send('subscription.renewed', 'sub', longer.first, at, 2);
    assert.equal(await longer.send('subscription.plan_changed', 'sub', change, 1, 3), 'applied');
    assert.ok((await longer.org()).sub!.periodEnd! > periodEnd!);
  });

test('a subscription paid for once its organization is deleted charges no more', async () => {
  const o = await owner('leftopen');
  assert.equal((await o.client(`/v1/orgs/${o.id}`, { method: 'DELETE' })).status, 200);
  assert.equal(await o.send('subscription.activated', 'sub', o.first, 0, 1), 'review');
  assert.equal(standing.orders.get('leftopen_sub'), 'canceling');
});

test('one paid for nothing that Waffo does not cancel is told to a person as one that may still charge', async () => {
  const o = await owner('stubborn');
  const second = await o.checkout();
  await o.send('subscription.activated', 'one', o.first, 0, 1);
  standing.down = true;
  assert.equal(await o.send('subscription.activated', 'two', second, 1, 1).finally(() => void (standing.down = false)), 'review');
  const [waits] = (await paymentsWaiting(env)).filter((p) => p.id === second);
  assert.match(waits!.news[0]!.why!, /may still charge/);
});
