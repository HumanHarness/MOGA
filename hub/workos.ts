// What the Hub asks WorkOS beyond signing in (worker.ts): organizations, their memberships and invitations, with the
// Hub's key (WORKOS_API_KEY); and a person's organizations, read from WorkOS and kept in their space (orgs.ts).
import { type Env, type Role } from './base.ts';
import { orgAsk } from './space.ts';

/** How long a person's organizations are trusted before they are read from WorkOS again. */
const STALE_MS = 10 * 60_000;

/** Calls WorkOS's API with the Hub's key; null when the Hub has none (organizations are then not available). */
export async function workos<T>(env: Env, path: string, init: RequestInit = {}): Promise<T> {
  const base = (env.WORKOS_API ?? 'https://api.workos.com').replace(/\/$/, '');
  const r = await fetch(`${base}${path}`, {
    ...init,
    headers: { authorization: `Bearer ${env.WORKOS_API_KEY}`, 'content-type': 'application/json', ...(init.headers as Record<string, string>) },
  });
  const text = await r.text();
  const b = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  if (!r.ok) throw new Error(`WorkOS: ${String(b.message ?? b.error_description ?? b.error ?? r.status)}`);
  return b as T;
}

/** A person's organizations: what their space says, read again from WorkOS when it is older than STALE_MS. */
export async function freshOrgs(env: Env, user: string, orgs: Record<string, Role>, at: string | null): Promise<Record<string, Role>> {
  if (!env.WORKOS_API_KEY || (at && Date.now() - Date.parse(at) < STALE_MS)) return orgs;
  return refreshOrgs(env, user).catch(() => orgs);
}

/** Reads a person's memberships from WorkOS (an invitation they accepted is one), takes each role from its
 * organization's space, and keeps them in the person's space. */
export async function refreshOrgs(env: Env, user: string): Promise<Record<string, Role>> {
  const { data } = await workos<{ data: { id: string; organization_id: string; status: string }[] }>(
    env,
    `/user_management/organization_memberships?user_id=${encodeURIComponent(user)}&limit=100`,
  );
  const out: Record<string, Role> = {};
  for (const m of data) {
    const view = await orgAsk(env, m.organization_id, { op: 'org' });
    // an organization of the same WorkOS account made elsewhere is not one of the Hub's
    if (!view.org || view.org.owner === '') continue;
    let me = view.members?.find((x) => x.user === user);
    if (!me) me = (await orgAsk(env, m.organization_id, { op: 'member', user, role: 'member', membership: m.id })).members?.find((x) => x.user === user);
    if (me) out[m.organization_id] = me.role;
  }
  await orgAsk(env, user, { op: 'orgs', set: out });
  return out;
}
