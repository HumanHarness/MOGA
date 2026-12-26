// Waffo Pancake Test Mode's webhook (docs/decisions/hub.md#billing-test, #lifecycle, #payment-review):
//   POST /v1/webhooks/waffo/test     verify raw-body RSA-SHA256 signature, test environment, store, server-side order
//                                    binding and mapped product, then apply the event atomically in the space it pays
//                                    for: a person's subscription or prepaid period, or an organization's seats.
//                                    Never mutates live/production plans. What it refuses is kept (billing-review.ts).
import { mailStaff } from './billing-amount.ts';
import { amountOff, takeReceipt, type Receipt, type Taken } from './billing-receipts.ts';
import { recordEvent, soldNow, type CheckoutRow, type Sold } from './billing-sold.ts';
import { profileOf } from './people.ts';
import { fail, json, now, type Env } from './base.ts';
import { pendingInvitations } from './workos.ts';
import { orgAsk, orgEventAsk, prepaidAsk, testSubAsk, type PayKind, type TestSubEvent } from './space.ts';
import { orgStateOf } from './org-life.ts';
import {
  cancelOrder,
  normalizePeriodDate,
  normalizeTimestamp,
  testAllowedFor,
  verifyWaffoWebhook,
  webhookConfig,
  type ExtraKey,
  type WebhookConfig,
} from './billing.ts';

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

/** Whether a checkout's product is still the one this Hub's config names for what it bought. */
function productFits(cfg: WebhookConfig, row: CheckoutRow, kind: PayKind): boolean {
  if (ONCE.has(kind)) return row.product_id === cfg.products.extra[`onetime_${row.plan}` as ExtraKey];
  if (row.interval === 'prepaid') return false;
  if (row.plan === 'team') return [cfg.products.extra[`team_${row.interval}`], cfg.products.extra[`team_${row.interval}_2`]].includes(row.product_id);
  const mapped = cfg.products.byProductId.get(row.product_id);
  return !!mapped && mapped.plan === row.plan && mapped.interval === row.interval;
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

  // verified, so whatever it is refused for is kept for a person (billing-review.ts), until a later delivery is taken
  const refused = (reason: string) =>
    recordEvent(env, {
      mode: 'test',
      storeId: cfg.storeId,
      eventType,
      eventId,
      orderId: typeof data.orderId === 'string' ? data.orderId.trim() || null : null,
      externalId: typeof data.orderMerchantExternalId === 'string' ? data.orderMerchantExternalId.trim() || null : null,
      userId: null,
      eventAt,
      outcome: 'refused',
      reason,
    }).catch((e: unknown) => console.error('billing: a refused event was not kept', eventType, eventId, e));
  let answer: Response;
  try {
    answer = await (LIFECYCLE_EVENTS.has(eventType)
      ? takeTestEvent(env, cfg, { lifecycle: eventType, eventId, eventAt, data })
      : acknowledge(env, cfg, { eventType, eventId, eventAt, data }));
  } catch (e) {
    await refused('the Hub failed while taking it');
    throw e;
  }
  if (!answer.ok) await refused(((await answer.clone().json()) as { error: string }).error);
  return answer;
}

/** Every other event moves no subscription by itself: about an organization's order it is billing-receipts.ts's, else it
 * is recorded and acknowledged. */
