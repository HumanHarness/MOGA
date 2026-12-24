// The payments that wait for a person who runs the Hub (hub/billing-review.ts, docs/decisions/hub.md#payment-review):
// each is listed with why, told once a day, settled with a note, and waits again only for another payment. And the switch
// that opens organizations' checkouts (hub/billing-pay.ts openOrgCheckout).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { paymentsWaiting, remindStaff } from '../hub/billing-review.ts';
import { orgStateOf } from '../hub/org-life.ts';
import { deliver, env, inMonths, owner, unreadable, url } from './hub-pay.ts';

const LATER = 2 * 3_600_000;
const moga = (body?: unknown) =>
  fetch(`${url}/v1/admin/payments`, {
    method: body ? 'POST' : 'GET',
    headers: { authorization: 'Bearer admin-secret' },
    body: body ? JSON.stringify(body) : undefined,
  }).then(async (r) => ({ status: r.status, body: (await r.json()) as any }));
/** Its refused news came long enough ago that the provider gave up. */
const givenUp = () => env.DB.prepare("UPDATE billing_test_events SET received_at = ? WHERE outcome = 'refused'").bind(inMonths(-1)).run();
const waiting = async (id: string) => (await paymentsWaiting(env)).find((p) => p.id === id);
const noInvitations = async <T>(during: () => Promise<T>) => {
  unreadable.invitations = true;
  return during().finally(() => void (unreadable.invitations = false));
};

test('with its switch off an organization buys nothing, and what was sold keeps working', async () => {
  const o = await owner('switch');
  env.WAFFO_ORG_CHECKOUT = undefined;
  try {
    assert.equal((await o.client(`/v1/orgs/${o.id}/checkout`, { body: { pay: 'subscription' } })).status, 503);
    // paid on a checkout opened before
    assert.equal(await o.send('subscription.activated', 'sub', o.first, 0, 1), 'applied');
    assert.equal(orgStateOf(await o.org()), 'active');
    const made = await o.client('/v1/orgs', { body: { name: 'Later', pay: 'subscription' } });
    assert.deepEqual([made.status, made.body.checkout], [201, null]);
    assert.equal((await o.client(`/v1/orgs/${o.id}/checkout`, { body: { seats: 3 } })).status, 503);
    assert.equal((await o.client(`/v1/orgs/${o.id}/cancel`, { body: {} })).status, 200);
  } finally {
    env.WAFFO_ORG_CHECKOUT = 'on';
  }
});

test('news refused while WorkOS is down is listed until a later delivery is taken', async () => {
  const o = await owner('outage', 'prepaid');
  assert.equal(await noInvitations(() => o.send('order.completed', 'once', o.first, 0)), 503);
  const p = (await waiting(o.first))!;
  assert.deepEqual([p.org, p.order, p.retrying, p.refused.length], [o.id, 'outage_once', true, 1]);
  assert.match(p.refused[0]!.why!, /occupied seats/);
  assert.equal(await o.send('order.completed', 'once', o.first, 0), 'applied');
  assert.equal(await waiting(o.first), undefined);
  // refused after it was taken, it waits for nobody
  assert.equal(await noInvitations(() => o.send('order.completed', 'once', o.first, 0)), 'duplicate');
  assert.equal(await waiting(o.first), undefined);
});

