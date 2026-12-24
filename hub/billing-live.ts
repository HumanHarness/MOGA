// Waffo Pancake live personal billing (docs/decisions/hub.md#billing-live): a person subscribes to Plus, Pro or Studio
// by the month or the year, and what they pay for is their plan (plans.ts personPlan). Apart from Test Mode
// (billing.ts): its own config (WAFFO_LIVE_*), checkout bindings and event inbox (migration 0023), and its own record
// in the person's space (live_sub), so a test order can never pay for anything.
//   POST /v1/billing/checkout { plan, interval }  a subscription; open only when WAFFO_LIVE_CHECKOUT is on (and, with
//                                                 WAFFO_LIVE_ALLOW_USERS, for those listed)
//   POST /v1/billing/cancel                       it renews no more and ends with its paid period (no refund)
//   POST /v1/billing/portal                       a link into Waffo's customer portal (card, receipts, invoices)
//   POST /v1/webhooks/waffo                       verify the raw-body signature, environment, store, server-side order
//                                                 binding and mapped product, then apply the event in the person's
//                                                 space, each event once
// What each payment took is compared with the price quoted (billing-amount.ts): one that is off is recorded and MOGA's
// staff are told; the plan stays, and a person decides.
// Cancelling, the portal and the webhook work whenever the config is complete, whatever the checkout switch says:
// closing sales never stops what was sold. A full refund ends the plan at once and cancels the subscription at Waffo.
// Plan changes, partial refunds and one-time periods are not handled here yet: their events are acknowledged and
// recorded as unhandled, for MOGA to act on by hand.
import { profileOf } from './people.ts';
import { randomBytes } from 'node:crypto';
import { fail, json, now, type Env } from './base.ts';
import { liveSubAsk, planAsk, type BillingInterval, type PaidPlan, type SubEvent } from './space.ts';
import { whoIs } from './who.ts';
import { readPayment, tellStaff, type Amounts } from './billing-amount.ts';
import {
  CANCEL_PATH,
  CREATE_SESSION_PATH,
  DEFAULT_API,
  MERCHANT_ID,
  PERSONAL_OFFERS,
  PRODUCT_ID,
  SKU_KEYS,
  STORE_ID,
  lookOf,
  normalizePem,
  normalizePeriodDate,
  normalizeTimestamp,
  skuKey,
  skuParts,
  verifyWaffoWebhook,
  waffo,
  type CheckoutBody,
  type SkuKey,
} from './billing.ts';
import { EXPECTED_ORDER_STATUS } from './billing-webhook.ts';

export type LiveConfig = {
  /** the Waffo environment: prod, or test on UAT */
  env: 'prod' | 'test';
  apiBase: string;
  merchantId: string;
  privateKey: string;
  storeId: string;
  webhookPublicKey: string;
  bySku: Record<SkuKey, string>;
  byProductId: Map<string, { plan: PaidPlan; interval: BillingInterval }>;
};

