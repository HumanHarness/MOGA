// What a person or an organization's owner may buy in Waffo Pancake Test Mode, and the billing routes
// (docs/decisions/hub.md#billing-test, #lifecycle). One way to pay at a time: a subscription that renews by card, or a
// period paid once (WeChat Pay too), renewed by hand.
//   POST /v1/billing/test/checkout { plan, interval | months }   a person's subscription or prepaid period
//   POST /v1/billing/test/change { plan, interval }              their subscription to another plan
//   POST /v1/billing/test/cancel                                 it renews no more
//   POST /v1/billing/test/portal                                 a link into Waffo's customer portal
//   POST /v1/webhooks/waffo/test                                 billing-webhook.ts receiveTestWebhook
// An organization's checkout is openOrgCheckout, from its routes (orgs.ts). Test-only: 503 unless WAFFO_TEST_MODE.
import { profileOf } from './people.ts';
import { fail, json, now, type Env, type Who } from './base.ts';
import { orgAsk, orgEventAsk, planAsk, type BillingInterval, type OrgProfile, type PaidPlan } from './space.ts';
import { lapsed, renews } from './org-pay.ts';
import { whoIs } from './who.ts';
import { liveBillingRoute, on } from './billing-live.ts';
import { receiveTestWebhook } from './billing-webhook.ts';
import { paymentsRoute } from './billing-review.ts';
import { dodoBillingRoute } from './billing-dodo.ts';
import { orgStateOf, type OrgState } from './org-life.ts';
import {
  PERSONAL_OFFERS,
  PREPAID_MONTHS,
  cancelOrder,
  checkoutConfig,
  hasActiveLivePlan,
  lookOf,
  offer,
  openCheckout,
  periodUsd,
  prepaidUsd,
  prorateUsd,
  skuKey,
  testAllowedFor,
  waffo,
  type CheckoutBody,
  type CheckoutConfig,
} from './billing.ts';

const PLAN_RANK: Record<PaidPlan, number> = { plus: 1, pro: 2, studio: 3 };

/** Who is asking for a Test Mode checkout or a change to what they pay: refused unless this Hub and this person may. */
async function payer(req: Request, env: Env): Promise<{ cfg: CheckoutConfig; who: Who; email: string | null } | Response> {
  if (req.method !== 'POST') return fail(405, 'method not allowed');
  const cfg = checkoutConfig(env);
  if (!cfg || !env.SPACES) return fail(503, 'test billing is not set up on this hub');
  const who = await whoIs(req, env);
  if (!who) return fail(401, 'sign in first');
  if (who.admin) return fail(403, 'test checkout is for a personal account');
  if (!testAllowedFor(env, who.id)) return fail(403, 'test billing is not enabled for this account');
  const user = await profileOf(env, who.id);
  if (!user) return fail(404, 'no such account');
  return { cfg, who, email: user.email };
}

/** POST /v1/billing/test/checkout { plan, interval } a subscription, or { plan, months } a prepaid period (1, 3 or 12
 * months, sold once: the way to pay with WeChat Pay). One way at a time: a prepaid period is not sold beside a running
 * subscription, nor a subscription beside a running prepaid period. A higher plan bought during a prepaid period is an
 * upgrade: the difference for the days left, the end unchanged; a lower one waits for the period to end. */
