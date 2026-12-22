// Organizations (docs/decisions/hub.md#organizations): a space several people share. WorkOS keeps the organization, its
// memberships and its invitations (it sends the invitation email, and the invited person accepts through the same
// sign-in); the organization's space (space.ts) keeps its profile (name, owner, seats, quota) and each member's role.
// What an organization owns is a project or a package whose owner is its id (org_…), counted in its space.
// A person's own space keeps which organizations they belong to, read again from WorkOS every few minutes, so checking
// who is asking says what they may act for without asking WorkOS each time.
//
// Roles: owner (one; pays, deletes the organization, hands it on), admin (invites, removes, changes roles and the
// name), member (works on everything the organization owns). Seats: members and open invitations together, as many as
// it pays for; its quota is its seats' storage, pooled, unless MOGA sets another.
//
// Lifecycle (org-life.ts, docs/decisions/hub.md#lifecycle): a new organization is pending, usable by nobody, until its
// owner pays for its seats (at least 1, theirs), by a subscription that renews or a period paid once; unpaid for
// PENDING_DAYS it is deleted. What it may do in each state is org-life.ts's allowed(state, role, act). A person owns
// at most MAX_OWNED organizations, at most MAX_PENDING of them unpaid; their own plan or trial never pays for one.
//
//   GET    /v1/me/orgs                                   the organizations you belong to                  (signed in)
//   POST   /v1/orgs { name, pay?, interval?, months?, seats? }
//                                                        a new organization, you its owner, pending; with
//                                                        pay, the checkout that opens it                   (signed in)
//   GET    /v1/orgs/<id>                                 its profile, state, members, invitations, use     (member)
//   PATCH  /v1/orgs/<id> { name }                                                                          (admin)
//   DELETE /v1/orgs/<id>                                 only once it owns no project and no package; a
//                                                        renewing subscription is canceled first           (owner)
//   POST   /v1/orgs/<id>/checkout { pay?, interval?, months?, seats? }
//                                                        pay for it, renew it or change its seats          (owner)
//   POST   /v1/orgs/<id>/cancel                          its subscription renews no more                   (owner)
//   POST   /v1/orgs/<id>/invitations { email }           invite someone (WorkOS emails them)              (admin)
//   DELETE /v1/orgs/<id>/invitations/<invitation>        take an invitation back                          (admin)
//   PUT    /v1/orgs/<id>/members/<user> { role }         admin or member; owner hands the organization on  (admin; owner)
//   DELETE /v1/orgs/<id>/members/<user>                  remove someone, or leave (yourself)              (admin; anyone)
//   POST   /v1/admin/orgs { owner, name, seats?, plan?, until? }
//                                                        MOGA gives someone (email or user id) an organization
//                                                        that works at once, unpaid, until then or for good  (MOGA)
//   PUT    /v1/admin/orgs/<id> { seats?, quota? }        MOGA changes an organization's seats or quota     (MOGA)
//   GET    /v1/admin/orgs/<id>/ending                    memberships removals have not ended at WorkOS     (MOGA)
//   POST   /v1/admin/orgs/<id>/ending { membership, act } retry one now, or clear it (kept out)       (MOGA)
import { profileOf } from './people.ts';
import { emailKey, fail, governs, json, now, type Env, type Role, type Who } from './base.ts';
import { renews } from './org-pay.ts';
import { billingRoute, cancelOrder, cancelOrg, openOrgCheckout, type OrgBuy } from './billing-pay.ts';
import { listAsk, orgAsk, spaceUsed, type Member, type OrgProfile } from './space.ts';
import type { Ending } from './space-orgs.ts';
import { may, whoIs } from './who.ts';
import { audit } from './audit.ts';
import { ORG_PLANS, orgPlanFault, orgQuota, planOf, planRoute, type OrgPlanName } from './plans.ts';
import { beginOrg, finishOrg, identifyOrg } from './org-recovery.ts';
import {
  endMemberships,
  memberLeft,
  refreshOrgs,
  workos,
  workosEvents,
  workosGone,
  workosList,
  pendingInvitations,
  type Invitation,
  WorkosError,
} from './workos.ts';
import { GRACE_DAYS, MAX_OWNED, MAX_PENDING, PENDING_DAYS, allowed, expired, moveOrg, orgStateOf, type OrgAct } from './org-life.ts';

export const ORG_ID = /^org_[A-Za-z0-9]+$/;
export { orgQuota, planOf };