/** This Hub's live billing config; null unless every part is set and well formed. */
export function liveConfig(env: Env): LiveConfig | null {
  const which = (env.WAFFO_LIVE_ENV ?? 'prod').trim();
  if (which !== 'prod' && which !== 'test') return null;
  // a test Hub (UAT) rehearses with the Test Mode credentials it already has, unless it is given its own
  const or = (live: string | undefined, test: string | undefined) => (live?.trim() ? live : which === 'test' ? test : undefined);
  const storeId = or(env.WAFFO_LIVE_STORE_ID, env.WAFFO_TEST_STORE_ID)?.trim() ?? '';
  const merchantId = or(env.WAFFO_LIVE_MERCHANT_ID, env.WAFFO_TEST_MERCHANT_ID)?.trim() ?? '';
  const privateKey = normalizePem(or(env.WAFFO_LIVE_PRIVATE_KEY, env.WAFFO_TEST_PRIVATE_KEY));
  const webhookPublicKey = normalizePem(or(env.WAFFO_LIVE_WEBHOOK_PUBLIC_KEY, env.WAFFO_TEST_WEBHOOK_PUBLIC_KEY));
  if (!STORE_ID.test(storeId) || !MERCHANT_ID.test(merchantId)) return null;
  if (!privateKey.includes('PRIVATE KEY') || !webhookPublicKey.includes('BEGIN PUBLIC KEY')) return null;
  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(or(env.WAFFO_LIVE_PRODUCTS, env.WAFFO_TEST_PRODUCTS) ?? '') as Record<string, unknown>;
  } catch {
    return null;
  }
  const bySku = {} as Record<SkuKey, string>;
  const byProductId = new Map<string, { plan: PaidPlan; interval: BillingInterval }>();
  for (const k of SKU_KEYS) {
    const id = typeof parsed[k] === 'string' ? parsed[k].trim() : '';
    if (!PRODUCT_ID.test(id) || byProductId.has(id)) return null;
    bySku[k] = id;
    byProductId.set(id, skuParts(k));
  }
  return {
    env: which,
    apiBase: (or(env.WAFFO_LIVE_API, env.WAFFO_TEST_API) ?? DEFAULT_API).replace(/\/$/, ''),
    merchantId,
    privateKey,
    storeId,
    webhookPublicKey,
    bySku,
    byProductId,
  };
}

export const on = (v: string | undefined) => v === 'on' || v === '1' || v === 'true';

/** Whether this person may open a live checkout now: the config is complete, sales are open, and they are listed when
 * a list is set. */
export function liveCheckoutOpen(env: Env, userId: string): boolean {
  if (!liveConfig(env) || !on(env.WAFFO_LIVE_CHECKOUT?.trim())) return false;
  const allow = env.WAFFO_LIVE_ALLOW_USERS?.trim();
  return !allow || allow.split(',').some((s) => s.trim() === userId);
}

/** What a plan costs per period now, as Waffo writes an amount. */
const priceOf = (plan: PaidPlan, interval: BillingInterval) => PERSONAL_OFFERS[plan][interval].usd.toFixed(2);

/** Who asks, with this Hub's live config; refused when there is none or they are not a signed-in person. */
async function payer(req: Request, env: Env) {
  if (req.method !== 'POST') return fail(405, 'method not allowed');
  const cfg = liveConfig(env);
  if (!cfg || !env.SPACES) return fail(503, 'payments are not set up on this hub');
  const who = await whoIs(req, env);
  if (!who) return fail(401, 'sign in first');
  if (who.admin) return fail(403, 'a subscription is for a personal account');
  const user = await profileOf(env, who.id);
  if (!user) return fail(404, 'no such account');
  return { cfg, id: who.id, email: user.email };
}

/** The person's live subscription while it still counts (not canceled): what cancelling and checkout look at. */
async function runningSub(env: Env, user: string) {
  const sub = (await planAsk(env, user)).liveSub ?? null;
  return sub && sub.status !== 'canceled' && (!sub.periodEnd || sub.periodEnd > now()) ? sub : null;
}

/** POST /v1/billing/checkout { plan, interval, success_url?, dark_mode?, language? }: opens a Waffo checkout for a
 * subscription and binds it, server side, to this person and product, so its webhook can only ever apply that. */
