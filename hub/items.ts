// The Hub's items (DP14): what each listed package holds, one by one, so the market lists a bundle's components,
// skills, rules, colour looks and tokens on their own and a person imports just one (hub_import items). Each version's
// items are worked out when it is published (ops/package-format.ts itemsOf, versions.items); a component package
// holds its one component, the whole package.
//
//   GET /v1/items?q=&kind=&sort=&limit=&offset=   in the order their packages rank (then by kind and name), each with
//                                                 its package's card; kind narrows it; words match the item's name,
//                                                 title or description, or its package's name or title
//                                                 (a component also carries its install and module URLs, registry.ts)
//   GET  /v1/items/<hash>/<kind>/<name>/<light|dark>.png   one item's cover (a component's frame, a colour look on a chart)
//   POST /v1/items/<hash>/<kind>/<name>/<light|dark>.png   sets it: a PNG body up to 2 MB, x-moga-placeholder its
//                                                 ThumbHash; the package's publisher or MOGA. Outside the hash, as a
//                                                 package's covers are, so a version published before can get them
import { BUNDLE_KINDS, type PackageItem } from '../ops/package-format.ts';
import { itemUrl } from './registry.ts';
import { cors, fail, json, MAX_COVER, OWNER, type Env, type Who } from './base.ts';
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
       AND (? = '' OR ${f('name')} OR ${f('title')} OR ${f('description')} OR ${f('tags')} OR lower(p.name) LIKE ? ESCAPE '\\' OR lower(p.title) LIKE ? ESCAPE '\\')
       ${sort === 'rising' ? 'AND coalesce(d.recent, 0) >= ? AND coalesce(d.recent, 0) > coalesce(d.earlier, 0)' : ''}
     ORDER BY ${ORDER[sort]}, p.name, j.key LIMIT ? OFFSET ?`,
  )
    .bind(...r.binds, kind, kind, q, like, like, like, like, like, like, ...(sort === 'rising' ? [RISING_FLOOR] : []), limit, offset)
    .all();
  return json({
    sort,
    items: results.map((row) => {
      const it = JSON.parse(String(row.item)) as Item;
      // the whole package when it is this one component (its covers are the package's); otherwise one of a bundle's items
      const pkg = card(row, u.origin);
      const whole = row.kind === 'component';
      const own = itemOut(it as Item, String(row.hash), u.origin);
      // a component installs and imports outside MOGA too (registry.ts): its shadcn item and its ES module
      const outside =
        it.kind === 'component'
          ? {
              install: itemUrl(u.origin, String(row.name), String(row.kind), it.name),
              module: itemUrl(u.origin, String(row.name), String(row.kind), it.name)
                .replace('/r/', '/m/')
                .replace(/\.json$/, '.js'),
            }
          : {};
      return { ...own, ...(whole && !own.previews ? { previews: pkg.previews } : {}), ...outside, whole, package: pkg };
    }),
  });
}

type Item = PackageItem & { placeholders?: Record<string, string> };

/** An item as the Hub shows it: its covers as addresses (none when it has none), their placeholders beside them. */
export function itemOut(it: Item, hash: string, origin: string) {
  const { previews, placeholders, ...rest } = it;
  return {
    ...rest,
    ...(previews?.length
      ? { previews: Object.fromEntries(previews.map((t) => [t, `${origin}/v1/items/${hash}/${it.kind}/${encodeURIComponent(it.name)}/${t}.png`])) }
      : {}),
    ...(placeholders && Object.keys(placeholders).length ? { placeholders } : {}),
  };
}

/** /v1/items/<hash>/<kind>/<name>/<theme>.png, parsed; null for anything else. */
export function itemPreviewPath(pathname: string): { hash: string; kind: string; name: string; theme: string } | null {
  const m = /^\/v1\/items\/(sha256-[0-9a-f]{64})\/([a-z]+)\/([^/]+)\/(light|dark)\.png$/.exec(pathname);
  if (!m) return null;
  const name = decodeURIComponent(m[3]);
  return /^[\w.-]{1,100}$/.test(name) && (BUNDLE_KINDS as readonly string[]).includes(m[2]) ? { hash: m[1], kind: m[2], name, theme: m[4] } : null;
}

const previewKey = (p: { hash: string; kind: string; name: string; theme: string }) => `previews/${p.hash}/items/${p.kind}/${p.name}/${p.theme}.png`;

export async function itemPreview(env: Env, p: NonNullable<ReturnType<typeof itemPreviewPath>>): Promise<Response> {
  const o = await env.BLOBS.get(previewKey(p));
  if (!o) return fail(404, 'no such cover');
  // replaceable (outside the hash), so an hour, as a package's covers
  return new Response(await o.arrayBuffer(), { headers: { 'content-type': 'image/png', 'cache-control': 'public, max-age=3600', ...cors } });
}

const PNG = [0x89, 0x50, 0x4e, 0x47];

/** Sets one item's cover: only the package's publisher, or MOGA (a backfill for packages published before). */
export async function setItemPreview(env: Env, req: Request, who: Who, p: NonNullable<ReturnType<typeof itemPreviewPath>>): Promise<Response> {
  const v = await env.DB.prepare(`SELECT v.name, v.version, v.items, p.owner FROM versions v JOIN packages p ON p.name = v.name WHERE v.hash = ? LIMIT 1`)
    .bind(p.hash)
    .first<{ name: string; version: string; items: string | null; owner: string | null }>();
  if (!v) return fail(404, `no package version ${p.hash}`);
  if (v.owner !== who.id && !who.admin) return fail(403, `${v.name} belongs to someone else`);
  const list = JSON.parse(v.items ?? '[]') as Item[];
  const it = list.find((x) => x.kind === p.kind && x.name === p.name);
  if (!it) return fail(404, `${v.name}@${v.version} has no ${p.kind} ${p.name}`);
  const b = new Uint8Array(await req.arrayBuffer());
  if (b.length > MAX_COVER) return fail(413, 'a cover is at most 2 MB');
  if (!PNG.every((x, k) => b[k] === x)) return fail(400, "an item's cover is a PNG");
  await env.BLOBS.put(previewKey(p), b, { httpMetadata: { contentType: 'image/png' } });
  it.previews = [...new Set([...(it.previews ?? []), p.theme])].sort().reverse();
  const ph = req.headers.get('x-moga-placeholder');
  const { [p.theme]: _, ...others } = it.placeholders ?? {};
  it.placeholders = ph && /^[A-Za-z0-9+/=]{1,200}$/.test(ph) ? { ...others, [p.theme]: ph } : others;
  if (!Object.keys(it.placeholders).length) delete it.placeholders;
  // every version with this content holds the same items
  await env.DB.prepare(`UPDATE versions SET items = ? WHERE hash = ?`).bind(JSON.stringify(list), p.hash).run();
  return json({ package: v.name, version: v.version, ...itemOut(it, p.hash, new URL(req.url).origin) }, 200, 'no-store');
}

/** The R2 keys of a version's item covers, to delete with it. */
export const itemPreviewKeys = (hash: string, items: string | null) =>
  (JSON.parse(items ?? '[]') as Item[]).flatMap((it) => (it.previews ?? []).map((theme) => previewKey({ hash, kind: it.kind, name: it.name, theme })));
