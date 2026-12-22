// Waffo Pancake Test Mode billing (docs/decisions/hub.md#billing-test, #lifecycle): its config, prices, signed calls,
// the checkout binding, and the webhook. What may be bought, and its routes, are billing-pay.ts.
//   POST /v1/webhooks/waffo/test     verify raw-body RSA-SHA256 signature, test environment, store, server-side order
//                                    binding and mapped product, then apply the event atomically in the space it pays
//                                    for: a person's subscription or prepaid period, or an organization's seats.
//                                    Never mutates live/production plans.
import { profileOf } from './people.ts';
import { createHash, randomBytes, sign, verify } from 'node:crypto';
import { fail, json, now, type Env } from './base.ts';
import { pendingInvitations } from './workos.ts';
import { orgAsk, orgEventAsk, prepaidAsk, testSubAsk, type BillingInterval, type PaidPlan, type PayKind, type PlanRecord, type TestSubEvent } from './space.ts';
import { orgStateOf } from './org-life.ts';

export const PERSONAL_OFFERS = {
  plus: { monthly: { usd: 6 }, yearly: { usd: 60 } },
  pro: { monthly: { usd: 12 }, yearly: { usd: 120 } },
  studio: { monthly: { usd: 24 }, yearly: { usd: 240 } },
} as const satisfies Record<PaidPlan, Record<BillingInterval, { usd: number }>>;

export const SKU_KEYS = ['plus_monthly', 'plus_yearly', 'pro_monthly', 'pro_yearly', 'studio_monthly', 'studio_yearly'] as const;
export type SkuKey = (typeof SKU_KEYS)[number];
export const skuKey = (plan: PaidPlan, interval: BillingInterval): SkuKey => `${plan}_${interval}`;
export const skuParts = (k: SkuKey): { plan: PaidPlan; interval: BillingInterval } => {
  const [plan, interval] = k.split('_') as [PaidPlan, BillingInterval];
  return { plan, interval };
};

export const PRODUCT_ID = /^PROD_[A-Za-z0-9]+$/;
export const STORE_ID = /^STO_[A-Za-z0-9]+$/;
export const MERCHANT_ID = /^MER_[A-Za-z0-9]+$/;
export const DEFAULT_API = 'https://api.waffo.ai';
export const CREATE_SESSION_PATH = '/v1/actions/checkout/create-session';
export const CANCEL_PATH = '/v1/actions/subscription-order/cancel-order';
/** Retries replay the original signature header up to 31+ minutes after first delivery (Waffo webhook docs). */
export const WEBHOOK_TOLERANCE_MS = 45 * 60 * 1000;

const SUPPORTED_LANGUAGES = new Set([
  'en',
  'pt-BR',
  'es-MX',
  'id-ID',
  'vi-VN',
  'ru-RU',
  'en-KE',
  'es-PE',
  'es-CO',
  'es-CL',
  'zh-Hant-TW',
  'zh-Hant-HK',
  'th-TH',
  'ja-JP',
  'en-NG',
  'ko-KR',
  'en-HK',
  'zh-Hans-HK',
  'pl-PL',
  'tr-TR',
  'zh-Hans',
  'ms-MY',
]);
const LANGUAGE_MAP: Record<string, string> = {
  en: 'en',
  zh: 'zh-Hans',
  'zh-cn': 'zh-Hans',
  'zh-hans': 'zh-Hans',
  'zh-hant': 'zh-Hant-TW',
  'zh-tw': 'zh-Hant-TW',
  'zh-hk': 'zh-Hant-HK',
  ja: 'ja-JP',
  ko: 'ko-KR',
  es: 'es-MX',
  pt: 'pt-BR',
};

export const normalizePem = (raw: string | undefined) => (raw ? raw.replace(/\\n/g, '\n').trim() : '');

/** Whether Waffo Test Mode billing is explicitly opted in on this Hub (off in production). */
export const testBillingEnabled = (env: Env): boolean => env.WAFFO_TEST_MODE === '1' || env.WAFFO_TEST_MODE === 'true';

/** Whether this Hub user id may use Test Mode billing (if WAFFO_TEST_ALLOW_USERS is set, only listed ids). */
export function testAllowedFor(env: Env, userId: string): boolean {
  if (!testBillingEnabled(env)) return false;
  const allow = env.WAFFO_TEST_ALLOW_USERS?.trim();
  if (!allow) return true;
  return allow
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .includes(userId);
}

type ProductsConfig = {
  bySku: Record<SkuKey, string>;
  byProductId: Map<string, { plan: PaidPlan; interval: BillingInterval }>;
  /** optional: Team seats by subscription, and one-time products for prepaid periods (WeChat Pay works only for these) */
  extra: Partial<Record<ExtraKey, string>>;
};

/** Optional products beyond the six personal subscriptions: Team seats by the month or the year (a subscription priced
 * per seat), and one product per plan sold once for a prepaid period (priced per month, per seat for Team). */
