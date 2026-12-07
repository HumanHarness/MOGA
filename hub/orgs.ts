// Organizations (docs/decisions/hub.md#organizations): a space several people share. WorkOS keeps the organization, its
// memberships and its invitations (it sends the invitation email, and the invited person accepts through the same
// sign-in); the organization's space (space.ts) keeps its profile (name, owner, seats, quota) and each member's role.
// What an organization owns is a project or a package whose owner is its id (org_…), counted in its space.
// A person's own space keeps which organizations they belong to, read again from WorkOS every few minutes, so checking
// who is asking says what they may act for without asking WorkOS each time.
//
// Roles: owner (one; deletes the organization, hands it on), admin (invites, removes, changes roles and the name),
// member (works on everything the organization owns). Seats: members and open invitations together, as many as its plan
// pays for (plans.ts: none is free; a new organization has no seats to invite into until it is on Team or Enterprise);
// its quota is its seats' storage, pooled, unless MOGA sets another.
//
//   GET    /v1/me/orgs                                   the organizations you belong to                  (signed in)
//   POST   /v1/orgs { name }                             a new organization, you its owner                (signed in)
//   GET    /v1/orgs/<id>                                 its profile, members, open invitations, use      (member)
//   PATCH  /v1/orgs/<id> { name }                                                                          (admin)
//   DELETE /v1/orgs/<id>                                 only once it owns no project and no package       (owner)
//   POST   /v1/orgs/<id>/invitations { email }           invite someone (WorkOS emails them)              (admin)
//   DELETE /v1/orgs/<id>/invitations/<invitation>        take an invitation back                          (admin)
//   PUT    /v1/orgs/<id>/members/<user> { role }         admin or member; owner hands the organization on  (admin; owner)
//   DELETE /v1/orgs/<id>/members/<user>                  remove someone, or leave (yourself)              (admin; anyone)
//   PUT    /v1/admin/orgs/<id> { seats?, quota? }        MOGA changes an organization's seats or quota     (MOGA)
import { fail, governs, json, now, type Env, type Role, type Who } from './base.ts';
import { billingRoute } from './billing.ts';
import { orgAsk, spaceUsed, type Member, type OrgProfile } from './space.ts';
import { may, whoIs } from './who.ts';
import { audit } from './audit.ts';
import { orgQuota, planOf, planRoute } from './plans.ts';
import { refreshOrgs, workos, workosEvents, workosGone } from './workos.ts';

export const ORG_ID = /^org_[A-Za-z0-9]+$/;
export { orgQuota, planOf };

type Invitation = { id: string; email: string; state: string; expires_at?: string; created_at?: string };

async function pendingInvitations(env: Env, org: string): Promise<Invitation[]> {
  const { data } = await workos<{ data: Invitation[] }>(env, `/user_management/invitations?organization_id=${encodeURIComponent(org)}&limit=100`);
  return data.filter((i) => i.state === 'pending');
}

/** An organization as its members see it: profile, members (with the names they show on the Hub), invitations, use. */
async function view(env: Env, id: string, u: URL) {
  const v = await orgAsk(env, id, { op: 'org' });
  const o = v.org!;
  const members = v.members ?? [];
  const people = new Map<string, { name: string; email: string | null; avatar: string | null }>();
  if (members.length) {
    const { results } = await env.DB.prepare(`SELECT id, name, email, avatar FROM users WHERE id IN (${members.map(() => '?').join(',')})`)
      .bind(...members.map((m) => m.user))
      .all<{ id: string; name: string; email: string | null; avatar: string | null }>();
    for (const r of results)
      people.set(r.id, {
        name: r.name,
        email: r.email,
        avatar: r.avatar && /^https?:/.test(r.avatar) ? r.avatar : r.avatar ? `${u.origin}/v1/avatars/${r.id}` : null,
      });
  }
  const invitations = await pendingInvitations(env, id);
  return {
    id,
    name: o.name,
    owner: o.owner,
    seats: o.seats,
    plan: o.plan ?? null,
    taken: members.length + invitations.length,
    used: await spaceUsed(env, id),
    quota: orgQuota(o),
    created: o.created,
    members: members.map((m: Member) => ({ id: m.user, role: m.role, ...(people.get(m.user) ?? { name: m.user, email: null, avatar: null }) })),
    invitations: invitations.map((i) => ({ id: i.id, email: i.email, expires: i.expires_at ?? null, created: i.created_at ?? null })),
  };
}

