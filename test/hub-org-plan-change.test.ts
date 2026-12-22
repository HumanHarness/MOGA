// A change of plan or seats on a running subscription, delivered as payment news really is (hub/billing.ts soldNow,
// hub/space.ts, formal/billing/Change.tla): cut off between the space and D1, repeated, late, or after a renewal.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planOf } from '../hub/plans.ts';
import { orgAsk } from '../hub/space.ts';
import { PRODUCTS, asked, env, person, deliver, inMonths } from './hub-pay.ts';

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
    change: async (plan: Plan) => {
      const r = await client(org ? `/v1/orgs/${made.body.id}/checkout` : '/v1/billing/test/change', {
        body: org ? { seats: seats[plan] } : { plan, interval: 'monthly' },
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

/** Runs `during` while D1 refuses to write one column of the checkouts, so a delivery stops after the space kept it. */
async function refusing<T>(column: 'status' | 'plan', during: () => Promise<T>): Promise<T> {
  await env.DB.prepare(
    `CREATE TRIGGER refuse_checkout BEFORE UPDATE OF ${column} ON billing_test_checkouts BEGIN SELECT RAISE(ABORT, 'interrupted'); END`,
  ).run();
  try {
    return await during();
  } finally {
    await env.DB.prepare('DROP TRIGGER refuse_checkout').run();
  }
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
      const studio = await s.change('studio');
      assert.equal((await s.send('plan_changed', studio, 3)).body.outcome, 'applied');
      for (const [at, id] of [
        [1, undefined],
        [4, `again${kind}${column}`],
      ] as const) {
        assert.equal((await s.send('plan_changed', pro, at, {}, id)).body.outcome, 'duplicate');
        assert.deepEqual([await s.has(), await s.sells()], [s.is('studio'), s.is('studio')]);
      }
      assert.equal(asked.length, calls + 1, 'only the second checkout asked the provider for anything');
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
    // an order that ended is not brought back
    const studio = await s.change('studio');
    await s.send('canceled', s.first, 5);
    assert.equal((await s.send('plan_changed', studio, 4)).body.outcome, 'stale');
  });

test('changes, renewals, repeats and cut-off writes in any order leave D1 selling what the space holds', async () => {
  let x = 2266;
  const roll = (n: number) => (x = (x * 48271) % 2147483647) % n;
  for (const kind of ['org', 'person'] as const) {
    const s = await subscriber(kind, `walk${kind}`);
    const paid: { checkout: string; at: number; plan: 'pro' | 'studio' }[] = [];
    const owed = new Set<number>();
    let kept = -1; // the newest change that reached the space
    const did = { change: 0, lost: 0, renew: 0, cut: 0, repeat: 0 };
    let at = 0;
    for (let step = 0; step < 120; step++) {
      const does = roll(4);
      const last = paid.at(-1);
      if (does === 0) {
        // fewer seats wait for the period to end, which a test above covers: here an organization only grows
        if (owed.size || (kind === 'org' && last?.plan === 'studio')) continue;
        const plan = last?.plan === 'pro' ? 'studio' : 'pro';
        const p = { checkout: await s.change(plan), at: ++at, plan } as const;
        owed.add(paid.push(p) - 1);
        // its first delivery stops at D1, or never comes
        if (roll(2)) {
          assert.ok((await refusing(roll(2) ? 'status' : 'plan', () => s.send('plan_changed', p.checkout, p.at))).status >= 500);
          kept = paid.length - 1;
          did.change++;
        } else did.lost++;
      } else if (does === 1) {
        await s.send('renewed', s.first, ++at, { currentPeriodEnd: inMonths(2) });
        did.renew++;
      } else if (paid.length) {
        const i = roll(paid.length);
        const again = () => s.send('plan_changed', paid[i]!.checkout, paid[i]!.at);
        const r = does === 2 ? await refusing(roll(2) ? 'status' : 'plan', again) : await again();
        kept = Math.max(kept, i);
        if (r.status === 200) owed.delete(i);
        did[does === 2 ? 'cut' : 'repeat']++;
      }
      const now = s.is(paid[kept]?.plan ?? 'plus');
      assert.equal(await s.has(), now, `${kind} step ${step}`);
      if (!owed.size) assert.equal(await s.sells(), now, `${kind} step ${step}`);
    }
    assert.ok(did.change + did.lost > 1 && did.renew > 1 && did.cut > 1 && did.repeat > 1, JSON.stringify(did));
  }
});
