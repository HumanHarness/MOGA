import type { Env } from './base.ts';
import { orgAsk } from './space.ts';
import { workos, WorkosError } from './workos.ts';

const DAY = 86_400_000;

export async function beginOrg(env: Env) {
  const token = 'moga-' + crypto.randomUUID();
  await env.DB.prepare('INSERT INTO org_creates(token, due) VALUES (?, ?)')
    .bind(token, Date.now() + DAY)
    .run();
  return token;
}

export async function identifyOrg(env: Env, token: string, id: string) {
  if (!/^org_[A-Za-z0-9_]+$/.test(id)) throw new Error('invalid organization id');
  const bound = await env.DB.prepare('UPDATE org_creates SET org = ? WHERE token = ? AND (org IS NULL OR org = ?) RETURNING org').bind(id, token, id).first();
  if (!bound) throw new Error('organization creation no longer matches');
}

export async function finishOrg(env: Env, token: string) {
  await env.DB.prepare('DELETE FROM org_creates WHERE token = ?').bind(token).run();
}

/** Daily, oldest first. Move each attempt back before I/O so a broken lookup cannot starve later rows. */
export async function recoverOrgs(env: Env, now = Date.now()) {
  if (!env.WORKOS_API_KEY) return;
  const rows = await env.DB.prepare('SELECT token, missing_since FROM org_creates WHERE due <= ? ORDER BY due LIMIT 16')
    .bind(now)
    .all<{ token: string; missing_since: number | null }>();
  for (const { token, missing_since } of rows.results) {
    await env.DB.prepare('UPDATE org_creates SET due = ? WHERE token = ?')
      .bind(now + DAY, token)
      .run();
    try {
      const org = await workos<{ id: string; external_id: string }>(env, '/organizations/external_id/' + encodeURIComponent(token), {
        signal: AbortSignal.timeout(10_000),
      }).catch(async (err: unknown) => {
        if (!(err instanceof WorkosError && err.status === 404)) throw err;
        // An unseen POST and a completed DELETE can both look absent. Allow a month for visibility.
        if (missing_since === null) await env.DB.prepare('UPDATE org_creates SET missing_since = ? WHERE token = ?').bind(now, token).run();
        else if (now - missing_since >= 30 * DAY)
          await env.DB.prepare('DELETE FROM org_creates WHERE token = ? AND missing_since = ?').bind(token, missing_since).run();
        return null;
      });
      if (!org) continue;
      if (missing_since !== null) await env.DB.prepare('UPDATE org_creates SET missing_since = NULL WHERE token = ?').bind(token).run();
      if (org.external_id !== token) throw new Error('unexpected organization');
      await identifyOrg(env, token, org.id);
      const result = await orgAsk(env, org.id, { op: 'org', abandon: true });
      if (result.org) await finishOrg(env, token);
      else if (result.ok === true)
        // 202 only accepts deletion. Keep looking until the organization stays absent.
        await workos(env, '/organizations/' + org.id, { method: 'DELETE', signal: AbortSignal.timeout(10_000) });
    } catch {
      console.warn('Organization recovery deferred', token);
    }
  }
}
