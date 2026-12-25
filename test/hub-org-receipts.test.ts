// What an organization's payments took, and money that goes back (hub/billing-receipts.ts,
// docs/decisions/hub.md#payment-review): an amount that is off is told and stops nothing, a full refund of what keeps it
// working ends it and its subscription, anything else that goes back waits for a person, and a change of seats that waits
// for the next period is canceled with the subscription.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { paymentsWaiting } from '../hub/billing-review.ts';
import { orgStateOf } from '../hub/org-life.ts';
import { asked, deliver, env, lastSession, owner, standing } from './hub-pay.ts';
import { steps } from './hub-money.ts';

type Owner = Awaited<ReturnType<typeof owner>>;
const why = async (checkout: string) => (await paymentsWaiting(env)).find((p) => p.id === checkout)?.news.map((n) => n.why) ?? [];
const state = async (o: Owner) => orgStateOf(await o.org());
const canceled = (order: string) => asked.some((a) => a.path.endsWith('/cancel-order') && a.body.orderId === order);
const money = (total: string, charged = total) => ({ chargedAmount: charged, listPrice: { total, subtotal: total, taxAmount: '0.00', taxRate: 0 } });
const start = Date.now();
const news = (type: string, order: string, checkout: string, at: number, id: string, data: Record<string, unknown>) =>
  deliver(type, { orderId: order, orderMerchantExternalId: checkout, ...data }, id, new Date(start + at * 1000).toISOString()).then((r) => {
    assert.equal(r.status, 200, JSON.stringify(r.body));
    return r.body.outcome as string;
  });
const paid = (order: string, checkout: string, at: number, id: string, data = money('12.00')) =>
  news('subscription.payment_succeeded', order, checkout, at, id, data);
const refund = (order: string, checkout: string, at: number, payment: string, back = '12.00', of = '12.00', id = `REF_${payment}_${back}`) =>
  news('refund.succeeded', order, checkout, at, id, { paymentId: payment, refundStatus: 'succeeded', refundedAmount: back, originalChargedAmount: of });

test('each payment is compared with what its checkout quoted; one that is off is told and stops nothing', async () => {
  const o = await owner('amounts');
  await o.send('subscription.activated', 'sub', o.first, 0, 1);
  assert.equal(await paid('amounts_sub', o.first, 1, 'PAY_a1'), 'paid');
  const taxed = { chargedAmount: '12.96', listPrice: { total: '12.96', subtotal: '12.00', taxAmount: '0.96', taxRate: 8 } };
  assert.equal(await paid('amounts_sub', o.first, 2, 'PAY_a2', taxed), 'paid');
  assert.deepEqual(await why(o.first), []);
  assert.equal(await paid('amounts_sub', o.first, 3, 'PAY_a3', money('12.00', '1.00')), 'look');
  assert.match((await why(o.first))[0]!, /charged 1\.00.*quoted 12\.00/);
  assert.equal(await state(o), 'active');
});

test('a change of seats charges the difference at once and the new price after', async () => {
  const o = await owner('difference');
  await o.send('subscription.activated', 'one', o.first, 0, 1);
  const change = await o.checkout({ seats: 3 });
  const { changeAmount } = lastSession();
  await o.send('subscription.plan_changed', 'two', change, 1, 1);
  assert.equal(await paid('difference_two', change, 2, 'PAY_d1', money('36.00', changeAmount)), 'paid');
  assert.equal(await paid('difference_two', change, 3, 'PAY_d2', money('36.00')), 'paid');
  assert.equal(await paid('difference_two', change, 4, 'PAY_d3', money('30.00')), 'look');
});

test('fewer seats charge nothing while they wait; nothing charged is off anywhere else', async () => {
  const o = await owner('nothing');
  await o.send('subscription.activated', 'one', await o.checkout({ pay: 'subscription', seats: 3 }), 0, 1);
  const less = await o.checkout({ seats: 1 });
  assert.equal(await paid('nothing_two', less, 1, 'PAY_n1', money('0.00')), 'paid');
  await news('subscription.plan_change_scheduled', 'nothing_two', less, 1, 'nothing:s', {});
  assert.deepEqual([(await o.org()).seats, await why(less)], [3, []]);
  assert.equal(await paid('nothing_one', o.first, 2, 'PAY_n2', money('0.00')), 'look');
  await o.send('subscription.plan_changed', 'two', less, 3, 1);
  assert.equal(await paid('nothing_two', less, 4, 'PAY_n3', money('0.00')), 'look');

  const more = await owner('nothingmore');
  await more.send('subscription.activated', 'one', more.first, 0, 1);
  assert.equal(await paid('nothingmore_two', await more.checkout({ seats: 2 }), 1, 'PAY_n4', money('0.00')), 'look');
});

