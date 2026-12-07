// Who is asking the Hub: MOGA itself (its admin token, the break-glass entry, or a person who runs the Hub asking to act
// as MOGA with x-moga-as: moga), someone signed in (a session token, checked in their own space, which also says the
// organizations they belong to), or nobody; and what they may act for.
import { fail, hex, type Env, type Role, type Who } from './base.ts';
import { session } from './space.ts';
import { fresh } from './workos.ts';

/** Whether `who` may act for what `owner` owns: their own, an organization's they belong to (with at least `least`'s
 * role), or anything for MOGA. */
export function may(who: Who | null, owner: string | null | undefined, least: Role = 'member'): boolean {
  if (!who || !owner) return !!who?.admin;
  if (who.admin || owner === who.id) return true;
  const role = who.orgs?.[owner];
  return !!role && RANK[role] >= RANK[least];
}
const RANK: Record<Role, number> = { member: 0, admin: 1, owner: 2 };

/** The space a new project or package goes to: x-moga-space (an organization's id), else the person's own. */
export const spaceOf = (req: Request, who: Who) => req.headers.get('x-moga-space') || who.id;

/** A session token: `mh_<user id>.<secret>` names whose space keeps it; an older one (`mh_<secret>`) is in D1. */
export const SESSION = /^mh_(user_[A-Za-z0-9]+)\.[0-9a-f]{64}$/;

/** The header a signed-in request carries to act as MOGA; only staff may (asMogaRefused). */
export const AS_MOGA = 'x-moga-as';
const asksMoga = (req: Request) => req.headers.get(AS_MOGA)?.toLowerCase() === 'moga';

/** Who is asking: MOGA itself (its admin token, or staff acting as MOGA: then `by` is their id), someone signed in (a
 * session token), or nobody. A session is checked in its person's own space (space.ts), so asking reads no D1. */
export async function whoIs(req: Request, env: Env): Promise<Who | null> {
  const who = await signedIn(req, env);
  return who && !who.admin && who.staff && asksMoga(req) ? { id: 'moga', admin: true, by: who.id } : who;
}

/** The refusal of a request that asks to act as MOGA (x-moga-as) from someone who may not: nobody signed in, or someone
 * who does not run the Hub. null when it may go on (no such header, the admin token, or staff). */
export async function asMogaRefused(req: Request, env: Env): Promise<Response | null> {
  const as = req.headers.get(AS_MOGA);
  if (as === null) return null;
  if (as.toLowerCase() !== 'moga') return fail(400, `${AS_MOGA} is moga, or left out to act as yourself`);
  const who = await whoIs(req, env);
  if (!who) return fail(401, 'sign in first (hub_sign_in) to act as MOGA');
  return who.admin ? null : fail(403, "only a person who runs the Hub (org-moga-admin in MOGA's WorkOS organization) acts as MOGA");
}

async function signedIn(req: Request, env: Env): Promise<Who | null> {
  const auth = req.headers.get('authorization') ?? '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
  if (!token) return null;
  if (env.HUB_ADMIN_TOKEN && token === env.HUB_ADMIN_TOKEN) return { id: 'moga', admin: true };
  const h = await hex(token);
  const user = SESSION.exec(token)?.[1];
  if (user && env.SPACES) {
    const s = await session(env, user, 'session', h);
    if (!s.ok) return null;
    const f = await fresh(env, user, { orgs: s.orgs ?? {}, staff: !!s.staff }, s.orgsAt ?? null);
    return { id: user, admin: false, orgs: f.orgs, ...(f.staff ? { staff: true } : {}), session: h.slice(0, 32) };
  }
  // a session from before spaces kept them: read in D1 until its person signs in again
  const s = await env.DB.prepare(`SELECT user_id FROM sessions WHERE token_hash = ?`).bind(h).first<{ user_id: string }>();
  return s ? { id: s.user_id, admin: false, session: h.slice(0, 32) } : null;
}
