// Dodo Payments personal subscriptions (docs/decisions/hub.md#billing-dodo): cards, Apple Pay and Google Pay for the
// same six live subscriptions Waffo sells (billing-live.ts), as a second provider beside it. Dodo is the Merchant of
// Record. The mode is test_mode unless DODO_PAYMENTS_ENVIRONMENT says live_mode; its env keeps the two modes' data apart.
//   POST /v1/billing/checkout   served here instead of by Waffo when DODO_CHECKOUT is on for this person
//   POST /v1/billing/cancel     served here when the person's subscription is Dodo's: it renews no more
//   POST /v1/billing/portal     served here when the person's subscription is Dodo's: Dodo's customer portal
//   POST /v1/webhooks/dodo      verify the Standard Webhooks signature over the raw body, business, server-side
//                               binding and mapped product, then apply the event in the person's space, each once
// It shares Waffo's live tables (billing_live_checkouts, billing_live_events, env `dodo:<mode>`, store the Dodo
// business id) and the person's live record (live_sub, provider 'dodo'), so the plan math (plans.ts) is the same.
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { fail, json, now, type Env } from './base.ts';
import { liveSubAsk, planAsk, type BillingInterval, type PaidPlan, type SubEvent, type SubscriptionRecord } from './space.ts';
import { whoIs } from './who.ts';
import { PERSONAL_OFFERS, SKU_KEYS, lookOf, normalizeTimestamp, skuKey, skuParts, type CheckoutBody, type SkuKey } from './billing.ts';

export const DODO_PRODUCT_ID = /^pdt_[A-Za-z0-9]+$/;
export const DODO_BUSINESS_ID = /^bus_[A-Za-z0-9]+$/;
type DodoMode = 'test_mode' | 'live_mode';
const DODO_APIS: Record<DodoMode, string> = { test_mode: 'https://test.dodopayments.com', live_mode: 'https://live.dodopayments.com' };
/** Standard Webhooks' tolerance: each delivery attempt is signed afresh, so an old timestamp is a replay. */
export const DODO_WEBHOOK_TOLERANCE_S = 5 * 60;

export type DodoConfig = {
  /** the Dodo mode: test_mode unless DODO_PAYMENTS_ENVIRONMENT names live_mode */
  mode: DodoMode;
  /** the binding env in billing_live_checkouts and the mode in billing_live_events */
  env: `dodo:${DodoMode}`;
  apiBase: string;
  apiKey: string;
  webhookKey: Buffer;
  businessId: string;
  bySku: Record<SkuKey, string>;
  byProductId: Map<string, { plan: PaidPlan; interval: BillingInterval }>;
};

/** This Hub's Dodo config; null unless every part is set and well formed. An unset mode is test_mode; any other is none. */
export function dodoConfig(env: Env): DodoConfig | null {
  const mode = (env.DODO_PAYMENTS_ENVIRONMENT ?? 'test_mode').trim();
  if (mode !== 'test_mode' && mode !== 'live_mode') return null;
  const apiKey = env.DODO_PAYMENTS_API_KEY?.trim() ?? '';
  const secret = env.DODO_PAYMENTS_WEBHOOK_KEY?.trim() ?? '';
  const businessId = env.DODO_BUSINESS_ID?.trim() ?? '';
  if (!apiKey || !secret.startsWith('whsec_') || !DODO_BUSINESS_ID.test(businessId)) return null;
  const webhookKey = Buffer.from(secret.slice('whsec_'.length), 'base64');
  if (webhookKey.length < 16) return null;
  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(env.DODO_PRODUCTS ?? '') as Record<string, unknown>;
  } catch {
    return null;
  }
  const bySku = {} as Record<SkuKey, string>;
  const byProductId = new Map<string, { plan: PaidPlan; interval: BillingInterval }>();
  for (const k of SKU_KEYS) {
    const id = typeof parsed?.[k] === 'string' ? parsed[k].trim() : '';
    if (!DODO_PRODUCT_ID.test(id) || byProductId.has(id)) return null;
    bySku[k] = id;
    byProductId.set(id, skuParts(k));
  }
  return {
    mode,
    env: `dodo:${mode}`,
    apiBase: (env.DODO_API?.trim() || DODO_APIS[mode]).replace(/\/$/, ''),
    apiKey,
    webhookKey,
    businessId,
    bySku,
    byProductId,
  };
}

const on = (v: string | undefined) => v === 'on' || v === '1' || v === 'true';