async function startTestCheckout(req: Request, env: Env): Promise<Response> {
  const pay = await payer(req, env);
  if (pay instanceof Response) return pay;
  const { cfg, who, email } = pay;
  const current = await planAsk(env, who.id);
  if (hasActiveLivePlan(current.plan)) return fail(409, 'this account already has a live plan; test checkout cannot replace it');
  const body = (await req.json().catch(() => null)) as CheckoutBody | null;
  if (!body || typeof body !== 'object') return fail(400, 'invalid JSON body');
  const look = lookOf(body);
  if ('error' in look) return fail(400, look.error);
  const plan = body.plan;
  if (plan !== 'plus' && plan !== 'pro' && plan !== 'studio') return fail(400, 'plan must be plus, pro or studio');
  const t = now();
  const sub =
    current.testSub && current.testSub.status !== 'canceled' && (!current.testSub.periodEnd || current.testSub.periodEnd > t) ? current.testSub : null;
  const pre = current.prepaid && current.prepaid.until > t ? current.prepaid : null;
  if (body.months !== undefined) {
    const months = Number(body.months);
    if (!(PREPAID_MONTHS as readonly number[]).includes(months)) return fail(400, 'months is 1, 3 or 12');
    const productId = cfg.products.extra[`onetime_${plan}`];
    if (!productId) return fail(503, 'prepaid periods are not set up on this hub');
    if (sub) return fail(409, 'this account renews by itself; cancel it and buy a prepaid period once it ends');
    if (pre && PLAN_RANK[plan] < PLAN_RANK[pre.plan]) return fail(409, `a lower plan is bought once this ${pre.plan} period ends (${pre.until.slice(0, 10)})`);
    if (pre && PLAN_RANK[plan] > PLAN_RANK[pre.plan]) {
      const more = offer(plan).monthly.usd - offer(pre.plan).monthly.usd;
      return openCheckout(
        env,
        cfg,
        {
          user: who.id,
          email,
          org: null,
          kind: 'upgrade',
          plan,
          interval: null,
          months: null,
          seats: null,
          productId,
          amountUsd: prorateUsd(more, pre.until, t),
        },
        look,
      );
    }
    return openCheckout(
      env,
      cfg,
      { user: who.id, email, org: null, kind: 'prepaid', plan, interval: null, months, seats: null, productId, amountUsd: prepaidUsd(plan, months) },
      look,
    );
  }
  const interval = body.interval;
  if (interval !== 'monthly' && interval !== 'yearly') return fail(400, 'interval must be monthly or yearly, or months for a prepaid period');
  if (pre) return fail(409, `this account is prepaid until ${pre.until.slice(0, 10)}; subscribe once it ends`);
  if (sub) return fail(409, 'this account already renews by itself; change its plan instead (POST /v1/billing/test/change)');
  return openCheckout(
    env,
    cfg,
    {
      user: who.id,
      email,
      org: null,
      kind: 'subscription',
      plan,
      interval,
      months: null,
      seats: null,
      productId: cfg.products.bySku[skuKey(plan, interval)],
      amountUsd: null,
    },
    look,
  );
}

/** POST /v1/billing/test/change { plan, interval }: moves a person's running subscription to another plan. A higher one
 * now (Waffo charges the difference for what is left), a lower one from the next period. */
async function changeTestPlan(req: Request, env: Env): Promise<Response> {
  const pay = await payer(req, env);
  if (pay instanceof Response) return pay;
  const { cfg, who, email } = pay;
  const body = (await req.json().catch(() => null)) as CheckoutBody | null;
  if (!body || typeof body !== 'object') return fail(400, 'invalid JSON body');
  const look = lookOf(body);
  if ('error' in look) return fail(400, look.error);
  const { plan, interval } = body;
  if (plan !== 'plus' && plan !== 'pro' && plan !== 'studio') return fail(400, 'plan must be plus, pro or studio');
  if (interval !== 'monthly' && interval !== 'yearly') return fail(400, 'interval must be monthly or yearly');
  const sub = (await planAsk(env, who.id)).testSub;
  const t = now();
  if (!sub || sub.status === 'canceled' || (sub.periodEnd && sub.periodEnd <= t)) return fail(409, 'there is no running subscription to change');
  if (sub.plan === plan && sub.interval === interval) return fail(409, `it is on ${plan} ${interval} already`);
  const up = PERSONAL_OFFERS[plan].monthly.usd > PERSONAL_OFFERS[sub.plan].monthly.usd;
  return openCheckout(
    env,
    cfg,
    {
      user: who.id,
      email,
      org: null,
      kind: 'change',
      plan,
      interval,
      months: null,
      seats: null,
      productId: cfg.products.bySku[skuKey(plan, interval)],
      amountUsd: null,
      originOrderId: sub.orderId,
      changeTiming: up ? 'immediate' : 'next_period',
    },
    look,
  );
}

