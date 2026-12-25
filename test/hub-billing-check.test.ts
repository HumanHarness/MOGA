// What Waffo took for organizations is compared with what reached the Hub (hub/billing-check.ts): only what does not
// match waits for a person, once.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { checkPayments } from '../hub/billing-check.ts';
import { paymentsWaiting } from '../hub/billing-review.ts';
import { deliver, env, listed, owner, standing } from './hub-pay.ts';

const HOUR = 3_600_000;
const ago = (hours: number) => new Date(Date.now() - hours * HOUR).toISOString();
const paid = (id: string, order: string, ext: string, hours = 3, total = '12.00') =>
  listed.payments.push({ id, orderId: order, orderMerchantExternalId: ext, createdAt: ago(hours), snapshotAmountDetails: { total } });
const charging = (order: string, ext: string, hours = 3) => listed.subscriptionOrders.push({ id: order, orderMerchantExternalId: ext, createdAt: ago(hours) });
/** The organization's payments that wait, by order, with why. */
const waits = async (org: string) =>
  (await paymentsWaiting(env, Date.now() + 5 * HOUR)).filter((p) => p.org === org).map((p) => [p.order, p.news.map((x) => x.why).join('; ')]);

beforeEach(() => {
  listed.payments = [];
  listed.subscriptionOrders = [];
  standing.down = false;
});

test('a payment whose news came is left alone; one that said nothing, or not its amount, waits once', async () => {
  const [told, silent, half] = [await owner('told'), await owner('silent'), await owner('half')];
  for (const o of [told, half]) assert.equal(await o.send('subscription.activated', 'sub', o.first, 0, 1), 'applied');
  await deliver('subscription.payment_succeeded', { orderId: 'told_sub', orderMerchantExternalId: told.first, chargedAmount: '12.00' }, 'PAY_told');
  paid('PAY_told', 'told_sub', told.first);
  paid('PAY_silent', 'silent_sub', silent.first);
  paid('PAY_half', 'half_sub', half.first);
  // more of them than one page holds
  for (let i = 0; i < 130; i++) paid(`PAY_other${i}`, `other${i}`, 'another product of this merchant', 4);
  paid('PAY_silent2', 'silent_sub', silent.first, 5);
  for (let i = 0; i < 2; i++) await checkPayments(env);
  assert.deepEqual(await waits(told.id), []);
  assert.match((await waits(half.id))[0]![1]!, /amount never reached/);
  const [one] = await waits(silent.id);
  assert.equal(one![0], 'silent_sub');
  assert.equal(one![1]!.match(/never came/g)!.length, 2, 'both payments, once each, from both pages');
  assert.equal((await silent.org()).state, 'pending', 'nothing is opened by it');
});

test('what may still be delivered, and a card kept for later, do not wait', async () => {
  const o = await owner('early');
  paid('PAY_early', 'early_sub', o.first, 0.5);
  paid('PAY_zero', 'early_sub', o.first, 3, '0.00');
  await checkPayments(env);
  assert.deepEqual(await waits(o.id), []);
});

test('a subscription that charges and pays for nothing waits, the one that pays does not', async () => {
  const o = await owner('double');
  const second = await o.checkout();
  assert.equal(await o.send('subscription.activated', 'sub', o.first, 0, 1), 'applied');
  charging('double_sub', o.first);
  charging('double_second', second);
  await checkPayments(env);
  const w = await waits(o.id);
  assert.deepEqual(
    w.map((x) => x[0]),
    ['double_second'],
  );
  assert.match(w[0]![1]!, /goes on charging/);
});

test('Waffo out of reach is an error, never a clean day', async () => {
  standing.down = true;
  await assert.rejects(checkPayments(env), /Waffo did not list payments/);
});