async function create(env: Env, who: Who, req: Request, u: URL): Promise<Response> {
  const b = (await req.json().catch(() => ({}))) as { name?: string };
  const name = String(b.name ?? '').trim();
  if (!name || name.length > 80) return fail(400, 'an organization is named in 1 to 80 characters');
  const org = await workos<{ id: string }>(env, '/organizations', { method: 'POST', body: JSON.stringify({ name }) });
  const m = await workos<{ id: string }>(env, '/user_management/organization_memberships', {
    method: 'POST',
    body: JSON.stringify({ user_id: who.id, organization_id: org.id }),
  });
  await orgAsk(env, org.id, { op: 'org', set: { name, owner: who.id, seats: 0, quota: null, plan: null, created: now() } });
  await orgAsk(env, org.id, { op: 'member', user: who.id, role: 'owner', membership: m.id });
  await orgAsk(env, who.id, { op: 'orgs', set: { ...who.orgs, [org.id]: 'owner' } });
  return json(await view(env, org.id, u), 201, 'no-store');
}

async function mine(env: Env, who: Who): Promise<Response> {
  const orgs = await refreshOrgs(env, who.id);
  const out = [];
  for (const [id, role] of Object.entries(orgs)) {
    const v = await orgAsk(env, id, { op: 'org' });
    if (!v.org) continue;
    out.push({
      id,
      name: v.org.name,
      role,
      plan: v.org.plan ?? null,
      seats: v.org.seats,
      members: v.members?.length ?? 0,
      used: await spaceUsed(env, id),
      quota: orgQuota(v.org),
    });
  }
  return json({ orgs: out }, 200, 'no-store');
}

async function invite(env: Env, who: Who, id: string, req: Request, u: URL): Promise<Response> {
  const b = (await req.json().catch(() => ({}))) as { email?: string };
  const email = String(b.email ?? '')
    .trim()
    .toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return fail(400, 'an email address to invite');
  const v = await view(env, id, u);
  if (!v.plan) return fail(402, 'an organization pays by the seat: subscribe it to Team (2 seats or more) before inviting');
  if (v.taken >= v.seats) return fail(409, `all ${v.seats} seats are taken (members and open invitations); remove someone or take an invitation back`);
  if (v.invitations.some((i) => i.email === email) || v.members.some((m) => m.email?.toLowerCase() === email))
    return fail(409, `${email} is already here or invited`);
  await workos(env, '/user_management/invitations', { method: 'POST', body: JSON.stringify({ email, organization_id: id, inviter_user_id: who.id }) });
  return json(await view(env, id, u), 201, 'no-store');
}

async function setRole(env: Env, who: Who, id: string, user: string, req: Request, u: URL): Promise<Response> {
  const b = (await req.json().catch(() => ({}))) as { role?: string };
  const role = b.role as Role;
  if (!['owner', 'admin', 'member'].includes(role)) return fail(400, 'role is owner, admin or member');
  const v = await orgAsk(env, id, { op: 'org' });
  const them = v.members?.find((m) => m.user === user);
  if (!them) return fail(404, 'they are not in this organization');
  if (role === 'owner' || them.role === 'owner') {
    // the organization is handed on by its owner, who stays as an admin
    if (!may(who, id, 'owner')) return fail(403, 'only the owner hands the organization on');
    if (role !== 'owner') return fail(409, 'hand the organization on to someone else first');
    await orgAsk(env, id, { op: 'member', user: v.org!.owner, role: 'admin' });
    await orgAsk(env, id, { op: 'org', set: { owner: user } });
    await refreshOrgs(env, v.org!.owner).catch(() => undefined);
  }
  await orgAsk(env, id, { op: 'member', user, role });
  await refreshOrgs(env, user).catch(() => undefined);
  return json(await view(env, id, u), 200, 'no-store');
}

