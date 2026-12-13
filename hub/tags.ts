// Tags on the Hub (DP14, docs/decisions/hub.md#tags): what the Marketplace finds a package by. A package's tags are its
// newest listed version's, as its manifest says them (ops/tags.ts wrote them), else what that version's items share most;
// package_tags (migration 0011) keeps them, rewritten whenever the newest listed version changes, so search filters by
// a tag and the hot tags are counted in the query. Hot tags: the tags of listed packages, each package counting once and a
// little more for its downloads in the last 30 days, shown once at least HOT_FLOOR packages carry one.
import { manifestTags, normaliseTag } from '../ops/tags.ts';
import { fail, json, type Env, type Row } from './base.ts';
import { dayOf } from './listing.ts';

/** Fewest listed packages a tag needs to be hot, so one publisher's one-off word does not show. */
export const HOT_FLOOR = 2;
/** The days of downloads that lift a tag. */
export const HOT_DAYS = 30;

/** Rewrites a package's tags from its newest listed version (none when it has none). */
export async function refreshTags(env: Env, name: string, latest: string | null): Promise<void> {
  const v = latest
    ? await env.DB.prepare(`SELECT manifest FROM versions WHERE name = ? AND version = ?`).bind(name, latest).first<{ manifest: string }>()
    : null;
  const tags = v ? manifestTags(v.manifest) : [];
  await env.DB.batch([
    env.DB.prepare(`DELETE FROM package_tags WHERE name = ?`).bind(name),
    ...tags.map((t) => env.DB.prepare(`INSERT INTO package_tags (name, tag) VALUES (?, ?) ON CONFLICT DO NOTHING`).bind(name, t)),
  ]);
}

/** What search adds for `tag=`: only packages that carry it. */
export function tagWhere(u: URL): { sql: string; binds: string[] } {
  const tag = normaliseTag(u.searchParams.get('tag') ?? '');
  return tag ? { sql: 'AND p.name IN (SELECT name FROM package_tags WHERE tag = ?)', binds: [tag] } : { sql: '', binds: [] };
}

/** GET /v1/tags/hot?limit=&kind=: the tags most listed packages carry, lifted by their downloads in the last 30 days
 * (each package adds 1, and up to 1 more as its downloads grow: d / (d + 10)), at least HOT_FLOOR packages each. kind as
 * search takes it: none is the packages one imports into a project, else that kind. */
export async function hotTags(env: Env, u: URL): Promise<Response> {
  const limit = Math.min(50, Math.max(1, Number(u.searchParams.get('limit')) || 12));
  const kind = u.searchParams.get('kind') ?? '';
  const { results } = await env.DB.prepare(
    `SELECT t.tag, count(*) AS packages, sum(coalesce(d.recent, 0)) AS downloads,
            sum(1.0 + coalesce(d.recent, 0) * 1.0 / (coalesce(d.recent, 0) + 10)) AS score
     FROM package_tags t JOIN packages p ON p.name = t.name
     LEFT JOIN (SELECT name, sum(count) AS recent FROM downloads WHERE day >= ? GROUP BY name) d ON d.name = t.name
     WHERE p.latest IS NOT NULL AND p.listed = 1 AND p.visibility = 'public' AND (CASE WHEN ? = '' THEN p.kind NOT IN ('project', 'media', 'source') WHEN ? = 'all' THEN 1 ELSE p.kind = ? END)
     GROUP BY t.tag HAVING count(*) >= ?
     ORDER BY score DESC, packages DESC, t.tag LIMIT ?`,
  )
    .bind(dayOf(HOT_DAYS - 1), kind, kind, kind, HOT_FLOOR, limit)
    .all<Row>();
  return json({ tags: results.map((r) => ({ tag: String(r.tag), packages: Number(r.packages), downloads: Number(r.downloads ?? 0) })) }, 200);
}

/** The routes tags add: null for any other request. */
export async function tagRoute(req: Request, env: Env, u: URL): Promise<Response | null> {
  if (u.pathname !== '/v1/tags/hot') return null;
  if (req.method !== 'GET') return fail(405, 'method not allowed');
  return hotTags(env, u);
}
