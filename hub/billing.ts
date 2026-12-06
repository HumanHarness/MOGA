// Waffo Pancake Test Mode personal billing (docs/decisions/hub.md#billing-test):
//   POST /v1/billing/test/checkout   create a Waffo Test Mode checkout session for Plus, Pro or Studio (monthly/yearly,
//                                    USD), bound server-side to the signed-in Hub user id (withTrial: false: MOGA owns
//                                    its 14-day Plus trial). Test-only: 503 unless WAFFO_TEST_MODE is enabled.
//   POST /v1/webhooks/waffo/test     verify raw-body RSA-SHA256 signature, test environment, store, server-side order
//                                    binding and mapped product, then apply subscription lifecycle transitions
//                                    atomically in the user's Space Durable Object. Never mutates live/production plans.
import { createHash, randomBytes, sign, verify } from 'node:crypto';
import { fail, json, now, type Env } from './base.ts';
import { planAsk, testSubAsk, type BillingInterval, type PaidPlan, type PlanRecord, type TestSubEvent } from './space.ts';
import { whoIs } from './who.ts';

export const PERSONAL_OFFERS = {
  plus: { monthly: { usd: 6 }, yearly: { usd: 60 } },
  pro: { monthly: { usd: 12 }, yearly: { usd: 120 } },
  studio: { monthly: { usd: 24 }, yearly: { usd: 240 } },
} as const satisfies Record<PaidPlan, Record<BillingInterval, { usd: number }>>;

const SKU_KEYS = ['plus_monthly', 'plus_yearly', 'pro_monthly', 'pro_yearly', 'studio_monthly', 'studio_yearly'] as const;
type SkuKey = (typeof SKU_KEYS)[number];
const skuKey = (plan: PaidPlan, interval: BillingInterval): SkuKey => `${plan}_${interval}`;
const skuParts = (k: SkuKey): { plan: PaidPlan; interval: BillingInterval } => {
  const [plan, interval] = k.split('_') as [PaidPlan, BillingInterval];
  return { plan, interval };
};

const PRODUCT_ID = /^PROD_[A-Za-z0-9]+$/;
const STORE_ID = /^STO_[A-Za-z0-9]+$/;
const MERCHANT_ID = /^MER_[A-Za-z0-9]+$/;
const DEFAULT_API = 'https://api.waffo.ai';
const CREATE_SESSION_PATH = '/v1/actions/checkout/create-session';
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

const normalizePem = (raw: string | undefined) => (raw ? raw.replace(/\\n/g, '\n').trim() : '');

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
};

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
  return { bySku: raw as Record<SkuKey, string>, byProductId };
}

