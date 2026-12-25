// A change of plan or seats on a running subscription, delivered as payment news really is (hub/billing-sold.ts,
// hub/space.ts, formal/billing/Change.tla): cut off between the space and D1, repeated, late, or after a renewal.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planOf } from '../hub/plans.ts';
import { orgAsk } from '../hub/space.ts';
import { PRODUCTS, asked, env, person, deliver, inMonths, refusing } from './hub-pay.ts';

/** Someone paying by subscription, with the deliveries of one order: a person on Plus, or an organization of one seat. */
async function subscriber(kind: 'person' | 'org', name: string) {
  const org = kind === 'org';
  const user = `user_${name}`;
  const orderId = `ORD_${name}`;
  const client = await person(user);
  const made = org
    ? await client('/v1/orgs', { body: { name, pay: 'subscription' } })
    : await client('/v1/billing/test/checkout', { body: { plan: 'plus', interval: 'monthly' } });
  assert.equal(made.status, 201);
  const first: string = org ? made.body.checkout.checkout_id : made.body.checkout_id;
  const start = Date.now();
  const send = (type: string, checkout: string, at: number, extra: Record<string, unknown> = {}, id = `${orderId}:${type}:${checkout}:${at}`) =>
    deliver(
      `subscription.${type}`,
      { orderId, orderMerchantExternalId: checkout, billingPeriod: 'monthly', ...extra },
      id,
      new Date(start + at * 1000).toISOString(),
    );
  const opened = await send('activated', first, 0, { currentPeriodEnd: inMonths(1) });
  assert.equal(opened.body.outcome, 'applied');
  const seats = { plus: 1, pro: 3, studio: 5 } as const;
  type Plan = keyof typeof seats;
  const is = (plan: Plan) => (org ? seats[plan] : plan);
  return {
    first,
    send,
    /** what stands for a plan here: an organization buys seats instead */
    is,
    /** opens a change to a plan */
    change: async (plan: Plan | number) => {
      const r = await client(org ? `/v1/orgs/${made.body.id}/checkout` : '/v1/billing/test/change', {
        body: org ? { seats: typeof plan === 'number' ? plan : seats[plan] } : { plan, interval: 'monthly' },
      });
      assert.equal(r.status, 201, JSON.stringify(r.body));
      return r.body.checkout_id as string;
    },
    /** what they have now */
    has: async () => (org ? (await orgAsk(env, made.body.id, { op: 'org' })).org!.seats : (await planOf(env, user)).plan),
    /** what D1 says their order sells */
    sells: async () => {
      const row = await env.DB.prepare('SELECT plan, product_id, seats FROM billing_test_checkouts WHERE external_id = ?')
        .bind(first)
        .first<{ plan: string; product_id: string; seats: number }>();
      if (!org) assert.equal(row!.product_id, PRODUCTS[`${row!.plan as Plan}_monthly`]);
      return org ? row!.seats : row!.plan;
    },
    status: async (checkout: string) =>
      (await env.DB.prepare('SELECT status FROM billing_test_checkouts WHERE external_id = ?').bind(checkout).first<{ status: string }>())!.status,
  };
}

for (const kind of ['org', 'person'] as const)
  for (const column of ['status', 'plan'] as const)
    test(`${kind}: a plan change cut off at D1's ${column} is finished by its next delivery, and its renewal keeps it`, async () => {
      const s = await subscriber(kind, `cut${kind}${column}`);
      const pro = await s.change('pro');
      const calls = asked.length;
      assert.ok((await refusing(column, () => s.send('plan_changed', pro, 1))).status >= 500);
      assert.equal(await s.has(), s.is('pro'));

      const again = await s.send('plan_changed', pro, 1);
      assert.deepEqual([again.status, again.body.outcome], [200, 'duplicate']);
      assert.deepEqual([await s.sells(), await s.status(pro)], [s.is('pro'), 'active']);
      assert.equal((await s.send('renewed', s.first, 2, { currentPeriodEnd: inMonths(2) })).body.outcome, 'applied');
      assert.equal(await s.has(), s.is('pro'));

      // delivered once more after a newer change: it takes nothing back, under its own event id or a new one
      assert.equal(asked.length, calls, 'a delivery asks the provider for nothing');
      const studio = await s.change('studio');
      const opened = asked.length;
      assert.equal((await s.send('plan_changed', studio, 3)).body.outcome, 'applied');
      for (const [at, id] of [
        [1, undefined],
        [4, `again${kind}${column}`],
      ] as const) {
        assert.equal((await s.send('plan_changed', pro, at, {}, id)).body.outcome, 'duplicate');
        assert.deepEqual([await s.has(), await s.sells()], [s.is('studio'), s.is('studio')]);
      }
      assert.equal(asked.length, opened, 'nor does any after it');
    });

for (const kind of ['org', 'person'] as const)
  test(`${kind}: a renewal that comes before the cut-off change is delivered again keeps the change`, async () => {
    const s = await subscriber(kind, `early${kind}`);
    const pro = await s.change('pro');
    await refusing('plan', () => s.send('plan_changed', pro, 1));
    assert.deepEqual([await s.sells(), await s.status(pro)], [s.is('plus'), 'pending'], 'D1 keeps both writes or neither');
    assert.equal((await s.send('renewed', s.first, 2, { currentPeriodEnd: inMonths(2) })).body.outcome, 'applied');
    assert.equal(await s.has(), s.is('pro'));
    assert.equal((await s.send('plan_changed', pro, 1)).body.outcome, 'duplicate');
    assert.deepEqual([await s.has(), await s.sells()], [s.is('pro'), s.is('pro')]);
  });

