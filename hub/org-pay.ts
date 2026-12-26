// What a checkout pays for and how a paid order changes what it pays for (docs/decisions/hub.md#lifecycle): the
// records an organization's and a person's space keep about their payments, and the pure steps that apply one verified
// Waffo event to them. space.ts runs them inside its transaction, once per event; billing.ts sends them.
import { moveOrg, orgOnEvent, orgStateOf, type OrgState } from './org-life.ts';

export type PaidPlan = 'plus' | 'pro' | 'studio';
export type BillingInterval = 'monthly' | 'yearly';
/** What a checkout buys (billing.ts): a subscription, a change to one (another plan, or seats), a prepaid period, an
 * upgrade within a prepaid period (the difference for the days left), or seats added to a prepaid period. */
export type PayKind = 'subscription' | 'change' | 'prepaid' | 'upgrade' | 'seats';
/** A paid one-time order for a person's plan: a prepaid period of `months`, or an upgrade to `plan` for what is left. */
export type PrepaidEvent = { dedupKey: string; kind: 'prepaid' | 'upgrade'; plan: PaidPlan; months: number; orderId: string; now: string };
/** A person's prepaid period (Test Mode): their plan until when, paid for by one-time orders. */
export type PrepaidRecord = { mode: 'test'; plan: PaidPlan; until: string; orderId: string; updatedAt: string };
/** A verified subscription event for an organization's seats (billing.ts). */
export type OrgSubEvent = {
  dedupKey: string;
  eventType: string;
  /** what the checkout bought: a subscription (or a change to one: its seats), a prepaid period, or seats added to one */
  kind: PayKind;
  /** a prepaid period: how many months it adds */
  months: number | null;
  /** The order this checkout was opened against, from the Hub binding. */
  originOrderId: string | null;
  /** Only a verified, pending one-time checkout can lack an order before it. */
  unboundPrepaidAt?: string;
  settled?: boolean;
  /** No event of this checkout has been applied yet. */
  unused?: boolean;
  /** Its order was canceled: nothing brings it back. */
  ended?: boolean;
  /** Its last payment went back in full (billing-receipts.ts): nothing goes on. */
  refunded?: boolean;
  /** A change of seats already has a new order for it, so the end of this one stops nothing. */
  replaced?: boolean;
  paidAt?: string;
  agreed?: { since: string; until: string };
  quote?: { base: number; until: string };
  occupancy?: { revision: number; invitations: number };
  review?: boolean;
  mode: 'test' | 'live';
  orderId: string;
  externalId: string;
  seats: number;
  interval: BillingInterval;
  plan: string;
  periodEnd: string | null;
  eventAt: string;
  now: string;
};
export type OrgProfile = {
  name: string;
  owner: string;
  seats: number;
  quota: number | null;
  created: string;
  /** team or enterprise (plans.ts); none until it is paid for */
  plan?: string | null;
  /** storage bought for a while, stacked on its seats' */
  grants?: { bytes: number; until: string }[];
  /** who may open its projects to anyone with a link (shares.ts): nobody (off, the default), its admins, or any member */
  publicShare?: 'off' | 'admins' | 'members';
  /** where its lifecycle is (org-life.ts); none kept: from before states */
  state?: OrgState;
  /** the subscription that pays for its seats (billing.ts), as its last verified event left it */
  sub?: OrgSubscription | null;
  /** MOGA set its plan by hand, unpaid, until when (null: no end); none once a payment opens it (orgAfter) */
  gift?: OrgGift | null;
  /** when it was deleted (state deleted) */
  deleted?: string | null;
};
/** A plan MOGA gives an organization without payment: until when it works, then suspended; null: no end. */
export type OrgGift = { until: string | null };
/** An organization's seat subscription: the seats paid for, by the month or the year, until when, and the provider's
 * order (to cancel it when the organization is deleted). */
export type OrgSubscription = {
  mode: 'test' | 'live';
  /** how it is paid: renewing by itself, or prepaid periods bought one at a time */
  pay: 'subscription' | 'prepaid';
  seats: number;
  interval: BillingInterval;
  /** One group of prepaid periods remains addressable across concurrent extensions. */
  prepaidRoot?: string | null;
  periods?: SeatPeriod[];
  nextSeats?: { since: string; seats: number };
  orderId: string | null;
  externalId: string | null;
  periodEnd: string | null;
  status: 'pending' | 'active' | 'canceling' | 'past_due' | 'canceled';
  eventAt: string | null;
  /** when its owner asked to cancel it, until the provider says it ends with its period; kept when a charge that failed
   * goes through after all, for the period it paid */
  stopping?: string;
  /** when its seats were last bought: its order, or the newest change to them (none: from before this) */
  soldAt?: string;
  /** its last payment went back in full, so no change of its seats opens the organization again */
  refunded?: boolean;
};
/** Whether the provider may still charge for this subscription: its owner has to cancel it before MOGA gives a plan. */
export const renews = (sub: OrgSubscription | null | undefined) =>
  sub?.pay === 'subscription' && !!sub.orderId && (sub.status === 'active' || sub.status === 'past_due');