test('a one-time order says what it took itself; off, it still opens the organization', async () => {
  const o = await owner('oncepaid', 'prepaid');
  const data = { orderId: 'ORD_oncepaid', orderMerchantExternalId: o.first, ...money('12.00', '3.00') };
  assert.equal((await deliver('order.completed', data, 'PAY_once')).body.outcome, 'applied');
  assert.equal(await state(o), 'active');
  assert.match((await why(o.first))[0]!, /charged 3\.00/);
});

test('a full refund of the last payment ends the organization and its subscription, and it may pay again', async () => {
  const o = await owner('refunded');
  await o.send('subscription.activated', 'sub', o.first, 0, 1);
  await paid('refunded_sub', o.first, 1, 'PAY_r1');
  assert.equal(await refund('refunded_sub', o.first, 2, 'PAY_r1', '5.00'), 'look');
  assert.deepEqual([await state(o), canceled('refunded_sub')], ['active', false]);
  assert.equal(await refund('refunded_sub', o.first, 3, 'PAY_r1'), 'refunded');
  assert.deepEqual([await state(o), canceled('refunded_sub'), await o.status(o.first)], ['suspended', true, 'canceled']);
  // a repeat, and late news of the refunded period, change nothing
  assert.equal(await refund('refunded_sub', o.first, 3, 'PAY_r1'), 'refunded');
  await o.send('subscription.activated', 'sub', o.first, 0, 1, 'again');
  assert.equal(await state(o), 'suspended');
  const again = await o.checkout();
  assert.equal(await o.send('subscription.activated', 'next', again, 4, 1), 'applied');
});

test('refunded while Waffo cancels nothing, it stops and a person is told it may still charge', async () => {
  const o = await owner('stuckrefund');
  await o.send('subscription.activated', 'sub', o.first, 0, 1);
  await paid('stuckrefund_sub', o.first, 1, 'PAY_s1');
  standing.down = true;
  try {
    assert.equal(await refund('stuckrefund_sub', o.first, 2, 'PAY_s1'), 'look');
  } finally {
    standing.down = false;
  }
  assert.equal(await state(o), 'suspended');
  assert.match((await why(o.first))[0]!, /may still charge/);
  // deleting it asks Waffo again
  assert.equal((await o.client(`/v1/orgs/${o.id}`, { method: 'DELETE' })).status, 200);
  assert.equal(standing.orders.get('stuckrefund_sub'), 'canceling');
});

test('a prepaid period refunded in full ends; one of several, and a dispute, wait for a person', async () => {
  const o = await owner('prepaidback', 'prepaid');
  await o.send('order.completed', 'one', o.first, -5);
  assert.equal(await refund('prepaidback_one', o.first, -4, 'PAY_p1'), 'refunded');
  assert.equal(await state(o), 'suspended');
  const next = await o.checkout({ pay: 'prepaid', months: 1 });
  assert.equal(await o.send('order.completed', 'two', next, -3), 'applied');
  const more = await o.checkout({ months: 1 });
  assert.equal(await o.send('order.completed', 'three', more, -2), 'applied');
  assert.equal(await refund('prepaidback_three', more, -1, 'PAY_p3'), 'look');
  assert.equal(await news('chargeback.filed', 'prepaidback_two', next, -1, 'CHB_1', {}), 'look');
  assert.equal(await state(o), 'active');
  assert.deepEqual([(await why(more)).length, (await why(next)).length], [1, 1]);
});

test('a change of seats goes to the product the order does not have', async () => {
  const o = await owner('products');
  await o.send('subscription.activated', 'a', o.first, 0, 1);
  const had = [lastSession().productId];
  for (const [i, seats] of [2, 3, 4].entries()) {
    const change = await o.checkout({ seats });
    had.push(lastSession().productId);
    assert.equal(await o.send('subscription.plan_changed', `n${i}`, change, i + 1, 1), 'applied');
    assert.equal((await o.org()).seats, seats);
  }
  for (let i = 1; i < had.length; i++) assert.notEqual(had[i], had[i - 1]);
});

