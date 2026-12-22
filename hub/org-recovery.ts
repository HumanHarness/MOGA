import type { Env } from './base.ts';
import { DELETING, finishDelete } from './org-delete.ts';
import { auditAsk, orgAsk } from './space.ts';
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

/** See formal/billing/OrgRecovery.tla. Daily, oldest first. Claim before I/O so overlapping runs and slow spaces leave the tail reachable. */
export async function recoverOrgs(env: Env, now = Date.now()) {
  if (!env.WORKOS_API_KEY) return;
  const end = Date.now() + 60_000;
  for (let i = 0; i < 16; i++) {
    const remaining = end - Date.now();
    if (remaining <= 0) break;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let token = 'claim';
    try {
      const timeout = new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => {
            controller.abort();
            reject(new Error('timeout'));
          },
          Math.min(remaining, 10_000),
        );
      });
      const attempt = async () => {
        const row = await env.DB.prepare(
          'UPDATE org_creates SET due = ? WHERE token = (SELECT token FROM org_creates WHERE due <= ? ORDER BY due LIMIT 1) RETURNING token, missing_since',
        )
          .bind(now + DAY, now)
          .first<{ token: string; missing_since: number | null }>();
        if (!row) return false;
        token = row.token;
        controller.signal.throwIfAborted();
        if (token.startsWith(DELETING)) await finishDelete(env, token);
        else await recoverOne(env, now, token, row.missing_since, controller.signal);
        return true;
      };
      if (!(await Promise.race([attempt(), timeout]))) break;
    } catch (error) {
      console.warn(
        'Organization recovery deferred',
        token,
        controller.signal.aborted ? 'timeout' : error instanceof WorkosError ? error.status : 'lookup or storage failure',
      );
    } finally {
      clearTimeout(timer);
    }
  }
}

async function recoverOne(env: Env, now: number, token: string, missing: number | null, signal: AbortSignal) {
  const org = await workos<{ id: string; external_id: string }>(env, '/organizations/external_id/' + encodeURIComponent(token), { signal }).catch(
    async (err: unknown) => {
      signal.throwIfAborted();
      if (!(err instanceof WorkosError && err.status === 404)) throw err;
      // An unseen POST and a completed DELETE can both look absent. Allow a month for visibility.
      if (missing === null) await env.DB.prepare('UPDATE org_creates SET missing_since = ? WHERE token = ?').bind(now, token).run();
      else if (now - missing >= 30 * DAY) await env.DB.prepare('DELETE FROM org_creates WHERE token = ? AND missing_since = ?').bind(token, missing).run();
      return undefined;
    },
  );
  signal.throwIfAborted();
  if (org === undefined) return;
  if (missing !== null) await env.DB.prepare('UPDATE org_creates SET missing_since = NULL WHERE token = ?').bind(token).run();
  if (org.external_id !== token) throw new Error('unexpected organization');
  await identifyOrg(env, token, org.id);
  signal.throwIfAborted();
  const result = await orgAsk(env, org.id, { op: 'org', abandon: true });
  signal.throwIfAborted();
  if (result.org) return finishOrg(env, token);
  if (result.ok !== true) throw new Error('space did not confirm abandonment');
  const audit = await auditAsk(env, 'moga', {
    actor: 'moga',
    asMoga: true,
    at: new Date().toISOString(),
    action: 'org_recovery_delete_attempt',
    target: org.id,
    detail: null,
  });
  signal.throwIfAborted();
  if (!audit.seq) throw new Error('missing audit acknowledgement');
  // 202 only accepts deletion. Keep looking until the organization stays absent.
  await workos(env, '/organizations/' + org.id, { method: 'DELETE', signal });
}
