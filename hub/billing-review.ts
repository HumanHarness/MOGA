// The payments that wait for a person who runs the Hub (docs/decisions/hub.md#payment-review): those the Hub took and
// could not give (a checkout with status 'review'), verified news it could not take at all (billing_test_events
// 'refused', billing-webhook.ts), and news it took that someone should look at ('look', billing-receipts.ts). Whoever looks refunds or gives by hand, then settles it with a note; the audit trail keeps
// who and why. Settling moves no money and changes no plan.
//   GET  /v1/admin/payments              what waits, oldest first
//   POST /v1/admin/payments { id, note } it was looked at
import { audit } from './audit.ts';
import { mailStaff } from './billing-amount.ts';
import { fail, governs, json, now, type Env } from './base.ts';
import { whoIs } from './who.ts';

/** Waffo delivers an event again for about 33 minutes; until then it may still be taken by itself. */
const RETRIED_FOR = 3_600_000;

type Waiting = {
  /** the checkout's id, or the event's when no checkout of ours names it */
  id: string;
  org: string | null;
  user: string | null;
  order: string | null;
  kind: string | null;
  seats: number | null;
  since: string;
  /** the news that waits, and why; none: paid, and nothing it could be given to */
  news: { event: string; at: string; why: string | null }[];
  /** Waffo may still deliver it again */
  retrying: boolean;
};

export async function paymentsWaiting(env: Env, at = Date.now()): Promise<Waiting[]> {
  type Row = Omit<Waiting, 'news' | 'retrying'>;
  const [held, refused] = await Promise.all([
    env.DB.prepare(
      `SELECT external_id AS id, org_id AS org, user_id AS user, order_id AS "order", kind, seats, updated_at AS since
       FROM billing_test_checkouts WHERE status = 'review'`,
    ).all<Row>(),
    env.DB.prepare(
      `SELECT COALESCE(c.external_id, e.event_id) AS id, c.org_id AS org, c.user_id AS user, e.order_id AS "order", c.kind, c.seats,
         e.received_at AS since, e.event_type AS event, e.event_at AS at, e.reason AS why, e.outcome
       FROM billing_test_events AS e LEFT JOIN billing_test_checkouts AS c ON c.external_id = COALESCE(
         (SELECT external_id FROM billing_test_checkouts WHERE external_id = e.external_id), (SELECT external_id FROM billing_test_checkouts WHERE order_id = e.order_id))
       WHERE e.outcome IN ('refused', 'look') ORDER BY e.received_at`,
    ).all<Row & { event: string; at: string; why: string | null; outcome: string }>(),
  ]);
  const all = new Map<string, Waiting>();
  for (const r of held.results) all.set(r.id, { ...r, news: [], retrying: false });
  for (const { event, at: when, why, outcome, ...r } of refused.results) {
    const one = all.get(r.id) ?? { ...r, news: [], retrying: false };
    one.news.push({ event, at: when, why });
    if (r.since < one.since) one.since = r.since;
    one.retrying ||= outcome === 'refused' && Date.parse(r.since) > at - RETRIED_FOR;
    all.set(r.id, one);
  }
  return [...all.values()].sort((a, b) => a.since.localeCompare(b.since));
}

/** Marks what waits under this id as looked at. A subscription keeps 'canceled' once Waffo said it is over, so that
 * deleting its organization asks nothing more of it. */
async function settle(env: Env, id: string) {
  const mine = `(external_id = ?1 OR event_id = ?1 OR order_id = (SELECT order_id FROM billing_test_checkouts WHERE external_id = ?1))`;
  await env.DB.batch([
    env.DB.prepare(
      `UPDATE billing_test_checkouts SET updated_at = ?2, status = CASE WHEN EXISTS (SELECT 1 FROM billing_test_events
         WHERE event_type = 'subscription.canceled' AND order_id = billing_test_checkouts.order_id) THEN 'canceled' ELSE 'settled' END
       WHERE external_id = ?1 AND (status = 'review' OR (status = 'pending' AND EXISTS (SELECT 1 FROM billing_test_events WHERE outcome = 'refused' AND ${mine})))`,
    ).bind(id, now()),
    env.DB.prepare(`UPDATE billing_test_events SET outcome = 'settled' WHERE outcome IN ('refused', 'look') AND ${mine}`).bind(id),
  ]);
}

export async function paymentsRoute(req: Request, env: Env): Promise<Response> {
  const who = await whoIs(req, env);
  if (!who) return fail(401, 'sign in first');
  if (!governs(who)) return fail(403, 'only MOGA looks at the payments that wait');
  if (req.method === 'GET') return json({ payments: await paymentsWaiting(env) }, 200, 'no-store');
  if (req.method !== 'POST') return fail(405, 'not a method this route answers');
  const b = (await req.json().catch(() => null)) as { id?: unknown; note?: unknown } | null;
  const id = typeof b?.id === 'string' ? b.id : '';
  const note = typeof b?.note === 'string' ? b.note.trim() : '';
  if (!note || note.length > 500) return fail(400, 'note says what was done about it, in 1 to 500 characters');
  const one = (await paymentsWaiting(env)).find((p) => p.id === id);
  if (!one) return fail(404, 'no payment waits under this id');
  if (one.retrying) return fail(409, 'the payment provider may still deliver it again; look at it an hour after it first came');
  await settle(env, id);
  await audit(env, who, 'payment_settle', one.org ?? one.user ?? id, { id, order: one.order, note });
  return json({ settled: id, payments: await paymentsWaiting(env) }, 200, 'no-store');
}

/** Once a day (edge.ts): tells MOGA's staff what still waits, until it is settled. */
export async function remindStaff(env: Env, at = Date.now()) {
  const left = (await paymentsWaiting(env, at)).filter((p) => !p.retrying);
  if (!left.length) return;
  await mailStaff(env, `${left.length} 笔付款等人处理`, [
    '下面的付款已经收到，但没有自动生效。请逐笔核对，退款或手动开通后标记为已处理。',
    '',
    ...left.slice(0, 50).map((p) => `${p.since} 订单 ${p.order ?? '没有'}，${p.org ?? p.user ?? '找不到对应的结账'}，编号 ${p.id}${whys(p)}`),
    ...(left.length > 50 ? [`还有 ${left.length - 50} 笔`] : []),
    '',
    '处理步骤：docs/billing-runbook.md，A payment that waits for a person',
  ]);
}
const whys = (p: Waiting) => (p.news.length ? `，原因：${[...new Set(p.news.map((r) => r.why ?? '没有记录'))].join('；')}` : '');