const EXTRA_KEYS = ['team_monthly', 'team_yearly', 'onetime_plus', 'onetime_pro', 'onetime_studio', 'onetime_team'] as const;
export type ExtraKey = (typeof EXTRA_KEYS)[number];

/** Team's price per seat: as personal Pro, $10 a month billed yearly (docs/decisions/hub.md#team-price). */
export const TEAM_OFFER = { monthly: { usd: 12 }, yearly: { usd: 120 } } as const;
/** The prepaid periods sold once: 1, 3 or 12 months (12 at the yearly price). */
export const PREPAID_MONTHS = [1, 3, 12] as const;
type AnyPlan = PaidPlan | 'team';
export const offer = (plan: AnyPlan) => (plan === 'team' ? TEAM_OFFER : PERSONAL_OFFERS[plan]);
const cents = (usd: number) => Math.round(usd * 100) / 100;
/** What a prepaid period costs: monthly price × months, or the yearly price for 12; × seats for Team. */
export const prepaidUsd = (plan: AnyPlan, months: number, seats = 1) =>
  cents((months === 12 ? offer(plan).yearly.usd : offer(plan).monthly.usd * months) * seats);
/** What a subscription period costs: × seats for Team. */
export const periodUsd = (plan: AnyPlan, interval: BillingInterval, seats = 1) => cents(offer(plan)[interval].usd * seats);
/** What `usdPerMonth` more costs for the days left until `until`, at 30 days a month; at least 0.5 (a payment's floor). */
export function prorateUsd(usdPerMonth: number, until: string, now = new Date().toISOString()) {
  const days = Math.max(0, (Date.parse(until) - Date.parse(now)) / 86_400_000);
  return Math.max(0.5, cents((usdPerMonth * days) / 30));
}

function parseProducts(env: Env): ProductsConfig | null {
  const raw: Partial<Record<SkuKey, string>> = {};
  if (env.WAFFO_TEST_PRODUCTS?.trim()) {
    try {
      const parsed = JSON.parse(env.WAFFO_TEST_PRODUCTS) as Record<string, unknown>;
      for (const k of SKU_KEYS) if (typeof parsed[k] === 'string' && parsed[k].trim()) raw[k] = parsed[k].trim();
    } catch {
      return null;
    }
  }
  const overrides: Record<SkuKey, string | undefined> = {
    plus_monthly: env.WAFFO_TEST_PRODUCT_PLUS_MONTHLY,
    plus_yearly: env.WAFFO_TEST_PRODUCT_PLUS_YEARLY,
    pro_monthly: env.WAFFO_TEST_PRODUCT_PRO_MONTHLY,
    pro_yearly: env.WAFFO_TEST_PRODUCT_PRO_YEARLY,
    studio_monthly: env.WAFFO_TEST_PRODUCT_STUDIO_MONTHLY,
    studio_yearly: env.WAFFO_TEST_PRODUCT_STUDIO_YEARLY,
  };
  for (const k of SKU_KEYS) if (overrides[k]?.trim()) raw[k] = overrides[k]!.trim();
  const byProductId = new Map<string, { plan: PaidPlan; interval: BillingInterval }>();
  for (const k of SKU_KEYS) {
    const id = raw[k];
    if (!id || !PRODUCT_ID.test(id) || byProductId.has(id)) return null;
    byProductId.set(id, skuParts(k));
  }
  const extra: Partial<Record<ExtraKey, string>> = {};
  const fromJson = (() => {
    try {
      return env.WAFFO_TEST_PRODUCTS?.trim() ? (JSON.parse(env.WAFFO_TEST_PRODUCTS) as Record<string, unknown>) : {};
    } catch {
      return {};
    }
  })();
  const envOf: Record<ExtraKey, string | undefined> = {
    team_monthly: env.WAFFO_TEST_PRODUCT_TEAM_MONTHLY,
    team_yearly: env.WAFFO_TEST_PRODUCT_TEAM_YEARLY,
    onetime_plus: env.WAFFO_TEST_PRODUCT_ONETIME_PLUS,
    onetime_pro: env.WAFFO_TEST_PRODUCT_ONETIME_PRO,
    onetime_studio: env.WAFFO_TEST_PRODUCT_ONETIME_STUDIO,
    onetime_team: env.WAFFO_TEST_PRODUCT_ONETIME_TEAM,
  };
  const seen = new Set(byProductId.keys());
  for (const k of EXTRA_KEYS) {
    const id = (envOf[k] ?? (typeof fromJson[k] === 'string' ? (fromJson[k] as string) : '')).trim();
    // an extra product badly set or reused is left out: what it sells is then not offered, the rest still is
    if (id && PRODUCT_ID.test(id) && !seen.has(id)) {
      extra[k] = id;
      seen.add(id);
    }
  }
  return { bySku: raw as Record<SkuKey, string>, byProductId, extra };
}

