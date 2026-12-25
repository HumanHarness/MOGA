// What a person or an organization pays for (docs/decisions/hub.md#plans): how much its space may keep and on how many
// devices its projects are edited at once (live sync). A person pays by a live Waffo subscription (billing-live.ts);
// MOGA may also set a plan by hand (PUT /v1/admin/plans/<user or org>), and the higher of the two counts.
//
//   person    Free 1 GB, 1 device, 3 cloud projects · Plus 10 GB, 3 · Pro 100 GB, 5 · Studio 500 GB, 10 (no limit on
//             cloud projects from Plus up; projects on a computer are never counted)
//             every new account tries Plus for 14 days (space.ts starts it at its first sign-in), then is on Free
//   org       none free: Team 100 GB a seat (at least 1 seat, its owner's), Enterprise 200 GB a seat (at least 20);
//             3 devices a seat; its storage is pooled. An organization is made pending and works only once its seats are
//             paid for (org-life.ts); a person's own plan or trial never pays for one, and an organization's seat never
//             adds to a person's own space.
//   add-ons   storage for a while (bytes until when), stacked on a space's plan. When one ends, what is over the quota
//             stays, readable and deletable, but nothing new is kept there (space.ts refuses a link over the quota):
//             never deleted by the Hub.
import { ownQuota } from './people.ts';
import { fail, governs, json, type Env, type Who } from './base.ts';
import { canTestCheckout, testAllowedFor, testBillingEnabled } from './billing.ts';
import { liveCheckoutOpen } from './billing-live.ts';
import { dodoCheckoutOpen } from './billing-dodo.ts';
import { orgAsk, planAsk, type OrgProfile, type BillingInterval, type PlanRecord, type PrepaidRecord, type SubscriptionRecord } from './space.ts';
import { currentSeats, lapsed, renews } from './org-pay.ts';
import { whoIs } from './who.ts';
import { audit } from './audit.ts';
import { GRACE_DAYS, ORG_ALLOWS, orgStateOf, moveOrg, personStateOf } from './org-life.ts';

const addDays = (iso: string, days: number) => new Date(Date.parse(iso) + days * 86_400_000).toISOString();

const GB = 1024 ** 3;
export const PERSON_PLANS = {
  free: { quota: 1 * GB, devices: 1, projects: 3 },
  plus: { quota: 10 * GB, devices: 3, projects: null },
  pro: { quota: 100 * GB, devices: 5, projects: null },
  studio: { quota: 500 * GB, devices: 10, projects: null },
} as const satisfies Record<string, { quota: number; devices: number; projects: number | null }>;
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
const RANK: Record<PersonPlan, number> = { free: 0, plus: 1, pro: 2, studio: 3 };

/** Whether a live subscription still pays for its plan: until its period ends, and a renewal that failed or whose news
 * is late GRACE_DAYS more (as an organization's); a cancelled one ends with its period. */
export function liveSubPays(sub: SubscriptionRecord | null | undefined, now: string): boolean {
  if (!sub || sub.mode !== 'live' || !(sub.plan in PERSON_PLANS) || sub.status === 'canceled') return false;
  if (!sub.periodEnd) return true;
  return sub.status === 'canceling' ? sub.periodEnd > now : addDays(sub.periodEnd, GRACE_DAYS) > now;
}

/** A person's plan as it stands now: the higher of what MOGA set by hand (until it ends) and what their live
 * subscription pays for (billing-live.ts), else an active Test Mode subscription (only when passed on a test-enabled
 * Hub), else a prepaid period (until it ends, then GRACE_DAYS more as past_due, to renew in), else Plus while MOGA's
 * 14-day trial lasts, else Free. checkout: they may subscribe (live), as sales are open to them and nothing renews. */