/** An organization as its members see it: profile, members (with the names they show on the Hub), invitations, use. */
async function view(env: Env, id: string, u: URL) {
  const v = await orgAsk(env, id, { op: 'org' });
  const o = v.org!;
  const members = v.members ?? [];
  const people = new Map<string, { name: string; email: string | null; avatar: string | null }>();
  if (members.length) {
    // each member's profile, from their own space (people.ts)
    const got = await Promise.all(members.map(async (m) => [m.user, await profileOf(env, m.user)] as const));
    for (const [id, r] of got)
      if (r)
        people.set(id, {
          name: r.name,
          email: r.email,
          avatar: r.avatar && /^https?:/.test(r.avatar) ? r.avatar : r.avatar ? `${u.origin}/v1/avatars/${id}` : null,
        });
  }
  const { list: invitations, whole } = await pendingInvitations(env, id);
  const state = orgStateOf(o);
  // while MOGA gives it, what its owner once paid by says nothing of it, unless it may still charge them
  const sub = o.gift && !renews(o.sub) ? null : (o.sub ?? null);
  const at = now();
  const scheduled = sub?.nextSeats ? [sub.nextSeats] : sub?.periods?.filter((p) => p.since > at).map(({ since, seats }) => ({ since, seats }));
  return {
    id,
    name: o.name,
    owner: o.owner,
    state,
    seats: o.seats,
    plan: o.plan ?? null,
    billing: sub
      ? {
          pay: sub.pay,
          interval: sub.pay === 'subscription' ? sub.interval : null,
          seats: sub.seats,
          status: sub.status,
          period_end: sub.periodEnd,
          // paid for another way only once this one is over (billing-pay.ts openOrgCheckout)
          ...(state === 'suspended' && renews(sub) ? { earlier: sub.stopping ? 'canceling' : 'may_charge' } : {}),
          ...(scheduled?.length ? { scheduled } : {}),
        }
      : null,
    ...(o.gift ? { gift: o.gift } : {}),
    ...(state === 'pending' ? { expires: new Date(Date.parse(o.created) + PENDING_DAYS * 86_400_000).toISOString() } : {}),
    ...(state === 'past_due' && sub?.periodEnd ? { suspends: new Date(Date.parse(sub.periodEnd) + GRACE_DAYS * 86_400_000).toISOString() } : {}),
    // the open invitations read: all of them unless invitations_complete is false
    taken: members.length + invitations.length,
    used: await spaceUsed(env, id),
    // what it may keep now: nothing while it is unpaid, suspended or deleted
    quota: allowed(state, 'member', 'write') ? orgQuota(o) : 0,
    created: o.created,
    members: members.map((m: Member) => ({ id: m.user, role: m.role, ...(people.get(m.user) ?? { name: m.user, email: null, avatar: null }) })),
    invitations: invitations.map((i) => ({ id: i.id, email: i.email, expires: i.expires_at ?? null, created: i.created_at ?? null })),
    invitations_complete: whole,
  };
}

/** Whether this person may own one more organization: at most MAX_OWNED that are not deleted, MAX_PENDING unpaid. */
async function mayOwnAnother(env: Env, who: Who): Promise<string | null> {
  let owned = 0;
  let unpaid = 0;
  for (const [id, role] of Object.entries(who.orgs ?? {})) {
    if (role !== 'owner') continue;
    const v = await orgAsk(env, id, { op: 'org' });
    if (!v.org || v.org.owner !== who.id) continue;
    const state = orgStateOf(v.org);
    if (state === 'deleted' || (expired(v.org) && !(await paymentSeen(env, id)))) continue;
    owned++;
    if (state === 'pending') unpaid++;
  }
  if (owned >= MAX_OWNED) return `you own ${owned} organizations, the most one person may; delete one or hand it on first`;
  if (unpaid >= MAX_PENDING) return 'you have an organization waiting to be paid for; pay for it or delete it first';
  return null;
}

/** A new organization, pending, with `owner` its owner and only member: at WorkOS, in its space and in theirs. */
async function make(env: Env, owner: string, name: string, held?: () => Promise<boolean>) {
  const external_id = await beginOrg(env);
  const org = await workos<{ id: string }>(env, '/organizations', { method: 'POST', body: JSON.stringify({ name, external_id }) });
  await identifyOrg(env, external_id, org.id);
  // Discard only this call's new organization, before publishing a Hub profile.
  const discard = () => workos(env, '/organizations/' + encodeURIComponent(org.id), { method: 'DELETE' });
  const lost = async () => {
    await discard();
    return fail(409, 'organization gift claim expired');
  };
  if (held && !(await held())) return lost();
  const m = await workos<{ id: string }>(env, '/user_management/organization_memberships', {
    method: 'POST',
    body: JSON.stringify({ user_id: owner, organization_id: org.id }),
  }).catch(async (error: unknown) => {
    // No Hub profile yet, so the pending-organization sweep cannot find this one.
    await discard();
    throw error;
  });
  if (held && !(await held())) return lost();
  const profile: OrgProfile = { name, owner, seats: 0, quota: null, plan: null, created: now(), state: 'pending', sub: null };
  const saved = await orgAsk(env, org.id, { op: 'org', expected: null, change: profile, firstMembership: m.id });
  if (saved.ok !== true || !saved.org) return fail(409, 'organization creation expired');
  // A lost acknowledgement here is safe: recovery will find the profile.
  await finishOrg(env, external_id).catch(() => undefined);
  await orgAsk(env, owner, { op: 'orgs', add: { org: org.id, role: 'owner', membership: m.id } });
  return { org, profile };
}