type WebhookConfig = {
  storeId: string;
  webhookPublicKey: string;
  products: ProductsConfig;
};
export type CheckoutConfig = WebhookConfig & {
  apiBase: string;
  merchantId: string;
  privateKey: string;
};

function webhookConfig(env: Env): WebhookConfig | null {
  if (!testBillingEnabled(env)) return null;
  const storeId = env.WAFFO_TEST_STORE_ID?.trim() ?? '';
  const webhookPublicKey = normalizePem(env.WAFFO_TEST_WEBHOOK_PUBLIC_KEY);
  const products = parseProducts(env);
  if (!STORE_ID.test(storeId) || !webhookPublicKey.includes('BEGIN PUBLIC KEY') || !products) return null;
  return { storeId, webhookPublicKey, products };
}

export function checkoutConfig(env: Env): CheckoutConfig | null {
  const wh = webhookConfig(env);
  if (!wh) return null;
  const merchantId = env.WAFFO_TEST_MERCHANT_ID?.trim() ?? '';
  const privateKey = normalizePem(env.WAFFO_TEST_PRIVATE_KEY);
  if (!MERCHANT_ID.test(merchantId) || !privateKey.includes('PRIVATE KEY')) return null;
  return { ...wh, apiBase: (env.WAFFO_TEST_API ?? DEFAULT_API).replace(/\/$/, ''), merchantId, privateKey };
}

/** True only when this Hub has complete Waffo Test Mode checkout config and permits this user. */
export const canTestCheckout = (env: Env, userId: string): boolean => !!checkoutConfig(env) && testAllowedFor(env, userId);

/** True when a user's live PlanRecord has an active non-test paid plan that test billing must never alter. */
export const hasActiveLivePlan = (r: PlanRecord | null | undefined, at = now()): boolean => !!r && r.plan !== 'free' && (!r.until || r.until > at);

/** Signs an outbound Waffo Pancake API Key request (RSA-SHA256 over METHOD\nPATH\nTIMESTAMP\nSHA256_BASE64(BODY)). */
export function signWaffoRequest(method: string, reqPath: string, body: string, privateKeyPem: string, nowSec = Math.floor(Date.now() / 1000)) {
  const timestamp = String(nowSec);
  const bodyHash = createHash('sha256').update(body, 'utf8').digest('base64');
  const canonical = `${method.toUpperCase()}\n${reqPath}\n${timestamp}\n${bodyHash}`;
  const signature = sign('sha256', Buffer.from(canonical, 'utf8'), privateKeyPem).toString('base64');
  return { timestamp, signature };
}

/** Verifies an inbound Waffo Pancake HTTP webhook signature (X-Waffo-Signature: t=<ms>,v1=<base64> over `${t}.${rawBody}`). */
export function verifyWaffoWebhook(rawBody: string, signatureHeader: string | null, publicKeyPem: string, nowMs = Date.now()): boolean {
  if (!signatureHeader) return false;
  let t = '';
  let v1 = '';
  for (const pair of signatureHeader.split(',')) {
    const eq = pair.indexOf('=');
    if (eq < 1) continue;
    const k = pair.slice(0, eq).trim();
    const v = pair.slice(eq + 1).trim();
    if (k === 't') t = v;
    else if (k === 'v1') v1 = v;
  }
  if (!t || !v1 || !/^\d+$/.test(t)) return false;
  const ts = Number(t);
  if (!Number.isSafeInteger(ts) || Math.abs(nowMs - ts) > WEBHOOK_TOLERANCE_MS) return false;
  let sigBytes: Buffer;
  try {
    sigBytes = Buffer.from(v1, 'base64');
  } catch {
    return false;
  }
  if (!sigBytes.length) return false;
  try {
    return verify('sha256', Buffer.from(`${t}.${rawBody}`, 'utf8'), publicKeyPem, sigBytes);
  } catch {
    return false;
  }
}

function mapLanguage(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim();
  if (SUPPORTED_LANGUAGES.has(trimmed)) return trimmed;
  return LANGUAGE_MAP[trimmed.toLowerCase()];
}

export function normalizePeriodDate(raw: unknown, endOfDay: boolean): string | null {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  const s = raw.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return `${s}${endOfDay ? 'T23:59:59.999Z' : 'T00:00:00.000Z'}`;
  const ms = Date.parse(s);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
}

export function normalizeTimestamp(raw: unknown): string | null {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  const ms = Date.parse(raw.trim());
  return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
}

export type CheckoutBody = {
  plan?: unknown;
  interval?: unknown;
  months?: unknown;
  success_url?: unknown;
  dark_mode?: unknown;
  language?: unknown;
};

