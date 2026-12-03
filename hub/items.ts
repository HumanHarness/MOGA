// The Hub's items (DP14): what each listed package holds, one by one, so the market lists a bundle's components,
// skills, rules, colour looks and tokens on their own and a person imports just one (hub_import items). Each version's
// items are worked out when it is published (ops/package-format.ts itemsOf, versions.items); a component package
// holds its one component, the whole package.
//
//   GET /v1/items?q=&kind=&sort=&limit=&offset=   in the order their packages rank (then by kind and name), each with
//                                                 its package's card; kind narrows it; words match the item's name,
//                                                 title or description, or its package's name or title
import { BUNDLE_KINDS } from '../ops/package-format.ts';
import { fail, json, OWNER, type Env } from './base.ts';
import { card, ORDER, rankedJoin, RANKINGS, RISING_FLOOR, type Ranking } from './listing.ts';

export async function items(env: Env, u: URL): Promise<Response> {
  const q = (u.searchParams.get('q') ?? '').trim().toLowerCase();
  const kind = u.searchParams.get('kind') ?? '';
  if (kind && !(BUNDLE_KINDS as readonly string[]).includes(kind)) return fail(400, `kind is one of ${BUNDLE_KINDS.join(', ')}`);
  const sort = (u.searchParams.get('sort') ?? 'updated') as Ranking;
  if (!RANKINGS.includes(sort)) return fail(400, `sort is one of ${RANKINGS.join(', ')}`);
  const limit = Math.min(100, Math.max(1, Number(u.searchParams.get('limit')) || 50));
  const offset = Math.max(0, Number(u.searchParams.get('offset')) || 0);
  const like = `%${q.replace(/[%_\\]/g, (c) => '\\' + c)}%`;
  const r = rankedJoin(sort);
  const f = (k: string) => `lower(coalesce(json_extract(j.value, '$.${k}'), '')) LIKE ? ESCAPE '\\'`;
  const { results } = await env.DB.prepare(
    `SELECT p.*, v.hash, v.size, v.previews, v.placeholders, v.manifest, ${OWNER}${r.cols}, j.value AS item
     FROM packages p JOIN versions v ON v.name = p.name AND v.version = p.latest
     JOIN json_each(coalesce(v.items, '[]')) j
     LEFT JOIN users u ON u.id = p.owner
     ${r.join}
     WHERE p.latest IS NOT NULL AND p.listed = 1 AND (? = '' OR json_extract(j.value, '$.kind') = ?)
       AND (? = '' OR ${f('name')} OR ${f('title')} OR ${f('description')} OR lower(p.name) LIKE ? ESCAPE '\\' OR lower(p.title) LIKE ? ESCAPE '\\')
       ${sort === 'rising' ? 'AND coalesce(d.recent, 0) >= ? AND coalesce(d.recent, 0) > coalesce(d.earlier, 0)' : ''}
     ORDER BY ${ORDER[sort]}, p.name, j.key LIMIT ? OFFSET ?`,
  )
    .bind(...r.binds, kind, kind, q, like, like, like, like, like, ...(sort === 'rising' ? [RISING_FLOOR] : []), limit, offset)
    .all();
  return json({
    sort,
    items: results.map((row) => {
      const it = JSON.parse(String(row.item)) as { kind: string; name: string; title: string; description: string };
      // the whole package when it is this one component; otherwise one of a bundle's items
      return { ...it, whole: row.kind === 'component', package: card(row, u.origin) };
    }),
  });
}