/** Whether this person's new checkout goes to Dodo: the config is complete, DODO_CHECKOUT is on, and they are listed
 * when DODO_ALLOW_USERS is set. */
export function dodoCheckoutOpen(env: Env, userId: string): boolean {
  if (!dodoConfig(env) || !on(env.DODO_CHECKOUT?.trim())) return false;
  const allow = env.DODO_ALLOW_USERS?.trim();
  return !allow || allow.split(',').some((s) => s.trim() === userId);
}

/** Standard Webhooks (https://www.standardwebhooks.com), as Dodo signs: HMAC-SHA256 of `id.timestamp.body` with the
 * secret's base64 bytes, any of the space-separated `v1,<base64>` signatures, within the tolerance. */
export function verifyDodoWebhook(
  raw: string,
  headers: { id: string | null; timestamp: string | null; signature: string | null },
  key: Buffer,
  nowMs = Date.now(),
): boolean {
  const { id, timestamp, signature } = headers;
  if (!id || !timestamp || !signature || !/^\d+$/.test(timestamp)) return false;
  if (Math.abs(nowMs / 1000 - Number(timestamp)) > DODO_WEBHOOK_TOLERANCE_S) return false;
  const want = createHmac('sha256', key).update(`${id}.${timestamp}.${raw}`, 'utf8').digest();
  return signature.split(' ').some((part) => {
    const [version, sig] = part.split(',', 2);
    if (version !== 'v1' || !sig) return false;
    const got = Buffer.from(sig, 'base64');
    return got.length === want.length && timingSafeEqual(got, want);
  });
}

