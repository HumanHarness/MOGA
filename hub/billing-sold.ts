// What D1 is told beside the checkouts (billing.ts): what an order sells once its plan or seats were changed, and the
// journal of every event.
import { now, type Env } from './base.ts';
import { orgAsk, testSubAsk, type BillingInterval, type PaidPlan, type PayKind } from './space.ts';

/** A checkout as D1 keeps it: who pays, what for, and how that stands. */
export type CheckoutRow = {
  created_at: string;
  external_id: string;
  user_id: string;
  env: string;
  store_id: string;
  plan: PaidPlan | 'team';
  /** monthly or yearly; 'prepaid' for a checkout paid once */
  interval: BillingInterval | 'prepaid';
  product_id: string;
  currency: string;
  order_id: string | null;
  status: string;
  org_id: string | null;
  seats: number | null;
  kind: PayKind | null;
  months: number | null;
  origin_order_id: string | null;
  seat_base: number | null;
  seat_end: string | null;
  /** what it quoted (migration 0036); organizations only */
  price: string | null;
  change_price: string | null;
};

/** The checkout that changed an order. */
type Change = { org_id: string | null; user_id: string; origin_order_id: string | null };
/** What an order sells now: a person's plan, or an organization's seats. */
export type Sold = { plan: string; interval: string; product_id: string; seats: number | null };

/** What the order a change was bought for sells now, from the space that keeps it; null once another order pays there. */
export async function soldNow(env: Env, products: Partial<Record<string, string>>, change: Change): Promise<Sold | null> {
  if (!change.org_id) {
    const sub = (await testSubAsk(env, change.user_id)).testSub;
    if (!sub || sub.orderId !== change.origin_order_id) return null;
    return { plan: sub.plan, interval: sub.interval, product_id: sub.productId, seats: null };
  }
  const sub = (await orgAsk(env, change.org_id, { op: 'org' })).org?.sub;
  const product = sub && products[`team_${sub.interval}`];
  if (!product || sub.pay !== 'subscription' || sub.orderId !== change.origin_order_id) return null;
  // fewer seats from the next period are sold already
  return { plan: 'team', interval: sub.interval, product_id: product, seats: sub.nextSeats?.seats ?? sub.seats };
}

/** Keeps one event once: what a delivery was answered stands, but news refused before is what its last delivery came to.
 * Whether this was written. */
export async function recordEvent(
  env: Env,
  ev: {
    mode: string;
    storeId: string;
    eventType: string;
    eventId: string;
    orderId: string | null;
    externalId: string | null;
    userId: string | null;
    eventAt: string;
    outcome: string;
    /** refused, or a person should look at it: why */
    reason?: string;
  },
): Promise<boolean> {
  const kept = await env.DB.prepare(
    `INSERT INTO billing_test_events (mode, store_id, event_type, event_id, order_id, external_id, user_id, event_at, received_at, outcome, reason)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (mode, store_id, event_type, event_id) DO UPDATE SET order_id = excluded.order_id,
       external_id = excluded.external_id, user_id = excluded.user_id, outcome = excluded.outcome, reason = excluded.reason
     WHERE billing_test_events.outcome = 'refused' RETURNING event_id`,
  )
    .bind(ev.mode, ev.storeId, ev.eventType, ev.eventId, ev.orderId, ev.externalId, ev.userId, ev.eventAt, now(), ev.outcome, ev.reason ?? null)
    .first();
  return !!kept;
}