async function acknowledge(env: Env, cfg: WebhookConfig, ev: Omit<Receipt, 'orderId'>): Promise<Response> {
  const id = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null);
  const orderId = id(ev.data.orderId);
  const externalId = id(ev.data.orderMerchantExternalId);
  const binding = await env.DB.prepare('SELECT * FROM billing_test_checkouts WHERE external_id = ?1 OR order_id = ?2 ORDER BY external_id = ?1 DESC LIMIT 1')
    .bind(externalId, orderId)
    .first<CheckoutRow>();
  const org = orderId && binding?.org_id ? binding : null;
  const took: Taken = org ? await takeReceipt(env, org, { ...ev, orderId: orderId! }) : { outcome: 'ignored' };
  const first = await recordEvent(env, {
    mode: 'test',
    storeId: cfg.storeId,
    eventType: ev.eventType,
    eventId: ev.eventId,
    orderId,
    externalId: org?.external_id ?? externalId,
    userId: org?.user_id ?? null,
    eventAt: ev.eventAt,
    outcome: took.outcome,
    reason: took.look,
  });
  if (org && took.look && first) await tellLook(env, org, orderId!, took.look);
  return json({ ok: true, ...(took.outcome === 'ignored' ? { ignored: true } : { outcome: took.outcome }) }, 200, 'no-store');
}

const tellLook = (env: Env, b: CheckoutRow, orderId: string, why: string) =>
  mailStaff(env, `付款需要人工核对：${orderId}`, [
    '一笔组织付款需要人工核对。请核对后处理，再标记为已处理。',
    '',
    `原因：${why}`,
    `订单：${orderId}`,
    `组织：${b.org_id}`,
    `编号：${b.external_id}`,
    '',
    '处理步骤：docs/billing-runbook.md，A payment that waits for a person',
  ]);