/** POST /v1/orgs/<id>/cancel (orgs.ts): its subscription renews no more. One whose charge failed keeps the organization
 * from being paid for another way until Waffo says it is over; asked again, this finds out. */
export async function cancelOrg(env: Env, id: string, org: OrgProfile): Promise<Response> {
  const sub = org.sub;
  // the webhook said so since the owner last looked
  if (sub?.pay === 'subscription' && sub.status === 'canceled' && (orgStateOf(org) === 'suspended' || lapsed(org)))
    return json({ id, canceling: false, until: sub.periodEnd }, 200, 'no-store');
  if (!sub?.orderId || !renews(sub)) return fail(409, 'it has no renewing subscription to cancel');
  // a change of seats that waits for the next period would go on charging in its place
  for (const order of await changesWaiting(env, id, sub.orderId)) {
    const c = await cancelOrder(env, order);
    if (!c.ok)
      return fail(c.status === 503 ? 503 : 502, `the change of seats that waits for the next period was not canceled (${c.message}); try again in a minute`);
    // one paid for already still takes effect, and lasts until its period ends; fewer seats (no change_price) are not paid
    // for: the payment told of them is the check of the card
    await env.DB.prepare(
      `UPDATE billing_test_checkouts SET status = 'canceled', updated_at = ? WHERE order_id = ? AND status = 'pending' AND (change_price IS NULL OR external_id NOT IN
         (SELECT external_id FROM billing_test_events WHERE event_type = 'subscription.payment_succeeded' AND external_id IS NOT NULL))`,
    )
      .bind(now(), order)
      .run();
  }
  const r = await cancelOrder(env, sub.orderId);
  if (!r.ok)
    return fail(
      r.status === 503 ? 503 : 502,
      `the payment provider did not cancel its subscription (${r.message}); it may still charge, so try again in a minute`,
    );
  const stopped = orgStateOf(org) === 'suspended' || sub.status === 'past_due';
  const t = now();
  const orderId = sub.orderId;
  const heard = (eventType: 'subscription.canceled' | 'subscription.canceling', dedupKey: string) =>
    orgEventAsk(env, id, {
      dedupKey,
      eventType,
      kind: 'subscription',
      months: null,
      originOrderId: null,
      mode: sub.mode,
      orderId,
      externalId: sub.externalId ?? '',
      seats: sub.seats,
      interval: sub.interval,
      plan: org.plan ?? 'team',
      periodEnd: null,
      // whatever Waffo said of it before, it is over now
      eventAt: sub.eventAt && sub.eventAt > t ? sub.eventAt : t,
      now: t,
    });
  if (r.over && stopped) {
    await heard('subscription.canceled', `asked:${sub.orderId}`);
    await env.DB.prepare("UPDATE billing_test_checkouts SET status = 'canceled', updated_at = ? WHERE order_id = ? AND status != 'review'")
      .bind(t, sub.orderId)
      .run();
  } else if (!stopped && (await changeDropped(env, id, sub.orderId)))
    // Waffo was ending this order for the change already, so it says nothing of the cancel
    await heard('subscription.canceling', `asked:canceling:${sub.orderId}:${t}`);
  // One that works waits for the webhook: a change of plan ends the old order too, and the new one's news is on its way.
  // That it was asked is kept: a charge may have failed untold. News that came meanwhile knows better.
  else await orgAsk(env, id, { op: 'org', expected: org, change: { sub: { ...sub, stopping: t } } });
  return json({ id, canceling: !(r.over && stopped), until: sub.periodEnd }, 200, 'no-store');
}

/** POST /v1/billing/test/cancel: stops a person's own subscription renewing; it lasts until its period ends. */
async function cancelTestPlan(req: Request, env: Env): Promise<Response> {
  const pay = await payer(req, env);
  if (pay instanceof Response) return pay;
  const sub = (await planAsk(env, pay.who.id)).testSub;
  if (!sub || sub.status === 'canceled' || sub.status === 'canceling') return fail(409, 'there is no renewing subscription to cancel');
  const r = await cancelOrder(env, sub.orderId);
  return r.ok ? json({ ok: true, canceling: true, until: sub.periodEnd }, 200, 'no-store') : fail(r.status, r.message);
}

