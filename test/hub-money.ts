// A made-up customer, staff and payment provider acting on a real Hub in any order, against a ledger of what the
// provider really took (docs/decisions/hub.md#lifecycle). A walk is a list of numbered steps; what each does is read
// from its numbers and from what is possible then, so any part of a walk is a walk, and a failing one can be cut down.
// formal/money/Money.tla checks the same rules on a model.
import { orgStateOf } from '../hub/org-life.ts';
import type { OrgProfile } from '../hub/org-pay.ts';
import { paymentsWaiting } from '../hub/billing-review.ts';
import { recoverOrgs } from '../hub/org-recovery.ts';
import { orgAsk } from '../hub/space.ts';
import { asked, deliver, env, orgs, person, refusing, standing, unreadable, url } from './hub-pay.ts';

const SECOND = 1000;
const DAY = 86_400_000;
const Real = Date;
let clock = 0;
/** Sets what time the Hub, the provider and the signatures say it is (0: the computer's). */
export function at(ms: number) {
  clock = ms;
  if (!ms) return void (globalThis.Date = Real);
  globalThis.Date = class extends Real {
    constructor(...a: unknown[]) {
      super(...((a.length ? a : [clock]) as [number]));
    }
    static now() {
      return clock;
    }
  } as DateConstructor;
}

export type Step = readonly [op: number, a: number, b: number, c: number];
export function steps(seed: number, length: number): Step[] {
  let x = (seed * 2654435761) % 4294967296 || 1;
  const roll = () => {
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    return (x >>>= 0) / 4294967296;
  };
  for (let i = 0; i < 8; i++) roll();
  return Array.from({ length }, () => [roll(), roll(), roll(), roll()] as const);
}

type Checkout = { ext: string; kind: 'subscription' | 'prepaid' | 'change'; seats: number; base: number; order: Order | null; used: boolean; months: number };
/** failing: a charge failed and may still go through; stopping: canceled since, and not over yet; canceling: until its
 * period ends, charged no more; waiting: fewer seats, from when the order before it ends. */
type Order = {
  id: string;
  checkout: Checkout;
  status: 'live' | 'failing' | 'canceling' | 'stopping' | 'ended' | 'waiting';
  end: number;
  seats: number;
  last?: boolean;
  /** fewer seats that were canceled while they waited: nothing was ever paid with it */
  dropped?: boolean;
  /** the order a change of seats opened in its place */
  next?: Order;
};
/** Money the provider took. `given`: the organization had it at some moment after the Hub heard. */
type Pay = {
  order: Order;
  checkout: Checkout;
  kind: 'period' | 'bare' | 'change' | 'once';
  end: number;
  seats: number;
  given: boolean;
  /** a person was asked to look at it before it was given */
  held: boolean;
  over: boolean;
  lost: boolean;
};
type News = { type: string; data: Record<string, unknown>; id: string; at: number; pay: Pay | null; answered: boolean; heard: boolean; lost: boolean };

export class Broken extends Error {
  rule: string;
  constructor(rule: string, message: string) {
    super(`${rule}: ${message}`);
    this.rule = rule;
  }
}
export type Seen = Record<string, number>;
let worlds = 0;
const addMonth = (ms: number, months = 1) => {
  const d = new Real(ms);
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + months);
  d.setUTCDate(Math.min(day, new Real(Real.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate()));
  return d.getTime();
};
const iso = (ms: number) => new Real(ms).toISOString();

/** Walks the steps on an organization of its own. Throws Broken on the first rule that does not hold; `log` gets every
 * step in words, `seen` counts what was reached. */
