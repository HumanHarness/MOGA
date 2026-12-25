import { DatabaseSync } from 'node:sqlite';
import { SpaceCore } from '../hub/space.ts';
import { orgQuota } from '../hub/plans.ts';
import os from 'node:os';
import path from 'node:path';
// An organization's and a person's billing lifecycles (hub/org-life.ts, docs/decisions/hub.md#lifecycle): the tables,
// what each state allows each role, time moving a state on, and the TLA+ model checking the same table.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { ORG, ORG_ALLOWS, GRACE_DAYS, PENDING_DAYS, allowed, expired, moveOrg, movePerson, orgOnEvent, orgStateOf, personStateOf } from '../hub/org-life.ts';
import { addMonths, currentSeats, seatLimit, orgAfter, prepaidAfter, type OrgProfile, type OrgSubEvent } from '../hub/org-pay.ts';

const day = (n: number) => new Date(Date.parse('2027-01-01T00:00:00.000Z') + n * 86_400_000).toISOString();
const org = (o: Partial<OrgProfile> = {}): OrgProfile => ({ name: 'A', owner: 'user_a', seats: 1, quota: null, created: day(0), ...o });

test('every move is in the table; a deleted organization goes nowhere', () => {
  assert.equal(moveOrg('pending', 'active'), 'active');
  assert.throws(() => moveOrg('pending', 'past_due'), /organization: cannot go from pending to past_due/);
  assert.throws(() => moveOrg('deleted', 'active'), /cannot go from deleted to active/);
  assert.throws(() => movePerson('free', 'canceling'), /plan: cannot go from free to canceling/);
  assert.equal(orgOnEvent('deleted', 'subscription.activated'), 'deleted');
  assert.equal(orgOnEvent('pending', 'subscription.canceled'), 'pending', 'a checkout never paid leaves it waiting');
  assert.equal(orgOnEvent('active', 'subscription.canceled'), 'suspended');
});

test('what each state allows, and to whom', () => {
  assert.equal(allowed('pending', 'owner', 'write'), false, 'unpaid: nobody works in it');
  assert.equal(allowed('pending', 'owner', 'billing'), true);
  assert.equal(allowed('active', 'member', 'write'), true);
  assert.equal(allowed('active', 'member', 'invite'), false, 'an admin invites');
  assert.equal(allowed('past_due', 'admin', 'invite'), false, 'a failed charge takes no one new');
  assert.equal(allowed('past_due', 'member', 'write'), true, 'but everyone keeps working');
  assert.equal(allowed('suspended', 'owner', 'write'), false);
  assert.equal(allowed('suspended', 'member', 'read'), true, 'what it holds stays readable');
  assert.deepEqual(ORG_ALLOWS.deleted, []);
});

test('time moves a state on: a period over, a grace run out, an unpaid one waited too long', () => {
  const sub = (status: 'active' | 'canceling', end: string) =>
    ({ mode: 'test', pay: 'subscription', seats: 1, interval: 'monthly', orderId: 'o', externalId: 'x', periodEnd: end, status, eventAt: day(0) }) as const;
  assert.equal(orgStateOf(org({ state: 'canceling', sub: sub('canceling', day(30)) }), day(29)), 'canceling');
  assert.equal(orgStateOf(org({ state: 'canceling', sub: sub('canceling', day(30)) }), day(31)), 'suspended');
  assert.equal(orgStateOf(org({ state: 'active', sub: sub('active', day(30)) }), day(31)), 'past_due', 'news of the renewal is late');
  assert.equal(orgStateOf(org({ state: 'active', sub: sub('active', day(30)) }), day(30 + GRACE_DAYS)), 'suspended');
  assert.equal(orgStateOf(org({ owner: '' })), 'deleted');
  assert.equal(orgStateOf(org({ plan: 'team' })), 'active', 'one from before states, paid by hand');
  assert.equal(expired(org({ state: 'pending' }), day(PENDING_DAYS - 1)), false);
  assert.equal(expired(org({ state: 'pending' }), day(PENDING_DAYS)), true);
  assert.equal(personStateOf({ plan: 'plus', trial: day(14) }), 'trial');
  assert.equal(personStateOf({ plan: 'pro', trial: null, billing: { status: 'past_due' } }), 'past_due');
});