/** The id of someone who has signed in to this Hub, by id or by the email they sign in with. */
async function personOf(env: Env, owner: string): Promise<string | null> {
  let id = owner;
  if (owner.includes('@')) {
    const found = await workos<{ data?: { id: string; email?: string }[] }>(env, `/user_management/users?email=${encodeURIComponent(owner)}`);
    id = found.data?.find((x) => x.email?.toLowerCase() === owner.toLowerCase())?.id ?? '';
  }
  return /^user_[A-Za-z0-9_]+$/.test(id) && (await profileOf(env, id)) ? id : null;
}

/** MOGA gives someone an organization (docs/decisions/hub.md#org-gift): made with them its owner and working at once,
 * with no payment, until `until` or for good. Opened last, so one that fails part way is an unpaid organization, deleted
 * after PENDING_DAYS like any other. MOGA decides this one, so how many they own already does not refuse it; one of the
 * same name does, since that is a second try of a gift that went through. */
async function give(env: Env, who: Who, req: Request, u: URL): Promise<Response> {
  const b = (await req.json().catch(() => ({}))) as { owner?: string; name?: string; seats?: number; plan?: string; until?: string | null };
  const name = typeof b?.name === 'string' ? b.name.trim() : '';
  if (!name || name.length > 80) return fail(400, 'an organization is named in 1 to 80 characters');
  const plan = b.plan ?? 'team';
  const bad = orgPlanFault({ plan, until: b.until });
  if (bad) return fail(400, bad);
  const least = ORG_PLANS[plan as OrgPlanName].minSeats;
  const seats = b.seats === undefined ? least : b.seats;
  if (!Number.isInteger(seats) || seats < least || seats > 1000) return fail(400, `seats is a whole number from ${least} to 1000`);
  if (typeof b.owner !== 'string') return fail(400, 'owner is an email or user id');
  const owner = await personOf(env, b.owner.trim());
  if (!owner) return fail(404, 'nobody with that email or id has signed in to this Hub: ask them to sign in to MOGA once, then give it');
  const claim = { name, token: crypto.randomUUID() };
  if (!(await orgAsk(env, owner, { op: 'orgs', giftClaim: claim })).ok) return fail(409, 'already giving them an organization of that name');
  try {
    for (const [id, role] of Object.entries(await refreshOrgs(env, owner))) {
      if (role !== 'owner') continue;
      const o = (await orgAsk(env, id, { op: 'org' })).org;
      if (o && o.name === name && orgStateOf(o) !== 'deleted' && (!expired(o) || (await paymentSeen(env, id))))
        return fail(409, `they already own an organization named ${name} (${id}): set its plan and seats instead (hub_plan)`);
    }
    const held = async () => (await orgAsk(env, owner, { op: 'orgs', giftClaim: { ...claim, check: true } })).ok === true;
    const made = await make(env, owner, name, held);
    if (made instanceof Response) return made;
    // Once published, a later claimant sees the pending organization. Never delete it on an uncertain write.
    if (!(await held())) return fail(409, 'organization gift claim expired');
    const { org, profile } = made;
    const gift = { until: b.until ? new Date(b.until).toISOString() : null };
    const opened = await orgAsk(env, org.id, { op: 'org', expected: profile, change: { plan, seats, gift, state: moveOrg('pending', 'active') } });
    if (opened.ok !== true) return fail(409, 'organization changed while giving it');
    await audit(env, who, 'org_give', org.id, { name, owner, plan, seats, until: gift.until });
    return json(await view(env, org.id, u), 201, 'no-store');
  } finally {
    await orgAsk(env, owner, { op: 'orgs', giftClaim: { ...claim, release: true } });
  }
}

