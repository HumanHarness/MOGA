// Waffo Pancake Test Mode billing (docs/decisions/hub.md#billing-test, #lifecycle): its config, prices, signed calls and
// the checkout binding. What may be bought, and its routes, are billing-pay.ts; its webhook is billing-webhook.ts.
import { createHash, randomBytes, sign, verify } from 'node:crypto';
import { fail, json, now, type Env } from './base.ts';
import type { BillingInterval, PaidPlan, PayKind, PlanRecord } from './space.ts';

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
const EXTRA_KEYS = ['team_monthly', 'team_yearly', 'team_monthly_2', 'team_yearly_2', 'onetime_plus', 'onetime_pro', 'onetime_studio', 'onetime_team'] as const;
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
    team_monthly_2: env.WAFFO_TEST_PRODUCT_TEAM_MONTHLY_2,
    team_yearly_2: env.WAFFO_TEST_PRODUCT_TEAM_YEARLY_2,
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

export type WebhookConfig = {
  storeId: string;
  webhookPublicKey: string;
  products: ProductsConfig;
};
export type CheckoutConfig = WebhookConfig & {
  apiBase: string;
  merchantId: string;
  privateKey: string;
};

export function webhookConfig(env: Env): WebhookConfig | null {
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

/** Why Waffo refuses a change for now, by its own words (its create-checkout-session page, read 2026-12-26), and what to
 * do about it. */
const CHANGE_REFUSED = [
  [
    'at least 24 hours before the next charge',
    'the next charge is less than 24 hours away, and nothing can be added to the subscription until then; try again once it has renewed',
  ],
  [
    'at least 1 hour before the period ends',
    'the period ends in less than an hour, and the subscription cannot be changed until then; try again once it has renewed',
  ],
  ['already has a confirmed plan change', 'a change is on its way already; try again once it takes effect, at the latest when the next period starts'],
  [
    'Only an active subscription can change plan',
    'the payment provider says the subscription is not active (a charge failed, or it is ending); try again once a charge goes through',
  ],
] as const;

/** Cancels a subscription order at Waffo: it renews no more and ends with its paid period, or at once when a charge
 * failed (Waffo's canceling, then canceled by its webhook). No refund. `over`: Waffo says it has ended already. Waffo
 * refuses to cancel one twice, so when it refuses, or says nothing of the order, it is asked how the order stands:
 * asking again is safe, and finds out what a lost webhook would have said. */
export async function cancelOrder(env: Env, orderId: string): Promise<{ ok: true; over: boolean } | { ok: false; status: number; message: string }> {
  const cfg = checkoutConfig(env);
  if (!cfg) return { ok: false, status: 503, message: 'test billing is not set up on this hub' };
  const r = await waffo<{ status?: string }>(cfg, CANCEL_PATH, { orderId });
  let status = r.ok ? r.data.status : undefined;
  if (!status) {
    const query = 'query($id: String!) { subscriptionOrder(id: $id) { status } }';
    const q = await waffo<{ subscriptionOrder?: { status?: string } | null }>(cfg, '/v1/graphql', { query, variables: { id: orderId } });
    status = q.ok ? q.data.subscriptionOrder?.status : undefined;
  }
  if (status === 'canceled' || status === 'closed' || status === 'expired') return { ok: true, over: true };
  return r.ok || status === 'canceling' ? { ok: true, over: false } : r;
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

/** The link that confirms a change of plan: Waffo's page asks who the buyer is, by a customer token in the fragment (it
 * lives 15 minutes; never kept or logged). One is made only when the order was bought with this person's own email, for it
 * opens everything bought with it; without one the page mails the buyer a code. */
async function changeLink(cfg: CheckoutConfig, checkoutUrl: string, p: Purchase): Promise<string> {
  const link = new URL(checkoutUrl);
  link.searchParams.set('test', 'true');
  if (!p.email || !p.originOrderId) return link.href;
  const query = 'query($id: String!) { subscriptionOrder(id: $id) { buyerEmail } }';
  const o = await waffo<{ subscriptionOrder?: { buyerEmail?: string | null } | null }>(cfg, '/v1/graphql', { query, variables: { id: p.originOrderId } });
  const buyer = o.ok ? o.data.subscriptionOrder?.buyerEmail : null;
  if (!buyer || buyer.toLowerCase() !== p.email.toLowerCase()) return link.href;
  const s = await waffo<{ token?: string }>(cfg, '/v1/actions/auth/issue-session-token', { storeId: cfg.storeId, buyerIdentity: buyer });
  if (s.ok && s.data.token) link.hash = `token=${s.data.token}`;
  return link.href;
}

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
  if (!r.ok && change && r.status < 500) {
    const why = CHANGE_REFUSED.find(([said]) => r.message.includes(said));
    if (why) return fail(409, why[1]);
  }
  if (!r.ok || typeof sessionId !== 'string' || !sessionId || typeof checkoutUrl !== 'string' || !/^https?:\/\//.test(checkoutUrl))
    return fail(502, `checkout session failed (${r.ok ? 'no session' : r.status})`);
  const expiresAt = r.data.expiresAt ?? null;
  const t = now();
  await env.DB.prepare(
    `INSERT INTO billing_test_checkouts (external_id, user_id, env, store_id, plan, interval, product_id, currency, session_id, status, created_at, expires_at, updated_at, org_id, seats, kind, months, origin_order_id, seat_base, seat_end, price, change_price)
     VALUES (?, ?, 'test', ?, ?, ?, ?, 'USD', ?, 'pending', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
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
      p.org ? (p.amountUsd?.toFixed(2) ?? null) : null,
      p.org ? (p.changeAmountUsd?.toFixed(2) ?? null) : null,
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
      checkout_url: change ? await changeLink(cfg, checkoutUrl, p) : checkoutUrl,
      expires_at: expiresAt,
    },
    201,
    'no-store',
  );
}