test('one MOGA gave works until its end, then is suspended at once; a payment ends the gift, old news does not', () => {
  const lapsed = {
    mode: 'test',
    pay: 'subscription',
    seats: 1,
    interval: 'monthly',
    orderId: 'old',
    externalId: 'x',
    periodEnd: day(1),
    status: 'canceled',
    eventAt: day(1),
  } as const;
  const gift = (until: string | null) => org({ state: 'active', plan: 'team', seats: 3, sub: lapsed, gift: { until } });
  assert.equal(orgStateOf(gift(day(40)), day(39)), 'active', 'whatever an older payment says');
  assert.equal(orgStateOf(gift(day(40)), day(40)), 'suspended', 'no grace');
  assert.equal(orgStateOf(gift(null), day(4000)), 'active', 'no end');
  const ev = (o: Partial<OrgSubEvent>): OrgSubEvent => ({
    dedupKey: 'k',
    eventType: 'subscription.canceled',
    kind: 'subscription',
    months: null,
    originOrderId: null,
    mode: 'test',
    orderId: 'old',
    externalId: 'x',
    seats: 2,
    interval: 'monthly',
    plan: 'team',
    periodEnd: day(70),
    eventAt: day(20),
    now: day(20),
    ...o,
  });
  assert.equal(orgAfter(gift(day(40)), ev({})), 'stale');
  for (const eventType of ['subscription.renewed', 'subscription.activated', 'subscription.uncanceled']) {
    for (const now of [day(39), day(40)]) assert.equal(orgAfter(gift(day(40)), ev({ eventType, now })), 'stale');
  }
  const paid = orgAfter(gift(day(40)), ev({ orderId: 'new', originOrderId: 'old', eventType: 'subscription.activated', eventAt: day(41), now: day(41) }));
  assert.ok(paid !== 'stale');
  assert.deepEqual([paid.state, paid.seats, paid.gift], ['active', 2, null]);
  assert.equal(orgStateOf(paid, day(60)), 'active', "the gift's end no longer counts");
});

test('a paid event moves an organization as the table says, and an old one does not', () => {
  const ev = (o: Partial<OrgSubEvent>): OrgSubEvent => ({
    dedupKey: 'k',
    eventType: 'subscription.activated',
    kind: 'subscription',
    months: null,
    originOrderId: null,
    mode: 'test',
    orderId: 'o1',
    externalId: 'x1',
    seats: 2,
    interval: 'monthly',
    plan: 'team',
    periodEnd: day(30),
    eventAt: day(0),
    now: day(0),
    ...o,
  });
  const paid = orgAfter(org({ state: 'pending' }), ev({}));
  assert.ok(paid !== 'stale');
  assert.deepEqual([paid.state, paid.seats, paid.plan, paid.sub?.status], ['active', 2, 'team', 'active']);
  assert.equal(orgAfter(paid, ev({ orderId: 'o2', eventType: 'subscription.canceled' })), 'stale', 'another order');
  assert.equal(orgAfter(org({ owner: '' }), ev({})), 'stale', 'deleted stays deleted');
  const once = orgAfter(org({ state: 'pending' }), ev({ kind: 'prepaid', eventType: 'order.completed', months: 3, periodEnd: null }));
  assert.ok(once !== 'stale');
  assert.equal(once.sub?.periodEnd, addMonths(day(0), 3));
  assert.equal(addMonths('2027-01-31T00:00:00.000Z', 1), '2027-02-28T00:00:00.000Z', 'the last day of a shorter month');
  const pre = prepaidAfter(null, { dedupKey: 'k', kind: 'prepaid', plan: 'pro', months: 1, orderId: 'p', now: day(0) });
  assert.ok(pre !== 'stale');
  assert.equal(prepaidAfter(null, { dedupKey: 'k', kind: 'upgrade', plan: 'studio', months: 0, orderId: 'q', now: day(0) }), 'stale', 'nothing to upgrade');
  const up = prepaidAfter(pre, { dedupKey: 'k', kind: 'upgrade', plan: 'studio', months: 0, orderId: 'q', now: day(10) });
  assert.ok(up !== 'stale');
  assert.deepEqual([up.plan, up.until], ['studio', pre.until]);
});