async function create(env: Env, who: Who, req: Request, u: URL): Promise<Response> {
  const b = (await req.json().catch(() => ({}))) as { name?: string } & OrgBuy;
  const name = String(b.name ?? '').trim();
  if (!name || name.length > 80) return fail(400, 'an organization is named in 1 to 80 characters');
  const limit = await mayOwnAnother(env, who);
  if (limit) return fail(409, limit);
  const made = await make(env, who.id, name);
  if (made instanceof Response) return made;
  const { org, profile } = made;
  await audit(env, who, 'org_create', org.id, { name });
  // with a way to pay, the checkout that opens it comes back with it; without one it waits (a checkout later)
  let checkout: unknown = null;
  let note: string | undefined;
  if (b.pay !== undefined || b.interval !== undefined || b.months !== undefined) {
    const r = await openOrgCheckout(env, who, { id: org.id, profile, taken: 1 }, b);
    const body = (await r.json().catch(() => ({}))) as Record<string, unknown>;
    if (r.ok) checkout = body;
    else note = String(body.error ?? 'the checkout did not open; open it again from the organization');
  }
  return json({ ...(await view(env, org.id, u)), checkout, ...(note ? { note } : {}) }, 201, 'no-store');
}

async function paymentReview(env: Env, id: string) {
  return !!(await env.DB.prepare("SELECT 1 FROM billing_test_checkouts WHERE org_id = ? AND status = 'review' LIMIT 1").bind(id).first());
}

/** Whether verified news of a payment for it ever came, even if it could not be applied (WorkOS was down for as long as
 * Waffo retried): a checkout gets its order from the first one. Such an organization is never deleted as unpaid. */
async function paymentSeen(env: Env, id: string) {
  return !!(await env.DB.prepare(
    "SELECT 1 FROM billing_test_checkouts WHERE org_id = ? AND (status = 'review' OR (status = 'pending' AND order_id IS NOT NULL)) LIMIT 1",
  )
    .bind(id)
    .first());
}

async function mine(env: Env, who: Who): Promise<Response> {
  const orgs = await refreshOrgs(env, who.id);
  const out = [];
  for (const [id, role] of Object.entries(orgs)) {
    const v = await orgAsk(env, id, { op: 'org' });
    if (!v.org) continue;
    if (expired(v.org) && !(await paymentSeen(env, id))) {
      // unpaid for PENDING_DAYS: deleted as its owner would (it owns nothing and has nobody else)
      if (v.org.owner === who.id) await teardown(env, who, id, 'expired').catch(() => undefined);
      continue;
    }
    const state = orgStateOf(v.org);
    if (state === 'deleted') continue;
    out.push({
      id,
      name: v.org.name,
      role,
      state,
      plan: v.org.plan ?? null,
      seats: v.org.seats,
      members: v.members?.length ?? 0,
      used: await spaceUsed(env, id),
      quota: allowed(state, 'member', 'write') ? orgQuota(v.org) : 0,
    });
  }
  return json({ orgs: out }, 200, 'no-store');
}

async function invite(env: Env, who: Who, id: string, req: Request, u: URL): Promise<Response> {
  const b = (await req.json().catch(() => ({}))) as { email?: string };
  const email = emailKey(String(b.email ?? ''));
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return fail(400, 'an email address to invite');
  const { revision } = await orgAsk(env, id, { op: 'org' });
  const v = await view(env, id, u);
  if (!allowed(v.state, 'admin', 'invite'))
    return fail(402, v.state === 'pending' ? 'pay for its seats first: an organization opens once paid' : `it is ${v.state}: pay for it again before inviting`);
  if (!v.invitations_complete)
    return fail(409, 'this organization has sent more invitations than the Hub reads at once, so its free seats cannot be counted; ask MOGA');
  if (v.taken >= v.seats) return fail(409, `all ${v.seats} seats are taken (members and open invitations); remove someone or take an invitation back`);
  if (v.invitations.some((i) => emailKey(i.email) === email) || v.members.some((m) => emailKey(m.email) === email))
    return fail(409, `${email} is already here or invited`);
  const token = crypto.randomUUID();
  const claim = await orgAsk(env, id, { op: 'invite', token, revision, invitations: v.invitations.length });
  if (!claim.ok) return fail(409, claim.reason ?? 'Seats changed while inviting. Check open invitations and try again.');
  let back;
  try {
    back = await settleRemoved(env, id, email);
    if (back instanceof Response) return back;
    if (!back)
      await workos(env, '/user_management/invitations', { method: 'POST', body: JSON.stringify({ email, organization_id: id, inviter_user_id: who.id }) });
  } finally {
    await orgAsk(env, id, { op: 'invite', token, release: true });
  }
  if (back) {
    const roster = await refreshOrgs(env, back);
    if (!roster?.[id]) return fail(409, 'Seats changed. Check invitations and free a seat before inviting again.');
    return json({ ...(await view(env, id, u)), rejoined: back }, 200, 'no-store');
  }
  return json(await view(env, id, u), 201, 'no-store');
}