type WebhookConfig = {
  storeId: string;
  webhookPublicKey: string;
  products: ProductsConfig;
};
type CheckoutConfig = WebhookConfig & {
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

function checkoutConfig(env: Env): CheckoutConfig | null {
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

function normalizePeriodDate(raw: unknown, endOfDay: boolean): string | null {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  const s = raw.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return `${s}${endOfDay ? 'T23:59:59.999Z' : 'T00:00:00.000Z'}`;
  const ms = Date.parse(s);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
}

function normalizeTimestamp(raw: unknown): string | null {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  const ms = Date.parse(raw.trim());
  return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
}

type CheckoutBody = { plan?: unknown; interval?: unknown; success_url?: unknown; dark_mode?: unknown; language?: unknown };

async function startTestCheckout(req: Request, env: Env): Promise<Response> {
  if (req.method !== 'POST') return fail(405, 'method not allowed');
  const cfg = checkoutConfig(env);
  if (!cfg || !env.SPACES) return fail(503, 'test billing is not set up on this hub');
  const who = await whoIs(req, env);
  if (!who) return fail(401, 'sign in first');
  if (who.admin) return fail(403, 'test checkout is for a personal account');
  if (!testAllowedFor(env, who.id)) return fail(403, 'test billing is not enabled for this account');
  const user = await env.DB.prepare(`SELECT id, email FROM users WHERE id = ?`).bind(who.id).first<{ id: string; email: string | null }>();
  if (!user) return fail(404, 'no such account');
  const current = await planAsk(env, who.id);
  if (hasActiveLivePlan(current.plan)) return fail(409, 'this account already has a live plan; test checkout cannot replace it');

  const body = (await req.json().catch(() => null)) as CheckoutBody | null;
  if (!body || typeof body !== 'object') return fail(400, 'invalid JSON body');
  const plan = body.plan;
  const interval = body.interval;
  if (plan !== 'plus' && plan !== 'pro' && plan !== 'studio') return fail(400, 'plan must be plus, pro or studio');
  if (interval !== 'monthly' && interval !== 'yearly') return fail(400, 'interval must be monthly or yearly');

  let successUrl: string | undefined;
  if (body.success_url !== undefined && body.success_url !== null && body.success_url !== '') {
    if (typeof body.success_url !== 'string') return fail(400, 'success_url must be an https:// URL');
    try {
      const parsed = new URL(body.success_url);
      if (parsed.protocol !== 'https:') return fail(400, 'success_url must be an absolute https:// URL');
      successUrl = parsed.toString();
    } catch {
      return fail(400, 'success_url must be an absolute https:// URL');
    }
  }
  const darkMode = typeof body.dark_mode === 'boolean' ? body.dark_mode : undefined;
  const language = typeof body.language === 'string' ? mapLanguage(body.language) : undefined;
  const productId = cfg.products.bySku[skuKey(plan, interval)];
  const externalId = `moga_test_${randomBytes(16).toString('hex')}`;

  // MOGA grants its own 14-day Plus trial; explicitly withhold any Pancake trial (withTrial: false).
  const reqPayload: Record<string, unknown> = {
    productId,
    currency: 'USD',
    withTrial: false,
    orderMerchantExternalId: externalId,
    metadata: {
      moga_user_id: who.id,
      moga_plan: plan,
      moga_interval: interval,
      moga_product_id: productId,
      moga_store_id: cfg.storeId,
      moga_env: 'test',
    },
    ...(user.email ? { buyerEmail: user.email } : {}),
    ...(successUrl ? { successUrl } : {}),
    ...(darkMode !== undefined ? { darkMode } : {}),
    ...(language ? { language } : {}),
  };
  const bodyStr = JSON.stringify(reqPayload);
  const { timestamp, signature } = signWaffoRequest('POST', CREATE_SESSION_PATH, bodyStr, cfg.privateKey);
  let res: Response;
  try {
    res = await fetch(`${cfg.apiBase}${CREATE_SESSION_PATH}`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-merchant-id': cfg.merchantId,
        'x-timestamp': timestamp,
        'x-signature': signature,
      },
      body: bodyStr,
    });
  } catch {
    return fail(502, 'could not reach payment provider');
  }
  const resp = (await res.json().catch(() => ({}))) as {
    data?: { sessionId?: string; checkoutUrl?: string; expiresAt?: string };
    errors?: { message?: string }[];
  };
  const sessionId = resp.data?.sessionId;
  const checkoutUrl = resp.data?.checkoutUrl;
  const expiresAt = resp.data?.expiresAt ?? null;
  if (!res.ok || typeof sessionId !== 'string' || !sessionId || typeof checkoutUrl !== 'string' || !/^https?:\/\//.test(checkoutUrl)) {
    return fail(502, `checkout session failed (${res.status})`);
  }

  const t = now();
  await env.DB.prepare(
    `INSERT INTO billing_test_checkouts (external_id, user_id, env, store_id, plan, interval, product_id, currency, session_id, status, created_at, expires_at, updated_at)
     VALUES (?, ?, 'test', ?, ?, ?, ?, 'USD', ?, 'pending', ?, ?, ?)`,
  )
    .bind(externalId, who.id, cfg.storeId, plan, interval, productId, sessionId, t, expiresAt, t)
    .run();

  return json(
    {
      mode: 'test',
      plan,
      interval,
      currency: 'USD',
      amount: PERSONAL_OFFERS[plan][interval].usd,
      checkout_id: externalId,
      session_id: sessionId,
      checkout_url: checkoutUrl,
      expires_at: expiresAt,
    },
    201,
    'no-store',
  );
}

const LIFECYCLE_EVENTS = new Set<TestSubEvent['eventType']>([
  'subscription.activated',
  'subscription.renewed',
  'subscription.recovered',
  'subscription.canceling',
  'subscription.uncanceled',
  'subscription.past_due',
  'subscription.canceled',
]);
const EXPECTED_ORDER_STATUS: Record<TestSubEvent['eventType'], string> = {
  'subscription.activated': 'active',
  'subscription.renewed': 'active',
  'subscription.recovered': 'active',
  'subscription.uncanceled': 'active',
  'subscription.canceling': 'canceling',
  'subscription.past_due': 'past_due',
  'subscription.canceled': 'canceled',
};

type CheckoutRow = {
  external_id: string;
  user_id: string;
  env: string;
  store_id: string;
  plan: PaidPlan;
  interval: BillingInterval;
  product_id: string;
  currency: string;
  order_id: string | null;
  status: string;
};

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