export function personPlan(
  r: PlanRecord | null | undefined,
  now = new Date().toISOString(),
  opts?: {
    liveSub?: SubscriptionRecord | null;
    checkout?: boolean;
    testSub?: SubscriptionRecord | null;
    prepaid?: PrepaidRecord | null;
    testCheckout?: boolean;
  },
) {
  const manual = r && r.plan in PERSON_PLANS && r.plan !== 'free' && (!r.until || r.until > now) ? (r.plan as PersonPlan) : null;
  const live = opts?.liveSub ?? null;
  const subPaid = liveSubPays(live, now) ? live!.plan : null;
  const livePaid = manual && subPaid ? (RANK[subPaid] > RANK[manual] ? subPaid : manual) : (manual ?? subPaid);
  const bySub = !!subPaid && livePaid === subPaid;
  const sub = !livePaid ? (opts?.testSub ?? null) : null;
  const testPaid =
    sub && sub.mode === 'test' && sub.plan in PERSON_PLANS && sub.status !== 'canceled' && (!sub.periodEnd || sub.periodEnd > now) ? sub.plan : null;
  const pre = !livePaid && !testPaid ? (opts?.prepaid ?? null) : null;
  const prePaid = pre && pre.plan in PERSON_PLANS && addDays(pre.until, GRACE_DAYS) > now ? pre.plan : null;
  const paid = livePaid ?? testPaid ?? prePaid;
  const trial = !paid && !!r?.trial && r.trial > now;
  const plan: PersonPlan = paid ?? (trial ? 'plus' : 'free');
  const until = bySub ? (live!.periodEnd ?? null) : livePaid ? (r!.until ?? null) : testPaid ? (sub!.periodEnd ?? null) : prePaid ? pre!.until : null;
  const billing =
    live && live.mode === 'live' && (subPaid || !paid)
      ? {
          mode: 'live' as const,
          pay: 'subscription' as const,
          status: !subPaid
            ? ('canceled' as const)
            : live.status !== 'canceling' && live.periodEnd && live.periodEnd <= now
              ? ('past_due' as const)
              : live.status,
          plan: live.plan,
          interval: live.interval as BillingInterval | null,
          period_end: live.periodEnd,
          canceled_at: live.canceledAt,
        }
      : sub && sub.mode === 'test' && !prePaid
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
  const checkout = !!opts?.checkout && !subPaid;
  return {
    plan,
    state: personStateOf({ plan, trial: trial ? r!.trial : null, ...(billing ? { billing } : {}) }),
    trial: trial ? r!.trial : null,
    until,
    quota: PERSON_PLANS[plan].quota + granted(r?.grants, now),
    devices: PERSON_PLANS[plan].devices,
    /** how many cloud projects their own space may keep; null: no limit */
    projects: PERSON_PLANS[plan].projects as number | null,
    ...(billing ? { billing } : {}),
    ...(checkout ? { checkout: true as const } : {}),
    ...(opts?.testCheckout && !livePaid && !checkout ? { test_checkout: true as const } : {}),
  };
}

/** What an organization may keep: its seats' storage, pooled, and what it bought for a while (quota: MOGA's own). */
export function orgQuota(o: OrgProfile, now = new Date().toISOString()) {
  if (o.quota !== null && o.quota !== undefined) return o.quota;
  const plan = o.plan && o.plan in ORG_PLANS ? ORG_PLANS[o.plan as keyof typeof ORG_PLANS] : null;
  return (plan ? currentSeats(o, now)!.seats * plan.seatQuota : 0) + granted(o.grants, now);
}

/** A person's plan now, read from their space: their live subscription always counts; a Test Mode one only when
 * WAFFO_TEST_MODE is enabled. */