/** Before inviting `email` again: the memberships removals here left at WorkOS (space-orgs.ts ending_memberships, and
 * those MOGA's staff cleared), found for the person whose profile email it is. A membership of theirs left at WorkOS
 * would come back with the invitation beside a new one, and their next read of WorkOS would end it, throwing them out
 * again; so what removals left is ended first, theirs even when WorkOS refused it before. While WorkOS is out of reach
 * the invitation waits (503). One WorkOS refuses to end and still has is taken back instead (settle): the person
 * rejoins with it, as a member, and no invitation is sent (null: invite them; a user id: they rejoined). */
async function settleRemoved(env: Env, id: string, email: string): Promise<Response | string | null> {
  const ask = await orgAsk(env, id, { op: 'ending' });
  const held = ask.held ?? [];
  const kept = ask.kept ?? [];
  const users = [...new Set([...held, ...kept].map((h) => h.user))];
  const emails = await Promise.all(users.map(async (user) => [user, emailKey((await profileOf(env, user))?.email)] as const));
  const theirs = new Set(emails.filter(([, e]) => e === email).map(([user]) => user));
  const still = held.length
    ? (
        await endMemberships(
          env,
          id,
          held.filter((h) => !h.refused || theirs.has(h.user)).map((h) => h.membership),
        )
      ).filter((h) => theirs.has(h.user))
    : [];
  if (still.some((h) => !h.refused))
    return fail(503, `WorkOS has not ended ${email}'s earlier membership of this organization yet; try again in a few minutes`);
  const stuck = [...still, ...kept.filter((k) => theirs.has(k.user))];
  if (!stuck.length) return null;
  // what WorkOS still has of theirs here: the memberships it refuses to end, unless it let one go meanwhile
  const live = new Set<string>();
  for (const user of new Set(stuck.map((h) => h.user))) {
    const q = `user_id=${encodeURIComponent(user)}&organization_id=${encodeURIComponent(id)}`;
    for (const m of await workosList<{ id: string; status: string }>(env, `/user_management/organization_memberships?${q}`))
      if (m.status === 'active') live.add(m.id);
  }
  await orgAsk(env, id, { op: 'ending', settle: stuck.map((h) => h.membership) });
  const rejoined = stuck.find((h) => live.has(h.membership))?.user ?? null;
  return rejoined;
}

async function setRole(env: Env, who: Who, id: string, user: string, req: Request, u: URL): Promise<Response> {
  const b = (await req.json().catch(() => ({}))) as { role?: string };
  const role = b.role as Role;
  if (!['owner', 'admin', 'member'].includes(role)) return fail(400, 'role is owner, admin or member');
  const v = await orgAsk(env, id, { op: 'org' });
  const them = v.members?.find((m) => m.user === user);
  if (!them) return fail(404, 'they are not in this organization');
  const handing = role === 'owner' || them.role === 'owner';
  if (handing) {
    // the organization is handed on by its owner, who stays as an admin
    if (!may(who, id, 'owner')) return fail(403, 'only the owner hands the organization on');
    if (role !== 'owner') return fail(409, 'hand the organization on to someone else first');
    // the new owner's row, the old owner's and the profile in one step of its space: a failure part way leaves it as
    // it was, never with two owners or none; to themselves it changes nothing
    const h = await orgAsk(env, id, { op: 'hand', from: who.id, to: user });
    if (!h.ok) return fail(409, 'they are no longer in this organization, or it is no longer yours to hand on');
    // then each person's own record, with the roster (only an organization the record still has, as below)
    if (h.was) await orgAsk(env, h.was.user, { op: 'orgs', put: { org: id, role: 'admin', membership: h.was.membership } });
    if (user !== who.id) await orgAsk(env, user, { op: 'orgs', put: { org: id, role: 'owner', membership: h.membership ?? null } });
    return json(await view(env, id, u), 200, 'no-store');
  }
  // a change of the row they have: removed since it was read, they stay removed; made the owner since (a hand-on
  // between the read above and this), they stay the owner, and their own record is left as it is
  const set = await orgAsk(env, id, { op: 'member', user, role });
  if (set.owner) return fail(409, 'they own this organization now: only they hand it on');
  if (!set.ok) return fail(404, 'they are not in this organization');
  // the person's own record changes with the roster, not on WorkOS's next read: a lowered role holds while WorkOS is
  // down. Only an organization the record still has: one WorkOS ended is not given back by a role change
  await orgAsk(env, user, { op: 'orgs', put: { org: id, role, membership: set.membership ?? null } });
  return json(await view(env, id, u), 200, 'no-store');
}

