// A person's own subscription as Waffo Pancake's (or, live, Dodo Payments') verified events move it (docs/decisions/hub.md#billing-test,
// #billing-live): one record per mode, kept in their space (space.ts meta test_sub / live_sub). Pure: what an event
// does to the record, or that it is stale (an older event delivered late, or one for an order already replaced).
import type { BillingInterval, PaidPlan } from './org-pay.ts';

export type SubscriptionStatus = 'active' | 'canceling' | 'past_due' | 'canceled';
export type SubMode = 'test' | 'live';
export type SubProvider = 'waffo' | 'dodo';
/** A person's Waffo Pancake subscription: Test Mode (kept apart from what they pay for) or live (what they pay for). */
export type SubscriptionRecord = {
  mode: SubMode;
  /** who sells it: Waffo Pancake (billing-live.ts, Test Mode) or Dodo Payments (billing-dodo.ts) */
  provider: SubProvider;
  storeId: string;
  orderId: string;
  externalId: string;
  productId: string;
  plan: PaidPlan;
  interval: BillingInterval;
  status: SubscriptionStatus;
  periodNumber: number;
  periodStart: string | null;
  periodEnd: string | null;
  canceledAt: string | null;
  lastEventAt: string;
  lastEventType: string;
  /** when what it sells was last bought: its order, or the newest change to it (Test Mode; none: from before this) */
  soldAt?: string;
  updatedAt: string;
};
export type SubEvent = {
  dedupKey: string;
  /** who sent it; Waffo's when unset */
  provider?: SubProvider;
  eventType:
    | 'subscription.activated'
    | 'subscription.renewed'
    | 'subscription.recovered'
    | 'subscription.canceling'
    | 'subscription.uncanceled'
    | 'subscription.past_due'
    | 'subscription.canceled'
    | 'subscription.plan_changed';
  storeId: string;
  orderId: string;
  externalId: string;
  productId: string;
  plan: PaidPlan;
  interval: BillingInterval;
  /** the checkout it names changes the plan of an order (Test Mode) */
  change?: boolean;
  periodNumber: number | null;
  periodStart: string | null;
  periodEnd: string | null;
  canceledAt: string | null;
  eventAt: string;
  now: string;
};
/** The Test Mode names, kept for what already imports them. */
export type TestSubscriptionRecord = SubscriptionRecord;
export type TestSubEvent = SubEvent;

function statusForEvent(t: SubEvent['eventType']): SubscriptionStatus {
  if (t === 'subscription.canceling') return 'canceling';
  if (t === 'subscription.past_due') return 'past_due';
  if (t === 'subscription.canceled') return 'canceled';
  return 'active';
}

function isStale(cur: SubscriptionRecord | null, ev: SubEvent): boolean {
  if (!cur) return false;
  if (cur.orderId === ev.orderId) {
    if (cur.status === 'canceled') return true;
    if (ev.eventType === 'subscription.canceled') return false;
    // a change is late only after a newer change: a renewal that overtook it says nothing of what was bought
    if (ev.change && ev.eventType === 'subscription.plan_changed') return ev.eventAt < (cur.soldAt ?? cur.lastEventAt);
    if (ev.periodNumber !== null && cur.periodNumber > 0) {
      if (ev.periodNumber < cur.periodNumber) return true;
      if (ev.periodNumber > cur.periodNumber) return false;
    }
    if (ev.periodEnd && cur.periodEnd) {
      if (ev.periodEnd < cur.periodEnd) return true;
      if (ev.periodEnd > cur.periodEnd) return false;
    }
    if (ev.eventAt < cur.lastEventAt) return true;
    if (ev.eventAt === cur.lastEventAt) {
      if (ev.eventType === 'subscription.activated' && cur.lastEventType !== 'subscription.activated') return true;
      if (ev.eventType === 'subscription.canceling' && cur.lastEventType === 'subscription.uncanceled') return true;
      if (ev.eventType === 'subscription.past_due' && cur.lastEventType === 'subscription.recovered') return true;
    }
    return false;
  }
  const curActive = cur.status !== 'canceled' && (!cur.periodEnd || cur.periodEnd > ev.now);
  const activates =
    ev.eventType === 'subscription.activated' ||
    ev.eventType === 'subscription.renewed' ||
    ev.eventType === 'subscription.recovered' ||
    ev.eventType === 'subscription.plan_changed';
  if (!activates) return true;
  return curActive && ev.eventAt < cur.lastEventAt;
}

/** The record after one verified event, or 'stale' when the event must change nothing. keeps: the event does not say what
 * its order sells (a renewal names the checkout it was first bought with), so the order goes on selling what it did. */
export function subAfter(mode: SubMode, cur: SubscriptionRecord | null, ev: SubEvent, keeps = false): SubscriptionRecord | 'stale' {
  if (isStale(cur, ev)) return 'stale';
  const same = !!cur && cur.orderId === ev.orderId;
  const sold = same && keeps ? cur : ev;
  // a change overtaken by a newer event takes only what it sells; the rest is as that event left it
  if (same && ev.change && ev.eventType === 'subscription.plan_changed' && ev.eventAt < cur.lastEventAt)
    return { ...cur, externalId: ev.externalId, productId: ev.productId, plan: ev.plan, interval: ev.interval, soldAt: ev.eventAt, updatedAt: ev.now };
  const status = statusForEvent(ev.eventType);
  const soldAt = same && keeps ? cur.soldAt : ev.eventAt;
  return {
    mode,
    provider: ev.provider ?? 'waffo',
    storeId: ev.storeId,
    orderId: ev.orderId,
    externalId: sold.externalId,
    productId: sold.productId,
    plan: sold.plan,
    interval: sold.interval,
    status,
    periodNumber: Math.max(same ? cur.periodNumber : 0, ev.periodNumber ?? 0),
    periodStart: ev.periodStart ?? (same ? cur.periodStart : null),
    periodEnd: ev.periodEnd ?? (same ? cur.periodEnd : null),
    canceledAt: status === 'active' ? null : (ev.canceledAt ?? (same ? cur.canceledAt : null)),
    lastEventAt: same && cur.lastEventAt > ev.eventAt ? cur.lastEventAt : ev.eventAt,
    lastEventType: ev.eventType,
    ...(mode === 'test' && soldAt ? { soldAt } : {}),
    updatedAt: ev.now,
  };
}