test('news given up on is settled with a note by who runs the Hub, and its owner may buy again', async () => {
  const o = await owner('gaveup', 'prepaid');
  await noInvitations(() => o.send('order.completed', 'once', o.first, 0));
  assert.equal((await o.client('/v1/admin/payments')).status, 403);
  assert.equal((await moga({ id: o.first, note: 'refunded' })).status, 409, 'it may still be delivered again');
  await givenUp();
  assert.equal((await moga({ id: o.first, note: ' ' })).status, 400);
  assert.equal((await moga({ id: 'moga_test_none', note: 'x' })).status, 404);
  assert.equal((await o.client(`/v1/orgs/${o.id}/checkout`, { body: { pay: 'prepaid' } })).status, 409);
  assert.equal((await moga({ id: o.first, note: 'refunded in full' })).status, 200);
  assert.equal(await waiting(o.first), undefined);
  assert.equal(await o.flagged(), false);
  assert.equal((await o.client(`/v1/orgs/${o.id}/checkout`, { body: { pay: 'prepaid' } })).status, 201);
  // told after all, the refunded order opens nothing
  assert.equal(await o.send('order.completed', 'once', o.first, 0, null, 'again'), 'duplicate');
  assert.equal(orgStateOf(await o.org()), 'pending');
  const trail = await fetch(`${url}/v1/admin/audit?target=${o.id}`, { headers: { authorization: 'Bearer admin-secret' } }).then((r) => r.json() as any);
  assert.equal(trail.audit.find((e: { action: string }) => e.action === 'payment_settle')?.detail.note, 'refunded in full');
});

test('a review settled stays settled when its payment is told again, and waits again for the next one', async () => {
  const o = await owner('settled');
  const second = await o.checkout();
  assert.equal(await o.send('subscription.activated', 'one', o.first, 0, 1), 'applied');
  assert.equal(await o.send('subscription.activated', 'two', second, 1, 1), 'review');
  assert.equal((await moga({ id: second, note: 'refunded' })).status, 200);
  assert.equal(await o.send('subscription.activated', 'two', second, 1, 1, 'again'), 'review');
  assert.equal(await waiting(second), undefined);
  // it was not canceled, and charges again
  assert.equal(await o.send('subscription.renewed', 'two', second, 2, 2), 'review');
  assert.equal((await waiting(second))?.org, o.id);
  await o.send('subscription.canceled', 'two', second, 3);
  assert.equal((await moga({ id: second, note: 'refunded and canceled' })).status, 200);
  assert.equal(await o.status(second), 'canceled');
});

test('news of an order no checkout of ours names is listed by its event', async () => {
  await deliver('subscription.activated', { orderId: 'ORD_stranger', currentPeriodEnd: inMonths(1) }, 'evt_stranger');
  const p = (await waiting('evt_stranger'))!;
  assert.deepEqual([p.org, p.user, p.order], [null, null, 'ORD_stranger']);
  await givenUp();
  assert.equal((await moga({ id: 'evt_stranger', note: 'a test order made in the dashboard' })).status, 200);
  assert.equal(await waiting('evt_stranger'), undefined);
});

test("MOGA's staff are told when a payment starts to wait, and once a day while it does", async (t) => {
  t.mock.method(console, 'error', () => {});
  const sent: string[] = [];
  Object.assign(env, { STAFF_EMAIL: 'staff@example.com', MAIL: { send: async (m: { text: string }) => void sent.push(m.text) } });
  try {
    const o = await owner('told');
    const second = await o.checkout();
    await o.send('subscription.activated', 'one', o.first, 0, 1);
    assert.equal(sent.length, 0);
    await o.send('subscription.activated', 'two', second, 1, 1);
    await o.send('subscription.activated', 'two', second, 1, 1, 'again');
    assert.equal(sent.filter((x) => x.includes(second)).length, 1);
    const late = await owner('toldlate', 'prepaid');
    await noInvitations(() => late.send('order.completed', 'once', late.first, 0));
    sent.length = 0;
    await remindStaff(env);
    assert.deepEqual([sent.length, sent[0]!.includes(second), sent[0]!.includes(late.first)], [1, true, false]);
    await remindStaff(env, Date.now() + LATER);
    assert.equal(sent[1]!.includes(late.first), true);
    for (const p of await paymentsWaiting(env)) if (!p.retrying) await moga({ id: p.id, note: 'done' });
    await givenUp();
    for (const p of await paymentsWaiting(env)) await moga({ id: p.id, note: 'done' });
    sent.length = 0;
    await remindStaff(env, Date.now() + LATER);
    assert.equal(sent.length, 0);
  } finally {
    Object.assign(env, { STAFF_EMAIL: undefined, MAIL: undefined });
  }
});