/** Whether a charge failed and the provider then ended the subscription: it works for what is left of its GRACE_DAYS, and
 * its owner may pay again. */
export const lapsed = (o: OrgProfile, now?: string) => !o.gift && o.sub?.status === 'canceled' && orgStateOf(o, now) === 'past_due';
/** A month later, the same day (the last of a shorter month): when a prepaid period of `months` that starts at `iso`
 * ends. */
export function addMonths(iso: string, months: number): string {
  const d = new Date(iso);
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + months);
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, last));
  return d.toISOString();
}

type SeatPeriod = {
  since: string;
  orderId: string | null;
  seats: number;
  until: string;
  beforeExtra?: number;
  // Missing on legacy periods, whose dates stay fixed.
  purchase?: { paidAt: string; months: number; fixed: boolean; seats: number };
};

export function seatLimit(profile: OrgProfile, now = new Date().toISOString()) {
  if (!profile.gift && profile.sub?.nextSeats && profile.sub.nextSeats.seats < profile.seats) return profile.sub.nextSeats;
  const periods = profile.gift ? [] : periodsOf(profile.sub ?? null, now);
  return periods.reduce((least, p) => (p.seats < least.seats ? p : least), { since: now, seats: profile.seats });
}

function comparePayment(a: SeatPeriod, b: SeatPeriod) {
  const x = a.purchase!.paidAt;
  const y = b.purchase!.paidAt;
  if (x !== y) return x < y ? -1 : 1;
  return a.orderId === b.orderId ? 0 : (a.orderId ?? '') < (b.orderId ?? '') ? -1 : 1;
}

// Keep the running period and agreed boundaries. Fill the remaining slots in payment order.
// An impossible insertion leaves the entire prior schedule intact for reconciliation.
function schedule(periods: SeatPeriod[], ev: OrgSubEvent, from?: string): SeatPeriod[] | null {
  const { now, months, orderId, seats, agreed } = ev;
  const paidAt = ev.paidAt ?? ev.eventAt;
  if (!months || ![1, 3, 12].includes(months) || !Number.isFinite(Date.parse(paidAt))) return null;
  if (from && agreed && agreed.since < from) return null;
  const since = agreed?.since ?? from ?? paidAt;
  const until = addMonths(since, months);
  if (agreed && agreed.until !== until) return null;
  const incoming = { since, until, seats, orderId, purchase: { paidAt, months, seats, fixed: !!agreed } };
  const current = periods[0];
  if (!current) return since <= now && until > now ? [incoming] : null;
  if (
    !agreed &&
    current.purchase &&
    !current.purchase.fixed &&
    comparePayment(incoming, current) < 0 &&
    !(ev.originOrderId === current.orderId && paidAt === current.purchase.paidAt) &&
    (current.purchase.seats !== seats || current.purchase.months !== months)
  )
    return null;
  const rest = [...periods.slice(1), incoming];
  const fixed = rest.filter((p) => !p.purchase || p.purchase.fixed).sort((a, b) => a.since.localeCompare(b.since));
  const flexible = rest.filter((p) => p.purchase && !p.purchase.fixed).sort(comparePayment);
  const out = [current];
  let cursor = current.until;
  while (fixed.length || flexible.length) {
    const anchor = fixed[0];
    if (anchor && anchor.since < cursor) return null;
    if (anchor?.since === cursor) out.push(fixed.shift()!);
    else {
      const next = flexible.shift();
      if (!next) return null;
      out.push({ ...next, since: cursor, until: addMonths(cursor, next.purchase!.months) });
    }
    cursor = out.at(-1)!.until;
  }
  return out;
}

/** Old profiles kept one paid period. Keep the purchase boundary even for adjacent equal seat counts:
 * an outstanding prorated checkout may still name the earlier end. */