export async function walk(list: readonly Step[], seen: Seen = {}, log: string[] = [], known: ReadonlySet<string> = new Set()): Promise<void> {
  const n = ++worlds;
  const count = (k: string) => void (seen[k] = (seen[k] ?? 0) + 1);
  let time = Real.parse('2027-01-10T00:00:00.000Z');
  at(time);
  try {
    const client = await person(`user_m${n}`);
    const made = await client('/v1/orgs', { body: { name: `Money ${n}` } });
    if (made.status !== 201) throw new Error(JSON.stringify(made.body));
    const id: string = made.body.id;
    const checkouts: Checkout[] = [];
    const orders: Order[] = [];
    const pays: Pay[] = [];
    const news: News[] = [];
    const old = new Set<Checkout>();
    const profile = async () => (await orgAsk(env, id, { op: 'org' })).org!;
    const row = async (c: Checkout) =>
      (await env.DB.prepare('SELECT status FROM billing_test_checkouts WHERE external_id = ?').bind(c.ext).first<{ status: string }>())!.status;
    const usable = (p: OrgProfile) => ['active', 'canceling', 'past_due'].includes(orgStateOf(p, iso(time)));
    const orderOf = (p: OrgProfile) => orders.find((o) => o.id === p.sub?.orderId);
    const mayCharge = (o: Order) => o.status === 'live' || o.status === 'failing' || o.status === 'stopping';
    const WAFFO = { live: 'active', failing: 'past_due', canceling: 'canceling', stopping: 'canceling', ended: 'canceled', waiting: 'active' } as const;
    /** The owner cancels in MOGA: whether Waffo took it. What Waffo then does comes as news, or never does. */
    const cancel = async (down: boolean) => {
      const o = orderOf(await profile());
      for (const q of orders) standing.orders.set(q.id, WAFFO[q.status]);
      standing.down = down;
      const r = await client(`/v1/orgs/${id}/cancel`, { body: {} }).finally(() => void (standing.down = false));
      const waits = o?.next?.status === 'waiting' ? o.next : null;
      if (r.status === 200 && waits && standing.orders.get(waits.id) === 'canceling') {
        // the order before it was ending already: Waffo says nothing
        waits.status = 'ended';
        waits.dropped = true;
        count('canceled while fewer seats wait');
        const now = await profile();
        if (!now.gift && orgStateOf(now, iso(time)) === 'active') throw new Broken('renews', `canceled, and it says it renews: ${JSON.stringify(now.sub)}`);
        if ((await row(waits.checkout)) === 'pending') throw new Broken('renews', 'canceled, and fewer seats still wait');
      } else if (r.status === 200 && o?.status === 'live') {
        o.status = 'canceling';
        tell('subscription.canceling', o, o.checkout);
      } else if (r.status === 200 && o?.status === 'failing') o.status = 'stopping'; // told only once it is over
      return r;
    };
    const tick = (r: number) => at((time += r < 0.3 ? 0 : SECOND));
    const tell = (type: string, o: Order, c: Checkout, extra: Record<string, unknown> = {}, pay: Partial<Pay> | null = null) => {
      const p = pay && ({ order: o, checkout: c, end: 0, seats: 0, given: false, held: false, over: false, lost: false, ...pay } as Pay);
      if (p) pays.push(p);
      if (news.some((e) => e.at === time)) count('same timestamp');
      news.push({
        type,
        data: { orderId: o.id, orderMerchantExternalId: c.ext, ...extra },
        id: `m${n}_${news.length}`,
        at: time,
        pay: p,
        answered: false,
        heard: false,
        lost: false,
      });
    };

    /** Marks what the organization has now, from its profile alone. */
    const settle = (p: OrgProfile) => {
      if (p.gift || !usable(p) || !p.sub) return;
      for (const pay of pays) {
        if (pay.given || pay.lost) continue;
        if (pay.kind === 'once') pay.given = !!p.sub.periods?.some((q) => q.orderId === pay.order.id);
        else if (p.sub.orderId !== pay.order.id) continue;
        else if (pay.kind === 'change') continue; // told by the delivery that brings it
        else pay.given = Real.parse(p.sub.periodEnd ?? '') >= pay.end;
      }
    };

    /** what kind of case a payment is, to tell them apart */
    const where = (e: News, p: OrgProfile) =>
      [
        e.type.split('.')[1],
        old.has(e.pay!.checkout) && 'of an older Hub',
        p.gift && 'under a gift',
        p.sub && p.sub.orderId !== e.pay!.order.id && 'of another order',
        news.some((q) => q.type === 'subscription.canceled' && q.data.orderId === e.data.orderId && q.heard) && 'after it ended',
        (p.sub?.eventAt ?? '') > iso(e.at) && 'behind newer news',
        (p.sub?.eventAt ?? '') === iso(e.at) && 'at the same time as other news',
      ]
        .filter(Boolean)
        .join(', ');

    const send = async (e: News, how: 'whole' | 'status' | 'plan' | 'journal' | 'workos', again: boolean) => {
      const before = await profile();
      const go = () => canceling(() => deliver(e.type, e.data, again ? `${e.id}_again${news.length}_${time}` : e.id, iso(e.at)));
      let r: Awaited<ReturnType<typeof go>>;
      if (how === 'whole') r = await go();
      else if (how === 'workos') {
        unreadable.invitations = true;
        r = await go().finally(() => void (unreadable.invitations = false));
      } else r = await refusing(how, go);
      const words = `${iso(time)} deliver ${e.type} of ${e.data.orderId} (${e.data.orderMerchantExternalId}) at ${iso(e.at)}${again ? ', new id' : ''}${how === 'whole' ? '' : `, ${how} fails`}: ${r.status} ${r.body.outcome ?? r.body.error ?? ''}`;
      log.push(words);
      const p = await profile();
      const { pay } = e;
      const replaced = e.type === 'subscription.canceled' && !gone && orders.find((q) => q.id === e.data.orderId)?.next;
      if (
        replaced &&
        !replaced.dropped &&
        usable(before) &&
        !p.gift &&
        news.some((q) => q.type === 'subscription.payment_succeeded' && q.data.orderId === replaced.id && q.answered) &&
        !news.some((q) => q.type === 'subscription.canceled' && q.data.orderId === replaced.id && q.heard)
      ) {
        count('the order a paid change replaced ends');
        if (!usable(p)) throw new Broken('stopped', `${words}\na paid change of seats stopped it: ${JSON.stringify(p)}`);
      } else if (replaced && usable(before) && !usable(p)) count('a change stops it until its news comes');
      const about = orders.find((q) => q.id === e.data.orderId)!;
      if (e.type === 'subscription.canceled' && about.last && about.end > time && before.sub?.orderId === about.id && usable(before) && !p.gift && !gone) {
        const was = pays.some((q) => q.order === about && q.kind === 'period' && q.end === about.end && q.given);
        if (was) count('ends in the period its last charge paid');
        if (was && !usable(p)) throw new Broken('stopped', `${words}\nthe period its last charge paid is taken back: ${JSON.stringify(p)}`);
      }
      if (r.body.outcome === 'review' && about.checkout.kind === 'subscription' && p.sub?.orderId !== about.id) {
        count('paid for nothing');
        if (!within && (about.status === 'live' || about.status === 'failing'))
          throw new Broken('beside', `${words}\n${about.id} pays for nothing and goes on charging`);
      }
      e.heard ||= r.status === 200 || how !== 'whole';
      if (r.status !== 200 && r.status < 500) throw new Broken('refused', words);
      if (r.status !== 200 && how === 'whole') throw new Broken('unavailable', words);
      // news of no money that came before its order was known may still count under another id
      if (e.answered && ((pay && pay.kind !== 'bare') || !again)) {
        count('repeat of an answered event');
        if (JSON.stringify(p) !== JSON.stringify(before))
          throw new Broken(`once ${e.pay ? where(e, before) : e.type}`, `${words}\n${JSON.stringify(before)}\n${JSON.stringify(p)}`);
      }
      if (pay && !pay.given) {
        const changed = JSON.stringify(p) !== JSON.stringify(before);
        if (pay.kind === 'change') pay.given = changed && p.sub?.orderId === pay.order.id && (p.sub.nextSeats?.seats ?? p.sub.seats) === pay.seats;
        if (pay.kind === 'bare') pay.given = changed && !p.gift && usable(p) && p.sub?.orderId === pay.order.id;
      }
      settle(p);
      if (pay && !pay.given && (await row(pay.checkout)) === 'review') pay.held = true;
      // the end paid for never moves back for the same order
      if (before.sub && p.sub && before.sub.orderId === p.sub.orderId && (before.sub.periodEnd ?? '') > (p.sub.periodEnd ?? ''))
        throw new Broken('end', `${words}\n${before.sub.periodEnd} became ${p.sub.periodEnd}`);
      if (r.status !== 200) return void count(`cut: ${how}`);
      e.answered = true;
      count(`outcome: ${r.body.outcome}`);
      if (!pay) return;
      const held = (await row(pay.checkout)) === 'review';
      if (held) {
        if (r.body.outcome === 'review') {
          const gift = p.gift ? ' under a gift' : '';
          const why = pay.kind === 'once' ? 'one-time' : pay.kind === 'change' ? 'seat change' : `${e.type.split('.')[1]}${gift}`;
          count(`review: ${why}`);
        }
      } else if (!pay.given) {
        // a period that was over before the news came, or fewer seats that cost nothing
        if (pay.kind === 'period' && pay.end <= time) pay.over = true;
        else if (pay.kind === 'change' && pay.seats < pay.checkout.base) return void count('fewer seats overtaken');
        else
          throw new Broken(
            `lost ${where(e, before)}`,
            `${words}\npaid ${JSON.stringify({ kind: pay.kind, seats: pay.seats, end: pay.end && iso(pay.end) })}\n${JSON.stringify(p)}`,
          );
      }
    };

    const check = async () => {
      const p = await profile();
      // whatever was or may be charged, only its owner makes it go
      if (!gone && !orgs.has(id)) throw new Broken('deleted', `gone at WorkOS, and nobody deleted it: ${JSON.stringify(p)}`);
      const state = orgStateOf(p, iso(time));
      if (state === 'deleted') return p;
      // something new goes in while it works; else the refusal says why, never that its space is full
      const made = await client('/v1/projects', { body: { name: 'New', space: id } });
      const want = usable(p) ? [201, undefined] : [413, state];
      count(`new project (${state}): ${made.status}`);
      if (made.status !== want[0] || made.body.closed !== want[1])
        throw new Broken('closed', `${state}, and a new project got ${made.status} ${JSON.stringify(made.body)}`);
      const works = usable(p);
      const mine = pays.filter((q) => q.order.id === p.sub?.orderId && q.given);
      if (works && !p.gift) {
        if (!p.sub || !mine.length) throw new Broken('free', `works and nobody paid: ${JSON.stringify(p)}`);
        if (p.sub.pay === 'subscription') {
          const paid = Math.max(...mine.map((q) => q.end), 0);
          if (paid && Real.parse(p.sub.periodEnd!) > paid) throw new Broken('free', `until ${p.sub.periodEnd}, paid until ${iso(paid)}`);
          const changes = news.filter((e) => e.pay?.kind === 'change' && e.pay.given && e.pay.order.id === p.sub!.orderId).sort((x, y) => x.at - y.at);
          const seats = changes.at(-1)?.pay!.seats ?? orderOf(p)!.checkout.seats;
          if (p.seats < seats) throw new Broken('seats', `${p.seats} seats, paid for ${seats}`);
        } else {
          const now = p.sub.periods?.find((q) => q.until > iso(time));
          const bought = now && orders.find((o) => o.id === now.orderId)?.checkout.seats;
          if (bought && p.seats < bought) throw new Broken('seats', `${p.seats} seats, paid for ${bought}`);
          const ids = p.sub.periods?.map((q) => q.orderId) ?? [];
          if (new Set(ids).size !== ids.length) throw new Broken('once', `one order paid two periods: ${JSON.stringify(ids)}`);
        }
      }
      for (const c of checkouts) {
        if ((await row(c)) !== 'review') continue;
        const bought = pays.filter((q) => q.checkout === c);
        if (!bought.some((q) => q.held)) throw new Broken('noise', `${c.ext} waits for review and everything paid with it was given`);
      }
      return p;
    };

    let gone = false; // its owner deleted it
    /** Its owner looks at their organizations, which changes nothing, however long one was not paid for. */
    const look = async () => {
      const was = await profile();
      if (orgStateOf(was, iso(time)) === 'pending') count(`owner looks at an unpaid organization${pays.length ? ' with a payment' : ''}`);
      const r = await client('/v1/me/orgs');
      log.push(`${iso(time)} owner looks`);
      if (!gone && !r.body.orgs?.some((o: { id: string }) => o.id === id)) throw new Broken('deleted', 'its owner cannot see it');
      if (JSON.stringify(await profile()) !== JSON.stringify(was)) throw new Broken('deleted', 'looking changed it');
    };
    /** Asks the Hub for something that may cancel orders, and has the provider's follow. */
    let within = false; // a delivery that comes while its owner deletes it
    const canceling = async <T>(ask: () => Promise<T>): Promise<T> => {
      if (within) return ask();
      within = true;
      for (const q of orders) standing.orders.set(q.id, WAFFO[q.status]);
      const r = await ask().finally(() => void (within = false));
      for (const q of orders) if (q.status === 'waiting' && standing.orders.get(q.id) === 'canceling') [q.status, q.dropped] = ['ended', true];
      for (const q of orders)
        if (standing.orders.get(q.id) === 'canceling' && (q.status === 'live' || q.status === 'failing'))
          q.status = q.status === 'live' ? 'canceling' : 'stopping';
      return r;
    };
    /** Deleted, so nothing the Hub heard of by then (but `not`) goes on charging. */
    const stray = (not?: News) => {
      const left = orders.find((q) => ['live', 'failing', 'waiting'].includes(q.status) && news.some((e) => e.data.orderId === q.id && e.heard && e !== not));
      if (left) throw new Broken('stray', `deleted, and ${left.id} goes on charging`);
    };
    /** Its owner deletes it, while a payment for it comes (`crossing`), while Waffo is down, or payments are not set up on
     * the Hub (`unset`), or with WorkOS down at its
     * end (`half`). */
    const remove = async (down: false | number, crossing: News | undefined, half: boolean, unset: boolean) => {
      standing.down = down;
      const mode = env.WAFFO_TEST_MODE;
      const was = JSON.stringify(await profile());
      if (unset) env.WAFFO_TEST_MODE = undefined;
      const real = globalThis.fetch;
      let crossed = false;
      let stopped = false;
      globalThis.fetch = (async (...a: Parameters<typeof fetch>) => {
        if (crossing && !crossed && String(a[0]).includes('/user_management/invitations')) {
          crossed = true;
          await send(crossing, 'whole', false);
        }
        if (half && String(a[0]).endsWith(`/organizations/${id}`)) {
          stopped = true;
          throw new Error('WorkOS down');
        }
        return real(...a);
      }) as typeof fetch;
      const r = await canceling(() => client(`/v1/orgs/${id}`, { method: 'DELETE' })).finally(() => {
        globalThis.fetch = real;
        standing.down = false;
        env.WAFFO_TEST_MODE = mode;
      });
      const how = `${unset ? ', payments not set up' : ''}${down ? `, provider down (${down})` : ''}${crossed ? ', a payment comes meanwhile' : ''}${stopped ? ', WorkOS down' : ''}`;
      count(`owner deletes${how}: ${r.status}`);
      log.push(`${iso(time)} owner deletes${how}: ${r.status}`);
      if (r.status !== 200) {
        if (unset && JSON.stringify(await profile()) !== was) throw new Broken('hidden', 'refused with payments not set up, and it changed');
        // the end of the order a change of seats replaced may never be told, so the Hub may think it still charges
        const told = (q: Order) => q.status === 'ended' && news.some((e) => e.type === 'subscription.canceled' && e.data.orderId === q.id && e.answered);
        const known = orders.filter((q) => q.checkout.kind !== 'prepaid' && news.some((e) => e.data.orderId === q.id && (e.heard || e.answered)));
        if (unset && known.every(told)) throw new Broken('hidden', 'refused with payments not set up, and every order is known to be over');
        if (orgStateOf(await profile(), iso(time)) === 'deleted') throw new Broken('hidden', `refused (${r.status}), and deleted for its owner`);
        return;
      }
      gone = true;
      if (orgs.has(id) !== stopped) throw new Broken('hidden', `deleted, and WorkOS ${stopped ? 'let it go' : 'still has it'}`);
      stray(crossed ? crossing : undefined);
    };
    /** The Hub's daily task goes on with what stopped half way. */
    const daily = async () => {
      at((time += 2 * DAY));
      await canceling(() => recoverOrgs(env));
      log.push(`${iso(time)} the daily task`);
      if (!gone) return;
      if (orgs.has(id)) throw new Broken('hidden', 'deleted, and WorkOS has it for good');
    };

    for (const [op, a, b, c] of list) {
      const pick = <T>(from: T[], r = a): T | undefined => from[Math.floor(r * from.length)];
      const p = await profile();
      const state = orgStateOf(p, iso(time));
      if (state === 'deleted' && !(op >= 0.08 && op < 0.36) && !(op >= 0.54 && op < 0.59) && op < 0.64) continue;
      const waiting = news.filter((e) => !e.answered && !e.lost);
      const did = (what: string, how = '') => {
        count(what);
        log.push(`${iso(time)} ${what}${how}`);
      };
      if (op < 0.08) {
        // opens a checkout, as its owner may now
        const over = state === 'past_due' && p.sub?.status === 'canceled';
        if (over) count('bought again in the days after a failed charge');
        const fresh = state === 'pending' || state === 'suspended' || over;
        const now = p.sub?.seats ?? 1;
        const seats = fresh ? 1 + Math.floor(b * 4) : b < 0.75 ? now + 1 + Math.floor(b * 4) : Math.max(1, now - 1);
        const once = fresh ? c < 0.35 : p.sub?.pay === 'prepaid';
        const body = fresh ? (once ? { pay: 'prepaid', months: 1, seats } : { pay: 'subscription', seats }) : once ? { months: 1, seats } : { seats };
        const r = await client(`/v1/orgs/${id}/checkout`, { body });
        const earlier = orderOf(p);
        if (r.status === 201 && fresh && earlier && mayCharge(earlier))
          throw new Broken('twice', `sold again while ${earlier.id} is ${earlier.status} and may charge`);
        const ended = (e: News) => news.some((q) => q.type === 'subscription.canceled' && q.heard && q.data.orderId === e.data.orderId);
        const arrived = state === 'pending' && news.find((e) => e.pay && e.heard && !ended(e));
        if (r.status === 201 && arrived) throw new Broken('twice', `sold again after ${arrived.type} of ${arrived.data.orderId} reached MOGA`);
        if (arrived) count('nothing sold after a first payment that opened nothing');
        if (r.status !== 201) {
          did(`checkout refused (${state}): ${r.status}`);
          continue;
        }
        const kind = once ? 'prepaid' : fresh ? 'subscription' : 'change';
        const open: Checkout = { ext: r.body.checkout_id, kind, seats, base: now, order: kind === 'change' ? orderOf(p)! : null, used: false, months: 1 };
        if (checkouts.some((q) => !q.used && q.kind === 'change') && kind === 'change') count('two changes open');
        if (checkouts.some((q) => !q.used && q.kind !== 'change') && fresh) count('two purchases open');
        checkouts.push(open);
        did(`open ${kind} (${state}${p.gift ? ', gift over' : ''})`, ` ${open.ext} for ${seats} seats`);
        // one from before the Hub named the order it replaces
        if (kind === 'subscription' && p.sub?.orderId && c > 0.75) {
          await env.DB.prepare('UPDATE billing_test_checkouts SET origin_order_id = NULL WHERE external_id = ?').bind(open.ext).run();
          count('checkout of an older Hub');
          old.add(open);
          log.push('that checkout names no order before it, as an older Hub left it');
        }
      } else if (op < 0.2) {
        // pays an open checkout
        const open = pick(checkouts.filter((q) => !q.used && (q.kind !== 'change' || q.order!.status === 'live')));
        if (!open) continue;
        tick(b);
        open.used = true;
        const months = open.months;
        if (open.kind === 'change') {
          let o = open.order!;
          const more = open.seats > o.seats;
          // Waffo opens a new order, takes the money, and ends the old one before it tells of the change (seen on its Test
          // Mode 2026-12-25; its documentation says it does not tell that end, so it does not always here)
          const anew = a * 1000 - Math.floor(a * 1000) < 0.5;
          if (open.seats < open.base && !more && b < 0.9) {
            // as Waffo does it: an order that waits, the card checked for nothing, and the order before it ending
            o.status = 'canceling';
            o.next = { id: `O${n}_${orders.length}`, checkout: open, status: 'waiting', end: o.end, seats: open.seats };
            orders.push(o.next);
            did('fewer seats wait', ` ${open.ext}: ${open.seats} seats, as ${o.next.id}`);
            tell('subscription.payment_succeeded', o.next, open, { chargedAmount: '0.00' });
            tell('subscription.plan_change_scheduled', o.next, open);
            continue;
          }
          if (anew) {
            const from = o;
            from.status = 'ended';
            o = from.next = { id: `O${n}_${orders.length}`, checkout: open, status: 'live', end: from.end, seats: open.seats };
            orders.push(o);
            count('change opens a new order');
            // fewer seats: the card is checked and nothing charged
            const price = await env.DB.prepare('SELECT change_price AS p FROM billing_test_checkouts WHERE external_id = ?')
              .bind(open.ext)
              .first<{ p: string }>();
            tell('subscription.payment_succeeded', o, open, { chargedAmount: more ? price!.p : '0.00' });
            if (c < 0.85) {
              tick(c);
              tell('subscription.canceled', from, from.checkout);
            }
            tick(b);
          }
          o.seats = open.seats;
          did('pay change', ` ${open.ext}: ${open.seats} seats${anew ? `, as ${o.id}` : ''}`);
          tell('subscription.plan_changed', o, open, anew || c < 0.3 ? { currentPeriodEnd: iso(o.end) } : {}, {
            kind: 'change',
            seats: open.seats,
          });
          if (!more) count('fewer seats');
        } else {
          const o: Order = {
            id: `O${n}_${orders.length}`,
            checkout: open,
            status: open.kind === 'prepaid' ? 'ended' : 'live',
            end: addMonth(time, months),
            seats: open.seats,
          };
          open.order = o;
          if (orders.some((q) => q.status === 'live' || q.status === 'failing')) count('paid beside a subscription that still charges');
          orders.push(o);
          did(`pay ${open.kind}`, ` ${open.ext} as ${o.id}`);
          if (open.kind === 'prepaid') tell('order.completed', o, open, {}, { kind: 'once', seats: open.seats });
          else tell('subscription.activated', o, open, { currentPeriodEnd: iso(o.end) }, { kind: 'period', end: o.end, seats: open.seats });
        }
      } else if (op < 0.36) {
        // the provider charges for the next period, or fails to; or a failed charge goes through
        const charging = orders.filter((q) => mayCharge(q) && !q.last);
        // as often one that no longer pays for the organization, or that it was given a plan over
        const o = pick(charging.filter((q) => q.id !== p.sub?.orderId || p.gift)) ?? pick(charging);
        if (!o) continue;
        if (o.status === 'live' && time < o.end - 2 * DAY) {
          for (const e of waiting) await send(e, 'whole', false);
          at((time = o.end - DAY));
        }
        tick(b);
        if (o.status === 'live' && c < 0.45) {
          o.status = 'failing';
          did('charge fails', ` for ${o.id}`);
          tell('subscription.past_due', o, o.checkout);
          continue;
        }
        const late = o.status !== 'live';
        if (o.status === 'stopping') {
          o.last = true; // the one retry that was on its way
          count('charged after its cancel was asked');
        } else o.status = 'live';
        o.end = addMonth(Math.max(o.end, time - DAY));
        const period = { kind: 'period', end: o.end, seats: o.seats } as const;
        did(late ? 'failed charge goes through' : 'charge', ` for ${o.id}, until ${iso(o.end)}`);
        if (p.gift) count('charged under a gift');
        if (p.sub && p.sub.orderId !== o.id) count('charged on an order that was replaced');
        if (state === 'suspended') count(late && p.sub?.orderId === o.id ? 'a new card recovers a suspended organization' : 'charged while suspended');
        if (state === 'deleted') count('charged after deletion');
        if (!late) tell('subscription.renewed', o, o.checkout, { currentPeriodEnd: iso(o.end) }, period);
        // its documentation always names the period
        else if (c < 0.75 || !known.has('bare')) tell('subscription.recovered', o, o.checkout, { currentPeriodEnd: iso(o.end) }, period);
        else {
          tell('subscription.recovered', o, o.checkout, {}, { ...period, kind: 'bare' });
          tick(b);
          tell('subscription.renewed', o, o.checkout, { currentPeriodEnd: iso(o.end) }, period);
        }
      } else if (op < 0.4) {
        // canceled: by the owner at the end of the period, or ended by the provider
        const o = pick(orders.filter((q) => q.status === 'stopping')) ?? pick(orders.filter((q) => q.status !== 'ended' && q.status !== 'waiting'));
        if (!o) continue;
        tick(b);
        if (o.next?.status === 'waiting' && !(a < 0.55 && c < 0.8)) {
          // the period ends: the order before it is over and the one that waited is charged
          const next = o.next;
          for (const e of waiting) await send(e, 'whole', false);
          at((time = Math.max(time, o.end)));
          o.status = 'ended';
          next.status = 'live';
          next.end = addMonth(o.end);
          did('fewer seats take effect', ` ${next.id}`);
          tell('subscription.canceled', o, o.checkout);
          tick(c);
          tell('subscription.plan_changed', next, next.checkout, { currentPeriodEnd: iso(next.end) }, { kind: 'change', end: next.end, seats: next.seats });
        } else if (a < 0.55 && c < 0.8 && p.sub?.pay === 'subscription') {
          const down = b > 0.75;
          const r = await cancel(down);
          did(`owner cancels (${state})${down ? ', provider down' : ''}: ${r.status}${r.status === 200 && !r.body.canceling ? ', over' : ''}`);
          if (down && r.status === 200 && p.sub.status !== 'canceled') throw new Broken('cancel', 'said canceled while the provider was down');
        } else if (o.status === 'live' && c < 0.5) {
          o.status = 'canceling';
          did('cancel at its end', ` ${o.id}`);
          tell('subscription.canceling', o, o.checkout);
        } else {
          o.status = 'ended';
          did('ends', ` ${o.id}`);
          tell('subscription.canceled', o, o.checkout);
        }
      } else if (op < 0.46) {
        // MOGA gives it a plan, or takes one back
        const body = c < 0.2 && p.gift ? { plan: null } : { plan: 'team', seats: 5, until: b < 0.6 ? iso(time + 5 * DAY) : null };
        const r = await fetch(`${url}/v1/admin/plans/${id}`, {
          method: 'PUT',
          headers: { authorization: 'Bearer admin-secret' },
          body: JSON.stringify(body),
        });
        did(`staff ${body.plan ? 'gives' : 'takes'} (${state}): ${r.status}`, ` ${JSON.stringify(body)}`);
        const now = await profile();
        const o = orderOf(now);
        // news still on its way tells the Hub later; what it was told already must stop it
        if (r.status === 200 && body.plan && now.gift && !p.gift && o && mayCharge(o))
          throw new Broken('gift', `given while ${o.id} is ${o.status} and may charge again`);
      } else if (op < 0.54) {
        // time passes; the provider has stopped retrying by then, and what it sent has mostly arrived
        const ends = [p.gift?.until, p.sub?.periodEnd].filter((x): x is string => !!x && Real.parse(x) > time).map((x) => Real.parse(x));
        const to = a < 0.3 ? time + 3600 * SECOND : a < 0.6 && ends.length ? Math.min(...ends) + (b < 0.5 ? SECOND : 8 * DAY) : time + (b < 0.5 ? 3 : 9) * DAY;
        if (b < 0.8) for (const e of waiting) await send(e, 'whole', false);
        else if (waiting.length) count('time passes before news');
        at((time = Math.max(time, to)));
        did('time passes');
      } else if (op < 0.59) {
        if (state === 'deleted' && orgs.has(id) && a < 0.5) {
          await daily();
          stray();
          count('a deletion goes on by itself');
        } else if (a < 0.88 || state === 'deleted') await look();
        else {
          const unset = (c * 10) % 1 < 0.3;
          await remove(b < 0.1 ? 503 : b < 0.2 && 502, c < 0.6 && !unset ? pick(waiting, b) : undefined, b > 0.6, unset);
        }
      } else if (op < 0.64) {
        // news that a subscription is over never comes
        const gone = pick(waiting.filter((q) => q.type === 'subscription.canceled'));
        if (gone && c < 0.6) {
          gone.lost = true;
          did('news of an end is lost', ` for ${gone.data.orderId}`);
          continue;
        }
        // WorkOS stays unreadable for as long as the provider retries
        const e = pick(waiting.filter((q) => q.pay && (q.pay.kind === 'once' || q.pay.kind === 'change')));
        if (!e) continue;
        await send(e, 'workos', false);
        if (e.answered) continue;
        e.lost = e.pay!.lost = true;
        did('the provider gives up on it');
        if (state === 'pending' && b < 0.6) {
          at((time += 8 * DAY));
          await look();
        }
        // what nobody was given is on the list of those who run the Hub, with why
        if (!(await paymentsWaiting(env)).some((w) => w.id === e.pay!.checkout.ext && w.news.length))
          throw new Broken('outage', `paid, and nothing shows it: ${e.pay!.checkout.ext}`);
      } else {
        const late = news.filter((e) => !e.lost);
        const e = waiting.length && b < 0.75 ? pick(waiting) : pick(late);
        if (!e) continue;
        if (!e.answered && waiting.some((q) => q.at < e.at)) count('out of order');
        const how = c < 0.55 ? 'whole' : c < 0.68 ? 'status' : c < 0.78 ? 'plan' : c < 0.88 ? 'journal' : 'workos';
        await send(e, how, e.heard && b > 0.88);
      }
      await check();
    }
    // whatever was cut off is delivered again until it is answered
    for (const e of news) {
      if (e.lost || e.answered) continue;
      await send(e, 'whole', false);
      await check();
    }
    for (const e of news) if (!e.lost) await send(e, 'whole', true);
    await check();
    for (const q of pays) {
      if (q.lost) continue;
      const status = await row(q.checkout);
      if (!q.given && !q.over && status !== 'review' && !(q.kind === 'change' && q.seats < q.checkout.base))
        throw new Broken('lost', `${q.checkout.ext} is ${status}`);
      if (q.given && status === 'pending') throw new Broken('told', `${q.checkout.ext} was given and D1 says ${status}`);
    }
    if (gone && orgs.has(id)) {
      await daily();
      stray();
      count('a deletion goes on by itself at the end');
    }
    // a stopped organization always has a way back: its owner cancels what may charge, asks again, and pays
    if (orgStateOf(await profile(), iso(time)) === 'suspended') {
      const body = { pay: 'subscription', seats: 1 };
      let r = await client(`/v1/orgs/${id}/checkout`, { body });
      let asks = 0;
      for (; r.status === 409 && asks < 2; asks++) {
        const o = orderOf(await profile());
        await cancel(false);
        if (o && (mayCharge(o) || o.end <= time)) o.status = 'ended'; // over, and the news is lost
        r = await client(`/v1/orgs/${id}/checkout`, { body });
      }
      if (r.status !== 201) throw new Broken('stuck', `suspended with no way back: ${r.status} ${JSON.stringify(r.body)}\n${JSON.stringify(await profile())}`);
      const paid = await deliver(
        'subscription.activated',
        { orderId: `B${n}`, orderMerchantExternalId: r.body.checkout_id, currentPeriodEnd: iso(addMonth(time)) },
        `b${n}`,
        iso(time),
      );
      if (paid.body.outcome !== 'applied') throw new Broken('stuck', `paid again and ${paid.body.outcome}`);
      count(`way back after ${asks} cancels`);
    }
    count('walks');
  } finally {
    unreadable.invitations = false;
    standing.down = false;
    asked.length = 0;
    at(0);
  }
}

/** The rule a walk breaks, with its steps in words; null when it breaks none. */
export async function broken(
  list: readonly Step[],
  seen?: Seen,
  known?: ReadonlySet<string>,
): Promise<{ rule: string; message: string; log: string[] } | null> {
  const log: string[] = [];
  try {
    await walk(list, seen, log, known);
    return null;
  } catch (e) {
    if (e instanceof Broken) return { rule: e.rule, message: e.message, log };
    throw new Error(`${(e as Error).stack}\n${log.join('\n')}`);
  }
}

/** The shortest walk found that breaks the same rule: takes out ever smaller parts while it still does. */
export async function shorten(list: readonly Step[], rule: string, known?: ReadonlySet<string>): Promise<Step[]> {
  let now = [...list];
  for (let size = Math.ceil(now.length / 2); size >= 1;) {
    let cut = false;
    for (let i = 0; i < now.length;) {
      const less = [...now.slice(0, i), ...now.slice(i + size)];
      if ((await broken(less, undefined, known))?.rule === rule) [now, cut] = [less, true];
      else i += size;
    }
    if (size > 1 || !cut) size = size === 1 ? 0 : Math.ceil(size / 2);
  }
  return now;
}
