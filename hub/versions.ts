// A package's versions on MOGA Hub (DP14): their order, and which listed one is the newest (packages.latest), as
// publishing, taking down and review (review.ts) change them.
import { now, type Env } from './base.ts';
import { refreshTags } from './tags.ts';

/** -1, 0 or 1: semver order, a pre-release before its release. */
export function compareVersions(a: string, b: string): number {
  const [x, xp] = a.split('-', 2);
  const [y, yp] = b.split('-', 2);
  const xs = x.split('.').map(Number),
    ys = y.split('.').map(Number);
  for (let k = 0; k < 3; k++) if (xs[k] !== ys[k]) return xs[k] < ys[k] ? -1 : 1;
  if (xp === yp) return 0;
  if (!xp) return 1;
  if (!yp) return -1;
  return xp < yp ? -1 : 1;
}

/** The newest listed version of a package, written back to packages.latest (a version waiting for review is not
 * listed: review.ts). */
export async function refreshLatest(env: Env, name: string): Promise<string | null> {
  const { results } = await env.DB.prepare(`SELECT version FROM versions WHERE name = ? AND state = 'listed'`).bind(name).all<{ version: string }>();
  const latest =
    results
      .map((r) => r.version)
      .sort(compareVersions)
      .at(-1) ?? null;
  await env.DB.prepare(`UPDATE packages SET latest = ?, updated_at = ? WHERE name = ?`).bind(latest, now(), name).run();
  // its tags are its newest listed version's
  await refreshTags(env, name, latest);
  return latest;
}