async function removeMember(env: Env, who: Who, id: string, user: string, u: URL): Promise<Response> {
  if (user !== who.id && !may(who, id, 'admin')) return fail(403, 'only an admin removes someone else');
  const v = await orgAsk(env, id, { op: 'org' });
  const them = v.members?.find((m) => m.user === user);
  if (!them) return fail(404, 'they are not in this organization');
  if (them.role === 'owner') return fail(409, 'the owner hands the organization on before leaving it');
  // every membership WorkOS has for them here, not only the one the roster remembers: one ended at WorkOS and invited
  // again has a new id, and leaving that one would bring them back on their next read
  const q = `user_id=${encodeURIComponent(user)}&organization_id=${encodeURIComponent(id)}`;
  const held = await workosList<{ id: string }>(env, `/user_management/organization_memberships?${q}`);
  const ended = [...new Set([...(them.membership ? [them.membership] : []), ...held.map((m) => m.id)])];
  // the space decides before WorkOS is told: the roster read above may be older than a hand-on that made them the
  // owner, and the space refuses to remove its owner in the same step that would remove them. A hand-on that comes
  // after this is refused in turn (they are no longer on the roster), so ending their memberships at WorkOS never
  // leaves the organization without its owner
  const off = await orgAsk(env, id, { op: 'member', user, role: null, ended });
  if (off.owner) return fail(409, 'they own this organization now: the owner hands it on before leaving it');
  await orgAsk(env, user, { op: 'orgs', remove: id });
  await memberLeft(env, id, user);
  // last, WorkOS, with any membership an earlier removal here left at WorkOS. The removal is done whatever WorkOS
  // answers: a membership it fails to end stays in the space's list of those still to end, which keeps them off the
  // roster for any read of WorkOS, and is tried again later (endMemberships); it lingers at WorkOS only, holding no seat
  await endMemberships(env, id);
  if (user === who.id) return json({ left: id }, 200, 'no-store');
  // the organization as it is now, unless WorkOS cannot be read for its invitations: the removal stands all the same
  const after = await view(env, id, u).catch((e: unknown) => {
    if (outage(e)) return { id, removed: user };
    throw e;
  });
  return json(after, 200, 'no-store');
}

/** Deletes an organization once it owns nothing. Every step may have been done by an earlier try that failed later
 * (E-C280: WorkOS had deleted it, and the Hub never marked it deleted), so each is safe to repeat: a subscription that
 * still renews is canceled first (nothing is charged again; no refund), open invitations are taken back, every
 * member's WorkOS membership and the organization at WorkOS go (a 404 is gone already), its people let go of it, and
 * an empty owner marks it deleted, so a WorkOS membership left behind does not bring it back. */
async function remove(env: Env, who: Who, id: string): Promise<Response> {
  // its cloud projects are in its space's list (space-projects.ts), its packages in D1
  const listed = (await listAsk(env, id, { op: 'projects' })).count;
  const pkgs = await env.DB.prepare(`SELECT count(*) AS n FROM packages WHERE owner = ?`).bind(id).first<{ n: number }>();
  const owns = { n: listed + Number(pkgs?.n ?? 0) };
  if (owns.n) return fail(409, `it still owns ${owns.n} projects and packages; delete or move them first`);
  const gone = await teardown(env, who, id, 'deleted');
  return gone instanceof Response ? gone : json({ id, deleted: true }, 200, 'no-store');
}

async function teardown(env: Env, who: Who, id: string, why: 'deleted' | 'expired'): Promise<Response | null> {
  const v = await orgAsk(env, id, { op: 'org' });
  const sub = v.org?.sub ?? null;
  if (sub?.orderId && renews(sub)) {
    const r = await cancelOrder(env, sub.orderId);
    if (!r.ok && r.status !== 503) return fail(502, `its subscription could not be canceled (${r.message}); try again`);
  }
  const members = v.members ?? [];
  // what can be read of them: the organization goes at WorkOS below, and its invitations with it
  const invitations = await pendingInvitations(env, id).then(
    (r) => r.list,
    () => [] as Invitation[],
  );
  for (const i of invitations) await workos(env, `/user_management/invitations/${encodeURIComponent(i.id)}/revoke`, { method: 'POST' }).catch(() => undefined);
  for (const m of members) if (m.membership) await workosGone(env, `/user_management/organization_memberships/${m.membership}`);
  await workosGone(env, `/organizations/${id}`);
  for (const m of members) await orgAsk(env, id, { op: 'member', user: m.user, role: null, deleting: true });
  await orgAsk(env, id, { op: 'org', set: { owner: '', state: 'deleted', deleted: now() } });
  for (const m of members) if (m.user !== who.id) await refreshOrgs(env, m.user).catch(() => undefined);
  await refreshOrgs(env, who.id).catch(() => undefined);
  await audit(env, who, why === 'expired' ? 'org_expire' : 'org_delete', id, {
    name: v.org?.name ?? null,
    members: members.length,
    invitations: invitations.length,
  });
  return null;
}

