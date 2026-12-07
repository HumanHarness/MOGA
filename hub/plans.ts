// What a person or an organization pays for (docs/decisions/hub.md#plans): how much its space may keep and on how many
// devices its projects are edited at once (live sync). Nothing is charged here yet: MOGA sets plans by hand
// (PUT /v1/admin/plans/<user or org>) until billing is wired.
//
//   person    Free 1 GB, 1 device · Plus 10 GB, 3 · Pro 100 GB, 5 · Studio 500 GB, 10
//             every new account tries Plus for 14 days (space.ts starts it at its first sign-in), then is on Free
//   org       none free: Team 100 GB a seat (at least 1 seat, its owner's), Enterprise 200 GB a seat (at least 20);
//             3 devices a seat; its storage is pooled. An organization is made pending and works only once its seats are
//             paid for (org-life.ts); a person's own plan or trial never pays for one, and an organization's seat never
//             adds to a person's own space.
//   add-ons   storage for a while (bytes until when), stacked on a space's plan. When one ends, what is over the quota
//             stays, readable and deletable, but nothing new is kept there (space.ts refuses a link over the quota):
//             never deleted by the Hub.
import { fail, governs, json, type Env, type Who } from './base.ts';
import { canTestCheckout, testAllowedFor, testBillingEnabled } from './billing.ts';
import { orgAsk, planAsk, type OrgProfile, type BillingInterval, type PlanRecord, type PrepaidRecord, type TestSubscriptionRecord } from './space.ts';
import { whoIs } from './who.ts';
import { audit } from './audit.ts';
import { GRACE_DAYS, ORG_ALLOWS, orgStateOf, moveOrg, personStateOf } from './org-life.ts';

const addDays = (iso: string, days: number) => new Date(Date.parse(iso) + days * 86_400_000).toISOString();

const GB = 1024 ** 3;
export const PERSON_PLANS = {
  free: { quota: 1 * GB, devices: 1 },
  plus: { quota: 10 * GB, devices: 3 },
  pro: { quota: 100 * GB, devices: 5 },
  studio: { quota: 500 * GB, devices: 10 },
} as const;
export const ORG_PLANS = {
  team: { seatQuota: 100 * GB, minSeats: 1 },
  enterprise: { seatQuota: 200 * GB, minSeats: 20 },
} as const;
export const DEVICES_PER_SEAT = 3;
export const TRIAL_DAYS = 14;
const ORG_ID = /^org_/;

type Grant = { bytes: number; until: string };
const granted = (grants: Grant[] | undefined, now: string) => (grants ?? []).filter((g) => g.until > now).reduce((n, g) => n + g.bytes, 0);

export type PersonPlan = keyof typeof PERSON_PLANS;
/** A person's plan as it stands now: a live paid plan until it ends, else an active Test Mode subscription (only when
 * passed on a test-enabled Hub), else a prepaid period (until it ends, then GRACE_DAYS more as past_due, to renew in),
 * else Plus while MOGA's 14-day trial lasts, else Free. */
export function personPlan(
  r: PlanRecord | null | undefined,
  now = new Date().toISOString(),
  opts?: { testSub?: TestSubscriptionRecord | null; prepaid?: PrepaidRecord | null; testCheckout?: boolean },
) {
  const livePaid = r && r.plan in PERSON_PLANS && r.plan !== 'free' && (!r.until || r.until > now) ? (r.plan as PersonPlan) : null;
  const sub = !livePaid ? (opts?.testSub ?? null) : null;
  const testPaid =
    sub && sub.mode === 'test' && sub.plan in PERSON_PLANS && sub.status !== 'canceled' && (!sub.periodEnd || sub.periodEnd > now) ? sub.plan : null;
  const pre = !livePaid && !testPaid ? (opts?.prepaid ?? null) : null;
  const prePaid = pre && pre.plan in PERSON_PLANS && addDays(pre.until, GRACE_DAYS) > now ? pre.plan : null;
  const paid = livePaid ?? testPaid ?? prePaid;
  const trial = !paid && !!r?.trial && r.trial > now;
  const plan: PersonPlan = paid ?? (trial ? 'plus' : 'free');
  const until = livePaid ? (r!.until ?? null) : testPaid ? (sub!.periodEnd ?? null) : prePaid ? pre!.until : null;
  const billing =
    sub && sub.mode === 'test' && !prePaid
      ? {
          mode: 'test' as const,
          pay: 'subscription' as const,
          status: sub.status !== 'canceled' && sub.periodEnd && sub.periodEnd <= now ? ('canceled' as const) : sub.status,
          plan: sub.plan,
          interval: sub.interval as BillingInterval | null,
          period_end: sub.periodEnd,
          canceled_at: sub.canceledAt,
        }
      : pre
        ? {
            mode: 'test' as const,
            pay: 'prepaid' as const,
            status: pre.until > now ? ('active' as const) : prePaid ? ('past_due' as const) : ('canceled' as const),
            plan: pre.plan,
            interval: null,
            period_end: pre.until,
            canceled_at: null,
          }
        : undefined;
  return {
    plan,
    state: personStateOf({ plan, trial: trial ? r!.trial : null, ...(billing ? { billing } : {}) }),
    trial: trial ? r!.trial : null,
    until,
    quota: PERSON_PLANS[plan].quota + granted(r?.grants, now),
    devices: PERSON_PLANS[plan].devices,
    ...(billing ? { billing } : {}),
    ...(opts?.testCheckout && !livePaid ? { test_checkout: true as const } : {}),
  };
}