async function startCheckout(req: Request, env: Env): Promise<Response> {
  const pay = await payer(req, env);
  if (pay instanceof Response) return pay;
  const { cfg, id, email } = pay;
  if (!liveCheckoutOpen(env, id)) return fail(403, 'subscriptions are not open for this account yet');
  const body = (await req.json().catch(() => null)) as CheckoutBody | null;
  if (!body || typeof body !== 'object') return fail(400, 'invalid JSON body');
  const look = lookOf(body);
  if ('error' in look) return fail(400, look.error);
  const { plan, interval } = body;
  if (plan !== 'plus' && plan !== 'pro' && plan !== 'studio') return fail(400, 'plan must be plus, pro or studio');
  if (interval !== 'monthly' && interval !== 'yearly') return fail(400, 'interval must be monthly or yearly');
  if (await runningSub(env, id)) return fail(409, 'this account already has a subscription; cancel it and subscribe again once it ends');
  const productId = cfg.bySku[skuKey(plan, interval)];
  const externalId = `moga_live_${randomBytes(16).toString('hex')}`;
  const r = await waffo<{ sessionId?: string; checkoutUrl?: string; expiresAt?: string }>(cfg, CREATE_SESSION_PATH, {
    productId,
    currency: 'USD',
    orderMerchantExternalId: externalId,
    metadata: { moga_user_id: id, moga_plan: plan, moga_interval: interval, moga_product_id: productId, moga_store_id: cfg.storeId, moga_env: 'live' },
    withTrial: false,
    ...(email ? { buyerEmail: email } : {}),
    ...(look.successUrl ? { successUrl: look.successUrl } : {}),
    ...(look.darkMode !== undefined ? { darkMode: look.darkMode } : {}),
    ...(look.language ? { language: look.language } : {}),
  });
  const sessionId = r.ok ? r.data.sessionId : undefined;
  const checkoutUrl = r.ok ? r.data.checkoutUrl : undefined;
  if (!r.ok || typeof sessionId !== 'string' || !sessionId || typeof checkoutUrl !== 'string' || !checkoutUrl.startsWith('https://'))
    return fail(502, `checkout session failed (${r.ok ? 'no session' : r.status})`);
  const expiresAt = r.data.expiresAt ?? null;
  const t = now();
  await env.DB.prepare(
    `INSERT INTO billing_live_checkouts (external_id, user_id, env, store_id, plan, interval, product_id, currency, session_id, status, created_at, expires_at, updated_at, price)
     VALUES (?, ?, ?, ?, ?, ?, ?, 'USD', ?, 'pending', ?, ?, ?, ?)`,
  )
    .bind(externalId, id, cfg.env, cfg.storeId, plan, interval, productId, sessionId, t, expiresAt, t, priceOf(plan, interval))
    .run();
  return json(
    {
      mode: 'live',
      plan,
      interval,
      currency: 'USD',
      amount: PERSONAL_OFFERS[plan][interval].usd,
      checkout_id: externalId,
      checkout_url: checkoutUrl,
      expires_at: expiresAt,
    },
    201,
    'no-store',
  );
}

/** POST /v1/billing/cancel: the person's subscription renews no more; it lasts until its paid period ends. */
async function cancelPlan(req: Request, env: Env): Promise<Response> {
  const pay = await payer(req, env);
  if (pay instanceof Response) return pay;
  const sub = await runningSub(env, pay.id);
  if (!sub || sub.provider !== 'waffo' || sub.status === 'canceling') return fail(409, 'there is no renewing subscription to cancel');
  const r = await waffo(pay.cfg, CANCEL_PATH, { orderId: sub.orderId });
  return r.ok ? json({ ok: true, canceling: true, until: sub.periodEnd }, 200, 'no-store') : fail(r.status, r.message);
}

/** POST /v1/billing/portal: a link into Waffo's customer portal for the person who pays, signed in by their email. It
 * carries a token: sent once, never kept. */