/** GET and POST /v1/admin/orgs/<id>/ending { membership, act: retry | clear } (MOGA): the memberships removals from
 * the organization have not ended at WorkOS yet (held) and those staff cleared (kept). retry asks WorkOS to end one
 * now, refused before or not: result ended (it left the list), refused (WorkOS refuses it again) or failing (an
 * outage; tried again later as before). clear stops trying it: result cleared, its person kept out all the same
 * until an admin invites them again. A membership not held answers 404, result not_held. Audited (org_ending). */
async function endingRoute(env: Env, who: Who, id: string, req: Request): Promise<Response> {
  if (req.method === 'GET') {
    const r = await orgAsk(env, id, { op: 'ending' });
    return json({ id, held: r.held ?? [], kept: r.kept ?? [] }, 200, 'no-store');
  }
  if (req.method !== 'POST') return fail(405, 'not a method this route answers');
  const b = (await req.json().catch(() => ({}))) as { membership?: string; act?: string };
  const membership = String(b.membership ?? '');
  if (!membership || (b.act !== 'retry' && b.act !== 'clear')) return fail(400, 'a membership, and act retry or clear');
  const before = (await orgAsk(env, id, { op: 'ending' })).held?.find((h) => h.membership === membership);
  if (!before) return json({ error: `${membership} is not a membership this organization still has to end`, result: 'not_held' }, 404, 'no-store');
  let result: 'ended' | 'refused' | 'failing' | 'cleared';
  let held: Ending[];
  if (b.act === 'clear') {
    const r = await orgAsk(env, id, { op: 'ending', clear: membership });
    result = 'cleared';
    held = r.held ?? [];
  } else {
    held = await endMemberships(env, id, [membership]);
    const now = held.find((h) => h.membership === membership);
    result = !now ? 'ended' : now.refused ? 'refused' : 'failing';
  }
  const after = held.find((h) => h.membership === membership);
  await audit(env, who, 'org_ending', id, { membership, user: before.user, act: b.act, result });
  return json({ id, membership, user: before.user, result, ...(after ? { error: after.error, tries: after.tries } : {}), held }, 200, 'no-store');
}

/** WorkOS down or out of reach (its 5xx, or no answer: fetch itself failed, a TypeError), as against a refusal of
 * what was asked or a fault of the Hub's own, which fails as any other error here does. */
const outage = (e: unknown) => e instanceof TypeError || (e instanceof WorkosError && e.status >= 500);

/** An owner's own say over what their organization pays: what the state allows, else why not. */
function owns(who: Who, id: string, state: Parameters<typeof allowed>[0], act: OrgAct): string | null {
  if (!may(who, id, 'owner')) return 'only the owner pays for the organization';
  return allowed(state, 'owner', act) ? null : `it is ${state}`;
}