export async function planOf(env: Env, user: string) {
  const ans = env.SPACES ? await planAsk(env, user) : null;
  const live = { liveSub: ans?.liveSub ?? null, checkout: liveCheckoutOpen(env, user) || dodoCheckoutOpen(env, user) };
  if (!testBillingEnabled(env)) return personPlan(ans?.plan, undefined, live);
  const allowed = testAllowedFor(env, user);
  return personPlan(ans?.plan, undefined, {
    ...live,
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
  // MOGA's own setting for this person (kept in their space, people.ts), else this Hub's (tests), else their plan's
  return (await ownQuota(env, who.id)) ?? (Number(env.HUB_QUOTA) || (await planOf(env, who.id)).quota);
}

/** Why an organization keeps nothing new, whatever room it has: it is suspended (its gift or paid period ended, a charge
 * failed for good, or staff took its plan back) or not paid for yet. */
const CLOSED = {
  suspended:
    'this organization is suspended: nothing new is saved to it, and what it holds can still be opened; its owner can pay for it to resume (hub_org_checkout)',
  pending: 'this organization is not paid for yet: it keeps projects once its owner pays for its seats (hub_org_checkout)',
};

/** The refusal of something new in a space of an organization that may not be written to; null for any other space. Its
 * quota is 0 then (quotaOf), which said as a full space would send people to delete projects for nothing. A 413 marked
 * full, as a full space's is, so a MOGA from before `closed` still stops as it did; a newer one words it by `closed`. */
export async function closedSpace(env: Env, space: string): Promise<Response | null> {
  if (!ORG_ID.test(space)) return null;
  const state = orgStateOf((await orgAsk(env, space, { op: 'org' })).org);
  return state === 'suspended' || state === 'pending' ? json({ error: CLOSED[state], full: true, closed: state, quota: 0 }, 413, 'no-store') : null;
}

/** How many cloud projects a space may keep (docs/decisions/hub.md#project-limit); null: no limit (MOGA itself, an
 * organization, whose plan is paid by the seat, and every paid person). Only a new project counts against it: one kept
 * from before (a trial that ended, a plan let go) stays, saved, synced and opened as before. */
export async function projectsOf(env: Env, who: Who, space = who.id): Promise<number | null> {
  if (who.admin || space === 'moga' || ORG_ID.test(space)) return null;
  return (await planOf(env, space)).projects;
}

/** The answer to a new cloud project past the plan's limit: 403 with the numbers, so the Studio offers the plan. */
export const projectLimit = (max: number, have: number) =>
  json(
    {
      error: `your plan keeps at most ${max} cloud projects and you have ${have}: delete one or upgrade to keep more (projects on this computer are not counted)`,
      limit: 'projects',
      projects: have,
      max,
    },
    403,
    'no-store',
  );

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

export type OrgPlanName = keyof typeof ORG_PLANS;
/** Why MOGA cannot set an organization's plan, seats or end as asked; null when it can. */
export function orgPlanFault(b: { plan?: string | null; seats?: number; until?: string | null }, at = new Date().toISOString()): string | null {
  if (b.plan !== undefined && b.plan !== null && (typeof b.plan !== 'string' || !Object.hasOwn(ORG_PLANS, b.plan)))
    return `an organization's plan is one of ${Object.keys(ORG_PLANS).join(', ')}`;
  const min = b.plan ? ORG_PLANS[b.plan as OrgPlanName].minSeats : 0;
  if (b.seats !== undefined && b.plan && b.seats < min) return `${b.plan} has at least ${min} seats`;
  if (b.until === undefined || b.until === null) return null;
  if (typeof b.until !== 'string' || !/^\d{4}-\d{2}-\d{2}T/i.test(b.until)) return 'until is an ISO time, or null for no end';
  const end = Date.parse(b.until);
  if (!Number.isFinite(end)) return 'until is an ISO time, or null for no end';
  return end <= Date.parse(at) ? 'until is in the past' : null;
}
/** What a plan set by hand leaves of the organization's gift: a new end when one is given; else the end it has while
 * that is still to come, so changing seats does not make it endless; none once the plan is taken away. */
function giftSet(had: OrgProfile, plan: string | null | undefined, until: string | null | undefined, pays: boolean): Pick<OrgProfile, 'gift'> {
  if (plan === null) return { gift: null };
  if (pays || (plan === undefined && until === undefined)) return {};
  if (until !== undefined) return { gift: { until: until && new Date(until).toISOString() } };
  const end = had.gift?.until ?? null;
  return { gift: { until: end && end > new Date().toISOString() ? end : null } };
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
    const plan = b.plan;
    const had = (await orgAsk(env, id, { op: 'org' })).org;
    if (!had) return fail(404, 'no such organization');
    const from = orgStateOf(had);
    if (from === 'deleted') return fail(409, 'that organization is deleted');
    if (b.seats !== undefined && (!Number.isInteger(b.seats) || b.seats < 0 || b.seats > 1000)) return fail(400, 'invalid seat count');
    const bad = orgPlanFault({ plan: plan === undefined ? had.plan : plan, seats: b.seats, until: b.until });
    if (bad) return fail(400, bad);
    // what its owner pays for has its own end: MOGA may add to it, not end it
    const pays = !!had.sub && !had.gift && !lapsed(had) && (from === 'active' || from === 'canceling' || from === 'past_due');
    if (b.until && pays) return fail(409, 'its owner pays for it, so it ends with what they paid for; until is for one MOGA gives');
    if (b.until !== undefined && !plan && from !== 'active' && !had.gift) return fail(400, 'until goes with a plan: give plan too');
    // more may be added to the seats paid for, never fewer (theirs to change: hub_org_checkout)
    if (pays && b.seats !== undefined && b.seats < had.sub!.seats) return fail(409, `its owner pays for ${had.sub!.seats} seats: it cannot have fewer`);
    // it stopped because a charge failed, and Waffo may still take it: nobody would then get what they paid for
    if (from === 'suspended' && (plan || b.until) && renews(had.sub))
      return fail(
        409,
        'its owner has a subscription that may still charge them; they cancel it first (their organization, or hub_org_cancel), then give it a plan',
      );
    // a plan MOGA sets by hand pays for its seats as a subscription does: it activates the organization, and taking
    // it away suspends it (org-life.ts)
    const state = plan === undefined ? undefined : moveOrg(from, plan ? 'active' : from === 'pending' ? 'pending' : 'suspended');
    const set: Partial<OrgProfile> = {
      ...(plan !== undefined ? { plan } : {}),
      ...(state ? { state } : {}),
      ...giftSet(had, plan, b.until, pays),
      ...(b.seats !== undefined
        ? { seats: Math.floor(b.seats) }
        : plan && had.seats < ORG_PLANS[plan as OrgPlanName].minSeats
          ? { seats: ORG_PLANS[plan as OrgPlanName].minSeats }
          : {}),
      ...(b.grants ? { grants: b.grants } : {}),
    };
    const answer = await orgAsk(env, id, { op: 'org', expected: had, change: set });
    if (answer.ok !== true) return fail(409, 'organization changed, read it again');
    const o = answer.org;
    if (o) await audit(env, who, 'plan', id, set);
    return o ? json({ id, ...o, state: orgStateOf(o), quota: orgQuota(o) }, 200, 'no-store') : fail(404, 'no such organization');
  }
  if (b.plan !== undefined && !(b.plan in PERSON_PLANS)) return fail(400, `a person's plan is one of ${Object.keys(PERSON_PLANS).join(', ')}`);
  const set: Partial<PlanRecord> = {};
  for (const k of ['plan', 'until', 'trial', 'grants'] as const) if (b[k] !== undefined) (set as Record<string, unknown>)[k] = b[k];
  await planAsk(env, id, set);
  await audit(env, who, 'plan', id, set);
  return json({ id, ...(await planOf(env, id)) }, 200, 'no-store');
}