for (const kind of ['org', 'person'] as const)
  test(`${kind}: a paid change that first arrives after a renewal still counts, and takes nothing else back`, async () => {
    const s = await subscriber(kind, `late${kind}`);
    const pro = await s.change('pro');
    const until = inMonths(2);
    assert.equal((await s.send('renewed', s.first, 2, { currentPeriodEnd: until })).body.outcome, 'applied');
    await s.send('canceling', s.first, 3);
    const late = await s.send('plan_changed', pro, 1);
    assert.equal(late.body.outcome, 'applied');
    assert.deepEqual([await s.has(), await s.sells()], [s.is('pro'), s.is('pro')]);
    assert.ok(late.body.until.startsWith(until), 'the renewed period stays');
    assert.equal(kind === 'org' ? late.body.state : late.body.status, 'canceling');
    // an order that ended is not brought back; what an organization paid for it is looked at
    const studio = await s.change('studio');
    await s.send('canceled', s.first, 5);
    assert.equal((await s.send('plan_changed', studio, 4)).body.outcome, kind === 'org' ? 'review' : 'stale');
  });

test('changes opened together, renewals, repeats and cut-off writes in any order are each given or looked at', async () => {
  let x = 2266;
  const roll = (n: number) => (x = (x * 48271) % 2147483647) % n;
  for (const kind of ['org', 'person'] as const) {
    const s = await subscriber(kind, `walk${kind}`);
    const paid: { checkout: string; at: number; buys: number | string; over: number | string; got?: 'applied' | 'review' | 'stale' }[] = [];
    let has: number | string = s.is('plus');
    let soldAt = 0;
    let behind = false; // a change stopped after the space kept it, and D1 has not heard since
    const did = { open: 0, renew: 0, cut: 0, repeat: 0, applied: 0, review: 0, stale: 0 };
    let at = 0;
    const deliverOne = async (i: number, cut: boolean) => {
      const p = paid[i]!;
      const fresh = !p.got;
      if (fresh) {
        // an organization's change was priced from the seats it had when it opened, and one that no longer fits is
        // looked at; a person's newest change is what they have
        const fits = p.at > soldAt && (kind === 'person' || p.over === has);
        p.got = fits ? 'applied' : kind === 'org' ? 'review' : 'stale';
        did[p.got]++;
        if (fits) [has, soldAt] = [p.buys, p.at];
      }
      const once = () => s.send('plan_changed', p.checkout, p.at);
      const r = cut ? await refusing(roll(2) ? 'status' : 'plan', once) : await once();
      if (r.status !== 200) behind ||= fresh && p.got === 'applied';
      else if (p.got !== 'review') behind = false;
      if (!cut) assert.equal(r.body.outcome, p.got === 'applied' && !fresh ? 'duplicate' : p.got);
    };
    for (let step = 0; step < 160; step++) {
      const does = roll(5);
      if (does < 2) {
        const buys = kind === 'org' ? Number(has) + 1 + roll(2) : has === 'pro' ? 'studio' : 'pro';
        paid.push({ checkout: await s.change(buys as 'pro' | number), at: ++at, buys, over: has });
        did.open++;
      } else if (does === 2) {
        await s.send('renewed', s.first, ++at, { currentPeriodEnd: inMonths(2) });
        did.renew++;
      } else if (paid.length) {
        // mostly the ones still on their way, in any order
        const waiting = paid.flatMap((p, i) => (p.got ? [] : [i]));
        const i = waiting.length && roll(3) ? waiting[roll(waiting.length)]! : roll(paid.length);
        await deliverOne(i, does === 3);
        did[does === 3 ? 'cut' : 'repeat']++;
      }
      assert.equal(await s.has(), has, `${kind} step ${step}`);
      if (!behind) assert.equal(await s.sells(), has, `${kind} step ${step}`);
    }
    for (const i of paid.keys()) await deliverOne(i, false);
    assert.deepEqual([await s.has(), await s.sells()], [has, has]);
    for (const p of paid)
      assert.equal(await s.status(p.checkout), p.got === 'applied' ? 'active' : p.got === 'review' ? 'review' : 'pending', `${kind} ${p.got} at ${p.at}`);
    const { open, renew, cut, repeat, applied, review, stale } = did;
    assert.ok(Math.min(open, renew, cut, repeat, applied, kind === 'org' ? review : stale) > 3, JSON.stringify(did));
  }
});

test('person: a change keeps the plan paid for when Waffo tells the end of the order before it first', async () => {
  for (const endFirst of [true, false]) {
    const s = await subscriber('person', `swap${endFirst}`);
    const pro = await s.change('pro');
    const end = () => s.send('canceled', s.first, 1);
    const told = () => s.send('plan_changed', pro, 2, { orderId: `ORD_swap${endFirst}_new`, currentPeriodEnd: inMonths(1) });
    for (const go of endFirst ? [end, told] : [told, end]) await go();
    assert.equal(await s.has(), 'pro');
  }
});