function periodsOf(sub: OrgSubscription | null, now: string): SeatPeriod[] {
  if (sub?.pay !== 'prepaid' || !sub.periodEnd) return [];
  return (sub.periods ?? [{ since: '', orderId: sub.orderId, seats: sub.seats, until: sub.periodEnd }]).filter((p) => p.until > now);
}

export function currentSeats(profile: OrgProfile | null, now = new Date().toISOString()): OrgProfile | null {
  if (!profile?.sub || profile.gift) return profile;
  const change = profile.sub.nextSeats;
  if (change && change.since <= now) {
    const sub = { ...profile.sub, seats: change.seats };
    delete sub.nextSeats;
    return { ...profile, seats: change.seats, sub };
  }
  if (!profile.sub.periods) return profile;
  const sub = profile.sub;
  const last = sub.periods?.at(-1);
  const seats = periodsOf(sub, now)[0]?.seats ?? last?.beforeExtra ?? last?.seats;
  if (seats === undefined || (seats === profile.seats && seats === sub.seats)) return profile;
  return { ...profile, seats, sub: { ...sub, seats } };
}

/** An organization after one verified payment event, or 'stale' when the event changes nothing: every move checked
 * against org-life.ts's table, a deleted organization stays deleted. A subscription's events move it as they say; a
 * paid prepaid period makes it active until a later date (from its end if one is still running, else from payment); seats
 * added to a prepaid period keep its end. */