async function receiveTestWebhook(req: Request, env: Env): Promise<Response> {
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
  if (!LIFECYCLE_EVENTS.has(eventType as TestSubEvent['eventType'])) {
    const orderId = typeof data.orderId === 'string' && data.orderId.trim() ? data.orderId.trim() : null;
    const externalId = typeof data.orderMerchantExternalId === 'string' && data.orderMerchantExternalId.trim() ? data.orderMerchantExternalId.trim() : null;
    await recordEvent(env, { mode: 'test', storeId: cfg.storeId, eventType, eventId, orderId, externalId, userId: null, eventAt, outcome: 'ignored' });
    return json({ ok: true, ignored: true }, 200, 'no-store');
  }

  const lifecycle = eventType as TestSubEvent['eventType'];
  const orderId = typeof data.orderId === 'string' ? data.orderId.trim() : '';
  if (!orderId) return fail(400, 'missing orderId');
  const orderStatus = typeof data.orderStatus === 'string' ? data.orderStatus.trim() : '';
  if (orderStatus && orderStatus !== EXPECTED_ORDER_STATUS[lifecycle]) return fail(400, 'unexpected orderStatus for event');

  const externalId = typeof data.orderMerchantExternalId === 'string' ? data.orderMerchantExternalId.trim() : '';
  const byExternal = externalId
    ? await env.DB.prepare(`SELECT * FROM billing_test_checkouts WHERE external_id = ?`).bind(externalId).first<CheckoutRow>()
    : null;
  const byOrder = await env.DB.prepare(`SELECT * FROM billing_test_checkouts WHERE order_id = ?`).bind(orderId).first<CheckoutRow>();
  if (byExternal && byOrder && byExternal.external_id !== byOrder.external_id) return fail(403, 'order binding conflict');
  const binding = byExternal ?? byOrder;
  if (!binding) return fail(403, 'order is not bound to a MOGA test checkout');
  if (binding.order_id && binding.order_id !== orderId) return fail(403, 'order id does not match checkout binding');
  if (binding.env !== 'test' || binding.store_id !== cfg.storeId) return fail(403, 'checkout binding environment or store mismatch');

  // Verify the bound product is still mapped in server-side test config.
  const mapped = cfg.products.byProductId.get(binding.product_id);
  if (!mapped || mapped.plan !== binding.plan || mapped.interval !== binding.interval) return fail(403, 'product is not a mapped test subscription');

  // Cross-check currency, billing period, and metadata if present.
  if (typeof data.currency === 'string' && data.currency.trim() !== 'USD') return fail(403, 'unexpected currency');
  if (typeof data.billingPeriod === 'string' && data.billingPeriod.trim() && data.billingPeriod.trim() !== binding.interval) {
    return fail(403, 'billing period does not match bound product');
  }
  const meta = data.orderMetadata && typeof data.orderMetadata === 'object' ? (data.orderMetadata as Record<string, unknown>) : null;
  if (meta) {
    if (typeof meta.moga_user_id === 'string' && meta.moga_user_id !== binding.user_id) return fail(403, 'order metadata user mismatch');
    if (typeof meta.moga_product_id === 'string' && meta.moga_product_id !== binding.product_id) return fail(403, 'order metadata product mismatch');
    if (typeof meta.moga_env === 'string' && meta.moga_env !== 'test') return fail(403, 'order metadata environment mismatch');
  }

  if (!testAllowedFor(env, binding.user_id)) return fail(403, 'test billing is not enabled for this account');
  const user = await env.DB.prepare(`SELECT id FROM users WHERE id = ?`).bind(binding.user_id).first<{ id: string }>();
  if (!user) return fail(403, 'bound user does not exist');

  const periodStart = normalizePeriodDate(data.currentPeriodStart, false);
  const periodEnd = normalizePeriodDate(data.currentPeriodEnd, true);
  if ((lifecycle === 'subscription.activated' || lifecycle === 'subscription.renewed') && !periodEnd) {
    return fail(400, 'missing currentPeriodEnd');
  }
  const canceledAt = normalizeTimestamp(data.canceledAt);
  const periodNumber = typeof data.periodNumber === 'number' && Number.isInteger(data.periodNumber) && data.periodNumber >= 0 ? data.periodNumber : null;

  // Bind Waffo's orderId to our server-side checkout record on first verified delivery.
  if (!binding.order_id) {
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
  const ans = await testSubAsk(env, binding.user_id, {
    dedupKey,
    eventType: lifecycle,
    storeId: cfg.storeId,
    orderId,
    externalId: binding.external_id,
    productId: binding.product_id,
    plan: binding.plan,
    interval: binding.interval,
    periodNumber,
    periodStart,
    periodEnd,
    canceledAt,
    eventAt,
    now: now(),
  });

  if (ans.billingOutcome === 'live_plan') return fail(409, 'test events cannot change a live plan');

  const outcome = ans.billingOutcome ?? 'applied';
  if (outcome === 'applied' || lifecycle === 'subscription.canceled') {
    const rowStatus = lifecycle === 'subscription.canceled' ? 'canceled' : (ans.testSub?.status ?? binding.status);
    await env.DB.prepare(`UPDATE billing_test_checkouts SET status = ?, updated_at = ? WHERE external_id = ?`)
      .bind(rowStatus, now(), binding.external_id)
      .run();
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

  return json(
    {
      ok: true,
      outcome,
      ...(outcome === 'duplicate' ? { duplicate: true } : {}),
      plan: ans.testSub?.plan ?? null,
      status: ans.testSub?.status ?? null,
      until: ans.testSub?.periodEnd ?? null,
    },
    200,
    'no-store',
  );
}

/** Routes for Waffo Pancake Test Mode billing; null for any other request. */
export async function billingRoute(req: Request, env: Env, u: URL): Promise<Response | null> {
  if (u.pathname === '/v1/billing/test/checkout') return startTestCheckout(req, env);
  if (u.pathname === '/v1/webhooks/waffo/test') return receiveTestWebhook(req, env);
  return null;
}
