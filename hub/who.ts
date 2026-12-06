// Who is asking the Hub: MOGA itself (its admin token), someone signed in (a session token, checked in their own space,
// which also says the organizations they belong to), or nobody; and what they may act for.
import { hex, type Env, type Role, type Who } from './base.ts';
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

/** Who is asking: MOGA itself (its admin token), someone signed in (a session token), or nobody. A session is checked
 * in its person's own space (space.ts), so asking reads no D1. */
export async function whoIs(req: Request, env: Env): Promise<Who | null> {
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
    return { id: user, admin: false, orgs: f.orgs, ...(f.staff ? { staff: true } : {}) };
  }
  // a session from before spaces kept them: read in D1 until its person signs in again
  const s = await env.DB.prepare(`SELECT user_id FROM sessions WHERE token_hash = ?`).bind(h).first<{ user_id: string }>();
  return s ? { id: s.user_id, admin: false } : null;
}
