// Who actually did what MOGA does (migration 0015): a staff member acting as MOGA is MOGA to every rule (who.ts), and
// this keeps their own id beside each publish, take-down, review, trust, plan or move, as WorkOS keeps who holds the
// role. MOGA's admin token is the break-glass entry and is recorded as 'moga'.
import { fail, governs, json, now, type Env, type Who } from './base.ts';
import { whoIs } from './who.ts';
import { auditAsk } from './space.ts';

/** The person behind `who`: themselves, the staff member acting as MOGA, or 'moga' for the admin token. */
export const actorOf = (who: Who) => who.by ?? who.id;

/** Records one action by MOGA or by someone who runs the Hub; anyone else's own actions are not audited. `everyone`
 * records anyone's action too: what opens a project to the public (shares.ts) is always kept. The record is kept in
 * the space of whoever acted (space-audit.ts), which copies it to D1's global trail a moment later: the action never
 * waits on D1. It runs after the action is done, so a record that cannot be kept is logged, not failed. */
export async function audit(env: Env, who: Who, action: string, target: string, detail?: Record<string, unknown>, everyone = false) {
  if (!everyone && !governs(who)) return;
  const actor = actorOf(who);
  await auditAsk(env, actor, { at: now(), actor, asMoga: !!who.admin, action, target, detail: detail ?? null }).catch((e: unknown) =>
    console.error('audit', action, target, e),
  );
}

/** GET /v1/admin/audit[?actor=&target=&limit=&offset=] (MOGA and staff): newest first, a few seconds behind the
 * spaces. null for any other request. */
export async function auditRoute(req: Request, env: Env, u: URL): Promise<Response | null> {
  if (u.pathname !== '/v1/admin/audit') return null;
  if (req.method !== 'GET') return fail(405, 'method not allowed');
  if (!governs(await whoIs(req, env))) return fail(403, 'only MOGA reads the audit trail');
  const limit = Math.min(200, Math.max(1, Number(u.searchParams.get('limit')) || 50));
  const offset = Math.max(0, Number(u.searchParams.get('offset')) || 0);
  const actor = u.searchParams.get('actor') ?? '';
  const target = u.searchParams.get('target') ?? '';
  const { results } = await env.DB.prepare(
    `SELECT at, actor, as_moga, action, target, detail FROM audit WHERE (? = '' OR actor = ?) AND (? = '' OR target = ?) ORDER BY at DESC, id DESC LIMIT ? OFFSET ?`,
  )
    .bind(actor, actor, target, target, limit, offset)
    .all<{ at: string; actor: string; as_moga: number; action: string; target: string; detail: string | null }>();
  return json(
    {
      audit: results.map((r) => ({
        at: r.at,
        actor: r.actor,
        as: r.as_moga ? 'moga' : 'self',
        action: r.action,
        target: r.target,
        ...(r.detail ? { detail: JSON.parse(r.detail) } : {}),
      })),
    },
    200,
    'no-store',
  );
}
