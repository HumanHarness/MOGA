// What an order sells once its plan or seats were changed (billing.ts tells D1 after each change).
import type { Env } from './base.ts';
import { orgAsk, testSubAsk } from './space.ts';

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