test('formal/billing/Billing.tla checks the same table', () => {
  const tla = fs.readFileSync(new URL('../formal/billing/Billing.tla', import.meta.url), 'utf8');
  const body = /ORG == \[([\s\S]*?)\]\n/.exec(tla)![1]!;
  const model = Object.fromEntries(
    [...body.matchAll(/(\w+)\s*\|->\s*\{([^}]*)\}/g)].map((m) => [
      m[1],
      m[2]!
        .split(',')
        .map((x) => x.trim().replace(/"/g, ''))
        .filter(Boolean),
    ]),
  );
  assert.deepEqual(model, ORG);
});

test('gift checkout monkey replays staff edits, expiry and retired deliveries with GIFT_SEED', () => {
  const seed = Number(process.env.GIFT_SEED ?? 2266);
  let x = seed >>> 0;
  const random = () => (x = (Math.imul(x, 1664525) + 1013904223) >>> 0);
  const old = {
    pay: 'subscription',
    orderId: 'old',
    externalId: 'x',
    status: 'active',
    mode: 'test',
    seats: 1,
    interval: 'monthly',
    periodEnd: day(1),
    eventAt: day(0),
  } as const;
  for (let round = 0; round < 128; round++) {
    const prepaid = round % 2 === 0;
    let profile = org({ state: 'active', sub: old, plan: 'team' });
    let now = 10;
    const event = (changes: Partial<OrgSubEvent>): OrgSubEvent => ({
      dedupKey: 'delivery',
      orderId: 'new',
      originOrderId: 'old',
      externalId: 'checkout',
      seats: 3,
      mode: 'test',
      interval: 'monthly',
      periodEnd: day(100),
      eventAt: day(now),
      now: day(now),
      plan: 'team',
      kind: prepaid ? 'prepaid' : 'subscription',
      months: prepaid ? 1 : null,
      eventType: prepaid ? 'order.completed' : 'subscription.activated',
      ...changes,
    });
    assert.equal(orgStateOf(profile, day(now)), 'suspended');
    const at = random() % 12;
    for (let step = 0; step < 16; step++) {
      const op = random() % 6;
      const msg = JSON.stringify({ seed, round, step, at, op });
      if (step === at) {
        const next = orgAfter(profile, event(!prepaid && round % 4 === 1 ? { eventType: 'subscription.renewed' } : {}));
        assert.ok(next !== 'stale', msg);
        profile = next;
      } else if (op === 0 || op === 1) {
        if (step < at) profile = { ...profile, gift: { until: day(now + 1 + op) }, seats: 4 };
        if (!prepaid) assert.equal(orgAfter(profile, event({ periodEnd: day(step < at ? now - 1 : 50) })), 'stale', msg);
      } else if (op === 2) {
        now++;
      } else {
        const retired =
          op === 3
            ? event({ kind: 'change', eventType: 'subscription.plan_changed', orderId: 'changed' })
            : op === 4
              ? event({ kind: 'subscription', eventType: 'subscription.activated', orderId: 'older', originOrderId: null })
              : event({ kind: 'prepaid', eventType: 'order.completed', orderId: 'prior', originOrderId: 'older' });
        const next = orgAfter(profile, retired);
        // the order it has is still the old one: a paid change of its seats, on an order of its own, opens it again
        if (op === 3 && step < at && !profile.gift) {
          assert.ok(next !== 'stale', msg);
          assert.deepEqual([next.sub?.orderId, next.seats, orgStateOf(next, day(now))], ['changed', 3, 'active'], msg);
        } else assert.equal(next, 'stale', msg);
      }
      if (step >= at) assert.deepEqual([profile.sub?.orderId, profile.seats, profile.gift, orgStateOf(profile, day(now))], ['new', 3, null, 'active'], msg);
    }
    if (prepaid) {
      let until = profile.sub!.periodEnd!;
      for (const orderId of random() & 128 ? ['a', 'b'] : ['b', 'a']) {
        const next = orgAfter(profile, event({ orderId, originOrderId: 'new' }));
        assert.ok(next !== 'stale');
        until = addMonths(until, 1);
        assert.equal(next.sub?.periodEnd, until);
        profile = next;
      }
    }
  }
});

for (const seed of [2266, 2267, 2268, 2269])
  test('prepaid replay after write failure, response loss and restart, seed ' + seed, (t) => {
    let x = seed;
    const random = () => (x = (Math.imul(x, 1664525) + 1013904223) >>> 0);
    const first = seed % 2 === 0 ? 'a' : 'b';
    const second = first === 'a' ? 'b' : 'a';
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'org-restart-'));
    const file = path.join(dir, 'db');
    let db = new DatabaseSync(file);
    t.after(() => {
      if (db.isOpen) db.close();
      fs.rmSync(dir, { recursive: true, force: true });
    });
    const open = () =>
      new SpaceCore({
        all: (q, ...args) => db.prepare(q).all(...(args as never[])) as Record<string, unknown>[],
        tx(fn) {
          db.exec('BEGIN');
          try {
            const result = fn();
            db.exec('COMMIT');
            return result;
          } catch (e) {
            db.exec('ROLLBACK');
            throw e;
          }
        },
      });
    let core = open();
    const restart = () => {
      db.close();
      db = new DatabaseSync(file);
      core = open();
    };
    t.mock.timers.enable({ apis: ['Date'], now: Date.parse(day(1)) });
    const original = org({
      state: 'active',
      plan: 'team',
      sub: {
        pay: 'prepaid',
        orderId: 'old',
        seats: 1,
        interval: 'monthly',
        mode: 'test',
        status: 'active',
        periodEnd: day(10),
        externalId: 'old',
        eventAt: day(0),
      },
    });
    core.answer({ op: 'org', set: original });
    const purchase: OrgSubEvent = {
      kind: 'prepaid',
      months: 1,
      mode: 'test',
      orderId: first,
      originOrderId: null,
      unboundPrepaidAt: day(1),
      eventType: 'order.completed',
      externalId: 'checkout',
      seats: 1,
      interval: 'monthly',
      plan: 'team',
      periodEnd: null,
      eventAt: day(1),
      now: day(1),
      dedupKey: 'payment',
    };
    const send = (overrides: Partial<OrgSubEvent> = {}) => core.answer({ op: 'org_event', event: { ...purchase, ...overrides } });
    const read = () => core.answer({ op: 'org' }).org!;
    assert.equal(send({ settled: true, unboundPrepaidAt: undefined, orderId: 'retired', dedupKey: 'old-event' }).billingOutcome, 'duplicate');
    assert.deepEqual(read(), original);
    db.exec("CREATE TEMP TRIGGER fail_profile BEFORE UPDATE ON meta WHEN NEW.k='org' BEGIN SELECT RAISE(ABORT,'write failed'); END");
    assert.throws(() => send(), /write failed/);
    restart();
    assert.deepEqual(read(), original);
    send(); // The client loses this response.
    restart();
    assert.equal(send().billingOutcome, 'duplicate');
    assert.equal(send({ dedupKey: 'another' }).billingOutcome, 'duplicate');
    assert.equal(read().sub?.periodEnd, addMonths(day(10), 1));
    const seats = { kind: 'seats', orderId: 'extra', dedupKey: 'extra', seats: 5, months: null } as const;
    const other = { orderId: second, dedupKey: second, originOrderId: 'old', unboundPrepaidAt: undefined };
    const actions = seed & 2 ? [seats, other] : [other, seats];
    for (const action of actions) {
      assert.equal(send(action).billingOutcome, 'applied');
      restart();
    }
    const until = addMonths(addMonths(day(10), 1), 1);
    const replay = [{}, other, seats, { settled: true, orderId: 'retired', unboundPrepaidAt: undefined }];
    for (let step = 0; step < 32; step++) {
      const op = random() % 5;
      if (op === 4) restart();
      else assert.equal(send({ ...replay[op], dedupKey: 'replay-' + step }).billingOutcome, 'duplicate', JSON.stringify({ seed, step, op }));
      const o = read();
      assert.deepEqual([o.seats, o.sub?.periodEnd], [5, until]);
    }
    t.diagnostic(JSON.stringify({ seed, first, second, actions: actions.map((a) => a.orderId), steps: 32, until }));
    restart();
    assert.equal(send(seats).billingOutcome, 'duplicate');
    for (const [now, n] of [
      [Date.parse(day(10)) - 1, 5],
      [Date.parse(day(10)), 1],
      [Date.parse(day(10)) + 1, 1],
    ] as const) {
      t.mock.timers.setTime(now);
      const o = read();
      assert.deepEqual([o.seats, o.sub?.seats, orgQuota(o), orgStateOf(o)], [n, n, n * 100 * 1024 ** 3, 'active']);
    }
    const late = { ...seats, orderId: 'late', dedupKey: 'late', now: day(10) };
    db.exec("CREATE TEMP TRIGGER fail_review BEFORE INSERT ON billing_events WHEN NEW.k LIKE 'review:%' BEGIN SELECT RAISE(ABORT,'review failed'); END");
    assert.throws(() => send(late), /review failed/);
    assert.equal(db.prepare("SELECT 1 FROM billing_events WHERE k='late'").get(), undefined);
    restart();
    assert.equal(send(late).billingOutcome, 'review');
    restart();
    assert.equal(send({ ...late, dedupKey: 'late-again' }).billingOutcome, 'review');
    const staleRead = core.answer({ op: 'org' }).revision!;
    assert.equal(core.answer({ op: 'invite', token: 't', revision: staleRead, invitations: 0 }).ok, true);
    restart();
    const racy = { ...other, orderId: 'racy', dedupKey: 'racy', now: day(10), occupancy: { revision: staleRead, invitations: 0 } };
    assert.equal(send(racy).billingOutcome, 'retry');
    core.answer({ op: 'invite', token: 't', release: true });
    assert.equal(send(racy).billingOutcome, 'retry');
    assert.equal(send({ ...racy, occupancy: { revision: core.answer({ op: 'org' }).revision!, invitations: 2 } }).billingOutcome, 'review');
    assert.equal(read().seats, 1);
  });