/** One call to Dodo's API with the secret key; its JSON, or why it failed. */
async function dodo<T>(
  cfg: Pick<DodoConfig, 'apiBase' | 'apiKey'>,
  method: 'GET' | 'POST' | 'PATCH',
  path: string,
  body?: Record<string, unknown>,
): Promise<{ ok: true; data: T } | { ok: false; status: number; message: string }> {
  let res: Response;
  try {
    res = await fetch(`${cfg.apiBase}${path}`, {
      method,
      headers: { authorization: `Bearer ${cfg.apiKey}`, ...(body ? { 'content-type': 'application/json' } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
  } catch {
    return { ok: false, status: 502, message: 'could not reach payment provider' };
  }
  const data = (await res.json().catch(() => null)) as (T & { message?: string }) | null;
  if (!res.ok || !data)
    return {
      ok: false,
      status: res.status >= 400 && res.status < 500 ? 502 : res.status || 502,
      message: data?.message ?? `payment provider answered ${res.status}`,
    };
  return { ok: true, data };
}

/** The person's live subscription while it still counts, if Dodo's (what cancelling and the portal look at). */
async function runningSub(env: Env, user: string): Promise<SubscriptionRecord | null> {
  const sub = (await planAsk(env, user)).liveSub ?? null;
  return sub && sub.status !== 'canceled' && (!sub.periodEnd || sub.periodEnd > now()) ? sub : null;
}

/** Who asks, with this Hub's Dodo config. */
async function payer(req: Request, env: Env) {
  if (req.method !== 'POST') return fail(405, 'method not allowed');
  const cfg = dodoConfig(env);
  if (!cfg || !env.SPACES) return fail(503, 'payments are not set up on this hub');
  const who = await whoIs(req, env);
  if (!who) return fail(401, 'sign in first');
  if (who.admin) return fail(403, 'a subscription is for a personal account');
  const user = await env.DB.prepare(`SELECT id, email FROM users WHERE id = ?`).bind(who.id).first<{ id: string; email: string | null }>();
  if (!user) return fail(404, 'no such account');
  return { cfg, id: who.id, email: user.email };
}

/** POST /v1/billing/checkout through Dodo: a hosted checkout for the subscription, bound server side to this person
 * and product by the id in its metadata, so its webhooks can only ever apply that. */
async function startCheckout(req: Request, env: Env): Promise<Response> {
  const pay = await payer(req, env);
  if (pay instanceof Response) return pay;
  const { cfg, id, email } = pay;
  const body = (await req.json().catch(() => null)) as CheckoutBody | null;
  if (!body || typeof body !== 'object') return fail(400, 'invalid JSON body');
  const look = lookOf(body);
  if ('error' in look) return fail(400, look.error);
  const { plan, interval } = body;
  if (plan !== 'plus' && plan !== 'pro' && plan !== 'studio') return fail(400, 'plan must be plus, pro or studio');
  if (interval !== 'monthly' && interval !== 'yearly') return fail(400, 'interval must be monthly or yearly');
  if (await runningSub(env, id)) return fail(409, 'this account already has a subscription; cancel it and subscribe again once it ends');
  const productId = cfg.bySku[skuKey(plan, interval)];
  const externalId = `moga_dodo_${randomBytes(16).toString('hex')}`;
  const r = await dodo<{ session_id?: string; checkout_url?: string | null }>(cfg, 'POST', '/checkouts', {
    product_cart: [{ product_id: productId, quantity: 1 }],
    ...(email ? { customer: { email } } : {}),
    metadata: { moga_checkout_id: externalId, moga_user_id: id, moga_plan: plan, moga_interval: interval, moga_product_id: productId, moga_env: cfg.env },
    ...(look.successUrl ? { return_url: look.successUrl } : {}),
    ...(look.darkMode !== undefined ? { customization: { theme: look.darkMode ? 'dark' : 'light' } } : {}),
  });
  const sessionId = r.ok ? r.data.session_id : undefined;
  const checkoutUrl = r.ok ? r.data.checkout_url : undefined;
  if (!r.ok || typeof sessionId !== 'string' || !sessionId || typeof checkoutUrl !== 'string' || !checkoutUrl.startsWith('https://'))
    return fail(502, `checkout session failed (${r.ok ? 'no session' : r.status})`);
  const t = now();
  // a Dodo checkout session lasts 24 hours
  const expiresAt = new Date(Date.parse(t) + 24 * 3600_000).toISOString();
  await env.DB.prepare(
    `INSERT INTO billing_live_checkouts (external_id, user_id, env, store_id, plan, interval, product_id, currency, session_id, status, created_at, expires_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, 'USD', ?, 'pending', ?, ?, ?)`,
  )
    .bind(externalId, id, cfg.env, cfg.businessId, plan, interval, productId, sessionId, t, expiresAt, t)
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

/** POST /v1/billing/cancel for a Dodo subscription: it renews no more and lasts until its paid period ends. */
async function cancelPlan(req: Request, env: Env): Promise<Response> {
  const pay = await payer(req, env);
  if (pay instanceof Response) return pay;
  const sub = await runningSub(env, pay.id);
  if (!sub || sub.provider !== 'dodo' || sub.status === 'canceling') return fail(409, 'there is no renewing subscription to cancel');
  const r = await dodo(pay.cfg, 'PATCH', `/subscriptions/${encodeURIComponent(sub.orderId)}`, { cancel_at_next_billing_date: true });
  return r.ok ? json({ ok: true, canceling: true, until: sub.periodEnd }, 200, 'no-store') : fail(r.status, r.message);
}

/** POST /v1/billing/portal for a Dodo subscription: a link into Dodo's customer portal (card, invoices), for the
 * customer the subscription belongs to, never one named by the request. The link is sent once, never kept. */
async function portal(req: Request, env: Env): Promise<Response> {
  const pay = await payer(req, env);
  if (pay instanceof Response) return pay;
  const sub = (await planAsk(env, pay.id)).liveSub ?? null;
  if (!sub || sub.provider !== 'dodo') return fail(409, 'this account has no subscription with the payment portal');
  const s = await dodo<{ customer?: { customer_id?: string } }>(pay.cfg, 'GET', `/subscriptions/${encodeURIComponent(sub.orderId)}`);
  const customer = s.ok ? s.data.customer?.customer_id : undefined;
  if (!customer) return fail(502, 'the payment portal is not available');
  const r = await dodo<{ link?: string }>(pay.cfg, 'POST', `/customers/${encodeURIComponent(customer)}/customer-portal/session`, {});
  if (!r.ok || !r.data.link?.startsWith('https://')) return fail(502, 'the payment portal is not available');
  return json({ portal_url: r.data.link }, 200, 'no-store');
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
};

async function record(env: Env, cfg: DodoConfig, type: string, eventId: string, orderId: string | null, b: Binding | null, eventAt: string, outcome: string) {
  await env.DB.prepare(
    `INSERT INTO billing_live_events (mode, store_id, event_type, event_id, order_id, external_id, user_id, event_at, received_at, outcome)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (mode, store_id, event_type, event_id) DO NOTHING`,
  )
    .bind(cfg.env, cfg.businessId, type, eventId, orderId, b?.external_id ?? null, b?.user_id ?? null, eventAt, now(), outcome)
    .run();
}

const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
const obj = (v: unknown) => (v && typeof v === 'object' ? (v as Record<string, unknown>) : null);

/** What a Dodo subscription webhook does to MOGA's record, read from the subscription's state it carries (Dodo sends
 * its latest state, and `plan_changed` or `updated` also report a cancel being scheduled or taken back); null: nothing
 * MOGA acts on (pending, paused). on_hold is a renewal that failed, as past_due: GRACE_DAYS then the plan ends. */
export function dodoSubEventType(type: string, data: Record<string, unknown>, at = now()): SubEvent['eventType'] | null {
  const status = str(data.status);
  const next = normalizeTimestamp(data.next_billing_date);
  const atPeriodEnd = data.cancel_at_next_billing_date === true && !!next && next > at;
  if (type === 'subscription.failed' || type === 'subscription.expired' || status === 'failed' || status === 'expired') return 'subscription.canceled';
  if (status === 'cancelled') return atPeriodEnd ? 'subscription.canceling' : 'subscription.canceled';
  if (status === 'past_due' || status === 'on_hold') return 'subscription.past_due';
  if (status !== 'active') return null;
  if (atPeriodEnd) return 'subscription.canceling';
  // Dodo sends active, updated and renewed together when a subscription starts, all stamped with the same time and in
  // any order: updated is read as activated too, so whichever lands second is not taken for an older event (stale)
  if (type === 'subscription.active' || type === 'subscription.updated') return 'subscription.activated';
  if (type === 'subscription.renewed') return 'subscription.renewed';
  return 'subscription.uncanceled';
}

/** The checkout a Dodo object belongs to: by the id the checkout put in its metadata, else by the subscription id
 * bound on an earlier verified event. Refused when the two disagree. */
async function bindingOf(env: Env, externalId: string, subscriptionId: string): Promise<Binding | Response | null> {
  const byExternal = externalId ? await env.DB.prepare(`SELECT * FROM billing_live_checkouts WHERE external_id = ?`).bind(externalId).first<Binding>() : null;
  const byOrder = subscriptionId ? await env.DB.prepare(`SELECT * FROM billing_live_checkouts WHERE order_id = ?`).bind(subscriptionId).first<Binding>() : null;
  if (byExternal && byOrder && byExternal.external_id !== byOrder.external_id) return fail(403, 'order binding conflict');
  return byExternal ?? byOrder;
}

/** Binds a subscription id to its checkout on the first verified event that names both, never to another. */
async function bind(env: Env, b: Binding, subscriptionId: string): Promise<Response | null> {
  if (b.order_id) return b.order_id === subscriptionId ? null : fail(403, 'subscription does not match checkout binding');
  await env.DB.prepare(`UPDATE billing_live_checkouts SET order_id = ?, updated_at = ? WHERE external_id = ? AND order_id IS NULL`)
    .bind(subscriptionId, now(), b.external_id)
    .run();
  const check = await env.DB.prepare(`SELECT order_id FROM billing_live_checkouts WHERE external_id = ?`)
    .bind(b.external_id)
    .first<{ order_id: string | null }>();
  if (check?.order_id !== subscriptionId) return fail(403, 'subscription does not match checkout binding');
  b.order_id = subscriptionId;
  return null;
}

/** Checks a binding against this Hub, its product and the object's metadata. */
async function checkBinding(env: Env, cfg: DodoConfig, b: Binding, meta: Record<string, unknown> | null): Promise<Response | null> {
  if (b.env !== cfg.env || b.store_id !== cfg.businessId) return fail(403, 'checkout binding environment or business mismatch');
  const mapped = cfg.byProductId.get(b.product_id);
  if (!mapped || mapped.plan !== b.plan || mapped.interval !== b.interval) return fail(403, 'product is not a mapped product');
  if (meta && typeof meta.moga_user_id === 'string' && meta.moga_user_id !== b.user_id) return fail(403, 'metadata user mismatch');
  if (meta && typeof meta.moga_env === 'string' && meta.moga_env !== cfg.env) return fail(403, 'metadata environment mismatch');
  if (!(await env.DB.prepare(`SELECT id FROM users WHERE id = ?`).bind(b.user_id).first())) return fail(403, 'bound user does not exist');
  return null;
}

/** Applies one event to the person's record and the binding's status; the outcome. */
async function apply(
  env: Env,
  cfg: DodoConfig,
  b: Binding,
  ev: Omit<SubEvent, 'storeId' | 'externalId' | 'productId' | 'plan' | 'interval' | 'now' | 'provider'>,
) {
  const ans = await liveSubAsk(env, b.user_id, {
    ...ev,
    provider: 'dodo',
    storeId: cfg.businessId,
    externalId: b.external_id,
    productId: b.product_id,
    plan: b.plan,
    interval: b.interval,
    now: now(),
  });
  const outcome = ans.billingOutcome ?? 'applied';
  if (outcome === 'applied' || ev.eventType === 'subscription.canceled') {
    const status = ev.eventType === 'subscription.canceled' ? 'canceled' : (ans.liveSub?.status ?? b.status);
    await env.DB.prepare(`UPDATE billing_live_checkouts SET status = ?, updated_at = ? WHERE external_id = ?`).bind(status, now(), b.external_id).run();
  }
  return { outcome, sub: ans.liveSub ?? null };
}

/** The end of the period the person's record says this subscription paid for, while it is still ahead. */
async function paidPeriodEnd(env: Env, user: string, subscriptionId: string): Promise<string | null> {
  const sub = (await planAsk(env, user)).liveSub ?? null;
  return sub && sub.orderId === subscriptionId && sub.periodEnd && sub.periodEnd > now() ? sub.periodEnd : null;
}

/** POST /v1/webhooks/dodo */
export async function receiveDodoWebhook(req: Request, env: Env): Promise<Response> {
  if (req.method !== 'POST') return fail(405, 'method not allowed');
  const cfg = dodoConfig(env);
  if (!cfg || !env.SPACES) return fail(503, 'payments are not set up on this hub');
  // the signature first, over the raw body, before any of it is trusted
  const raw = await req.text();
  const eventId = req.headers.get('webhook-id');
  const headers = { id: eventId, timestamp: req.headers.get('webhook-timestamp'), signature: req.headers.get('webhook-signature') };
  if (!verifyDodoWebhook(raw, headers, cfg.webhookKey)) return fail(401, 'invalid webhook signature');
  let body: Record<string, unknown> | null;
  try {
    body = obj(JSON.parse(raw));
  } catch {
    return fail(400, 'invalid webhook JSON');
  }
  if (!body) return fail(400, 'invalid webhook body');
  if (body.business_id !== cfg.businessId) return fail(403, 'business does not match this hub');
  const type = str(body.type);
  const eventAt = normalizeTimestamp(body.timestamp);
  const data = obj(body.data);
  if (!type || !eventId || !eventAt || !data) return fail(400, 'missing required webhook fields');
  const done = async (outcome: string, orderId: string | null = null, b: Binding | null = null, extra: Record<string, unknown> = {}) => {
    await record(env, cfg, type, eventId, orderId, b, eventAt, outcome);
    return json({ ok: true, outcome, ...extra }, 200, 'no-store');
  };
  const meta = obj(data.metadata);
  const externalId = str(meta?.moga_checkout_id);

  // a first payment carries the checkout's metadata and the subscription it started: bind them
  if (type === 'payment.succeeded') {
    const subscriptionId = str(data.subscription_id);
    if (!externalId || !subscriptionId) return done('ignored');
    const b = await bindingOf(env, externalId, subscriptionId);
    if (b instanceof Response) return b;
    if (!b) return fail(403, 'payment is not bound to a MOGA checkout');
    const bad = (await checkBinding(env, cfg, b, meta)) ?? (await bind(env, b, subscriptionId));
    return bad ?? done('bound', subscriptionId, b);
  }

  // a full refund ends the plan at once, and stops the subscription renewing
  if (type === 'refund.succeeded') {
    if (data.is_partial !== false || (str(data.status) && str(data.status) !== 'succeeded')) return done('unhandled');
    const p = await dodo<{ subscription_id?: string | null }>(cfg, 'GET', `/payments/${encodeURIComponent(str(data.payment_id))}`);
    if (!p.ok) return fail(502, 'could not read the refunded payment');
    const subscriptionId = str(p.data.subscription_id);
    const b = subscriptionId ? await bindingOf(env, '', subscriptionId) : null;
    if (b instanceof Response) return b;
    if (!b) return done('unhandled');
    const bad = await checkBinding(env, cfg, b, null);
    if (bad) return bad;
    // stopped at Dodo even when it is set to end with its period: else a cancel taken back in Dodo's portal would charge
    // again for a plan the Hub, its binding canceled, no longer gives
    const renews = b.status !== 'canceled';
    const { outcome } = await apply(env, cfg, b, {
      dedupKey: `${cfg.env}:${cfg.businessId}:${type}:${eventId}`,
      eventType: 'subscription.canceled',
      orderId: subscriptionId,
      periodNumber: null,
      periodStart: null,
      periodEnd: null,
      canceledAt: eventAt,
      eventAt,
    });
    if (outcome !== 'applied') return done(outcome, subscriptionId, b);
    const stopped = !renews || (await dodo(cfg, 'PATCH', `/subscriptions/${encodeURIComponent(subscriptionId)}`, { status: 'cancelled' })).ok;
    return done(stopped ? 'refunded' : 'refunded_still_renews', subscriptionId, b);
  }

  if (!type.startsWith('subscription.')) return done(/^(dispute|refund)\./.test(type) ? 'unhandled' : 'ignored');
  const subscriptionId = str(data.subscription_id);
  if (!subscriptionId) return fail(400, 'missing subscription_id');
  const b = await bindingOf(env, externalId, subscriptionId);
  if (b instanceof Response) return b;
  // not bound yet: its payment.succeeded may still be on its way, so ask Dodo to deliver this again later
  if (!b) return fail(409, 'subscription is not bound to a MOGA checkout yet');
  const bad = (await checkBinding(env, cfg, b, meta)) ?? (await bind(env, b, subscriptionId));
  if (bad) return bad;
  // a plan changed in Dodo's dashboard or portal, or a currency MOGA does not sell: left to MOGA
  if (str(data.product_id) && str(data.product_id) !== b.product_id) return done('unhandled', subscriptionId, b);
  if (str(data.currency) && str(data.currency) !== 'USD') return done('unhandled', subscriptionId, b);
  let eventType = dodoSubEventType(type, data);
  if (!eventType) return done('ignored', subscriptionId, b);
  // a subscription once canceled stays so: a late event never brings it back
  if (b.status === 'canceled' && eventType !== 'subscription.canceled') return done('stale', subscriptionId, b);
  let periodEnd = normalizeTimestamp(data.next_billing_date);
  // cancelled at once (the "cancel now" of Dodo's portal) still keeps the period it paid for, as every cancel in MOGA
  // does: only a full refund ends a plan at once (above)
  if (eventType === 'subscription.canceled' && str(data.status) === 'cancelled' && type !== 'subscription.expired' && type !== 'subscription.failed') {
    const paidUntil = periodEnd && periodEnd > now() ? periodEnd : await paidPeriodEnd(env, b.user_id, subscriptionId);
    if (paidUntil) {
      eventType = 'subscription.canceling';
      periodEnd = paidUntil;
    }
  }
  if ((eventType === 'subscription.activated' || eventType === 'subscription.renewed') && !periodEnd) return fail(400, 'missing next_billing_date');
  const { outcome, sub } = await apply(env, cfg, b, {
    dedupKey: `${cfg.env}:${cfg.businessId}:${type}:${eventId}`,
    eventType,
    orderId: subscriptionId,
    periodNumber: null,
    periodStart: normalizeTimestamp(data.previous_billing_date),
    periodEnd: eventType === 'subscription.canceled' ? null : periodEnd,
    canceledAt: normalizeTimestamp(data.cancelled_at),
    eventAt,
  });
  return done(outcome, subscriptionId, b, { plan: sub?.plan ?? null, status: sub?.status ?? null, until: sub?.periodEnd ?? null });
}

/** Routes Dodo serves; null for a request Waffo (billing-live.ts) serves instead. A new checkout goes to Dodo when it is
 * open for the person; cancelling and the portal follow the provider of the person's subscription. */
export async function dodoBillingRoute(req: Request, env: Env, u: URL): Promise<Response | null> {
  if (u.pathname === '/v1/webhooks/dodo') return receiveDodoWebhook(req, env);
  const p = u.pathname;
  if (p !== '/v1/billing/checkout' && p !== '/v1/billing/cancel' && p !== '/v1/billing/portal') return null;
  if (req.method !== 'POST' || !dodoConfig(env) || !env.SPACES) return null;
  const who = await whoIs(req, env);
  if (!who || who.admin) return null;
  if (p === '/v1/billing/checkout') return dodoCheckoutOpen(env, who.id) ? startCheckout(req, env) : null;
  const sub = (await planAsk(env, who.id)).liveSub ?? null;
  if (sub?.provider !== 'dodo') return null;
  return p === '/v1/billing/cancel' ? cancelPlan(req, env) : portal(req, env);
}