/** POST /v1/billing/test/portal: a link into Waffo's customer portal for the person who pays (a card changed, a
 * cancellation taken back, receipts), signed in by their email. It carries a token: sent once, never kept. */
async function testPortal(req: Request, env: Env): Promise<Response> {
  const pay = await payer(req, env);
  if (pay instanceof Response) return pay;
  if (!pay.email) return fail(409, 'this account has no email for the payment portal');
  const r = await waffo<{ token?: string; portalUrl?: string }>(pay.cfg, '/v1/actions/auth/issue-session-token', {
    storeId: pay.cfg.storeId,
    buyerIdentity: pay.email,
    purpose: 'portal',
  });
  if (!r.ok || !r.data.portalUrl || !r.data.token) return fail(502, 'the payment portal is not available');
  return json({ portal_url: `${r.data.portalUrl}#token=${r.data.token}` }, 200, 'no-store');
}

/** What an organization's owner may buy for it now (orgs.ts, org-life.ts): its seats, by subscription or prepaid. */
export type OrgBuy = { pay?: unknown; interval?: unknown; months?: unknown; seats?: unknown } & CheckoutBody;

/** The orders that changes of this order opened and MOGA has not heard take effect. */
async function changesWaiting(env: Env, org: string, order: string): Promise<string[]> {
  const { results } = await env.DB.prepare(
    "SELECT order_id AS id FROM billing_test_checkouts WHERE org_id = ? AND origin_order_id = ? AND kind = 'change' AND status = 'pending' AND order_id IS NOT NULL AND order_id != origin_order_id",
  )
    .bind(org, order)
    .all<{ id: string }>();
  return results.map((r) => r.id);
}

/** Whether fewer seats that waited for this order's period to end were canceled, and no other change is on its way. */
async function changeDropped(env: Env, org: string, order: string): Promise<boolean> {
  const { results } = await env.DB.prepare(
    `SELECT status, change_price AS price FROM billing_test_checkouts WHERE org_id = ? AND origin_order_id = ? AND kind = 'change'
       AND status IN ('pending', 'canceled') AND order_id IS NOT NULL AND order_id != origin_order_id`,
  )
    .bind(org, order)
    .all<{ status: string; price: string | null }>();
  return results.some((c) => c.status === 'canceled' && c.price === null) && !results.some((c) => c.status === 'pending');
}

/** The Team product a change of seats moves an order to. Waffo refuses to change an order to the product it has, so
 * where a second product of the same price is set up, a change goes to the one the order does not have. */
async function otherTeam(env: Env, extra: CheckoutConfig['products']['extra'], interval: BillingInterval, order: string) {
  const [one, two] = [extra[`team_${interval}`], extra[`team_${interval}_2`]];
  if (!one || !two) return one;
  const has = await env.DB.prepare('SELECT product_id FROM billing_test_checkouts WHERE order_id = ?').bind(order).first<{ product_id: string }>();
  return has?.product_id === one ? two : one;
}

/** Whether a payment for the organization came and waits for a person, or for the next delivery when it never opened. */
export async function paymentHeld(env: Env, id: string, state: OrgState): Promise<boolean> {
  const { results } = await env.DB.prepare(
    "SELECT status FROM billing_test_checkouts WHERE org_id = ? AND (status = 'review' OR (status = 'pending' AND order_id IS NOT NULL))",
  )
    .bind(id)
    .all<{ status: string }>();
  return results.some((r) => r.status === 'review' || state === 'pending');
}