/** What an organization may keep: its seats' storage, pooled, and what it bought for a while (quota: MOGA's own). */
export function orgQuota(o: OrgProfile, now = new Date().toISOString()) {
  if (o.quota !== null && o.quota !== undefined) return o.quota;
  const plan = o.plan && o.plan in ORG_PLANS ? ORG_PLANS[o.plan as keyof typeof ORG_PLANS] : null;
  return (plan ? o.seats * plan.seatQuota : 0) + granted(o.grants, now);
}

/** A person's plan now, read from their space. Test Mode subscriptions apply only when WAFFO_TEST_MODE is enabled. */
export async function planOf(env: Env, user: string) {
  const ans = env.SPACES ? await planAsk(env, user) : null;
  if (!testBillingEnabled(env)) return personPlan(ans?.plan);
  const allowed = testAllowedFor(env, user);
  return personPlan(ans?.plan, undefined, {
    testSub: allowed ? (ans?.testSub ?? null) : null,
    prepaid: allowed ? (ans?.prepaid ?? null) : null,
    testCheckout: canTestCheckout(env, user),
  });
}

/** How many bytes a person (or an organization) may keep; null: no limit (MOGA itself). */
export async function quotaOf(env: Env, who: Who): Promise<number | null> {
  if (who.admin) return null;
  if (ORG_ID.test(who.id)) {
    // an organization keeps nothing new unless it may be written to: unpaid, suspended or deleted (org-life.ts)
    const o = (await orgAsk(env, who.id, { op: 'org' })).org;
    return o && ORG_ALLOWS[orgStateOf(o)].includes('write') ? orgQuota(o) : 0;
  }
  const r = await env.DB.prepare(`SELECT quota FROM users WHERE id = ?`).bind(who.id).first<{ quota: number | null }>();
  // MOGA's own setting for this person, else this Hub's (tests), else their plan's
  return r?.quota ?? (Number(env.HUB_QUOTA) || (await planOf(env, who.id)).quota);
}

export const mb = (n: number) => (n >= 1024 ** 3 ? `${(n / 1024 ** 3).toFixed(1)} GB` : `${Math.ceil(n / 1024 ** 2)} MB`);

/** On how many devices at once a space's projects may be edited (live sync); null: no limit (MOGA's own). An
 * organization that may not be written to (unpaid, suspended or deleted: org-life.ts) edits on none. */
export async function devicesOf(env: Env, owner: string): Promise<number | null> {
  if (owner === 'moga' || !env.SPACES) return null;
  if (ORG_ID.test(owner)) {
    const o = (await orgAsk(env, owner, { op: 'org' })).org;
    if (!ORG_ALLOWS[orgStateOf(o)].includes('write')) return 0;
    return Math.max(1, (o?.plan ? o.seats : 0) * DEVICES_PER_SEAT);
  }
  return (await planOf(env, owner)).devices;
}

/** Whether one more device may join a room: those editing now (their ids, this one's left out) under the limit. */
export const deviceRoom = (others: (string | null)[], mine: string | null, limit: number | null) =>
  limit === null || new Set(others.filter((d) => d !== mine)).size < limit;

/** How long a copy may say nothing (not even its ping, every 30 s) before the room takes it for gone: a tab that crashed
 * or a laptop that slept leaves its socket open, and would keep its device's place for good. */