async function portal(req: Request, env: Env): Promise<Response> {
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

type Binding = {
  external_id: string;
  user_id: string;
  env: string;
  store_id: string;
  plan: PaidPlan;
  interval: BillingInterval;
  product_id: string;
  order_id: string | null;
  status: string;
  /** what the checkout quoted per period */
  price: string | null;
};

type Recorded = {
  storeId: string;
  eventType: string;
  eventId: string;
  orderId: string | null;
  externalId: string | null;
  userId: string | null;
  eventAt: string;
};
/** Keeps an event and what became of it; false when it was kept before. */
async function record(env: Env, mode: string, ev: Recorded, outcome: string, paid?: Amounts): Promise<boolean> {
  const kept = await env.DB.prepare(
    `INSERT INTO billing_live_events (mode, store_id, event_type, event_id, order_id, external_id, user_id, event_at, received_at, outcome, price, expected, charged)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (mode, store_id, event_type, event_id) DO NOTHING RETURNING event_id`,
  )
    .bind(
      mode,
      ev.storeId,
      ev.eventType,
      ev.eventId,
      ev.orderId,
      ev.externalId,
      ev.userId,
      ev.eventAt,
      now(),
      outcome,
      paid?.price ?? null,
      paid?.expected ?? null,
      paid?.charged ?? null,
    )
    .first();
  return !!kept;
}

/** The events that move a subscription; plan_changed is not among them while changes are not sold here. */
const APPLIED = new Set<string>([
  'subscription.activated',
  'subscription.renewed',
  'subscription.recovered',
  'subscription.canceling',
  'subscription.uncanceled',
  'subscription.past_due',
  'subscription.canceled',
]);
/** Events that may need MOGA's hand (a partial refund, a dispute, a change made outside MOGA): recorded as unhandled. */
const UNHANDLED = /^(refund|dispute|chargeback)\.|^subscription\.plan_change/;

const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
const amount = (v: unknown) => (typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v) : NaN);

/** A refund that returned all a payment collected: the plan it paid for ends at once (MOGA gives a trial, so a refunded
 * plan is not kept to the period's end). A partial refund changes nothing and is left to MOGA. */
export function isFullRefund(data: Record<string, unknown>): boolean {
  if (str(data.refundStatus) && str(data.refundStatus) !== 'succeeded') return false;
  const got = amount(data.refundedAmount);
  const max = amount(data.originalChargedAmount);
  return Number.isFinite(got) && Number.isFinite(max) && max > 0 && got >= max;
}

/** What one charge took, for the first period or a renewal, against what its checkout quoted. It may come before the
 * event that activates the subscription. An order of no checkout here is nobody's, as before: only a receipt. */
async function checkPayment(env: Env, cfg: LiveConfig, ev: Recorded, data: Record<string, unknown>): Promise<string> {
  const { results } = await env.DB.prepare(`SELECT * FROM billing_live_checkouts WHERE (external_id = ? OR order_id = ?) AND env = ? AND store_id = ?`)
    .bind(ev.externalId, ev.orderId, cfg.env, cfg.storeId)
    .all<Binding>();
  const b = results.find((r) => r.external_id === ev.externalId) ?? results[0];
  if (!b || !ev.orderId) {
    await record(env, cfg.env, ev, 'ignored');
    return 'ignored';
  }
  const kept = { ...ev, externalId: b.external_id, userId: b.user_id };
  const { agrees, amounts } = readPayment(data, b.price ?? priceOf(b.plan, b.interval));
  const outcome = agrees ? 'paid' : 'amount_mismatch';
  if (!(await record(env, cfg.env, kept, outcome, amounts))) return 'duplicate';
  if (!agrees)
    await tellStaff(env, cfg.env, {
      ...amounts,
      orderId: ev.orderId,
      paymentId: str(data.paymentId) || ev.eventId,
      userId: b.user_id,
      currency: str(data.currency) || null,
    });
  return outcome;
}