test('fewer seats that wait for the next period stand in the way of another change, and are canceled with the subscription', async () => {
  const o = await owner('fewer');
  await o.send('subscription.activated', 'one', await o.checkout({ pay: 'subscription', seats: 3 }), 0, 1);
  const less = await o.checkout({ seats: 1 });
  const change = (type: string, at: number) => news(`subscription.plan_change_${type}`, 'fewer_two', less, at, `fewer:${type}`, { orderStatus: 'pending' });
  assert.equal(await change('scheduled', 1), 'scheduled');
  assert.equal((await o.org()).seats, 3);
  assert.equal((await o.client(`/v1/orgs/${o.id}/checkout`, { body: { seats: 2 } })).status, 409);
  assert.equal((await o.client(`/v1/orgs/${o.id}/cancel`, { body: {} })).status, 200);
  assert.deepEqual([canceled('fewer_two'), canceled('fewer_one')], [true, true]);
});

test('fewer seats that failed leave the subscription as it was, and may be tried again', async () => {
  const o = await owner('failedchange');
  await o.send('subscription.activated', 'one', await o.checkout({ pay: 'subscription', seats: 3 }), 0, 1);
  const less = await o.checkout({ seats: 1 });
  await news('subscription.plan_change_scheduled', 'failedchange_two', less, 1, 'failedchange:s', {});
  await news('subscription.plan_change_failed', 'failedchange_two', less, 2, 'failedchange:f', {});
  assert.deepEqual([(await o.org()).seats, await state(o)], [3, 'active']);
  await o.checkout({ seats: 2 });
});

test('monkey: payments, renewals and refunds, late, again and out of order, leave it working only while something paid stands', async () => {
  for (let seed = 1; seed <= 12; seed++) {
    const name = `back${seed}`;
    const order = `${name}_sub`;
    const o = await owner(name);
    await o.send('subscription.activated', 'sub', o.first, 0, 1);
    await paid(order, o.first, 0, `PAY_${name}_1`);
    let period = 1;
    let ended = false;
    let looked = 0;
    const sent: (() => Promise<unknown>)[] = [];
    for (const [i, [op, a]] of steps(seed, 14).entries()) {
      const at = i + 1;
      if (op < 0.3 && !ended) {
        const n = ++period;
        const both = [() => o.send('subscription.renewed', 'sub', o.first, at, n), () => paid(order, o.first, at, `PAY_${name}_${n}`)];
        for (const go of a < 0.5 ? both : both.reverse()) await go();
        sent.push(...both);
      } else if (op < 0.45) {
        const part = () => refund(order, o.first, at, `PAY_${name}_${period}`, '2.00');
        const had = await state(o);
        await part();
        looked++;
        assert.equal(await state(o), had, `seed ${seed}: a partial refund changed it`);
      } else if (op < 0.6 && period > 1) {
        const had = await state(o);
        await refund(order, o.first, at, `PAY_${name}_${period - 1}`);
        looked++;
        assert.equal(await state(o), had, `seed ${seed}: the refund of an older payment changed it`);
      } else if (op < 0.7 && !ended) {
        const all = () => refund(order, o.first, at, `PAY_${name}_${period}`);
        assert.equal(await all(), 'refunded');
        sent.push(all);
        ended = true;
      } else if (sent.length) await sent[Math.floor(a * sent.length)]!();
      assert.equal(await state(o), ended ? 'suspended' : 'active', `seed ${seed}, step ${i}`);
      assert.equal(canceled(order), ended, `seed ${seed}, step ${i}: charges while it is stopped, or stopped while it works`);
    }
    assert.equal((await why(o.first)).length > 0, looked > 0, `seed ${seed}`);
    assert.equal(standing.orders.get(order) === 'canceling', ended);
  }
});

/** A change of seats as Waffo's Test Mode told it on 2026-12-25: the money, the end of the order before, the change. */
async function seatChange(name: string, seats = 2) {
  const o = await owner(name);
  await o.send('subscription.activated', 'one', o.first, 0, 1);
  await paid(`${name}_one`, o.first, 0, `PAY_${name}_1`);
  const change = await o.checkout({ seats });
  const { changeAmount } = lastSession();
  return {
    o,
    change,
    money: () => paid(`${name}_two`, change, 1, `PAY_${name}_2`, money('24.00', changeAmount)),
    end: () => o.send('subscription.canceled', 'one', o.first, 2),
    told: (again = '') => o.send('subscription.plan_changed', 'two', change, 3, 1, again),
    is: async () => [await state(o), (await o.org()).seats, (await o.org()).sub!.orderId, (await o.org()).sub!.status],
  };
}