export function orgAfter(had: OrgProfile, ev: OrgSubEvent): OrgProfile | 'stale' {
  const cur = had.sub ?? null;
  const from = orgStateOf(had, ev.now);
  if (from === 'deleted') return 'stale';
  // What MOGA gave goes on; its owner may subscribe again once it ends.
  if (had.gift && ev.eventType === 'subscription.canceled' && cur?.orderId === ev.orderId && renews(cur) && (cur.eventAt ?? '') <= ev.eventAt)
    return { ...had, sub: { ...cur, status: 'canceled' } };
  // A retired order cannot renew or resize a gift, even after its end.
  if (had.gift && (ev.orderId === cur?.orderId || ev.kind === 'change' || ev.kind === 'seats')) return 'stale';
  // Staff may have given or extended a gift while a checkout was open. It keeps the
  // previous order. Only the checkout opened against that order can take over.
  const same = cur?.orderId === ev.orderId;
  // the money for its one prepaid period went back (billing-receipts.ts)
  if (same && cur.pay === 'prepaid' && ev.eventType === 'subscription.canceled')
    return { ...had, state: orgOnEvent(from, ev.eventType), sub: { ...cur, status: 'canceled', periods: [], periodEnd: ev.eventAt, eventAt: ev.eventAt } };
  // The provider ends the order a change of seats replaces before it tells of the change. What it paid for goes on.
  if (same && ev.replaced && ev.eventType === 'subscription.canceled') return had;
  const replaces = ev.kind === 'change' && ev.eventType === 'subscription.plan_changed';
  // The change opened an order of its own, paid until a later time: that works, however the order before it ended.
  const until = ev.periodEnd ?? cur?.periodEnd;
  const ended = from === 'suspended' || from === 'past_due' || (from === 'canceling' && !!cur?.stopping);
  const reopens = replaces && !same && !cur?.refunded && !!until && until > ev.now && ended;
  const root = cur?.pay === 'prepaid' ? (cur.prepaidRoot ?? cur.orderId) : null;
  let periods = periodsOf(cur, ev.now);
  const unbound = ev.unboundPrepaidAt && !ev.originOrderId && cur?.pay === 'prepaid' && !had.gift;
  // Hubs before migration 0034 opened a checkout for a suspended organization without naming the order before it.
  const unnamed = !!ev.unused && ev.kind === 'subscription' && !ev.originOrderId && (from === 'suspended' || lapsed(had, ev.now)) && !had.gift;
  const extension = ev.kind === 'prepaid' && (unbound || (root && ev.originOrderId === root));
  const seatPeriod =
    ev.kind === 'seats'
      ? periods.find((p) =>
          unbound ? p.since <= ev.unboundPrepaidAt! && ev.unboundPrepaidAt! < p.until : !!ev.originOrderId && p.orderId === ev.originOrderId,
        )
      : undefined;
  if (!extension && !seatPeriod && !unnamed && (!same || replaces) && ev.originOrderId !== (cur?.orderId ?? null)) return 'stale';
  // Fewer seats open nothing, and hold for when a charge opens it again.
  if (replaces && same && from === 'suspended' && !had.gift && cur.pay === 'subscription' && ev.seats < cur.seats && ev.eventAt >= (cur.soldAt ?? '')) {
    const sub = { ...cur, seats: ev.seats, externalId: ev.externalId, soldAt: ev.eventAt };
    delete sub.nextSeats;
    return { ...had, sub };
  }
  if (replaces && ((from === 'suspended' && !reopens) || cur?.pay !== 'subscription')) return 'stale';
  if (
    ev.kind === 'seats' &&
    (!seatPeriod ||
      seatPeriod !== periods[0] ||
      ev.seats <= seatPeriod.seats ||
      (ev.quote && (ev.quote.until !== seatPeriod.until || ev.quote.base !== seatPeriod.seats)))
  )
    return 'stale';
  const prepaid = ev.kind === 'prepaid' || ev.kind === 'seats';
  // Changes and news of charges are late only among themselves: a renewal says nothing of the seats bought, nor a
  // change whether a failed charge went through.
  const newest = replaces ? (cur?.soldAt ?? cur?.eventAt) : cur?.eventAt;
  let to: OrgState;
  let periodEnd: string | null;
  let orderId = ev.orderId;
  let seats = ev.seats;
  let nextSeats = !prepaid && same ? cur.nextSeats : undefined;
  let lasts = false; // its end was told before the period paid for is over
  if (prepaid) {
    if (same || ev.eventType !== 'order.completed') return 'stale';
    to = moveOrg(from, from === 'canceling' ? 'canceling' : 'active');
    if (ev.review || !Number.isInteger(seats) || seats < 1 || seats > 1000 || periods.some((p) => p.orderId === orderId)) return 'stale';
    if (seatPeriod) {
      if (!ev.quote && seatPeriod.beforeExtra !== undefined) return 'stale';
      periods[0] = { ...seatPeriod, beforeExtra: seatPeriod.beforeExtra ?? seatPeriod.seats, seats };
    } else {
      // paid before the last period ended, and told after: it goes on from that end
      const from = !periods.length && cur?.pay === 'prepaid' && cur.periodEnd && (ev.paidAt ?? ev.eventAt) < cur.periodEnd ? cur.periodEnd : undefined;
      const next = schedule(periods, ev, from);
      if (!next) return 'stale';
      periods = next;
    }
    periodEnd = periods.at(-1)!.until;
    seats = periods[0]!.seats;
  } else {
    // The first proof of payment can be a renewal. A delayed activation must
    // neither shorten that period nor remove a gift for an already expired one.
    const paidPeriod = ev.eventType === 'subscription.activated' || ev.eventType === 'subscription.renewed';
    if (!same && !replaces && (ev.kind !== 'subscription' || !paidPeriod)) return 'stale';
    if (paidPeriod && (!ev.periodEnd || ev.periodEnd <= ev.now || (same && cur.periodEnd && ev.periodEnd < cur.periodEnd))) return 'stale';
    if (!same && !replaces && cur?.orderId && !had.gift && from !== 'suspended' && from !== 'pending' && !lapsed(had, ev.now)) return 'stale';
    if (same && newest && newest > ev.eventAt) return 'stale';
    // Asked to cancel, the provider may still take a charge that failed: the end that follows takes nothing back of it.
    if (same && cur.stopping && !ev.refunded && ev.eventType === 'subscription.canceled' && (from === 'active' || from === 'canceling'))
      lasts = !!cur.periodEnd && cur.periodEnd > ev.now;
    to = moveOrg(from, reopens ? 'active' : replaces ? from : lasts ? 'canceling' : orgOnEvent(from, ev.eventType));
    periodEnd = ev.periodEnd ?? (cur?.orderId === ev.orderId || replaces ? (cur?.periodEnd ?? null) : null);
    // a change of seats and a renewal may come in either order: the later end was paid for
    if (replaces && same && cur.periodEnd && (!periodEnd || cur.periodEnd > periodEnd)) periodEnd = cur.periodEnd;
    // the provider gives a failed charge up after about a day; the days of grace go on (decided 2026-12-24 for #2414)
    if (same && ev.eventType === 'subscription.canceled' && from === 'past_due' && cur.periodEnd && !ev.refunded) to = 'past_due';
    // only money moves the end paid for
    if (same && !replaces && !PAID.includes(ev.eventType) && cur.periodEnd) periodEnd = cur.periodEnd;
    if (replaces && cur) {
      nextSeats = undefined;
      const since = ev.quote?.until ?? cur.periodEnd;
      if (seats < cur.seats && since && since > ev.now) {
        nextSeats = { since, seats };
        seats = cur.seats;
      }
    }
    // a renewal of the order paying now keeps the seats a change gave it, not the ones it was first bought with
    else if (cur?.orderId === ev.orderId) seats = cur.seats;
  }
  // stopped because a charge failed, its subscription may still be charged: only a canceled one is over
  const over = ev.eventType === 'subscription.canceled' && to !== 'pending' && to !== 'canceling';
  const failing = !over && (to === 'past_due' || (to === 'suspended' && ev.eventType === 'subscription.past_due'));
  const status: OrgSubscription['status'] = over
    ? 'canceled'
    : failing
      ? 'past_due'
      : to === 'active' || to === 'canceling'
        ? to
        : to === 'suspended'
          ? 'canceled'
          : 'pending';
  const soldAt = same && !replaces ? cur.soldAt : ev.eventAt;
  const working = to === 'active' || to === 'canceling' || to === 'past_due';
  // late news of a subscription that ended takes nothing from what MOGA gave since
  if (had.gift && from === 'active' && to !== 'active') return 'stale';
  return {
    ...had,
    state: to,
    // paid for now: what MOGA gave by hand, and its end, are over
    gift: working ? null : (had.gift ?? null),
    plan: working ? ev.plan : (had.plan ?? null),
    seats: working ? seats : had.seats,
    sub: {
      mode: ev.mode,
      pay: prepaid ? 'prepaid' : 'subscription',
      seats,
      interval: ev.interval,
      orderId,
      ...(nextSeats ? { nextSeats } : {}),
      ...(prepaid ? { periods, prepaidRoot: extension || ev.kind === 'seats' ? root : orderId } : {}),
      externalId: ev.externalId,
      periodEnd,
      status,
      eventAt: replaces && same ? cur.eventAt : ev.eventAt,
      ...((failing || lasts || ev.eventType === 'subscription.recovered') && same && cur.stopping ? { stopping: cur.stopping } : {}),
      ...(!prepaid && soldAt ? { soldAt } : {}),
      ...(ev.refunded || (same && cur.refunded) ? { refunded: true } : {}),
    },
  };
}