/** Opens the checkout that pays for an organization's seats, as its state allows (org-life.ts):
 *   unpaid, suspended, or in the days after a failed charge ended its subscription (lapsed)
 *                         nothing while its earlier subscription may still charge (renews); else
 *                         a subscription { pay: 'subscription', interval, seats } or a prepaid period { pay: 'prepaid',
 *                         months, seats }; seats at least those taken (members and open invitations), and 1
 *   paid by subscription  { seats }: more now (Waffo charges the difference for what is left), fewer from the next
 *                         period; never below those taken
 *   paid by prepaid       { months, seats? } another period from its end (seats at least those taken), or { seats }
 *                         more: the added seats for the days left
 * One way at a time: a prepaid period is not sold beside a running subscription, nor the other way round. Nothing is
 * sold unless WAFFO_ORG_CHECKOUT is on. */
export async function openOrgCheckout(env: Env, who: Who, org: { id: string; profile: OrgProfile; taken: number }, body: OrgBuy): Promise<Response> {
  const cfg = checkoutConfig(env);
  if (!cfg || !env.SPACES || !on(env.WAFFO_ORG_CHECKOUT?.trim()))
    return fail(503, 'payments are not open on this hub yet; MOGA activates organizations by hand meanwhile');
  if (!testAllowedFor(env, who.id)) return fail(403, 'test billing is not enabled for this account');
  const email = (await profileOf(env, who.id))?.email ?? null;
  const look = lookOf(body);
  if ('error' in look) return fail(400, look.error);
  const t = now();
  const state = orgStateOf(org.profile, t);
  const sub = org.profile.sub ?? null;
  const seats = body.seats === undefined ? null : Math.floor(Number(body.seats));
  if (seats !== null && (!Number.isFinite(seats) || seats < 1 || seats > 1000)) return fail(400, 'seats is 1 to 1000');
  const least = Math.max(1, org.taken);
  if (seats !== null && seats < least)
    return fail(409, `${org.taken} seats are taken (members and open invitations); withdraw an invitation or free a seat first`);
  const base = { user: who.id, email, org: org.id, plan: 'team' as const, originOrderId: sub?.orderId ?? undefined };
  const fresh = state === 'pending' || state === 'suspended' || lapsed(org.profile, t);
  if (fresh) {
    // it stopped because a charge failed, and Waffo may still take it: paid for twice, it would work once
    if (renews(sub))
      return fail(
        409,
        sub?.stopping
          ? 'its earlier subscription is being canceled; pay again once the payment provider says it is over. To ask it now, cancel again (hub_org_cancel)'
          : 'its earlier subscription may still charge: cancel it first (hub_org_cancel), then pay again; or change its card in the payment portal (hub_test_portal), and it opens again once a charge goes through',
      );
    if (state === 'pending' && (await paymentHeld(env, org.id, state)))
      return fail(
        409,
        'a payment for it reached MOGA and has not opened it yet: wait a few minutes, then contact MOGA with your order number. Do not pay again',
      );
    const n = seats ?? least;
    if (body.pay === 'prepaid' || body.months !== undefined) {
      const months = Number(body.months ?? 1);
      if (!(PREPAID_MONTHS as readonly number[]).includes(months)) return fail(400, 'months is 1, 3 or 12');
      const productId = cfg.products.extra.onetime_team;
      if (!productId) return fail(503, 'prepaid periods are not set up on this hub');
      return openCheckout(env, cfg, { ...base, kind: 'prepaid', interval: null, months, seats: n, productId, amountUsd: prepaidUsd('team', months, n) }, look);
    }
    const interval = body.interval ?? 'monthly';
    if (interval !== 'monthly' && interval !== 'yearly') return fail(400, 'interval must be monthly or yearly');
    const productId = cfg.products.extra[`team_${interval}`];
    if (!productId) return fail(503, 'Team subscriptions are not set up on this hub');
    return openCheckout(
      env,
      cfg,
      { ...base, kind: 'subscription', interval, months: null, seats: n, productId, amountUsd: periodUsd('team', interval, n) },
      look,
    );
  }
  if (!sub || org.profile.gift) return fail(409, 'MOGA set this organization up by hand; ask MOGA to change its seats');
  if (sub.pay === 'subscription') {
    if (body.months !== undefined || body.pay === 'prepaid')
      return fail(409, 'this organization renews by itself; cancel it and buy a prepaid period once it ends');
    if (seats === null || seats === sub.seats) return fail(400, `seats: how many it should have (now ${sub.seats})`);
    if (!sub.orderId) return fail(409, 'its subscription has no order to change yet; try again in a minute');
    if ((await changesWaiting(env, org.id, sub.orderId)).length)
      return fail(409, 'a change of seats is on its way already; change them again once it takes effect, at the latest when the next period starts');
    const productId = await otherTeam(env, cfg.products.extra, sub.interval, sub.orderId);
    if (!productId) return fail(503, 'Team subscriptions are not set up on this hub');
    const more = seats > sub.seats;
    return openCheckout(
      env,
      cfg,
      {
        ...base,
        kind: 'change',
        interval: sub.interval,
        months: null,
        seats,
        productId,
        amountUsd: periodUsd('team', sub.interval, seats),
        originOrderId: sub.orderId,
        ...(sub.periodEnd ? { quote: { base: sub.seats, until: sub.periodEnd } } : {}),
        changeTiming: more ? 'immediate' : 'next_period',
        ...(more && sub.periodEnd
          ? {
              // a month of 31 days, or a year, never costs more than its own price
              changeAmountUsd: Math.min(
                periodUsd('team', sub.interval, seats - sub.seats),
                prorateUsd((offer('team')[sub.interval].usd / (sub.interval === 'yearly' ? 12 : 1)) * (seats - sub.seats), sub.periodEnd, t),
              ),
            }
          : {}),
      },
      look,
    );
  }
  if (body.pay === 'subscription' || body.interval !== undefined) return fail(409, 'this organization is prepaid; subscribe once its period ends');
  const productId = cfg.products.extra.onetime_team;
  if (!productId) return fail(503, 'prepaid periods are not set up on this hub');
  if (body.months !== undefined) {
    const months = Number(body.months);
    if (!(PREPAID_MONTHS as readonly number[]).includes(months)) return fail(400, 'months is 1, 3 or 12');
    const n = seats ?? Math.max(sub.seats, least);
    return openCheckout(
      env,
      cfg,
      {
        ...base,
        originOrderId: sub.prepaidRoot ?? base.originOrderId,
        kind: 'prepaid',
        interval: null,
        months,
        seats: n,
        productId,
        amountUsd: prepaidUsd('team', months, n),
      },
      look,
    );
  }
  if (seats === null || seats <= sub.seats) return fail(400, `seats: more than ${sub.seats} (fewer seats are bought with the next period: months)`);
  const current = sub.periods?.find((p) => p.until > t);
  const end = current?.until ?? sub.periodEnd;
  if (!end || end <= t) return fail(409, 'its prepaid period is over; buy the next one (months)');
  return openCheckout(
    env,
    cfg,
    {
      ...base,
      originOrderId: current?.orderId ?? base.originOrderId,
      kind: 'seats',
      quote: { base: sub.seats, until: end },
      interval: null,
      months: null,
      seats,
      productId,
      amountUsd: prorateUsd(offer('team').monthly.usd * (seats - sub.seats), end, t),
    },
    look,
  );
}

/** Routes for billing: Dodo Payments where it serves (billing-dodo.ts), else Waffo Pancake, live (billing-live.ts) and
 * Test Mode; null for any other request. */
export async function billingRoute(req: Request, env: Env, u: URL): Promise<Response | null> {
  const dodo = await dodoBillingRoute(req, env, u);
  if (dodo) return dodo;
  const live = await liveBillingRoute(req, env, u);
  if (live) return live;
  if (u.pathname === '/v1/billing/test/checkout') return startTestCheckout(req, env);
  if (u.pathname === '/v1/billing/test/change') return changeTestPlan(req, env);
  if (u.pathname === '/v1/billing/test/cancel') return cancelTestPlan(req, env);
  if (u.pathname === '/v1/billing/test/portal') return testPortal(req, env);
  if (u.pathname === '/v1/admin/payments') return paymentsRoute(req, env);
  if (u.pathname === '/v1/webhooks/waffo/test') return receiveTestWebhook(req, env);
  return null;
}