/** POST /v1/webhooks/waffo */
export async function receiveLiveWebhook(req: Request, env: Env): Promise<Response> {
  if (req.method !== 'POST') return fail(405, 'method not allowed');
  const cfg = liveConfig(env);
  if (!cfg || !env.SPACES) return fail(503, 'payments are not set up on this hub');
  // the signature first, over the raw body, before any of it is trusted
  const raw = await req.text();
  if (!verifyWaffoWebhook(raw, req.headers.get('x-waffo-signature'), cfg.webhookPublicKey)) return fail(401, 'invalid webhook signature');
  let body: Record<string, unknown>;
  try {
    body = JSON.parse(raw) as Record<string, unknown>;
  } catch {
    return fail(400, 'invalid webhook JSON');
  }
  if (!body || typeof body !== 'object') return fail(400, 'invalid webhook body');
  const header = req.headers.get('x-environment');
  if ((header && header !== cfg.env) || body.mode !== cfg.env) return fail(403, `only ${cfg.env} events are accepted`);
  if (body.storeId !== cfg.storeId) return fail(403, 'store does not match this hub');
  const eventType = str(body.eventType);
  const eventId = str(body.eventId);
  const eventAt = normalizeTimestamp(body.timestamp);
  const data = body.data as Record<string, unknown> | undefined;
  const headerEvent = req.headers.get('x-waffo-event');
  if (headerEvent && headerEvent !== eventType) return fail(400, 'webhook event header mismatch');
  if (!eventType || !eventId || !eventAt || !data || typeof data !== 'object') return fail(400, 'missing required webhook fields');
  const orderId = str(data.orderId);
  const externalId = str(data.orderMerchantExternalId);
  const ev: Recorded = { storeId: cfg.storeId, eventType, eventId, orderId: orderId || null, externalId: externalId || null, userId: null, eventAt };

  if (eventType === 'subscription.payment_succeeded') return json({ ok: true, outcome: await checkPayment(env, cfg, ev, data) }, 200, 'no-store');

  // a full refund ends the plan now, as a cancel would at the period's end
  const refunded = eventType === 'refund.succeeded' && isFullRefund(data);
  // other receipts (order.completed) say nothing new about the subscription: acknowledged and recorded
  if (!APPLIED.has(eventType) && !refunded) {
    const outcome = UNHANDLED.test(eventType) ? 'unhandled' : 'ignored';
    await record(env, cfg.env, ev, outcome);
    return json({ ok: true, outcome }, 200, 'no-store');
  }
  if (!orderId) return fail(400, 'missing orderId');
  const want = EXPECTED_ORDER_STATUS[eventType];
  const orderStatus = str(data.orderStatus);
  if (orderStatus && want && orderStatus !== want) return fail(400, 'unexpected orderStatus for event');

  const byExternal = externalId ? await env.DB.prepare(`SELECT * FROM billing_live_checkouts WHERE external_id = ?`).bind(externalId).first<Binding>() : null;
  const byOrder = await env.DB.prepare(`SELECT * FROM billing_live_checkouts WHERE order_id = ?`).bind(orderId).first<Binding>();
  if (byExternal && byOrder && byExternal.external_id !== byOrder.external_id) return fail(403, 'order binding conflict');
  const b = byExternal ?? byOrder;
  if (!b) return fail(403, 'order is not bound to a MOGA checkout');
  if (b.order_id && b.order_id !== orderId) return fail(403, 'order id does not match checkout binding');
  if (b.env !== cfg.env || b.store_id !== cfg.storeId) return fail(403, 'checkout binding environment or store mismatch');
  const mapped = cfg.byProductId.get(b.product_id);
  if (!mapped || mapped.plan !== b.plan || mapped.interval !== b.interval) return fail(403, 'product is not a mapped product');
  if (str(data.productId) && str(data.productId) !== b.product_id) return fail(403, 'product does not match checkout binding');
  if (str(data.currency) && str(data.currency) !== 'USD') return fail(403, 'unexpected currency');
  if (str(data.billingPeriod) && str(data.billingPeriod) !== b.interval) return fail(403, 'billing period does not match bound product');
  const meta = data.orderMetadata && typeof data.orderMetadata === 'object' ? (data.orderMetadata as Record<string, unknown>) : null;
  if (meta && typeof meta.moga_user_id === 'string' && meta.moga_user_id !== b.user_id) return fail(403, 'order metadata user mismatch');
  if (meta && typeof meta.moga_env === 'string' && meta.moga_env !== 'live') return fail(403, 'order metadata environment mismatch');
  if (!(await profileOf(env, b.user_id))) return fail(403, 'bound user does not exist');
  ev.externalId = b.external_id;
  ev.userId = b.user_id;

  const periodStart = normalizePeriodDate(data.currentPeriodStart, false);
  const periodEnd = normalizePeriodDate(data.currentPeriodEnd, true);
  if ((eventType === 'subscription.activated' || eventType === 'subscription.renewed') && !periodEnd) return fail(400, 'missing currentPeriodEnd');
  const n = data.periodNumber;
  const periodNumber = typeof n === 'number' && Number.isInteger(n) && n >= 0 ? n : null;

  // the order id is bound to the checkout on its first verified event, and never to another
  if (!b.order_id) {
    await env.DB.prepare(`UPDATE billing_live_checkouts SET order_id = ?, updated_at = ? WHERE external_id = ? AND order_id IS NULL`)
      .bind(orderId, now(), b.external_id)
      .run();
    const check = await env.DB.prepare(`SELECT order_id FROM billing_live_checkouts WHERE external_id = ?`)
      .bind(b.external_id)
      .first<{ order_id: string | null }>();
    if (check?.order_id !== orderId) return fail(403, 'order id does not match checkout binding');
  }
  // an order once canceled stays so: a late event never brings it back
  if (b.status === 'canceled' && eventType !== 'subscription.canceled') {
    await record(env, cfg.env, ev, 'stale');
    return json({ ok: true, outcome: 'stale' }, 200, 'no-store');
  }

  const ans = await liveSubAsk(env, b.user_id, {
    dedupKey: `live:${cfg.env}:${cfg.storeId}:${eventType}:${eventId}`,
    eventType: refunded ? 'subscription.canceled' : (eventType as SubEvent['eventType']),
    storeId: cfg.storeId,
    orderId,
    externalId: b.external_id,
    productId: b.product_id,
    plan: b.plan,
    interval: b.interval,
    periodNumber: refunded ? null : periodNumber,
    periodStart: refunded ? null : periodStart,
    periodEnd: refunded ? null : periodEnd,
    canceledAt: refunded ? eventAt : normalizeTimestamp(data.canceledAt),
    eventAt,
    now: now(),
  });
  let outcome: string = ans.billingOutcome ?? 'applied';
  if (outcome === 'applied' || eventType === 'subscription.canceled') {
    const status = eventType === 'subscription.canceled' || refunded ? 'canceled' : (ans.liveSub?.status ?? b.status);
    await env.DB.prepare(`UPDATE billing_live_checkouts SET status = ?, updated_at = ? WHERE external_id = ?`).bind(status, now(), b.external_id).run();
  }
  // a refund does not stop Waffo charging again: the Hub cancels a subscription that still renews; if Waffo refuses, the
  // event says so for MOGA to cancel it by hand
  if (refunded && outcome === 'applied') {
    const renews = b.status === 'active' || b.status === 'past_due';
    outcome = !renews || (await waffo(cfg, CANCEL_PATH, { orderId })).ok ? 'refunded' : 'refunded_still_renews';
  }
  await record(env, cfg.env, ev, outcome);
  const sub = ans.liveSub;
  return json({ ok: true, outcome, plan: sub?.plan ?? null, status: sub?.status ?? null, until: sub?.periodEnd ?? null }, 200, 'no-store');
}

/** Routes for live billing; null for any other request. */
export async function liveBillingRoute(req: Request, env: Env, u: URL): Promise<Response | null> {
  if (u.pathname === '/v1/billing/checkout') return startCheckout(req, env);
  if (u.pathname === '/v1/billing/cancel') return cancelPlan(req, env);
  if (u.pathname === '/v1/billing/portal') return portal(req, env);
  if (u.pathname === '/v1/webhooks/waffo') return receiveLiveWebhook(req, env);
  return null;
}
