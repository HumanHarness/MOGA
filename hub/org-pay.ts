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
  orderId: string | null;
  externalId: string | null;
  periodEnd: string | null;
  status: 'pending' | 'active' | 'canceling' | 'past_due' | 'canceled';
  eventAt: string | null;
};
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

type SeatPeriod = { since: string; orderId: string | null; seats: number; until: string };

/** Old profiles kept one paid period. Keep the purchase boundary even for adjacent equal seat counts:
 * an outstanding prorated checkout may still name the earlier end. */
function periodsOf(sub: OrgSubscription | null, now: string): SeatPeriod[] {
  if (sub?.pay !== 'prepaid' || !sub.periodEnd) return [];
  return (sub.periods ?? [{ since: '', orderId: sub.orderId, seats: sub.seats, until: sub.periodEnd }]).filter((p) => p.until > now);
}

export function currentSeats(profile: OrgProfile | null, now = new Date().toISOString()): OrgProfile | null {
  if (!profile?.sub?.periods || profile.gift) return profile;
  const sub = profile.sub;
  const seats = (periodsOf(sub, now)[0] ?? sub.periods?.at(-1))?.seats;
  if (seats === undefined || (seats === profile.seats && seats === sub.seats)) return profile;
  return { ...profile, seats, sub: { ...sub, seats } };
}

/** An organization after one verified payment event, or 'stale' when the event changes nothing: every move checked
 * against org-life.ts's table, a deleted organization stays deleted. A subscription's events move it as they say; a
 * paid prepaid period makes it active until a later date (from its end if one is still running, else from now); seats
 * added to a prepaid period keep its end. */
export function orgAfter(had: OrgProfile, ev: OrgSubEvent): OrgProfile | 'stale' {
  const cur = had.sub ?? null;
  const from = orgStateOf(had, ev.now);
  if (from === 'deleted') return 'stale';
  // A retired order cannot renew or resize a gift, even after its end.
  if (had.gift && (ev.orderId === cur?.orderId || ev.kind === 'change' || ev.kind === 'seats')) return 'stale';
  // Staff may have given or extended a gift while a checkout was open. It keeps the
  // previous order. Only the checkout opened against that order can take over.
  const same = cur?.orderId === ev.orderId;
  const replaces = ev.kind === 'change' && ev.eventType === 'subscription.plan_changed';
  const root = cur?.pay === 'prepaid' ? (cur.prepaidRoot ?? cur.orderId) : null;
  const periods = periodsOf(cur, ev.now);
  const unbound = ev.unboundPrepaidAt && !ev.originOrderId && cur?.pay === 'prepaid';
  const extension = ev.kind === 'prepaid' && (unbound || (root && ev.originOrderId === root));
  const seatPeriod =
    ev.kind === 'seats'
      ? periods.find((p) =>
          unbound ? p.since <= ev.unboundPrepaidAt! && ev.unboundPrepaidAt! < p.until : !!ev.originOrderId && p.orderId === ev.originOrderId,
        )
      : undefined;
  if (!extension && !seatPeriod && (!same || replaces) && ev.originOrderId !== (cur?.orderId ?? null)) return 'stale';
  if (replaces && (from === 'suspended' || cur?.pay !== 'subscription')) return 'stale';
  if (ev.kind === 'seats' && !seatPeriod) return 'stale';
  const prepaid = ev.kind === 'prepaid' || ev.kind === 'seats';
  let to: OrgState;
  let periodEnd: string | null;
  let orderId = ev.orderId;
  let seats = ev.seats;
  if (prepaid) {
    if (same || ev.eventType !== 'order.completed') return 'stale';
    to = moveOrg(from, from === 'canceling' ? 'canceling' : 'active');
    // a prepaid period still running is extended; anything else (a subscription that ended early) starts from now
    const base = cur?.pay === 'prepaid' && cur.periodEnd && cur.periodEnd > ev.now ? cur.periodEnd : ev.now;
    if (seatPeriod) {
      const index = periods.indexOf(seatPeriod);
      periods[index] = { ...seatPeriod, seats: Math.max(seatPeriod.seats, ev.seats) };
    } else {
      periods.push({ since: base, orderId, seats, until: addMonths(base, ev.months ?? 1) });
    }
    periodEnd = periods.at(-1)!.until;
    seats = periods[0]!.seats;
  } else {
    // The first proof of payment can be a renewal. A delayed activation must
    // neither shorten that period nor remove a gift for an already expired one.
    const paidPeriod = ev.eventType === 'subscription.activated' || ev.eventType === 'subscription.renewed';
    if (!same && !replaces && (ev.kind !== 'subscription' || !paidPeriod)) return 'stale';
    if (paidPeriod && (!ev.periodEnd || ev.periodEnd <= ev.now || (same && cur.periodEnd && ev.periodEnd < cur.periodEnd))) return 'stale';
    if (!same && !replaces && cur?.orderId && !had.gift && from !== 'suspended' && from !== 'pending') return 'stale';
    if (cur?.orderId === ev.orderId && cur.eventAt && cur.eventAt > ev.eventAt) return 'stale';
    to = moveOrg(from, ev.eventType === 'subscription.plan_changed' ? from : orgOnEvent(from, ev.eventType));
    periodEnd = ev.periodEnd ?? (cur?.orderId === ev.orderId || replaces ? (cur?.periodEnd ?? null) : null);
    if (replaces) orderId = ev.orderId;
    // a renewal of the order paying now keeps the seats a change gave it, not the ones it was first bought with
    else if (cur?.orderId === ev.orderId) seats = cur.seats;
  }
  const status: OrgSubscription['status'] =
    to === 'active' ? 'active' : to === 'canceling' ? 'canceling' : to === 'past_due' ? 'past_due' : to === 'suspended' ? 'canceled' : 'pending';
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
      ...(prepaid ? { periods, prepaidRoot: extension || ev.kind === 'seats' ? root : orderId } : {}),
      externalId: ev.externalId,
      periodEnd,
      status,
      eventAt: ev.eventAt,
    },
  };
}

/** A person's prepaid period after one paid one-time order, or 'stale': a prepaid period extends what is left of the
 * same plan (or starts from now), an upgrade changes the plan and keeps the end. */
export function prepaidAfter(cur: PrepaidRecord | null, ev: PrepaidEvent): PrepaidRecord | 'stale' {
  const running = cur && cur.until > ev.now ? cur : null;
  if (ev.kind === 'upgrade' && !running) return 'stale';
  const until = ev.kind === 'upgrade' ? running!.until : addMonths(running && running.plan === ev.plan ? running.until : ev.now, ev.months);
  return { mode: 'test', plan: ev.plan, until, orderId: ev.orderId, updatedAt: ev.now };
}
