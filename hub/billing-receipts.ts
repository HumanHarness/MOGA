// News about an organization's money that is not news of its subscription (docs/decisions/hub.md#payment-review): what a
// payment took against what MOGA quoted, refunds, disputes, and a change of seats that waits for the next period or
// failed. An amount that is off is recorded and told, and stops nothing. A refund of all that the running period cost
// ends the organization's plan and its subscription; any other refund, and every dispute, is a person's to settle.
import { isFullRefund, readPayment } from './billing-amount.ts';
import { cancelOrder } from './billing.ts';
import type { CheckoutRow } from './billing-sold.ts';
import { now, type Env } from './base.ts';
import { orgStateOf } from './org-life.ts';
import { orgAsk, orgEventAsk } from './space.ts';

export type Receipt = { eventType: string; eventId: string; eventAt: string; orderId: string; data: Record<string, unknown> };
/** What became of it; `look`: why a person should look at it. */
export type Taken = { outcome: string; look?: string };

const DISPUTE = /^(chargeback|dispute)\./;

/** Why a payment's amount is off; null: it took what one of these checkouts quoted. A checkout quotes the price of a
 * period and, for a change of seats, what it charges at once: nothing for fewer seats, which wait for the next period
 * while Waffo tells the check of the card as a payment. One from before quotes were kept says nothing. */
export function amountOff(checkouts: CheckoutRow[], data: Record<string, unknown>): string | null {
  const quotes = checkouts.flatMap((c) => [c.price, c.change_price]).filter((p): p is string => !!p);
  if (!quotes.length || quotes.some((q) => readPayment(data, q).agrees)) return null;
  const { expected, charged } = readPayment(data, quotes[0]!).amounts;
  const waits = (c: CheckoutRow) => c.kind === 'change' && (c.status === 'pending' || c.status === 'canceled') && c.order_id === data.orderId;
  // what a change charges at once is named with its tax, whatever the seats cost
  const atOnce = checkouts.map((c) => c.change_price ?? (waits(c) ? '0.00' : null)).filter((p) => p !== null);
  if (data.currency === 'USD' && charged && atOnce.some((p) => Number(p) === Number(charged))) return null;
  return `charged ${charged ?? 'an amount it did not say'}, expected ${expected ?? 'an amount it did not say'}, quoted ${[...new Set(quotes)].join(' or ')}`;
}

/** Takes one such event about an organization's order. */
export async function takeReceipt(env: Env, binding: CheckoutRow, r: Receipt): Promise<Taken> {
  const org = binding.org_id!;
  if (r.eventType === 'subscription.payment_succeeded') {
    // a change of seats is paid on an order of its own before the change is told: known from now on, as a scheduled one is
    if (binding.kind === 'change')
      await env.DB.prepare(
        "UPDATE billing_test_checkouts SET order_id = ?1, updated_at = ?2 WHERE external_id = ?3 AND order_id IS NULL AND origin_order_id != ?1 AND status = 'pending'",
      )
        .bind(r.orderId, now(), binding.external_id)
        .run();
    const { results } = await env.DB.prepare(
      'SELECT * FROM billing_test_checkouts WHERE org_id = ? AND (external_id = ? OR order_id = ? OR origin_order_id = ?)',
    )
      .bind(org, binding.external_id, r.orderId, r.orderId)
      .all<CheckoutRow>();
    const off = amountOff(results, r.data);
    return off ? { outcome: 'look', look: off } : { outcome: 'paid' };
  }
  if (r.eventType === 'subscription.plan_change_scheduled' || r.eventType === 'subscription.plan_change_failed') {
    if (binding.kind !== 'change') return { outcome: 'ignored' };
    // the order the change opens is known from now on, so whoever cancels or deletes the organization cancels it too
    const failed = r.eventType === 'subscription.plan_change_failed';
    await env.DB.prepare(
      `UPDATE billing_test_checkouts SET order_id = COALESCE(order_id, ?1), status = CASE WHEN ?2 THEN 'canceled' ELSE status END, updated_at = ?3
       WHERE external_id = ?4 AND status = 'pending'`,
    )
      .bind(r.orderId, failed ? 1 : 0, now(), binding.external_id)
      .run();
    return { outcome: failed ? 'failed' : 'scheduled' };
  }
  if (r.eventType === 'refund.succeeded') return refund(env, binding, r);
  if (r.eventType === 'refund.failed') return { outcome: 'look', look: 'a refund failed: no money went back' };
  if (DISPUTE.test(r.eventType)) return { outcome: 'look', look: 'the payment is disputed: never refund it to settle a chargeback' };
  return { outcome: 'ignored' };
}

/** A refund of the whole payment that keeps the organization working now ends it: what else the refunded payment may
 * have bought (seats added to a period, one of several periods, a period that is over) a person takes back. */
async function refund(env: Env, binding: CheckoutRow, r: Receipt): Promise<Taken> {
  const org = binding.org_id!;
  if (!isFullRefund(r.data)) return { outcome: 'look', look: 'refunded in part: the organization keeps its plan, and its subscription renews' };
  const { org: profile } = await orgAsk(env, org, { op: 'org' });
  const sub = profile?.sub;
  if (!sub || sub.orderId !== r.orderId) return { outcome: 'look', look: 'refunded in full, and another order pays for the organization now' };
  const paymentId = typeof r.data.paymentId === 'string' ? r.data.paymentId : '';
  if (sub.pay === 'prepaid') {
    if (sub.periods?.length !== 1) return { outcome: 'look', look: 'refunded in full: one of several prepaid periods or purchases' };
  } else {
    const { results } = await env.DB.prepare(
      `SELECT event_id AS id FROM billing_test_events WHERE order_id = ? AND event_type = 'subscription.payment_succeeded' ORDER BY event_at DESC LIMIT 2`,
    )
      .bind(r.orderId)
      .all<{ id: string }>();
    if (results[0]?.id !== paymentId) return { outcome: 'look', look: 'refunded in full: not the last payment MOGA heard of' };
    // a change of seats charges only the difference at first; the rest of that period was paid on the order before it
    if (binding.kind === 'change' && results.length === 1) return { outcome: 'look', look: 'refunded in full: what a change of seats charged at once' };
  }
  const t = now();
  const ans = await orgEventAsk(env, org, {
    dedupKey: `test:${r.eventType}:${r.eventId}`,
    eventType: 'subscription.canceled',
    kind: 'subscription',
    months: null,
    originOrderId: null,
    mode: 'test',
    orderId: r.orderId,
    externalId: binding.external_id,
    seats: sub.seats,
    interval: sub.interval,
    plan: profile.plan ?? 'team',
    periodEnd: null,
    refunded: true,
    // whatever came before it, the money is back
    eventAt: sub.eventAt && sub.eventAt > r.eventAt ? sub.eventAt : r.eventAt,
    now: t,
  });
  // one MOGA gave a plan goes on with it
  if (!ans.org?.gift && orgStateOf(ans.org, t) !== 'suspended') return { outcome: 'look', look: 'refunded in full, and the organization could not be stopped' };
  if (sub.pay === 'prepaid') return { outcome: 'refunded' };
  const canceled = await cancelOrder(env, r.orderId);
  if (!canceled.ok) return { outcome: 'look', look: `refunded in full, and its subscription may still charge: it could not be canceled (${canceled.message})` };
  await env.DB.prepare("UPDATE billing_test_checkouts SET status = 'canceled', updated_at = ? WHERE order_id = ? AND status != 'review'")
    .bind(t, r.orderId)
    .run();
  return { outcome: 'refunded' };
}