/** Applies one verified lifecycle event to what its checkout bought. */
async function takeTestEvent(
  env: Env,
  cfg: WebhookConfig,
  { lifecycle, eventId, eventAt, data }: { lifecycle: string; eventId: string; eventAt: string; data: Record<string, unknown> },
): Promise<Response> {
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
  // a plan change may keep the order it changes (Waffo's documentation has it open a new one): its event may then name
  // that order's first checkout, so find the change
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
      eventType: lifecycle,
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

  // Bind Waffo's orderId to our server-side checkout record on first verified delivery (a change told under its origin's order keeps that one).
  if (!binding.order_id && !(kind === 'change' && binding.origin_order_id === orderId)) {
    await env.DB.prepare(`UPDATE billing_test_checkouts SET order_id = ?, updated_at = ? WHERE external_id = ? AND order_id IS NULL`)
      .bind(orderId, now(), binding.external_id)
      .run();
    const check = await env.DB.prepare(`SELECT order_id FROM billing_test_checkouts WHERE external_id = ?`)
      .bind(binding.external_id)
      .first<{ order_id: string | null }>();
    if (check?.order_id !== orderId) return fail(403, 'order id does not match checkout binding');
  }

  // Never let a delayed non-cancel event resurrect an order already marked canceled in D1. An organization's space
  // refuses it too, and tells whether it was paid for nothing.
  if (!binding.org_id && binding.status === 'canceled' && lifecycle !== 'subscription.canceled') {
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
  let late = false;
  let held = false; // whether this payment waits for a person from now on
  let paying = false; // whether this order pays for the organization now
  let idle = false; // whether it was paid for nothing, and would be again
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
    // the change may wait for a person: its order pays all the same
    const replaced =
      lifecycle === 'subscription.canceled' &&
      !!(await env.DB.prepare(
        `SELECT 1 FROM billing_test_checkouts WHERE org_id = ?1 AND kind = 'change' AND origin_order_id = ?2 AND order_id != ?2 AND status IN ('pending', 'review')`,
      )
        .bind(binding.org_id, orderId)
        .first());
    const ans = await orgEventAsk(env, binding.org_id, {
      occupancy,
      replaced,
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
      settled: ONCE.has(kind) && (binding.status === 'paid' || binding.status === 'settled'),
      unused: binding.status === 'pending' || binding.status === 'review',
      ended: kind === 'subscription' && binding.status === 'canceled',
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
    // an end the space heard and D1 did not is newer than what this event says
    if (kind === 'subscription' && ans.billingEnded) rowStatus = 'canceled';
    // one a person settled waits again only for another payment
    if (outcome === 'review') rowStatus = ans.billingHeld && binding.status === 'settled' ? 'settled' : 'review';
    held = outcome === 'review' && !ans.billingHeld;
    // told again under another id, what was given and D1 never heard of
    late = kind === 'subscription' && outcome === 'stale' && binding.status === 'pending' && !!ans.billingGiven;
    // another order pays now, and how that one stands is not this one's
    if (late && !ans.billingEnded && o?.sub?.orderId !== orderId) rowStatus = 'active';
    // or did, before a change moved it to another order
    paying = kind === 'subscription' && (o?.sub?.orderId === orderId || (binding.status === 'pending' && !!ans.billingGiven));
    // a change's own order waits with it: whoever looks may still give its seats
    idle = kind === 'subscription' && outcome === 'review' && (!o || orgStateOf(o) === 'deleted' || o.sub?.orderId !== orderId);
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
  const finishes = outcome === 'duplicate' && (lifecycle === 'subscription.plan_changed' || paying || (binding.org_id && ONCE.has(kind)));
  if (outcome === 'applied' || outcome === 'review' || lifecycle === 'subscription.canceled' || finishes)
    writes.push(
      // only a person settles a review, whatever comes after it
      env.DB.prepare(
        `UPDATE billing_test_checkouts SET status = CASE WHEN status = 'review' OR (status = 'settled' AND ?1 NOT IN ('review', 'canceled')) THEN status ELSE ?1 END,
           updated_at = ?2 WHERE external_id = ?3`,
      ).bind(rowStatus, now(), binding.external_id),
    );
  // only while nothing newer was written since the checkout was read
  else if (late)
    writes.push(
      env.DB.prepare(`UPDATE billing_test_checkouts SET status = ?, updated_at = ? WHERE external_id = ? AND order_id = ? AND status = 'pending'`).bind(
        rowStatus,
        now(),
        binding.external_id,
        orderId,
      ),
    );
  const sell = (s: Sold) =>
    env.DB.prepare(
      `UPDATE billing_test_checkouts SET plan = ?, interval = ?, product_id = ?, seats = ?, updated_at = ? WHERE order_id = ? AND external_id != ?`,
    ).bind(s.plan, s.interval, s.product_id, s.seats, now(), binding.origin_order_id, binding.external_id);
  let sold = kind === 'change' && binding.origin_order_id && outcome !== 'review' ? await soldNow(env, cfg.products.extra, binding) : null;
  if (sold) writes.push(sell(sold));
  if (writes.length) await env.DB.batch(writes);
  // another change may have been applied and written since it was read: read again until D1 says the same
  for (let tries = 0; sold; tries++) {
    const latest = await soldNow(env, cfg.products.extra, binding);
    if (JSON.stringify(latest) === JSON.stringify(sold)) break;
    if (tries === 3) return fail(503, 'The subscription is changing. Retry the payment notification.');
    if (latest) await sell(latest).run();
    sold = latest;
  }
  // a one-time order says what it took itself; a subscription's charges have an event of their own
  const off = binding.org_id && ONCE.has(kind) ? amountOff([binding], data) : null;
  // what it took waits for a person, and it takes no more
  const stopped = idle ? await cancelOrder(env, orderId) : null;
  const charging = stopped && !stopped.ok ? `paid, and nothing it could be given to; its subscription may still charge (${stopped.message})` : null;
  const first = await recordEvent(env, {
    mode: 'test',
    storeId: cfg.storeId,
    eventType: lifecycle,
    eventId,
    orderId,
    externalId: binding.external_id,
    userId: binding.user_id,
    eventAt,
    outcome: off || charging ? 'look' : outcome,
    reason: off ?? charging ?? undefined,
  });
  if (off ? first : held) await tellLook(env, binding, orderId, off ?? charging ?? 'paid, and nothing it could be given to');

  return json({ ok: true, outcome, ...(outcome === 'duplicate' ? { duplicate: true } : {}), ...result }, 200, 'no-store');
}
