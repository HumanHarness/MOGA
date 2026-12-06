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

/** The WorkOS user metadata that makes a person someone who runs MOGA Hub: moga_admin "true", set in the WorkOS
 * dashboard (or its API) on their user. They then review uploads, see the people and set plans, as MOGA's token may. */
export const ADMIN_KEY = 'moga_admin';
export const isAdmin = (metadata: Record<string, string> | null | undefined) => metadata?.[ADMIN_KEY] === 'true';

/** The user a WorkOS sign-in brings. */
export type WorkosUser = {
  id: string;
  email?: string;
  first_name?: string | null;
  last_name?: string | null;
  profile_picture_url?: string | null;
  metadata?: Record<string, string>;
};

/** At sign-in: keeps whether they run the Hub as WorkOS says now (fresh() reads it again every few minutes). */
export async function signedInAdmin(env: Env, user: string, metadata: Record<string, string> | undefined): Promise<boolean> {
  const staff = isAdmin(metadata);
  if (env.SPACES) await orgAsk(env, user, { op: 'orgs', staff });
  return staff;
}

type Fresh = { orgs: Record<string, Role>; staff: boolean };
/** A person's organizations and whether they run the Hub: what their space says, read again from WorkOS when it is
 * older than STALE_MS (so a moga_admin set or taken away counts within that). */
export async function fresh(env: Env, user: string, kept: Fresh, at: string | null): Promise<Fresh> {
  if (!env.WORKOS_API_KEY || (at && Date.now() - Date.parse(at) < STALE_MS)) return kept;
  return refresh(env, user).catch(() => kept);
}

/** Reads a person's memberships from WorkOS (an invitation they accepted is one), takes each role from its
 * organization's space, and keeps them in the person's space. */
export const refreshOrgs = (env: Env, user: string) => refresh(env, user).then((r) => r.orgs);

async function refresh(env: Env, user: string): Promise<Fresh> {
  // unread (WorkOS did not answer for the user): left as the space keeps it
  const staff = await workos<{ metadata?: Record<string, string> }>(env, `/user_management/users/${encodeURIComponent(user)}`).then(
    (u) => isAdmin(u.metadata),
    () => undefined,
  );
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
  const kept = await orgAsk(env, user, { op: 'orgs', set: out, ...(staff === undefined ? {} : { staff }) });
  return { orgs: out, staff: !!kept.staff };
}