test('prepaid periods follow signed payment time across shuffled deliveries and month ends', (t) => {
  const seed = Number(process.env.PERIOD_SEED ?? 2266);
  let x = seed;
  const random = () => (x = (Math.imul(x, 1664525) + 1013904223) >>> 0);
  const start = day(30);
  const ev: OrgSubEvent = {
    kind: 'prepaid',
    months: 1,
    mode: 'test',
    orderId: 'root',
    originOrderId: null,
    eventType: 'order.completed',
    externalId: 'root',
    seats: 3,
    interval: 'monthly',
    plan: 'team',
    periodEnd: null,
    eventAt: start,
    now: start,
    dedupKey: 'root',
  };
  const base = orgAfter(org({ state: 'pending' }), ev);
  assert.ok(base !== 'stale');
  const end = addMonths(start, 1);
  for (let round = 0; round < 128; round++) {
    const payments = Array.from({ length: 8 }, (_, i) => ({
      ...ev,
      now: day(38),
      eventAt: day(38),
      paidAt: day(31 + (random() % 4)),
      originOrderId: 'root',
      orderId: 'order' + i,
      seats: 1 + (random() % 100),
      months: [1, 3, 12][random() % 3]!,
    }));
    const sorted = [...payments].sort((a, b) => a.paidAt.localeCompare(b.paidAt) || a.orderId.localeCompare(b.orderId));
    let profile: OrgProfile = base;
    const msg = JSON.stringify({ seed, round });
    while (payments.length) {
      const [event] = payments.splice(random() % payments.length, 1);
      const next = orgAfter(profile, event!);
      assert.ok(next !== 'stale', msg);
      profile = next;
      assert.equal(profile.seats, 3, msg);
    }
    assert.equal(seatLimit(profile, start).seats, Math.min(3, ...sorted.map((p) => p.seats)), msg);
    let cursor = end;
    for (const [i, p] of sorted.entries()) {
      const until = addMonths(cursor, p.months);
      const period = profile.sub!.periods![i + 1]!;
      assert.deepEqual([period.since, period.until, period.seats, period.orderId], [cursor, until, p.seats, p.orderId], msg);
      assert.equal(currentSeats(profile, cursor)?.seats, p.seats, msg);
      assert.equal(orgQuota(profile, cursor), p.seats * 100 * 1024 ** 3, msg);
      cursor = until;
    }
    assert.equal(profile.sub?.periodEnd, cursor, msg);
    assert.equal(orgAfter(profile, { ...ev, orderId: 'late', originOrderId: 'root', eventAt: start, now: end, seats: 101 }), 'stale', msg);
  }
  const extra = orgAfter(base, { ...ev, kind: 'seats', orderId: 'extra', originOrderId: 'root', months: null, seats: 5 });
  assert.ok(extra !== 'stale');
  assert.equal(currentSeats(extra, end)?.seats, 3, 'prorated seats expire even if the base plan enters grace');
  t.diagnostic(JSON.stringify({ seed, rounds: 128 }));
});