async function removeMember(env: Env, who: Who, id: string, user: string, u: URL): Promise<Response> {
  if (user !== who.id && !may(who, id, 'admin')) return fail(403, 'only an admin removes someone else');
  const v = await orgAsk(env, id, { op: 'org' });
  const them = v.members?.find((m) => m.user === user);
  if (!them) return fail(404, 'they are not in this organization');
  if (them.role === 'owner') return fail(409, 'the owner hands the organization on before leaving it');
  if (them.membership) await workosGone(env, `/user_management/organization_memberships/${them.membership}`);
  await orgAsk(env, id, { op: 'member', user, role: null });
  await refreshOrgs(env, user).catch(() => undefined);
  return json(user === who.id ? { left: id } : await view(env, id, u), 200, 'no-store');
}

/** Deletes an organization once it owns nothing. Every step may have been done by an earlier try that failed later
 * (E-C280: WorkOS had deleted it, and the Hub never marked it deleted), so each is safe to repeat: open invitations
 * are taken back, every member's WorkOS membership and the organization at WorkOS go (a 404 is gone already), its
 * people let go of it, and an empty owner marks it deleted, so a WorkOS membership left behind does not bring it back. */
async function remove(env: Env, who: Who, id: string): Promise<Response> {
  const owns = await env.DB.prepare(`SELECT (SELECT count(*) FROM projects WHERE owner = ?) + (SELECT count(*) FROM packages WHERE owner = ?) AS n`)
    .bind(id, id)
    .first<{ n: number }>();
  if (owns?.n) return fail(409, `it still owns ${owns.n} projects and packages; delete or move them first`);
  const v = await orgAsk(env, id, { op: 'org' });
  const members = v.members ?? [];
  const invitations = await pendingInvitations(env, id).catch(() => [] as Invitation[]);
  for (const i of invitations) await workos(env, `/user_management/invitations/${encodeURIComponent(i.id)}/revoke`, { method: 'POST' }).catch(() => undefined);
  for (const m of members) if (m.membership) await workosGone(env, `/user_management/organization_memberships/${m.membership}`);
  await workosGone(env, `/organizations/${id}`);
  for (const m of members) await orgAsk(env, id, { op: 'member', user: m.user, role: null });
  await orgAsk(env, id, { op: 'org', set: { owner: '' } });
  for (const m of members) await refreshOrgs(env, m.user).catch(() => undefined);
  await refreshOrgs(env, who.id).catch(() => undefined);
  await audit(env, who, 'org_delete', id, { name: v.org?.name ?? null, members: members.length, invitations: invitations.length });
  return json({ id, deleted: true }, 200, 'no-store');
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
  if (!(p === '/v1/me/orgs' || p.startsWith('/v1/orgs') || admin)) return null;
  const who = await whoIs(req, env);
  if (!who) return fail(401, 'sign in first');
  if (!env.WORKOS_API_KEY || !env.SPACES) return fail(503, 'organizations are not set up on this hub');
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
  const m = /^\/v1\/orgs\/(org_[A-Za-z0-9]+)(?:\/(invitations|members)(?:\/([^/]+))?)?$/.exec(p);
  if (!m) return fail(404, 'no such route');
  const [, id, part, sub] = m as unknown as [string, string, string | undefined, string | undefined];
  if (!may(who, id)) return fail(404, 'no such organization');
  if (!part) {
    if (req.method === 'GET') return json(await view(env, id, u), 200, 'no-store');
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
  if (part === 'invitations') {
    if (!may(who, id, 'admin')) return fail(403, 'only an admin invites');
    if (!sub && req.method === 'POST') return invite(env, who, id, req, u);
    if (sub && req.method === 'DELETE') {
      if (!(await pendingInvitations(env, id)).some((i) => i.id === sub)) return fail(404, 'no such invitation');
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