export async function orgRoute(req: Request, env: Env, u: URL): Promise<Response | null> {
  const p = u.pathname;
  if (p === '/v1/workos/events') return workosEvents(req, env);
  // Waffo Pancake Test Mode billing (checkout + test webhook)
  const bill = await billingRoute(req, env, u);
  if (bill) return bill;
  // a person's or an organization's plan, as MOGA (later billing) sets it
  if (p.startsWith('/v1/admin/plans/')) return planRoute(req, env, u);
  const admin = /^\/v1\/admin\/orgs\/([^/]+)$/.exec(p);
  const ending = /^\/v1\/admin\/orgs\/(org_[A-Za-z0-9]+)\/ending$/.exec(p);
  if (!(p === '/v1/me/orgs' || p.startsWith('/v1/orgs') || p === '/v1/admin/orgs' || admin || ending)) return null;
  const who = await whoIs(req, env);
  if (!who) return fail(401, 'sign in first');
  if (!env.WORKOS_API_KEY || !env.SPACES) return fail(503, 'organizations are not set up on this hub');
  if (p === '/v1/admin/orgs') {
    if (!governs(who)) return fail(403, 'only MOGA gives an organization');
    return req.method === 'POST' ? give(env, who, req, u) : fail(405, 'not a method this route answers');
  }
  if (ending) {
    if (!governs(who)) return fail(403, "only MOGA retries or clears an organization's removals");
    return endingRoute(env, who, ending[1]!, req);
  }
  if (admin) {
    if (!governs(who)) return fail(403, "only MOGA changes an organization's seats or quota");
    const b = (await req.json().catch(() => ({}))) as { seats?: number; quota?: number | null };
    const set: Partial<OrgProfile> = {};
    if (b.seats !== undefined) set.seats = Math.max(1, Math.floor(Number(b.seats)));
    if (b.quota !== undefined) set.quota = b.quota === null ? null : Math.max(0, Number(b.quota));
    await orgAsk(env, admin[1]!, { op: 'org', set });
    await audit(env, who, 'seats', admin[1]!, set);
    return json(await view(env, admin[1]!, u), 200, 'no-store');
  }
  if (p === '/v1/me/orgs' && req.method === 'GET') return mine(env, who);
  if (p === '/v1/orgs' && req.method === 'POST') return create(env, who, req, u);
  const m = /^\/v1\/orgs\/(org_[A-Za-z0-9]+)(?:\/(invitations|members|checkout|cancel)(?:\/([^/]+))?)?$/.exec(p);
  if (!m) return fail(404, 'no such route');
  const [, id, part, sub] = m as unknown as [string, string, string | undefined, string | undefined];
  if (!may(who, id)) return fail(404, 'no such organization');
  if (!part) {
    if (req.method === 'GET') {
      const org = await view(env, id, u);
      const review = org.owner === who.id && (await paymentReview(env, id));
      return json(review ? { ...org, payment_review: true } : org, 200, 'no-store');
    }
    if (req.method === 'PATCH') {
      if (!may(who, id, 'admin')) return fail(403, 'only an admin renames the organization');
      const name = String(((await req.json().catch(() => ({}))) as { name?: string }).name ?? '').trim();
      if (!name || name.length > 80) return fail(400, 'an organization is named in 1 to 80 characters');
      await workos(env, `/organizations/${id}`, { method: 'PUT', body: JSON.stringify({ name }) });
      await orgAsk(env, id, { op: 'org', set: { name } });
      return json(await view(env, id, u), 200, 'no-store');
    }
    if (req.method === 'DELETE') return may(who, id, 'owner') ? remove(env, who, id) : fail(403, 'only the owner deletes the organization');
  }
  if ((part === 'checkout' || part === 'cancel') && !sub) {
    if (req.method !== 'POST') return fail(405, 'not a method this route answers');
    const v = await orgAsk(env, id, { op: 'org' });
    if (!v.org) return fail(404, 'no such organization');
    const no = owns(who, id, orgStateOf(v.org), 'billing');
    if (no) return fail(403, no);
    if (part === 'cancel') return cancelOrg(env, id, v.org);
    const body = (await req.json().catch(() => ({}))) as OrgBuy;
    // the least seats it may pay for counts every open invitation: a count from part of them, or none while WorkOS
    // is down, would let it pay for fewer seats than are taken
    const open = await pendingInvitations(env, id).catch((e: unknown) => {
      if (outage(e)) return null;
      throw e;
    });
    if (!open) return fail(503, 'its open invitations cannot be read from WorkOS now, so its seats cannot be counted; try again');
    if (!open.whole) return fail(409, 'this organization has sent more invitations than the Hub reads at once, so its seats cannot be counted; ask MOGA');
    const latest = await orgAsk(env, id, { op: 'org' });
    if (latest.revision !== v.revision || latest.inviting || JSON.stringify(latest.org) !== JSON.stringify(v.org))
      return fail(409, 'Seats or invitations changed. Check the organization and try again.');
    const taken = (latest.members?.length ?? 0) + open.list.length;
    return openOrgCheckout(env, who, { id, profile: v.org, taken }, body);
  }
  if (part === 'invitations') {
    if (!may(who, id, 'admin')) return fail(403, 'only an admin invites');
    if (!sub && req.method === 'POST') return invite(env, who, id, req, u);
    if (sub && req.method === 'DELETE') {
      // this one alone, not the list: an organization's invitations only grow
      const one = await workos<Invitation & { organization_id?: string }>(env, `/user_management/invitations/${encodeURIComponent(sub)}`).catch(
        (e: unknown) => {
          if (e instanceof WorkosError && e.status === 404) return null;
          throw e;
        },
      );
      if (!one || one.organization_id !== id || one.state !== 'pending') return fail(404, 'no such invitation');
      await workos(env, `/user_management/invitations/${encodeURIComponent(sub)}/revoke`, { method: 'POST' });
      return json(await view(env, id, u), 200, 'no-store');
    }
  }
  if (part === 'members' && sub) {
    if (req.method === 'PUT') return may(who, id, 'admin') ? setRole(env, who, id, sub, req, u) : fail(403, 'only an admin changes roles');
    if (req.method === 'DELETE') return removeMember(env, who, id, sub, u);
  }
  return fail(405, 'not a method this route answers');
}