const PAID = ['subscription.activated', 'subscription.renewed', 'subscription.recovered'];

/** What a subscription event was paid for, the same under any event id: a period of its order, by its end, or a failed
 * charge that went through with no period named. null: no money moved. */
export const paymentOf = (ev: OrgSubEvent): string | null =>
  PAID.includes(ev.eventType) ? JSON.stringify([ev.mode, ev.orderId, ev.periodEnd ?? ev.eventAt]) : null;

/** Whether an event orgAfter found stale took money for something the organization never got, so that a person has to
 * look at it (space.ts applyOrgEvent). `until`: how far its order was given before. Late news of what was given, of a
 * period already over, or of fewer seats is not. One-time orders are always looked at. */
export function owed(had: OrgProfile | null, ev: OrgSubEvent, until: string | null): boolean {
  // fewer seats cost nothing, but an order of their own goes on charging
  if (ev.eventType === 'subscription.plan_changed')
    return ev.kind === 'change' && (!ev.quote || ev.seats > ev.quote.base || (!!ev.originOrderId && ev.orderId !== ev.originOrderId));
  if (!paymentOf(ev)) return false;
  const cur = had?.sub;
  // a change of seats may have told of the period first
  const told = cur?.orderId === ev.orderId && !had?.gift && ['active', 'canceling'].includes(orgStateOf(had, ev.now)) ? (cur.periodEnd ?? '') : '';
  if (ev.periodEnd) return ev.periodEnd > ev.now && ev.periodEnd > (until ?? '') && ev.periodEnd > told;
  // no period named: old news says nothing while the order it names is paid up
  return !cur?.eventAt || cur.orderId !== ev.orderId || ev.eventAt > cur.eventAt || orgStateOf(had, ev.now) !== 'active';
}

/** A person's prepaid period after one paid one-time order, or 'stale': a prepaid period extends what is left of the
 * same plan (or starts from now), an upgrade changes the plan and keeps the end. */
export function prepaidAfter(cur: PrepaidRecord | null, ev: PrepaidEvent): PrepaidRecord | 'stale' {
  const running = cur && cur.until > ev.now ? cur : null;
  if (ev.kind === 'upgrade' && !running) return 'stale';
  const until = ev.kind === 'upgrade' ? running!.until : addMonths(running && running.plan === ev.plan ? running.until : ev.now, ev.months);
  return { mode: 'test', plan: ev.plan, until, orderId: ev.orderId, updatedAt: ev.now };
}
