// A person as the Hub knows them (docs/decisions/hub.md#personal-spaces): their profile and MOGA's setting of their
// storage in their own space (space-personal.ts), and, for a person the Marketplace shows, D1's users row: the name
// and picture its cards join (written by the space alone, stamped) and the Marketplace's own flags on them (trusted, a
// creator). A person who never published, redeemed an invite or was trusted has no row.
import type { Env } from './base.ts';
import { personalAsk, planAsk, session } from './space.ts';
import type { Profile } from './space-personal.ts';

/** A person's profile, from their space; null before they first signed in. */
export const profileOf = async (env: Env, id: string): Promise<Profile | null> => (await personalAsk(env, id, { op: 'profile', user: id })).profile ?? null;

/** Their profile as they signed in with WorkOS: made the first time, its email and picture link taken again after. */
export const signedIn = async (env: Env, id: string, w: { name: string; avatar: string | null; email: string | null }) =>
  (await personalAsk(env, id, { op: 'profile', user: id, signin: w })).profile!;

/** Their own change of name or picture. */
export const setProfile = async (env: Env, id: string, set: { name?: string; avatar?: string | null }) =>
  (await personalAsk(env, id, { op: 'profile', user: id, set })).profile;

/** The Marketplace shows them from now (they publish, redeem a creator's invite, or MOGA trusts them): their space is
 * told first and writes D1's row of their name and picture, and again after each change (formal/profile, TellSpace).
 * A space (an organization's, MOGA's) that is not a person's is shown by its own name: nothing to do. */
export async function onMarketplace(env: Env, id: string) {
  if (!id.startsWith('user_') || !env.SPACES) return;
  await personalAsk(env, id, { op: 'index', user: id });
}

/** Sets the Marketplace's own flags on a person (trusted; creator: the invite they redeemed, 'staff', or null) in D1's
 * row, made if they have none yet: its profile columns stay as the space last wrote them (an empty stamp, so the
 * space's next write wins). */
export async function setFlags(env: Env, id: string, set: { trusted?: boolean; creator?: { code: string; at: string; keep?: boolean } | null }) {
  await onMarketplace(env, id);
  await env.DB.prepare(`INSERT INTO users (id, name, created_at, updated_at) VALUES (?, '', ?, '') ON CONFLICT (id) DO NOTHING`)
    .bind(id, new Date().toISOString())
    .run();
  if (set.trusted !== undefined)
    await env.DB.prepare(`UPDATE users SET trusted = ? WHERE id = ?`)
      .bind(set.trusted ? 1 : 0, id)
      .run();
  if (set.creator === null) await env.DB.prepare(`UPDATE users SET creator = NULL, creator_at = NULL WHERE id = ?`).bind(id).run();
  // keep: a creator already keeps the invite they redeemed (made one by hand)
  else if (set.creator)
    await env.DB.prepare(
      set.creator.keep
        ? `UPDATE users SET creator = coalesce(creator, ?), creator_at = coalesce(creator_at, ?) WHERE id = ?`
        : `UPDATE users SET creator = ?, creator_at = ? WHERE id = ?`,
    )
      .bind(set.creator.code, set.creator.at, id)
      .run();
}

/** MOGA's own setting of a person's storage in bytes; null: their plan's. set: change it (null: back to the plan's). */
export const ownQuota = async (env: Env, id: string, set?: number | null) =>
  (await personalAsk(env, id, { op: 'quota', ...(set !== undefined ? { set } : {}) })).quota ?? null;

/** A person who signed in, as a test or a local Hub makes one: their profile in their space, as WorkOS would bring it. */
export const seedPerson = (env: Env, id: string, name: string, email: string | null = null) => signedIn(env, id, { name, avatar: null, email });

/** A session for that person, kept in their space as signing in keeps it (tests and local Hubs): token is
 * mh_<their id>.<64 hex>. A first sign-in starts the Plus trial; trial: false leaves them on Free. */
export async function seedSession(env: Env, id: string, token: string, trial = true) {
  const h = [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token)))].map((b) => b.toString(16).padStart(2, '0')).join('');
  await session(env, id, 'login', h);
  if (!trial) await planAsk(env, id, { plan: 'free', until: null, trial: null });
}
