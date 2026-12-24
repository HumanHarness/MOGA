// Once a day (edge.ts) the Hub asks Waffo what it took for organizations and compares: news that never came leaves
// nothing else to see (docs/decisions/hub.md#payment-check). What does not match waits for a person with the other
// payments (billing-review.ts); nothing here opens, stops, cancels or refunds anything.
import { checkoutConfig, waffo, type CheckoutConfig } from './billing.ts';
import { recordEvent } from './billing-sold.ts';
import { orgStateOf } from './org-life.ts';
import { orgAsk } from './space.ts';
import type { Env } from './base.ts';

const HOUR = 3_600_000;
/** Waffo delivers for about 33 minutes: what is newer may still come. */
const SETTLED = 2 * HOUR;
/** Several days, so that one day Waffo could not be asked is made up for. */
const BACK = 4 * 24 * HOUR;
const PAGE = 100;
const PAGES = 50;

type Payment = {
  id: string;
  orderId: string | null;
  orderMerchantExternalId: string | null;
  createdAt: string;
  snapshotAmountDetails: { total: unknown } | null;
};
type Order = { id: string; orderMerchantExternalId: string | null; createdAt: string };

/** Every row of a list Waffo answers a page at a time; a list too long to read is an error, never a part of it. */
async function rows<T>(cfg: CheckoutConfig, name: string, args: string, fields: string): Promise<T[]> {
  const all: T[] = [];
  for (let page = 0; page < PAGES; page++) {
    const query = `query { ${name}(${args}, limit: ${PAGE}, offset: ${page * PAGE}) { ${fields} } }`;
    const r = await waffo<Record<string, T[] | null>>(cfg, '/v1/graphql', { query, variables: {} });
    const got = r.ok ? r.data[name] : null;
    if (!got) throw new Error(`Waffo did not list ${name}: ${r.ok ? 'no answer' : r.message}`);
    all.push(...got);
    if (got.length < PAGE) return all;
  }
  throw new Error(`Waffo lists more than ${PAGES * PAGE} ${name}`);
}

/** Notes what Waffo took for an organization that MOGA never heard of, and the orders that go on charging for nothing. */
export async function checkPayments(env: Env, at = Date.now()) {
  const cfg = checkoutConfig(env);
  // also while nothing new is sold: what was sold goes on charging
  if (!cfg || !env.SPACES) return;
  const iso = (ms: number) => new Date(ms).toISOString();
  const look = (id: string, r: Payment | Order, order: string, checkout: { ext: string; user: string }, reason: string) =>
    recordEvent(env, {
      mode: 'test',
      storeId: cfg.storeId,
      eventType: 'check',
      eventId: id,
      orderId: order,
      externalId: checkout.ext,
      userId: checkout.user,
      eventAt: iso(Date.parse(r.createdAt)),
      outcome: 'look',
      reason,
    });

  const range = `createdAt: { gte: "${iso(at - BACK)}", lte: "${iso(at - SETTLED)}" }`;
  const paid = await rows<Payment>(
    cfg,
    'payments',
    `filter: { status: { eq: "succeeded" }, ${range} }`,
    'id orderId orderMerchantExternalId createdAt snapshotAmountDetails { total }',
  );
  for (const p of paid) {
    // a card kept for a change of the next period takes nothing
    if (!p.orderId || Number(p.snapshotAmountDetails?.total) === 0) continue;
    const c = await env.DB.prepare(
      `SELECT external_id AS ext, user_id AS user,
         EXISTS (SELECT 1 FROM billing_test_events WHERE event_id = ?2) AS told,
         EXISTS (SELECT 1 FROM billing_test_events WHERE order_id = ?3 AND event_at >= ?4 AND event_type IN
           ('order.completed', 'subscription.activated', 'subscription.renewed', 'subscription.recovered', 'subscription.plan_changed')) AS opened
       FROM billing_test_checkouts WHERE external_id = ?1 AND org_id IS NOT NULL`,
    )
      .bind(p.orderMerchantExternalId ?? '', p.id, p.orderId, iso(Date.parse(p.createdAt) - HOUR))
      .first<{ ext: string; user: string; told: number; opened: number }>();
    if (!c || (c.told && c.opened)) continue;
    await look(
      p.id,
      p,
      p.orderId,
      c,
      c.opened ? 'Waffo took a payment, and its amount never reached MOGA' : 'Waffo took a payment, and news of what it pays for never came',
    );
  }

  const live = await rows<Order>(
    cfg,
    'subscriptionOrders',
    `storeId: ${JSON.stringify(cfg.storeId)}, filter: { status: { in: ["active", "past_due"] } }`,
    'id orderMerchantExternalId createdAt',
  );
  for (const o of live) {
    if (Date.parse(o.createdAt) > at - SETTLED) continue;
    const c = await env.DB.prepare(
      `SELECT external_id AS ext, user_id AS user, org_id AS org, status, kind FROM billing_test_checkouts WHERE external_id = ? AND org_id IS NOT NULL`,
    )
      .bind(o.orderMerchantExternalId ?? '')
      .first<{ ext: string; user: string; org: string; status: string; kind: string }>();
    // one that waits for a person already, or a change of seats that waits for its period
    if (!c || c.status === 'review' || (c.kind === 'change' && c.status === 'pending')) continue;
    const { org } = await orgAsk(env, c.org, { op: 'org' });
    if (org?.sub?.orderId === o.id && orgStateOf(org, iso(at)) !== 'deleted') continue;
    await look(o.id, o, o.id, c, 'its subscription goes on charging at Waffo, and pays for nothing at MOGA');
  }
}

/** The day's comparison, then what waits: a day Waffo cannot be asked keeps nobody from hearing of the rest. */
export const checked = (env: Env) => checkPayments(env).catch((e: unknown) => console.error('billing: payments not compared with Waffo:', e));