test('a paid change of seats that ends the order before it never stops the organization', async () => {
  const c = await seatChange('live');
  assert.equal(await c.money(), 'paid');
  await c.end();
  assert.deepEqual(await c.is(), ['active', 1, 'live_one', 'active'], 'the period it paid for goes on');
  assert.equal(await c.told(), 'applied');
  const after = ['active', 2, 'live_two', 'active'];
  assert.deepEqual(await c.is(), after);
  assert.deepEqual([await c.told('again'), await c.end()], ['duplicate', 'duplicate']);
  assert.deepEqual([await c.is(), await c.o.flagged()], [after, false]);
  // the new order is the one that counts now
  await c.o.send('subscription.canceled', 'two', c.change, 4);
  assert.equal(await state(c.o), 'suspended');
});

test('a change of seats gives its seats whichever of its news comes first', async () => {
  const orders = ['money end told', 'end money told', 'end told money', 'told end money', 'told money end', 'money told end'];
  for (const [i, order] of orders.entries()) {
    const c = await seatChange(`order${i}`);
    for (const what of order.split(' ')) await c[what as 'money' | 'end' | 'told']();
    assert.deepEqual([await c.is(), await c.o.flagged()], [['active', 2, `order${i}_two`, 'active'], false], order);
  }
});

test('a change that waits for a person leaves the organization working', async () => {
  const c = await seatChange('heldchange');
  const other = await c.o.checkout({ seats: 3 });
  await c.o.send('subscription.plan_changed', 'one', other, 1);
  await c.money();
  assert.equal(await c.told(), 'review');
  await c.end();
  assert.deepEqual(await c.is(), ['active', 3, 'heldchange_one', 'active']);
});

test('a change of seats does not open an organization whose money went back', async () => {
  const c = await seatChange('backchange');
  assert.equal(await refund('backchange_one', c.o.first, 2, 'PAY_backchange_1'), 'refunded');
  await c.end();
  assert.equal(await c.told(), 'review');
  assert.equal(await state(c.o), 'suspended');
});

test('canceled between the money and the news of a change, its seats are given until the period ends', async () => {
  const c = await seatChange('cancelchange');
  await c.money();
  assert.equal((await c.o.client(`/v1/orgs/${c.o.id}/cancel`, { body: {} })).status, 200);
  assert.equal(canceled('cancelchange_two'), true);
  await c.end();
  assert.equal(await c.told(), 'applied');
  await c.o.send('subscription.canceling', 'two', c.change, 4);
  assert.deepEqual(await c.is(), ['canceling', 2, 'cancelchange_two', 'canceling']);
});

test('canceled while fewer seats wait, it ends with its period though Waffo says nothing, and no change waits', async () => {
  const o = await owner('dropped');
  await o.send('subscription.activated', 'one', await o.checkout({ pay: 'subscription', seats: 3 }), 0, 1);
  const less = await o.checkout({ seats: 1 });
  await news('subscription.plan_change_scheduled', 'dropped_two', less, 1, 'dropped:s', {});
  await paid('dropped_two', less, 1, 'PAY_drop', money('0.00'));
  standing.orders.set('dropped_one', 'canceling'); // Waffo ends it for the change
  assert.equal((await o.client(`/v1/orgs/${o.id}/cancel`, { body: {} })).status, 200);
  assert.deepEqual([canceled('dropped_two'), await o.status(less)], [true, 'canceled']);
  assert.deepEqual([await state(o), (await o.org()).seats, (await o.org()).sub!.status], ['canceling', 3, 'canceling']);
});

test('fewer seats take effect at the switch, on the order they opened, though the order before ends first', async () => {
  const o = await owner('switch');
  await o.send('subscription.activated', 'one', await o.checkout({ pay: 'subscription', seats: 3 }), 0, 1);
  const less = await o.checkout({ seats: 1 });
  await news('subscription.plan_change_scheduled', 'switch_two', less, 1, 'switch:s', {});
  // the period is over
  const past = new Date(Date.now() - 60_000).toISOString();
  await o.sub({ periodEnd: past });
  await env.DB.prepare('UPDATE billing_test_checkouts SET seat_end = ? WHERE external_id = ?').bind(past, less).run();
  const [first] = (await env.DB.prepare("SELECT external_id AS id FROM billing_test_checkouts WHERE order_id = 'switch_one'").all<{ id: string }>()).results;
  await o.send('subscription.canceled', 'one', first!.id, 2);
  assert.notEqual(await state(o), 'suspended');
  assert.equal(await o.send('subscription.plan_changed', 'two', less, 3, 1), 'applied');
  assert.deepEqual([await state(o), (await o.org()).seats, (await o.org()).sub!.status], ['active', 1, 'active']);
});