export const SILENT_MS = 90_000;
/** Whether a copy still holds its device's place: heard from (a message or a ping) within SILENT_MS. */
export const alive = (seen: number, now = Date.now()) => now - seen <= SILENT_MS;

/** The devices past a plan's limit, once it came down (a downgrade, an organization's seats cut): those that joined last
 * go, the first `limit` devices to join stay. null: no limit. */
export function pastLimit(editing: { device: string | null; joined: number }[], limit: number | null): Set<string | null> {
  if (limit === null) return new Set();
  // a device joined when its first copy did
  const first = new Map<string | null, number>();
  for (const e of editing) first.set(e.device, Math.min(first.get(e.device) ?? Infinity, e.joined));
  return new Set(
    [...first]
      .sort((a, b) => a[1] - b[1])
      .slice(limit)
      .map(([d]) => d),
  );
}

/** PUT /v1/admin/plans/<user id or org id> (MOGA and HUB_ADMINS only): a person's { plan, until, trial, grants } or an
 * organization's { plan, seats, grants }, as billing will set them; GET reads it as it stands. null for any other request. */
export async function planRoute(req: Request, env: Env, u: URL): Promise<Response | null> {
  const m = /^\/v1\/admin\/plans\/([^/]+)$/.exec(u.pathname);
  if (!m) return null;
  if (req.method !== 'PUT' && req.method !== 'GET') return fail(405, 'method not allowed');
  const who = await whoIs(req, env);
  if (!who || !governs(who)) return fail(403, 'only MOGA sets plans');
  if (!env.SPACES) return fail(503, 'this Hub has no spaces');
  const id = decodeURIComponent(m[1]!);
  if (req.method === 'GET') {
    if (ORG_ID.test(id)) {
      const o = (await orgAsk(env, id, { op: 'org' })).org;
      return o ? json({ id, ...o, state: orgStateOf(o), quota: orgQuota(o) }, 200, 'no-store') : fail(404, 'no such organization');
    }
    return json({ id, ...(await planOf(env, id)) }, 200, 'no-store');
  }
  const b = (await req.json().catch(() => ({}))) as Partial<PlanRecord> & { seats?: number };
  if (ORG_ID.test(id)) {
    const plan = b.plan === null ? null : b.plan;
    if (plan !== undefined && plan !== null && !(plan in ORG_PLANS)) return fail(400, `an organization's plan is one of ${Object.keys(ORG_PLANS).join(', ')}`);
    const min = plan ? ORG_PLANS[plan as keyof typeof ORG_PLANS].minSeats : 0;
    if (b.seats !== undefined && plan && b.seats < min) return fail(400, `${plan} has at least ${min} seats`);
    const had = (await orgAsk(env, id, { op: 'org' })).org;
    if (!had) return fail(404, 'no such organization');
    const from = orgStateOf(had);
    if (from === 'deleted') return fail(409, 'that organization is deleted');
    // a plan MOGA sets by hand pays for its seats as a subscription does: it activates the organization, and taking
    // it away suspends it (org-life.ts)
    const state = plan === undefined ? undefined : moveOrg(from, plan ? 'active' : from === 'pending' ? 'pending' : 'suspended');
    const set: Partial<OrgProfile> = {
      ...(plan !== undefined ? { plan } : {}),
      ...(state ? { state } : {}),
      ...(b.seats !== undefined
        ? { seats: Math.floor(b.seats) }
        : plan && had.seats < ORG_PLANS[plan as keyof typeof ORG_PLANS].minSeats
          ? { seats: ORG_PLANS[plan as keyof typeof ORG_PLANS].minSeats }
          : {}),
      ...(b.grants ? { grants: b.grants } : {}),
    };
    const o = (await orgAsk(env, id, { op: 'org', set })).org;
    if (o) await audit(env, who, 'plan', id, set);
    return o ? json({ id, ...o, state: orgStateOf(o), quota: orgQuota(o) }, 200, 'no-store') : fail(404, 'no such organization');
  }
  if (b.plan !== undefined && !(b.plan in PERSON_PLANS)) return fail(400, `a person's plan is one of ${Object.keys(PERSON_PLANS).join(', ')}`);
  const set: Partial<PlanRecord> = {};
  for (const k of ['plan', 'until', 'trial', 'grants'] as const) if (b[k] !== undefined) (set as Record<string, unknown>)[k] = b[k];
  const plan = (await planAsk(env, id, set)).plan;
  await audit(env, who, 'plan', id, set);
  return json({ id, ...personPlan(plan) }, 200, 'no-store');
}