/** The look of a checkout page, from what the person's client asked for (checked). */
export type Look = { successUrl?: string; darkMode?: boolean; language?: string };
export function lookOf(body: CheckoutBody): Look | { error: string } {
  let successUrl: string | undefined;
  if (body.success_url !== undefined && body.success_url !== null && body.success_url !== '') {
    if (typeof body.success_url !== 'string') return { error: 'success_url must be an https:// URL' };
    try {
      const parsed = new URL(body.success_url);
      if (parsed.protocol !== 'https:') return { error: 'success_url must be an absolute https:// URL' };
      successUrl = parsed.toString();
    } catch {
      return { error: 'success_url must be an absolute https:// URL' };
    }
  }
  return {
    ...(successUrl ? { successUrl } : {}),
    ...(typeof body.dark_mode === 'boolean' ? { darkMode: body.dark_mode } : {}),
    ...(typeof body.language === 'string' && mapLanguage(body.language) ? { language: mapLanguage(body.language) } : {}),
  };
}

/** Signs and sends one Waffo action with the merchant key; its `data`, or why it failed. */
export async function waffo<T>(
  cfg: Pick<CheckoutConfig, 'apiBase' | 'merchantId' | 'privateKey'>,
  path: string,
  payload: Record<string, unknown>,
): Promise<{ ok: true; data: T } | { ok: false; status: number; message: string }> {
  const body = JSON.stringify(payload);
  const { timestamp, signature } = signWaffoRequest('POST', path, body, cfg.privateKey);
  let res: Response;
  try {
    res = await fetch(`${cfg.apiBase}${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-merchant-id': cfg.merchantId, 'x-timestamp': timestamp, 'x-signature': signature },
      body,
    });
  } catch {
    return { ok: false, status: 502, message: 'could not reach payment provider' };
  }
  const resp = (await res.json().catch(() => ({}))) as { data?: T; errors?: { message?: string }[] };
  if (!res.ok || !resp.data) return { ok: false, status: res.status || 502, message: resp.errors?.[0]?.message ?? `payment provider answered ${res.status}` };
  return { ok: true, data: resp.data };
}

/** What one checkout buys (bound server-side to who pays and what for, so a webhook can only ever apply that). */
export type Purchase = {
  user: string;
  email: string | null;
  /** the organization it pays for; null: the person's own plan */
  org: string | null;
  kind: PayKind;
  plan: PaidPlan | 'team';
  interval: BillingInterval | null;
  months: number | null;
  seats: number | null;
  productId: string;
  /** the price of the period (seats × price, months × price), sent as the price snapshot; null: the product's own */
  amountUsd: number | null;
  /** Order at checkout. Kept locally for organizations; sent to Waffo only for a change. */
  originOrderId?: string;
  quote?: { base: number; until: string };
  changeTiming?: 'immediate' | 'next_period';
  changeAmountUsd?: number;
};

/** Opens a Waffo Test Mode checkout for a purchase and binds it to who pays and what for; the checkout to send them to. */
export async function openCheckout(env: Env, cfg: CheckoutConfig, p: Purchase, look: Look): Promise<Response> {
  const externalId = `moga_test_${randomBytes(16).toString('hex')}`;
  const change = p.kind === 'change';
  const payload: Record<string, unknown> = {
    productId: p.productId,
    currency: 'USD',
    orderMerchantExternalId: externalId,
    metadata: {
      moga_user_id: p.user,
      ...(p.org ? { moga_org_id: p.org } : {}),
      moga_plan: p.plan,
      moga_kind: p.kind,
      ...(p.interval ? { moga_interval: p.interval } : {}),
      ...(p.months ? { moga_months: String(p.months) } : {}),
      ...(p.seats ? { moga_seats: String(p.seats) } : {}),
      moga_product_id: p.productId,
      moga_store_id: cfg.storeId,
      moga_env: 'test',
    },
    ...(p.amountUsd !== null ? { priceSnapshot: { amount: p.amountUsd.toFixed(2), taxCategory: 'saas' } } : {}),
    ...(change
      ? {
          originOrderId: p.originOrderId,
          ...(p.changeTiming ? { changeTiming: p.changeTiming } : {}),
          ...(p.changeAmountUsd !== undefined ? { changeAmount: p.changeAmountUsd.toFixed(2) } : {}),
        }
      : { ...(p.kind === 'subscription' ? { withTrial: false } : {}), ...(p.email ? { buyerEmail: p.email } : {}) }),
    ...(look.successUrl ? { successUrl: look.successUrl } : {}),
    ...(look.darkMode !== undefined ? { darkMode: look.darkMode } : {}),
    ...(look.language ? { language: look.language } : {}),
  };
  const r = await waffo<{ sessionId?: string; checkoutUrl?: string; expiresAt?: string }>(cfg, CREATE_SESSION_PATH, payload);
  const sessionId = r.ok ? r.data.sessionId : undefined;
  const checkoutUrl = r.ok ? r.data.checkoutUrl : undefined;
  if (!r.ok || typeof sessionId !== 'string' || !sessionId || typeof checkoutUrl !== 'string' || !/^https?:\/\//.test(checkoutUrl))
    return fail(502, `checkout session failed (${r.ok ? 'no session' : r.status})`);
  const expiresAt = r.data.expiresAt ?? null;
  const t = now();
  await env.DB.prepare(
    `INSERT INTO billing_test_checkouts (external_id, user_id, env, store_id, plan, interval, product_id, currency, session_id, status, created_at, expires_at, updated_at, org_id, seats, kind, months, origin_order_id, seat_base, seat_end)
     VALUES (?, ?, 'test', ?, ?, ?, ?, 'USD', ?, 'pending', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(
      externalId,
      p.user,
      cfg.storeId,
      p.plan,
      p.interval ?? 'prepaid',
      p.productId,
      sessionId,
      t,
      expiresAt,
      t,
      p.org,
      p.seats,
      p.kind,
      p.months,
      p.originOrderId ?? null,
      p.quote?.base ?? null,
      p.quote?.until ?? null,
    )
    .run();
  return json(
    {
      mode: 'test',
      kind: p.kind,
      plan: p.plan,
      interval: p.interval,
      ...(p.months ? { months: p.months } : {}),
      ...(p.seats ? { seats: p.seats } : {}),
      ...(p.org ? { org: p.org } : {}),
      currency: 'USD',
      amount: p.changeAmountUsd ?? p.amountUsd ?? (p.interval && p.plan !== 'team' ? PERSONAL_OFFERS[p.plan][p.interval].usd : null),
      checkout_id: externalId,
      session_id: sessionId,
      checkout_url: checkoutUrl,
      expires_at: expiresAt,
    },
    201,
    'no-store',
  );
}

/** Events that change what someone may use; every other event is recorded and acknowledged. */
const LIFECYCLE_EVENTS = new Set<string>([
  'order.completed',
  'subscription.activated',
  'subscription.renewed',
  'subscription.recovered',
  'subscription.canceling',
  'subscription.uncanceled',
  'subscription.past_due',
  'subscription.canceled',
  'subscription.plan_changed',
]);
export const EXPECTED_ORDER_STATUS: Record<string, string> = {
  'subscription.activated': 'active',
  'subscription.renewed': 'active',
  'subscription.recovered': 'active',
  'subscription.uncanceled': 'active',
  'subscription.plan_changed': 'active',
  'subscription.canceling': 'canceling',
  'subscription.past_due': 'past_due',
  'subscription.canceled': 'canceled',
};
/** Kinds paid once (order.completed) rather than by a subscription's events. */
const ONCE = new Set<string>(['prepaid', 'upgrade', 'seats']);

type CheckoutRow = {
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
};

/** Whether a checkout's product is still the one this Hub's config names for what it bought. */
function productFits(cfg: WebhookConfig, row: CheckoutRow, kind: PayKind): boolean {
  if (ONCE.has(kind)) return row.product_id === cfg.products.extra[`onetime_${row.plan}` as ExtraKey];
  if (row.interval === 'prepaid') return false;
  if (row.plan === 'team') return row.product_id === cfg.products.extra[`team_${row.interval}` as ExtraKey];
  const mapped = cfg.products.byProductId.get(row.product_id);
  return !!mapped && mapped.plan === row.plan && mapped.interval === row.interval;
}

/** What an order sells now: a person's plan, or an organization's seats. */
type Sold = { plan: string; interval: string; product_id: string; seats: number | null };

/** What the order a change was bought for sells now, from the space that keeps it; null once another order pays there. */
async function soldNow(env: Env, cfg: WebhookConfig, change: CheckoutRow): Promise<Sold | null> {
  if (!change.org_id) {
    const sub = (await testSubAsk(env, change.user_id)).testSub;
    if (!sub || sub.orderId !== change.origin_order_id) return null;
    return { plan: sub.plan, interval: sub.interval, product_id: sub.productId, seats: null };
  }
  const sub = (await orgAsk(env, change.org_id, { op: 'org' })).org?.sub;
  const product = sub && cfg.products.extra[`team_${sub.interval}`];
  if (!product || sub.pay !== 'subscription' || sub.orderId !== change.origin_order_id) return null;
  // fewer seats from the next period are sold already
  return { plan: 'team', interval: sub.interval, product_id: product, seats: sub.nextSeats?.seats ?? sub.seats };
}

type WebhookEnvelope = {
  id?: unknown;
  timestamp?: unknown;
  eventType?: unknown;
  eventId?: unknown;
  storeId?: unknown;
  mode?: unknown;
  data?: Record<string, unknown>;
};

async function recordEvent(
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
  },
) {
  await env.DB.prepare(
    `INSERT INTO billing_test_events (mode, store_id, event_type, event_id, order_id, external_id, user_id, event_at, received_at, outcome)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (mode, store_id, event_type, event_id) DO NOTHING`,
  )
    .bind(ev.mode, ev.storeId, ev.eventType, ev.eventId, ev.orderId, ev.externalId, ev.userId, ev.eventAt, now(), ev.outcome)
    .run();
}

export async function receiveTestWebhook(req: Request, env: Env): Promise<Response> {
  if (req.method !== 'POST') return fail(405, 'method not allowed');
  const cfg = webhookConfig(env);
  if (!cfg || !env.SPACES) return fail(503, 'test billing webhook is not set up on this hub');

  // Verify raw-body RSA-SHA256 signature BEFORE parsing JSON or trusting any payload field.
  const rawBody = await req.text();
  if (!verifyWaffoWebhook(rawBody, req.headers.get('x-waffo-signature'), cfg.webhookPublicKey)) {
    return fail(401, 'invalid webhook signature');
  }

  let body: WebhookEnvelope;
  try {
    body = JSON.parse(rawBody) as WebhookEnvelope;
  } catch {
    return fail(400, 'invalid webhook JSON');
  }
  if (!body || typeof body !== 'object') return fail(400, 'invalid webhook body');

  // Environment isolation: reject production or foreign-environment deliveries.
  const envHeader = req.headers.get('x-environment');
  if (envHeader && envHeader !== 'test') return fail(403, 'only test environment events are accepted');
  if (body.mode !== 'test') return fail(403, 'only test mode events are accepted');
  if (body.storeId !== cfg.storeId) return fail(403, 'store does not match this hub');

  const eventType = typeof body.eventType === 'string' ? body.eventType.trim() : '';
  const eventId = typeof body.eventId === 'string' ? body.eventId.trim() : '';
  const eventAt = normalizeTimestamp(body.timestamp);
  const data = body.data;
  const headerEvent = req.headers.get('x-waffo-event');
  if (headerEvent && headerEvent !== eventType) return fail(400, 'webhook event header mismatch');
  if (!eventType || !eventId || !eventAt || !data || typeof data !== 'object') return fail(400, 'missing required webhook fields');

  // Non-entitlement events (pure payment receipts, scheduled/failed plan changes, one-time, refunds, store events):
  // acknowledge without mutating subscription entitlements.
  if (!LIFECYCLE_EVENTS.has(eventType)) {
    const orderId = typeof data.orderId === 'string' && data.orderId.trim() ? data.orderId.trim() : null;
    const externalId = typeof data.orderMerchantExternalId === 'string' && data.orderMerchantExternalId.trim() ? data.orderMerchantExternalId.trim() : null;
    await recordEvent(env, { mode: 'test', storeId: cfg.storeId, eventType, eventId, orderId, externalId, userId: null, eventAt, outcome: 'ignored' });
    return json({ ok: true, ignored: true }, 200, 'no-store');
  }

  const lifecycle = eventType;
  const orderId = typeof data.orderId === 'string' ? data.orderId.trim() : '';
  if (!orderId) return fail(400, 'missing orderId');
  const orderStatus = typeof data.orderStatus === 'string' ? data.orderStatus.trim() : '';
  const want = EXPECTED_ORDER_STATUS[lifecycle];
  if (orderStatus && want && orderStatus !== want) return fail(400, 'unexpected orderStatus for event');

  const externalId = typeof data.orderMerchantExternalId === 'string' ? data.orderMerchantExternalId.trim() : '';
  const byExternal = externalId
    ? await env.DB.prepare(`SELECT * FROM billing_test_checkouts WHERE external_id = ?`).bind(externalId).first<CheckoutRow>()
    : null;
  const byOrder = await env.DB.prepare(`SELECT * FROM billing_test_checkouts WHERE order_id = ?`).bind(orderId).first<CheckoutRow>();
  if (byExternal && byOrder && byExternal.external_id !== byOrder.external_id && !(byExternal.kind === 'change' && byExternal.origin_order_id === orderId))
    return fail(403, 'order binding conflict');
  let binding = byExternal ?? byOrder;
  // a plan change keeps the order it changes; its event may name that order's first checkout, so find the change
  if (lifecycle === 'subscription.plan_changed' && binding && binding.kind !== 'change') {
    binding = await env.DB.prepare(
      `SELECT * FROM billing_test_checkouts WHERE kind = 'change' AND (origin_order_id = ? OR order_id = ?) AND status = 'pending' ORDER BY created_at DESC LIMIT 1`,
    )
      .bind(orderId, orderId)
      .first<CheckoutRow>();
  }
  if (!binding) return fail(403, 'order is not bound to a MOGA test checkout');
  const kind: PayKind = binding.kind ?? 'subscription';
  const sameOrder = binding.order_id === orderId || (kind === 'change' && binding.origin_order_id === orderId);
  if (binding.order_id && !sameOrder) return fail(403, 'order id does not match checkout binding');
  if (binding.env !== 'test' || binding.store_id !== cfg.storeId) return fail(403, 'checkout binding environment or store mismatch');

  // an order paid once answers order.completed; a subscription its own events: the other kind is only a receipt
  if (ONCE.has(kind) !== (lifecycle === 'order.completed')) {
    await recordEvent(env, {
      mode: 'test',
      storeId: cfg.storeId,
      eventType,
      eventId,
      orderId,
      externalId: binding.external_id,
      userId: binding.user_id,
      eventAt,
      outcome: 'ignored',
    });
    return json({ ok: true, ignored: true }, 200, 'no-store');
  }

  // Verify the bound product is still mapped in server-side test config.
  if (!productFits(cfg, binding, kind)) return fail(403, 'product is not a mapped test product');

  // Cross-check currency, billing period, and metadata if present.
  if (typeof data.currency === 'string' && data.currency.trim() !== 'USD') return fail(403, 'unexpected currency');
  if (binding.interval !== 'prepaid' && typeof data.billingPeriod === 'string' && data.billingPeriod.trim() && data.billingPeriod.trim() !== binding.interval) {
    return fail(403, 'billing period does not match bound product');
  }
  const meta = data.orderMetadata && typeof data.orderMetadata === 'object' ? (data.orderMetadata as Record<string, unknown>) : null;
  if (meta) {
    if (typeof meta.moga_user_id === 'string' && meta.moga_user_id !== binding.user_id) return fail(403, 'order metadata user mismatch');
    if (typeof meta.moga_env === 'string' && meta.moga_env !== 'test') return fail(403, 'order metadata environment mismatch');
    if (binding.org_id && typeof meta.moga_org_id === 'string' && meta.moga_org_id !== binding.org_id) return fail(403, 'order metadata organization mismatch');
  }

  if (!testAllowedFor(env, binding.user_id)) return fail(403, 'test billing is not enabled for this account');
  if (!(await profileOf(env, binding.user_id))) return fail(403, 'bound user does not exist');

  const periodStart = normalizePeriodDate(data.currentPeriodStart, false);
  const periodEnd = normalizePeriodDate(data.currentPeriodEnd, true);
  if ((lifecycle === 'subscription.activated' || lifecycle === 'subscription.renewed') && !periodEnd) {
    return fail(400, 'missing currentPeriodEnd');
  }
  const canceledAt = normalizeTimestamp(data.canceledAt);
  const periodNumber = typeof data.periodNumber === 'number' && Number.isInteger(data.periodNumber) && data.periodNumber >= 0 ? data.periodNumber : null;

  // Bind Waffo's orderId to our server-side checkout record on first verified delivery (a change keeps its origin's).
  if (!binding.order_id && !(kind === 'change' && binding.origin_order_id === orderId)) {
    await env.DB.prepare(`UPDATE billing_test_checkouts SET order_id = ?, updated_at = ? WHERE external_id = ? AND order_id IS NULL`)
      .bind(orderId, now(), binding.external_id)
      .run();
    const check = await env.DB.prepare(`SELECT order_id FROM billing_test_checkouts WHERE external_id = ?`)
      .bind(binding.external_id)
      .first<{ order_id: string | null }>();
    if (check?.order_id !== orderId) return fail(403, 'order id does not match checkout binding');
  }

  // Never let a delayed non-cancel event resurrect an order already marked canceled in D1.
  if (binding.status === 'canceled' && lifecycle !== 'subscription.canceled') {
    await recordEvent(env, {
      mode: 'test',
      storeId: cfg.storeId,
      eventType: lifecycle,
      eventId,
      orderId,
      externalId: binding.external_id,
      userId: binding.user_id,
      eventAt,
      outcome: 'stale',
    });
    return json({ ok: true, outcome: 'stale' }, 200, 'no-store');
  }

  const dedupKey = `test:${cfg.storeId}:${lifecycle}:${eventId}`;
  let outcome: string;
  let rowStatus: string;
  let result: Record<string, unknown>;
  if (binding.org_id) {
    let occupancy;
    if ((ONCE.has(kind) || kind === 'change') && binding.status === 'pending') {
      const { revision, inviting } = await orgAsk(env, binding.org_id, { op: 'org' });
      if (inviting) return fail(503, 'An invitation is being sent. Retry the payment notification.');
      const open = await pendingInvitations(env, binding.org_id).catch(() => null);
      if (!open?.whole || revision === undefined) return fail(503, 'Cannot verify occupied seats. Retry the payment notification.');
      occupancy = { revision, invitations: open.list.length };
    }
    // The signed order.completed timestamp is the completion time when no separate paidAt is supplied.
    const paidAt = data.paidAt === undefined ? eventAt : normalizeTimestamp(data.paidAt);
    const agreed = periodStart && periodEnd ? { since: periodStart, until: periodEnd } : undefined;
    const ans = await orgEventAsk(env, binding.org_id, {
      occupancy,
      paidAt: paidAt ?? undefined,
      agreed,
      quote: binding.seat_end && binding.seat_base ? { base: binding.seat_base, until: binding.seat_end } : undefined,
      review:
        binding.status !== 'pending' ||
        !paidAt ||
        !binding.seats ||
        !binding.created_at ||
        (kind === 'seats' && (binding.seat_base === null) !== (binding.seat_end === null)) ||
        (data.currentPeriodStart !== undefined && !agreed),
      dedupKey,
      eventType: lifecycle,
      kind,
      months: binding.months,
      originOrderId: binding.origin_order_id,
      unboundPrepaidAt: ONCE.has(kind) && binding.status === 'pending' && binding.origin_order_id === null ? binding.created_at : undefined,
      settled: ONCE.has(kind) && binding.status === 'paid',
      mode: 'test',
      orderId,
      externalId: binding.external_id,
      seats: binding.seats ?? 1,
      interval: binding.interval === 'prepaid' ? 'monthly' : binding.interval,
      plan: 'team',
      periodEnd,
      eventAt,
      now: now(),
    });
    outcome = ans.billingOutcome ?? 'applied';
    if (outcome === 'retry') return fail(503, 'Invitations changed. Retry the payment notification.');
    const o = ans.org;
    rowStatus = lifecycle === 'subscription.canceled' ? 'canceled' : ONCE.has(kind) ? 'paid' : (o?.sub?.status ?? binding.status);
    if (outcome === 'review') rowStatus = 'review';
    result = { org: binding.org_id, state: o ? orgStateOf(o) : null, seats: o?.sub?.seats ?? null, until: o?.sub?.periodEnd ?? null };
  } else if (ONCE.has(kind)) {
    if (binding.plan === 'team' || (kind === 'prepaid' && !binding.months)) return fail(403, 'checkout binding is not a personal prepaid period');
    const ans = await prepaidAsk(env, binding.user_id, {
      dedupKey,
      kind: kind === 'upgrade' ? 'upgrade' : 'prepaid',
      plan: binding.plan,
      months: binding.months ?? 0,
      orderId,
      now: now(),
    });
    outcome = ans.billingOutcome ?? 'applied';
    rowStatus = 'paid';
    result = { plan: ans.prepaid?.plan ?? null, until: ans.prepaid?.until ?? null };
  } else {
    if (binding.plan === 'team' || binding.interval === 'prepaid') return fail(403, 'checkout binding is not a personal subscription');
    const ans = await testSubAsk(env, binding.user_id, {
      dedupKey,
      eventType: lifecycle as TestSubEvent['eventType'],
      storeId: cfg.storeId,
      orderId,
      externalId: binding.external_id,
      productId: binding.product_id,
      plan: binding.plan,
      interval: binding.interval,
      change: kind === 'change',
      periodNumber,
      periodStart,
      periodEnd,
      canceledAt,
      eventAt,
      now: now(),
    });
    if (ans.billingOutcome === 'live_plan') return fail(409, 'test events cannot change a live plan');
    outcome = ans.billingOutcome ?? 'applied';
    rowStatus = lifecycle === 'subscription.canceled' ? 'canceled' : (ans.testSub?.status ?? binding.status);
    result = { plan: ans.testSub?.plan ?? null, status: ans.testSub?.status ?? null, until: ans.testSub?.periodEnd ?? null };
  }

  // The space kept the event before D1 hears of it, so a delivery cut off in between is finished by the next one, a
  // duplicate there: the checkout's status, and what the order it changed sells. That is read from the space, never from
  // this checkout: a late repeat of an older change must not undo a newer one.
  const writes = [];
  const finishes = outcome === 'duplicate' && (lifecycle === 'subscription.plan_changed' || (binding.org_id && ONCE.has(kind)));
  if (outcome === 'applied' || outcome === 'review' || lifecycle === 'subscription.canceled' || finishes)
    writes.push(
      env.DB.prepare(`UPDATE billing_test_checkouts SET status = ?, updated_at = ? WHERE external_id = ?`).bind(rowStatus, now(), binding.external_id),
    );
  const sell = (s: Sold) =>
    env.DB.prepare(
      `UPDATE billing_test_checkouts SET plan = ?, interval = ?, product_id = ?, seats = ?, updated_at = ? WHERE order_id = ? AND external_id != ?`,
    ).bind(s.plan, s.interval, s.product_id, s.seats, now(), binding.origin_order_id, binding.external_id);
  let sold = kind === 'change' && binding.origin_order_id && outcome !== 'review' ? await soldNow(env, cfg, binding) : null;
  if (sold) writes.push(sell(sold));
  if (writes.length) await env.DB.batch(writes);
  // another change may have been applied and written since it was read: read again until D1 says the same
  for (let tries = 0; sold; tries++) {
    const latest = await soldNow(env, cfg, binding);
    if (JSON.stringify(latest) === JSON.stringify(sold)) break;
    if (tries === 3) return fail(503, 'The subscription is changing. Retry the payment notification.');
    if (latest) await sell(latest).run();
    sold = latest;
  }
  await recordEvent(env, {
    mode: 'test',
    storeId: cfg.storeId,
    eventType: lifecycle,
    eventId,
    orderId,
    externalId: binding.external_id,
    userId: binding.user_id,
    eventAt,
    outcome,
  });

  return json({ ok: true, outcome, ...(outcome === 'duplicate' ? { duplicate: true } : {}), ...result }, 200, 'no-store');
}
