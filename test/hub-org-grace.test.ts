// A failed charge gives an organization its 7 days even when the provider ends the subscription sooner, and its owner pays
// again in them (hub/org-pay.ts lapsed, docs/decisions/hub.md#lifecycle).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GRACE_DAYS, orgStateOf } from '../hub/org-life.ts';
import { orgAfter, type OrgProfile, type OrgSubEvent } from '../hub/org-pay.ts';
import { env, owner, url } from './hub-pay.ts';

const DAY = 86_400_000;
const days = (n: number) => new Date(Date.now() + n * DAY).toISOString();

/** An organization whose period ended a day ago, whose charge failed, and whose subscription the provider then ended. */
async function ended(name: string) {
  const o = await owner(name);
  assert.equal(await o.send('subscription.activated', 'sub', o.first, 0, 1), 'applied');
  const end = days(-1);
  await o.sub({ periodEnd: end });
  assert.equal(await o.send('subscription.past_due', 'sub', o.first, 1), 'applied');
  assert.equal(await o.send('subscription.canceled', 'sub', o.first, 2), 'applied');
  return { ...o, end, view: async () => (await o.client(`/v1/orgs/${o.id}`)).body };
}

test('it works until 7 days after its period, then stops, and says so', async () => {
  const o = await ended('lapsed');
  const v = await o.view();
  assert.deepEqual([v.state, v.billing.status, v.billing.earlier, v.quota > 0], ['past_due', 'canceled', undefined, true]);
  assert.equal(v.suspends, new Date(Date.parse(o.end) + GRACE_DAYS * DAY).toISOString());
  assert.equal(orgStateOf(await o.org(), days(GRACE_DAYS - 1.1)), 'past_due');
  assert.equal(orgStateOf(await o.org(), days(GRACE_DAYS)), 'suspended');
  // canceled from a page that has not heard
  assert.deepEqual((await o.client(`/v1/orgs/${o.id}/cancel`, { body: {} })).body.canceling, false);
  // late news of the failed charge brings no subscription back
  await o.send('subscription.past_due', 'sub', o.first, 3);
  assert.equal((await o.org()).sub!.status, 'canceled');
});

for (const pay of ['subscription', 'prepaid'] as const)
  test(`paid for again in those days by ${pay}, it is active with what was bought`, async () => {
    const o = await ended(`again${pay}`);
    const open = await o.checkout(pay === 'prepaid' ? { pay, months: 1, seats: 3 } : { pay, seats: 3 });
    assert.equal(await o.send(pay === 'prepaid' ? 'order.completed' : 'subscription.activated', 'new', open, 0, 1), 'applied');
    const org = await o.org();
    assert.deepEqual([orgStateOf(org), org.sub!.orderId, org.seats, await o.flagged()], ['active', `again${pay}_new`, 3, false]);
  });

test('a checkout an older Hub opened before, paid in those days, opens it too', async () => {
  const o = await ended('older');
  const open = await o.checkout();
  await env.DB.prepare('UPDATE billing_test_checkouts SET origin_order_id = NULL WHERE external_id = ?').bind(open).run();
  assert.equal(await o.send('subscription.activated', 'new', open, 0, 1), 'applied');
  assert.deepEqual([orgStateOf(await o.org()), await o.flagged()], ['active', false]);
});

test('MOGA may give it a plan then, and not while its subscription may still charge', async () => {
  const give = (id: string) =>
    fetch(`${url}/v1/admin/plans/${id}`, {
      method: 'PUT',
      headers: { authorization: 'Bearer admin-secret' },
      body: JSON.stringify({ plan: 'team', seats: 4, until: days(30) }),
    }).then((r) => r.status);
  const o = await ended('given');
  assert.equal(await give(o.id), 200);
  assert.equal(orgStateOf(await o.org()), 'active');
  const p = await owner('charging');
  await p.send('subscription.activated', 'sub', p.first, 0, 1);
  await p.send('subscription.past_due', 'sub', p.first, 1);
  assert.equal(await give(p.id), 409);
});

test('no order of the news works longer than the period paid for and 7 days', () => {
  const now = Date.parse('2027-02-01T00:00:00.000Z');
  const iso = (n: number) => new Date(now + n * DAY).toISOString();
  const start = { name: 'Org', owner: 'u', seats: 2, quota: null, created: iso(-40), plan: 'team', state: 'active' } as OrgProfile;
  const sub = { mode: 'test', pay: 'subscription', seats: 2, interval: 'monthly', orderId: 'o', externalId: 'x', status: 'active', eventAt: iso(-31) } as const;
  const news = ['subscription.past_due', 'subscription.canceled', 'subscription.canceling', 'subscription.uncanceled'];
  // the provider may name the period it could not charge for
  for (const claimed of [null, iso(0), iso(30)])
    for (const a of news)
      for (const b of news)
        for (const c of news) {
          let org: OrgProfile = { ...start, sub: { ...sub, periodEnd: iso(0) } };
          for (const [i, eventType] of [a, b, c].entries()) {
            const ev = { dedupKey: `${i}`, eventType, kind: 'subscription', months: null, originOrderId: null, mode: 'test', orderId: 'o', externalId: 'x' };
            const next = orgAfter(org, {
              ...ev,
              seats: 2,
              interval: 'monthly',
              plan: 'team',
              periodEnd: claimed,
              eventAt: iso(0.1 + i),
              now: iso(0.1 + i),
            } as OrgSubEvent);
            if (next !== 'stale') org = next;
          }
          assert.equal(orgStateOf(org, iso(GRACE_DAYS)), 'suspended', `${a}, ${b}, ${c}, claiming ${claimed}`);
        }
});

test('a last payment returned in full ends it at once, days of grace or not', () => {
  const org = {
    name: 'Org',
    owner: 'u',
    seats: 2,
    quota: null,
    created: days(-40),
    plan: 'team',
    state: 'past_due',
    sub: {
      mode: 'test',
      pay: 'subscription',
      seats: 2,
      interval: 'monthly',
      orderId: 'o',
      externalId: 'x',
      status: 'past_due',
      eventAt: days(-1),
      periodEnd: days(-1),
    },
  } as OrgProfile;
  const ev = {
    eventType: 'subscription.canceled',
    kind: 'subscription',
    originOrderId: null,
    mode: 'test',
    orderId: 'o',
    eventAt: days(0),
    now: days(0),
  } as OrgSubEvent;
  const [ended, refunded] = [orgAfter(org, ev), orgAfter(org, { ...ev, refunded: true })] as OrgProfile[];
  assert.deepEqual([orgStateOf(ended), orgStateOf(refunded)], ['past_due', 'suspended']);
});
