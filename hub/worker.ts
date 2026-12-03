// MOGA Hub (DP14): the online library of component packages and bundles (a library folder's components, skills and
// rules together; a card counts what a bundle holds), at hub.trymoga.app. Anyone may search it, look at a
// package and download one; publishing and taking down need an account (WorkOS: Google or GitHub), and a package
// belongs to whoever first published it. Packages and their pictures are kept in R2 by
// content hash, so a key never changes what it holds and is served with a year-long cache; what is listed, which
// version is the newest and how often each was imported live in D1. A package is checked here exactly as MOGA checks
// it before importing (ops/package-format.ts) and listed at once (no review: publishers are vetted instead).
//
//   GET  /v1/packages?q=&sort=&limit=&offset=  search the listed packages: sort updated (default), new, hot, rising,
//                                            downloads or favorites (see RANKINGS)
//   GET  /v1/packages/<name>                 a package and its versions
//   GET  /v1/packages/<name>/<version>       one version's manifest
//   GET  /v1/blobs/<hash>                    the .mogapkg (counts an import; a version taken down is gone)
//   GET  /v1/previews/<hash>/<light|dark>.png
//   GET  /v1/stage/<hash>                    its live preview: each component built and set in a document a stage loads
//                                            (hub/stage.ts); counts no import, kept once built
//   POST /v1/packages                        publish: the .mogapkg as the body              (signed in)
//                                            x-moga-placeholders: { light, dark }, its covers' ThumbHashes
//   POST /v1/packages/<name>/<version>/yank  take a version down: { reason }               (signed in, owner)
//   POST /v1/packages/<name>/unlist          take the whole package off: out of search, no downloads (owner)
//   POST /v1/packages/<name>/relist          put it back                                    (signed in, owner)
//   DELETE /v1/packages/<name>               delete it and its files; the name is free again (signed in, owner)
//   POST /v1/packages/<name>/cover           its cover: a PNG, JPEG or WebP as the body, up to 2 MB (owner)
//                                            x-moga-placeholder: its ThumbHash
//   DELETE /v1/packages/<name>/cover         back to the covers packed with each version     (owner)
//   GET  /v1/covers/<key>                    a chosen cover (named by its hash: cached for good)
//   POST /v1/auth/device                     start signing in: a code to confirm in the browser (WorkOS)
//   POST /v1/auth/token  { device_code }     once confirmed: a session token for this computer
//   POST /v1/auth/logout                     end this session                               (signed in)
//   GET  /v1/me                              who is signed in                               (signed in)
//   POST /v1/me  { name?, avatar? }          their name and picture (a PNG/JPEG, base64)    (signed in)
//   GET  /v1/me/packages                     what they published, with how often it was imported
//   GET  /v1/me/favorites                    the packages they keep, newest first; one taken off the Hub stays, marked
//   PUT  /v1/me/favorites/<name>             keep a package (it must be on the Hub)              (signed in)
//   DELETE /v1/me/favorites/<name>           stop keeping it, whatever became of it              (signed in)
//   GET  /v1/avatars/<user id>               a picture someone chose
import { NAME, readAny, VERSION } from '../ops/package-format.ts';
import type { Builder } from '../ops/component-build.ts';
import { STAGE_FORMAT, stageOf } from './stage.ts';

type Row = Record<string, unknown>;
type Stmt = {
  bind(...v: unknown[]): Stmt;
  first<T = Row>(): Promise<T | null>;
  all<T = Row>(): Promise<{ results: T[] }>;
  run(): Promise<unknown>;
};
export type D1 = { prepare(sql: string): Stmt; batch(s: Stmt[]): Promise<unknown> };
type Obj = { arrayBuffer(): Promise<ArrayBuffer>; body?: ReadableStream; size?: number };
export type R2 = {
  /** with range, only those bytes (R2's own ranged read); size is the whole object's */
  get(key: string, o?: { range?: { offset: number; length?: number } }): Promise<Obj | null>;
  head?(key: string): Promise<{ size: number } | null>;
  put(key: string, value: Uint8Array, o?: { httpMetadata?: { contentType?: string } }): Promise<unknown>;
  delete(keys: string | string[]): Promise<unknown>;
};
type Limiter = { limit(o: { key: string }): Promise<{ success: boolean }> };
export type Env = {
  DB: D1;
  BLOBS: R2;
  RATE?: Limiter;
  /** MOGA's own key: publishes as "moga" and may act on any package */
  HUB_ADMIN_TOKEN?: string;
  /** the WorkOS client (AuthKit) people sign in with */
  WORKOS_CLIENT_ID?: string;
  /** WorkOS's API (tests point it at a stand-in) */
  WORKOS_API?: string;
  /** esbuild, for live previews: esbuild-wasm on the edge (edge.ts), the npm package on this computer (local.ts) */
  BUILD?: Builder;
};
type Ctx = { waitUntil(p: Promise<unknown>): void };

const cors = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'authorization, content-type, x-moga-project, range, if-range, x-moga-placeholders, x-moga-placeholder',
  'access-control-allow-methods': 'GET, POST, PUT, DELETE, OPTIONS',
  'access-control-expose-headers': 'content-length, content-range, accept-ranges, etag',
};
const json = (v: unknown, status = 200, cache = 'public, max-age=30') =>
  new Response(JSON.stringify(v), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': cache, ...cors } });
const fail = (status: number, error: string) => json({ error }, status, 'no-store');
const now = () => new Date().toISOString();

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

const hexBytes = async (b: Uint8Array) =>
  [...new Uint8Array(await crypto.subtle.digest('SHA-256', b as Uint8Array<ArrayBuffer>))].map((x) => x.toString(16).padStart(2, '0')).join('');
const hex = (s: string) => hexBytes(new TextEncoder().encode(s));

type Who = { id: string; admin: boolean };

/** Who is asking: MOGA itself (its admin token), someone signed in (a session token), or nobody. */
async function whoIs(req: Request, env: Env): Promise<Who | null> {
  const auth = req.headers.get('authorization') ?? '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
  if (!token) return null;
  if (env.HUB_ADMIN_TOKEN && token === env.HUB_ADMIN_TOKEN) return { id: 'moga', admin: true };
  const h = await hex(token);
  const s = await env.DB.prepare(`SELECT user_id FROM sessions WHERE token_hash = ?`).bind(h).first<{ user_id: string }>();
  if (!s) return null;
  await env.DB.prepare(`UPDATE sessions SET used_at = ? WHERE token_hash = ?`).bind(now(), h).run();
  return { id: s.user_id, admin: false };
}

/** The newest listed version of a package, written back to packages.latest. */
async function refreshLatest(env: Env, name: string): Promise<string | null> {
  const { results } = await env.DB.prepare(`SELECT version FROM versions WHERE name = ? AND state = 'listed'`).bind(name).all<{ version: string }>();
  const latest =
    results
      .map((r) => r.version)
      .sort(compareVersions)
      .at(-1) ?? null;
  await env.DB.prepare(`UPDATE packages SET latest = ?, updated_at = ? WHERE name = ?`).bind(latest, now(), name).run();
  return latest;
}

const avatarUrl = (r: Row, base: string) => {
  const a = r.owner_avatar as string | null | undefined;
  return !a
    ? undefined
    : a.startsWith('avatars/')
      ? `${base}/v1/avatars/${encodeURIComponent(String(r.owner))}?v=${encodeURIComponent(String(r.owner_updated ?? ''))}`
      : a;
};
const OWNER = `u.name AS owner_name, u.avatar AS owner_avatar, u.updated_at AS owner_updated`;

/** A bundle's items counted by kind, and the folder it was packed from. */
const bundleOf = (r: Row) => {
  if (r.kind !== 'bundle' || !r.manifest) return {};
  const m = JSON.parse(String(r.manifest)) as { folder?: string; items?: { kind: string }[] };
  const contents: Record<string, number> = {};
  for (const i of m.items ?? []) contents[i.kind] = (contents[i.kind] ?? 0) + 1;
  return { contents, folder: m.folder };
};

const card = (r: Row, base: string) => {
  const previews = JSON.parse(String(r.previews ?? '[]')) as string[];
  return {
    ...bundleOf(r),
    name: r.name,
    tag: r.tag,
    kind: r.kind,
    title: r.title,
    description: r.description,
    license: r.license,
    version: r.latest,
    hash: r.hash,
    size: r.size,
    imports: r.imports,
    projects: r.projects ?? 0,
    favorites: r.favorites ?? 0,
    // downloads in the last 7 days, on the hot and rising rankings
    ...(r.recent !== undefined ? { recent: Number(r.recent ?? 0) } : {}),
    listed: r.listed === undefined ? true : !!r.listed,
    publisher: r.owner === 'moga' ? { name: 'MOGA' } : r.owner ? { name: r.owner_name || 'someone', avatar: avatarUrl(r, base) } : undefined,
    updated: r.updated_at,
    // a cover the publisher chose stands for both themes; otherwise the ones packed with the version
    previews: r.cover
      ? { light: `${base}/v1/${String(r.cover)}`, dark: `${base}/v1/${String(r.cover)}` }
      : Object.fromEntries(previews.map((p) => [p.replace('.png', ''), `${base}/v1/previews/${r.hash}/${p}`])),
    ...(r.cover ? { cover: true } : {}),
    // each picture's blurred stand-in (a ThumbHash in base64), shown until the picture has loaded
    ...placeholdersOf(r),
  };
};

/** A ThumbHash in base64 (about 25 bytes; ops/placeholder.ts): the publisher's MOGA works it out from the picture. */
const PLACEHOLDER = /^[A-Za-z0-9+/]{7,64}={0,2}$/;
/** The placeholders a publish sends in its header, `{ "light": "…", "dark": "…" }`: only well-formed ones are kept. */
const sentPlaceholders = (req: Request): Record<string, string> => {
  try {
    const v = JSON.parse(req.headers.get('x-moga-placeholders') ?? '{}') as Record<string, unknown>;
    return Object.fromEntries(Object.entries(v).filter(([k, p]) => (k === 'light' || k === 'dark') && typeof p === 'string' && PLACEHOLDER.test(p))) as Record<
      string,
      string
    >;
  } catch {
    return {};
  }
};
/** The card's placeholders: a chosen cover's for both themes (none when it has none), else the packed covers'. */
const placeholdersOf = (r: Row): { placeholders?: Record<string, string> } => {
  if (r.cover) return r.cover_placeholder ? { placeholders: { light: String(r.cover_placeholder), dark: String(r.cover_placeholder) } } : {};
  const p = r.placeholders ? (JSON.parse(String(r.placeholders)) as Record<string, string>) : {};
  return Object.keys(p).length ? { placeholders: p } : {};
};

const DAY = 86_400_000;
/** The UTC day `back` days before now, as YYYY-MM-DD (the downloads table's day). */
export const dayOf = (back = 0, at = Date.now()) => new Date(at - back * DAY).toISOString().slice(0, 10);

/** How search may order packages. Hot and rising read the per-day downloads, as the Tobs Marketplace does with its
 * install receipts: hot is downloads in the last 7 days (ties: favorites, then all downloads); rising is the gain over
 * the 7 days before, for packages with at least RISING_FLOOR downloads this week and more than the week before. */
export const RANKINGS = ['updated', 'new', 'hot', 'rising', 'downloads', 'favorites'] as const;
export type Ranking = (typeof RANKINGS)[number];
export const RISING_FLOOR = 3;
const ORDER: Record<Ranking, string> = {
  updated: 'p.updated_at DESC',
  new: 'p.created_at DESC',
  hot: 'recent DESC, p.favorites DESC, p.imports DESC, p.name',
  rising: 'recent - earlier DESC, recent DESC, p.name',
  downloads: 'p.imports DESC, p.favorites DESC, p.name',
  favorites: 'p.favorites DESC, p.imports DESC, p.name',
};

async function search(env: Env, u: URL): Promise<Response> {
  const q = (u.searchParams.get('q') ?? '').trim().toLowerCase();
  const sort = (u.searchParams.get('sort') ?? 'updated') as Ranking;
  if (!RANKINGS.includes(sort)) return fail(400, `sort is one of ${RANKINGS.join(', ')}`);
  const limit = Math.min(100, Math.max(1, Number(u.searchParams.get('limit')) || 50));
  const offset = Math.max(0, Number(u.searchParams.get('offset')) || 0);
  const like = `%${q.replace(/[%_\\]/g, (c) => '\\' + c)}%`;
  const ranked = sort === 'hot' || sort === 'rising';
  const week = dayOf(6),
    fortnight = dayOf(13);
  const { results } = await env.DB.prepare(
    `SELECT p.*, v.hash, v.size, v.previews, v.placeholders, v.manifest, ${OWNER}${ranked ? ', coalesce(d.recent, 0) AS recent, coalesce(d.earlier, 0) AS earlier' : ''}
     FROM packages p JOIN versions v ON v.name = p.name AND v.version = p.latest
     LEFT JOIN users u ON u.id = p.owner
     ${
       ranked
         ? `LEFT JOIN (SELECT name, sum(CASE WHEN day >= ? THEN count ELSE 0 END) AS recent, sum(CASE WHEN day < ? THEN count ELSE 0 END) AS earlier
              FROM downloads WHERE day >= ? GROUP BY name) d ON d.name = p.name`
         : ''
     }
     WHERE p.latest IS NOT NULL AND p.listed = 1 AND (? = '' OR lower(p.name) LIKE ? ESCAPE '\\' OR lower(p.title) LIKE ? ESCAPE '\\'
       OR lower(p.description) LIKE ? ESCAPE '\\' OR lower(p.tag) LIKE ? ESCAPE '\\')
       ${sort === 'rising' ? 'AND coalesce(d.recent, 0) >= ? AND coalesce(d.recent, 0) > coalesce(d.earlier, 0)' : ''}
     ORDER BY ${ORDER[sort]} LIMIT ? OFFSET ?`,
  )
    .bind(...(ranked ? [week, week, fortnight] : []), q, like, like, like, like, ...(sort === 'rising' ? [RISING_FLOOR] : []), limit, offset)
    .all();
  return json({ sort, packages: results.map((r) => card(r, u.origin)) });
}

async function info(env: Env, u: URL, name: string): Promise<Response> {
  const p = await env.DB.prepare(`SELECT p.*, ${OWNER} FROM packages p LEFT JOIN users u ON u.id = p.owner WHERE p.name = ?`).bind(name).first();
  if (!p) return fail(404, `no package ${name}`);
  const { results } = await env.DB.prepare(
    `SELECT version, hash, size, previews, placeholders, manifest, state, reason, created_at FROM versions WHERE name = ?`,
  )
    .bind(name)
    .all();
  const versions = results
    .sort((a, b) => compareVersions(String(b.version), String(a.version)))
    .map((v) => ({
      version: v.version,
      hash: v.hash,
      size: v.size,
      state: v.state,
      ...(v.reason ? { reason: v.reason } : {}),
      published: v.created_at,
      url: v.state === 'listed' && p.listed ? `${u.origin}/v1/blobs/${v.hash}` : undefined,
    }));
  const head = results.find((v) => v.version === p.latest);
  return json({
    ...card({ ...p, hash: head?.hash, size: head?.size, previews: head?.previews, placeholders: head?.placeholders, manifest: head?.manifest }, u.origin),
    versions,
  });
}

async function manifest(env: Env, name: string, version: string): Promise<Response> {
  const v = await env.DB.prepare(`SELECT manifest, state, reason FROM versions WHERE name = ? AND version = ?`).bind(name, version).first();
  if (!v) return fail(404, `no version ${name}@${version}`);
  return json({ ...JSON.parse(String(v.manifest)), state: v.state, ...(v.reason ? { reason: v.reason } : {}) }, 200, 'public, max-age=300');
}

async function blob(env: Env, ctx: Ctx, req: Request, hash: string): Promise<Response> {
  if (!/^sha256-[0-9a-f]{64}$/.test(hash)) return fail(400, 'not a package hash');
  const v = await env.DB.prepare(
    `SELECT v.name, v.state, v.reason, p.listed FROM versions v JOIN packages p ON p.name = v.name WHERE v.hash = ? ORDER BY v.state = 'listed' DESC LIMIT 1`,
  )
    .bind(hash)
    .first();
  if (!v) return fail(404, 'no such package');
  if (v.state !== 'listed') return fail(410, `taken down${v.reason ? `: ${v.reason}` : ''}`);
  if (!v.listed) return fail(410, 'its publisher took it off the hub');
  // a download that was cut off asks for the rest (Range: bytes=<from>-); a package never changes under its hash, so its
  // hash is the validator and If-Range always holds
  const key = `blobs/${hash}.mogapkg`;
  const etag = `"${hash}"`;
  const ranged = /^bytes=(\d+)-(\d*)$/.exec(req.headers.get('range') ?? '');
  const ifRange = req.headers.get('if-range');
  const from = ranged && (!ifRange || ifRange === etag) ? Number(ranged[1]) : 0;
  const to = ranged && ranged[2] ? Number(ranged[2]) : undefined;
  const head = { 'content-type': 'application/zip', 'cache-control': 'no-store', 'accept-ranges': 'bytes', etag, ...cors };
  if (from > 0 || to !== undefined) {
    const whole = env.BLOBS.head ? await env.BLOBS.head(key) : null;
    const size = whole?.size;
    if (size === undefined) return fail(404, 'no such package');
    if (from >= size || (to !== undefined && to < from)) return new Response(null, { status: 416, headers: { ...head, 'content-range': `bytes */${size}` } });
    const end = Math.min(size - 1, to ?? size - 1);
    const o = await env.BLOBS.get(key, { range: { offset: from, length: end - from + 1 } });
    if (!o) return fail(404, 'no such package');
    // the rest of a download counted when it began
    if (from === 0) ctx.waitUntil(countImport(env, String(v.name), req.headers.get('x-moga-project')));
    return new Response(o.body ?? (await o.arrayBuffer()), {
      status: 206,
      headers: { ...head, 'content-length': String(end - from + 1), 'content-range': `bytes ${from}-${end}/${size}` },
    });
  }
  const o = await env.BLOBS.get(key);
  if (!o) return fail(404, 'no such package');
  ctx.waitUntil(countImport(env, String(v.name), req.headers.get('x-moga-project')));
  return new Response(o.body ?? (await o.arrayBuffer()), { headers: { ...head, ...(o.size !== undefined ? { 'content-length': String(o.size) } : {}) } });
}

/** One more import; a project seen for the first time also counts once toward projects. */
async function countImport(env: Env, name: string, project: string | null) {
  await env.DB.batch([
    env.DB.prepare(`UPDATE packages SET imports = imports + 1 WHERE name = ?`).bind(name),
    env.DB.prepare(`INSERT INTO downloads (name, day, count) VALUES (?, ?, 1) ON CONFLICT (name, day) DO UPDATE SET count = count + 1`).bind(name, dayOf()),
  ]);
  if (!project || !/^[A-Za-z0-9_-]{8,64}$/.test(project)) return;
  const had = await env.DB.prepare(`SELECT 1 FROM imports WHERE name = ? AND project = ?`).bind(name, project).first();
  if (had) return;
  await env.DB.batch([
    env.DB.prepare(`INSERT INTO imports (name, project, created_at) VALUES (?, ?, ?)`).bind(name, project, now()),
    env.DB.prepare(`UPDATE packages SET projects = projects + 1 WHERE name = ?`).bind(name),
  ]);
}

/** A listed version's live preview (hub/stage.ts), built the first time it is asked for and kept in the bucket. */
async function stage(env: Env, hash: string): Promise<Response> {
  if (!/^sha256-[0-9a-f]{64}$/.test(hash)) return fail(400, 'not a package hash');
  const v = await env.DB.prepare(
    `SELECT v.state, p.listed FROM versions v JOIN packages p ON p.name = v.name WHERE v.hash = ? ORDER BY v.state = 'listed' DESC LIMIT 1`,
  )
    .bind(hash)
    .first();
  if (!v) return fail(404, 'no such package');
  if (v.state !== 'listed' || !v.listed) return fail(410, 'taken down');
  const key = `stage/${STAGE_FORMAT}/${hash}.json`;
  const headers = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'public, max-age=3600', ...cors };
  const kept = await env.BLOBS.get(key);
  if (kept) return new Response(await kept.arrayBuffer(), { headers });
  if (!env.BUILD) return fail(503, 'this hub has no esbuild to build previews with');
  const o = await env.BLOBS.get(`blobs/${hash}.mogapkg`);
  if (!o) return fail(404, 'no such package');
  const body = new TextEncoder().encode(JSON.stringify(await stageOf(new Uint8Array(await o.arrayBuffer()), env.BUILD)));
  await env.BLOBS.put(key, body, { httpMetadata: { contentType: 'application/json' } });
  return new Response(body, { headers });
}

async function preview(env: Env, hash: string, file: string): Promise<Response> {
  if (!/^sha256-[0-9a-f]{64}$/.test(hash) || !/^(light|dark)\.png$/.test(file)) return fail(400, 'not a preview');
  const o = await env.BLOBS.get(`previews/${hash}/${file}`);
  if (!o) return fail(404, 'no such preview');
  // a cover can be replaced (it is outside the package hash), so it is cached for an hour, not for good
  return new Response(await o.arrayBuffer(), { headers: { 'content-type': 'image/png', 'cache-control': 'public, max-age=3600', ...cors } });
}

/** The placeholders sent with a publish, for the covers it packs, as stored (null: none). */
const placeholdersJson = (req: Request, previews: Record<string, unknown>) => {
  const p = Object.fromEntries(Object.entries(sentPlaceholders(req)).filter(([k]) => `${k}.png` in previews));
  return Object.keys(p).length ? JSON.stringify(p) : null;
};

async function publish(env: Env, req: Request, who: Who): Promise<Response> {
  const bytes = new Uint8Array(await req.arrayBuffer());
  if (bytes.length > 16 * 1024 * 1024) return fail(413, 'the package is too large');
  let pkg;
  try {
    pkg = readAny(bytes);
  } catch (e) {
    return fail(400, (e as Error).message);
  }
  const m = pkg.manifest;
  const tag = m.kind === 'component' ? m.tag : '';
  const owner = await env.DB.prepare(`SELECT owner, kind FROM packages WHERE name = ?`).bind(m.name).first<{ owner: string | null; kind: string }>();
  if (owner && owner.owner !== who.id && !who.admin) return fail(403, `${m.name} belongs to someone else; publish under another name`);
  if (owner && owner.kind !== m.kind) return fail(409, `${m.name} is a ${owner.kind}; publish this ${m.kind} under another name`);
  if (!owner && !who.admin && m.name.startsWith('@moga/')) return fail(403, "@moga/ is MOGA's own; publish under another name");
  const had = await env.DB.prepare(`SELECT hash FROM versions WHERE name = ? AND version = ?`).bind(m.name, m.version).first<{ hash: string }>();
  if (had && had.hash !== m.hash) return fail(409, `${m.name}@${m.version} is already published with other content; publish a new version`);
  if (had) {
    // the same content again: its covers (outside the hash) may be new, so they replace the old ones
    for (const [file, b] of Object.entries(pkg.previews)) await env.BLOBS.put(`previews/${m.hash}/${file}`, b, { httpMetadata: { contentType: 'image/png' } });
    if (Object.keys(pkg.previews).length)
      await env.DB.prepare(`UPDATE versions SET previews = ?, placeholders = ? WHERE name = ? AND version = ?`)
        .bind(JSON.stringify(Object.keys(pkg.previews)), placeholdersJson(req, pkg.previews), m.name, m.version)
        .run();
    return json({ name: m.name, version: m.version, hash: m.hash, already: true }, 200, 'no-store');
  }
  await env.BLOBS.put(`blobs/${m.hash}.mogapkg`, bytes, { httpMetadata: { contentType: 'application/zip' } });
  for (const [file, b] of Object.entries(pkg.previews)) await env.BLOBS.put(`previews/${m.hash}/${file}`, b, { httpMetadata: { contentType: 'image/png' } });
  const t = now();
  const scope = m.name.startsWith('@') ? m.name.split('/')[0] : null;
  await env.DB.batch([
    owner
      ? env.DB.prepare(`UPDATE packages SET tag = ?, title = ?, description = ?, license = ?, updated_at = ? WHERE name = ?`).bind(
          tag,
          m.title,
          m.description,
          m.license,
          t,
          m.name,
        )
      : env.DB.prepare(
          `INSERT INTO packages (name, scope, kind, tag, title, description, license, owner, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ).bind(m.name, scope, m.kind, tag, m.title, m.description, m.license, who.id, t, t),
    env.DB.prepare(
      `INSERT INTO versions (name, version, hash, size, manifest, previews, placeholders, publisher, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).bind(
      m.name,
      m.version,
      m.hash,
      bytes.length,
      JSON.stringify(m),
      JSON.stringify(Object.keys(pkg.previews)),
      placeholdersJson(req, pkg.previews),
      who.id,
      t,
    ),
  ]);
  const latest = await refreshLatest(env, m.name);
  return json({ name: m.name, version: m.version, hash: m.hash, latest, previews: Object.keys(pkg.previews) }, 201, 'no-store');
}

async function yank(env: Env, req: Request, who: Who, name: string, version: string): Promise<Response> {
  const p = await env.DB.prepare(`SELECT owner FROM packages WHERE name = ?`).bind(name).first<{ owner: string | null }>();
  if (p && p.owner !== who.id && !who.admin) return fail(403, `${name} belongs to someone else`);
  const body = (await req.json().catch(() => ({}))) as { reason?: string };
  const reason = String(body.reason ?? '').slice(0, 500);
  const v = await env.DB.prepare(`SELECT version FROM versions WHERE name = ? AND version = ?`).bind(name, version).first();
  if (!v) return fail(404, `no version ${name}@${version}`);
  await env.DB.prepare(`UPDATE versions SET state = 'yanked', reason = ? WHERE name = ? AND version = ?`)
    .bind(reason || null, name, version)
    .run();
  return json({ name, version, state: 'yanked', latest: await refreshLatest(env, name) }, 200, 'no-store');
}

/** Only a package's publisher (or MOGA) may unlist, relist or delete it. */
async function owned(env: Env, who: Who, name: string): Promise<Response | null> {
  const p = await env.DB.prepare(`SELECT owner FROM packages WHERE name = ?`).bind(name).first<{ owner: string | null }>();
  if (!p) return fail(404, `no package ${name}`);
  if (p.owner !== who.id && !who.admin) return fail(403, `${name} belongs to someone else`);
  return null;
}

async function setListed(env: Env, who: Who, name: string, listed: boolean): Promise<Response> {
  const no = await owned(env, who, name);
  if (no) return no;
  await env.DB.prepare(`UPDATE packages SET listed = ?, updated_at = ? WHERE name = ?`)
    .bind(listed ? 1 : 0, now(), name)
    .run();
  return json({ name, listed }, 200, 'no-store');
}

/** Deletes a package: its rows, its files and covers. Projects that imported it keep their copies. */
async function remove(env: Env, who: Who, name: string): Promise<Response> {
  const no = await owned(env, who, name);
  if (no) return no;
  const { results } = await env.DB.prepare(`SELECT hash, previews FROM versions WHERE name = ?`).bind(name).all<{ hash: string; previews: string | null }>();
  const c = await env.DB.prepare(`SELECT cover FROM packages WHERE name = ?`).bind(name).first<{ cover: string | null }>();
  await env.DB.batch([
    env.DB.prepare(`DELETE FROM versions WHERE name = ?`).bind(name),
    env.DB.prepare(`DELETE FROM imports WHERE name = ?`).bind(name),
    env.DB.prepare(`DELETE FROM downloads WHERE name = ?`).bind(name),
    // favorites stay on each person's list, marked deleted, so a package that later takes the name is not kept by them
    env.DB.prepare(`UPDATE favorites SET deleted_at = ? WHERE name = ? AND deleted_at IS NULL`).bind(now(), name),
    env.DB.prepare(`DELETE FROM packages WHERE name = ?`).bind(name),
  ]);
  const keys = results.flatMap((v) => [
    `blobs/${v.hash}.mogapkg`,
    `stage/${STAGE_FORMAT}/${v.hash}.json`,
    ...(JSON.parse(v.previews ?? '[]') as string[]).map((f) => `previews/${v.hash}/${f}`),
  ]);
  if (c?.cover) keys.push(c.cover);
  if (keys.length) await env.BLOBS.delete(keys);
  return json({ name, deleted: true, versions: results.length }, 200, 'no-store');
}

const MAX_COVER = 2 * 1024 * 1024;
/** The picture's type from its first bytes: PNG, JPEG or WebP, or '' for anything else. */
const imageType = (b: Uint8Array) =>
  b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47
    ? 'png'
    : b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff
      ? 'jpeg'
      : String.fromCharCode(...b.slice(0, 4)) === 'RIFF' && String.fromCharCode(...b.slice(8, 12)) === 'WEBP'
        ? 'webp'
        : '';

/** Sets a package's cover (bytes), or takes it back to the packed ones (null); the old picture is deleted. */
async function setCover(env: Env, req: Request, u: URL, who: Who, name: string, clear: boolean): Promise<Response> {
  const no = await owned(env, who, name);
  if (no) return no;
  const had = await env.DB.prepare(`SELECT cover FROM packages WHERE name = ?`).bind(name).first<{ cover: string | null }>();
  let key: string | null = null;
  if (!clear) {
    const b = new Uint8Array(await req.arrayBuffer());
    if (b.length > MAX_COVER) return fail(413, 'a cover is at most 2 MB');
    const type = imageType(b);
    if (!type) return fail(400, 'a cover is a PNG, JPEG or WebP picture');
    key = `covers/${name.replace(/^@/, '').replace('/', '-')}/${(await hexBytes(b)).slice(0, 32)}.${type}`;
    await env.BLOBS.put(key, b, { httpMetadata: { contentType: `image/${type}` } });
  }
  // its placeholder comes with it (x-moga-placeholder); a cover sent without one has none, never the old one's
  const ph = req.headers.get('x-moga-placeholder') ?? '';
  await env.DB.prepare(`UPDATE packages SET cover = ?, cover_placeholder = ?, updated_at = ? WHERE name = ?`)
    .bind(key, key && PLACEHOLDER.test(ph) ? ph : null, now(), name)
    .run();
  if (had?.cover && had.cover !== key) await env.BLOBS.delete(had.cover);
  return json({ name, cover: key ? `${u.origin}/v1/${key}` : null }, 200, 'no-store');
}

async function cover(env: Env, key: string): Promise<Response> {
  if (!/^covers\/[a-z0-9-]+\/[0-9a-f]{32}\.(png|jpeg|webp)$/.test(key)) return fail(400, 'not a cover');
  const o = await env.BLOBS.get(key);
  if (!o) return fail(404, 'no such cover');
  return new Response(await o.arrayBuffer(), {
    headers: { 'content-type': `image/${key.split('.').pop()}`, 'cache-control': 'public, max-age=31536000, immutable', ...cors },
  });
}

// Accounts. Signing in is WorkOS's device flow, as a CLI does it: MOGA asks for a code, the person confirms it in their
// browser (Google or GitHub), and MOGA trades the code for a session token of the Hub's own, kept on that computer.
// WorkOS is only asked through these two calls, so the Hub needs its client id and no secret key.

const workos = (env: Env) => (env.WORKOS_API ?? 'https://api.workos.com').replace(/\/$/, '');

async function device(env: Env): Promise<Response> {
  if (!env.WORKOS_CLIENT_ID) return fail(503, 'signing in is not set up on this hub');
  const r = await fetch(`${workos(env)}/user_management/authorize/device`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ client_id: env.WORKOS_CLIENT_ID }),
  });
  const b = (await r.json().catch(() => ({}))) as Record<string, unknown>;
  if (!r.ok) return fail(502, `could not start signing in: ${String(b.error_description ?? b.message ?? r.status)}`);
  return json(
    {
      device_code: b.device_code,
      user_code: b.user_code,
      verification_uri: b.verification_uri,
      verification_uri_complete: b.verification_uri_complete,
      interval: b.interval ?? 5,
      expires_in: b.expires_in,
    },
    200,
    'no-store',
  );
}

type WorkosUser = { id: string; email?: string; first_name?: string | null; last_name?: string | null; profile_picture_url?: string | null };

async function token(env: Env, req: Request): Promise<Response> {
  if (!env.WORKOS_CLIENT_ID) return fail(503, 'signing in is not set up on this hub');
  const { device_code } = (await req.json().catch(() => ({}))) as { device_code?: string };
  if (!device_code) return fail(400, 'device_code is missing');
  const r = await fetch(`${workos(env)}/user_management/authenticate`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ grant_type: 'urn:ietf:params:oauth:grant-type:device_code', device_code, client_id: env.WORKOS_CLIENT_ID }),
  });
  const b = (await r.json().catch(() => ({}))) as { error?: string; error_description?: string; user?: WorkosUser };
  if (b.error === 'authorization_pending' || b.error === 'slow_down') return json({ pending: true, slow: b.error === 'slow_down' }, 202, 'no-store');
  if (!r.ok || !b.user?.id)
    return fail(401, b.error === 'expired_token' ? 'the code expired; sign in again' : (b.error_description ?? 'signing in did not finish'));
  const w = b.user;
  const t = now();
  const had = await env.DB.prepare(`SELECT id FROM users WHERE id = ?`).bind(w.id).first();
  if (!had)
    await env.DB.prepare(`INSERT INTO users (id, name, avatar, email, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)`)
      .bind(w.id, [w.first_name, w.last_name].filter(Boolean).join(' ') || (w.email ?? '').split('@')[0], w.profile_picture_url ?? null, w.email ?? null, t, t)
      .run();
  const session = `mh_${[...crypto.getRandomValues(new Uint8Array(32))].map((x) => x.toString(16).padStart(2, '0')).join('')}`;
  await env.DB.prepare(`INSERT INTO sessions (token_hash, user_id, created_at, used_at) VALUES (?, ?, ?, ?)`)
    .bind(await hex(session), w.id, t, t)
    .run();
  return json({ token: session, user: await me(env, new URL(req.url), w.id) }, 200, 'no-store');
}

async function me(env: Env, u: URL, id: string) {
  const r = await env.DB.prepare(`SELECT id, name, avatar, email, updated_at FROM users WHERE id = ?`).bind(id).first();
  if (!r) return id === 'moga' ? { id, name: 'MOGA' } : null;
  return { id: r.id, name: r.name, email: r.email, avatar: avatarUrl({ owner: r.id, owner_avatar: r.avatar, owner_updated: r.updated_at }, u.origin) };
}

const MAX_AVATAR = 512 * 1024;

async function setMe(env: Env, req: Request, u: URL, who: Who): Promise<Response> {
  if (who.admin) return fail(400, 'MOGA has no profile');
  const b = (await req.json().catch(() => ({}))) as { name?: string; avatar?: string | null };
  if (b.name !== undefined) {
    const name = String(b.name).trim();
    if (!name || name.length > 40) return fail(400, 'a name is 1 to 40 characters');
    await env.DB.prepare(`UPDATE users SET name = ?, updated_at = ? WHERE id = ?`).bind(name, now(), who.id).run();
  }
  if (b.avatar !== undefined) {
    let key: string | null = null;
    if (b.avatar) {
      const bytes = Uint8Array.from(atob(b.avatar.replace(/^data:[^,]*,/, '')), (c) => c.charCodeAt(0));
      const type = bytes[0] === 0x89 && bytes[1] === 0x50 ? 'image/png' : bytes[0] === 0xff && bytes[1] === 0xd8 ? 'image/jpeg' : '';
      if (!type) return fail(400, 'a picture is a PNG or a JPEG');
      if (bytes.length > MAX_AVATAR) return fail(413, 'a picture is at most 512 KB');
      key = `avatars/${who.id}`;
      await env.BLOBS.put(key, bytes, { httpMetadata: { contentType: type } });
    }
    await env.DB.prepare(`UPDATE users SET avatar = ?, updated_at = ? WHERE id = ?`).bind(key, now(), who.id).run();
  }
  return json(await me(env, u, who.id), 200, 'no-store');
}

async function avatar(env: Env, id: string): Promise<Response> {
  const o = await env.BLOBS.get(`avatars/${id}`);
  if (!o) return fail(404, 'no picture');
  const b = new Uint8Array(await o.arrayBuffer());
  return new Response(b, { headers: { 'content-type': b[0] === 0x89 ? 'image/png' : 'image/jpeg', 'cache-control': 'public, max-age=86400', ...cors } });
}

async function myPackages(env: Env, u: URL, who: Who): Promise<Response> {
  const { results } = await env.DB.prepare(
    `SELECT p.*, v.hash, v.size, v.previews, v.placeholders, v.manifest, ${OWNER} FROM packages p LEFT JOIN versions v ON v.name = p.name AND v.version = p.latest
     LEFT JOIN users u ON u.id = p.owner WHERE p.owner = ? ORDER BY p.updated_at DESC`,
  )
    .bind(who.id)
    .all();
  return json({ packages: results.map((r) => card(r, u.origin)) }, 200, 'no-store');
}

// Favorites: a signed-in person keeps packages on a list of their own; each package counts how many keep it. A package
// taken off the Hub (unlisted, every version taken down, or deleted) stays on the list, marked unavailable, and can
// still be removed from it; it can no longer be added.

/** Why a favorite can no longer be imported, or undefined while it can. */
const unavailable = (r: Row): 'deleted' | 'unlisted' | 'taken-down' | undefined =>
  r.deleted_at || r.pkg_name === null || r.pkg_name === undefined ? 'deleted' : !r.listed ? 'unlisted' : !r.latest ? 'taken-down' : undefined;

async function favorites(env: Env, u: URL, who: Who): Promise<Response> {
  const { results } = await env.DB.prepare(
    `SELECT p.*, f.name AS fav_name, f.title AS fav_title, f.created_at AS favorited, f.deleted_at, p.name AS pkg_name,
       v.hash, v.size, v.previews, v.placeholders, v.manifest, ${OWNER}
     FROM favorites f LEFT JOIN packages p ON p.name = f.name AND f.deleted_at IS NULL
     LEFT JOIN versions v ON v.name = p.name AND v.version = p.latest
     LEFT JOIN users u ON u.id = p.owner
     WHERE f.user_id = ? ORDER BY f.created_at DESC`,
  )
    .bind(who.id)
    .all();
  return json(
    {
      favorites: results.map((r) => {
        const gone = unavailable(r);
        return {
          name: r.fav_name,
          title: r.pkg_name ? r.title : r.fav_title,
          favorited: r.favorited,
          available: !gone,
          ...(gone ? { unavailable: gone } : {}),
          ...(r.pkg_name ? { package: card({ ...r, name: r.pkg_name }, u.origin) } : {}),
        };
      }),
    },
    200,
    'no-store',
  );
}

async function favorite(env: Env, who: Who, name: string, keep: boolean): Promise<Response> {
  if (who.admin) return fail(400, 'MOGA keeps no favorites');
  const had = await env.DB.prepare(`SELECT deleted_at FROM favorites WHERE user_id = ? AND name = ?`).bind(who.id, name).first<{ deleted_at: string | null }>();
  const counted = !!had && !had.deleted_at;
  if (keep) {
    const p = await env.DB.prepare(`SELECT title, listed, latest FROM packages WHERE name = ?`)
      .bind(name)
      .first<{ title: string; listed: number; latest: string | null }>();
    if (!p) return fail(404, `no package ${name}`);
    if (!p.listed || !p.latest) return fail(410, `${name} is no longer on the hub`);
    if (!counted)
      await env.DB.batch([
        env.DB.prepare(
          `INSERT INTO favorites (user_id, name, title, created_at) VALUES (?, ?, ?, ?)
           ON CONFLICT (user_id, name) DO UPDATE SET title = excluded.title, created_at = excluded.created_at, deleted_at = NULL`,
        ).bind(who.id, name, p.title, now()),
        env.DB.prepare(`UPDATE packages SET favorites = favorites + 1 WHERE name = ?`).bind(name),
      ]);
  } else if (had) {
    await env.DB.batch([
      env.DB.prepare(`DELETE FROM favorites WHERE user_id = ? AND name = ?`).bind(who.id, name),
      ...(counted ? [env.DB.prepare(`UPDATE packages SET favorites = max(favorites - 1, 0) WHERE name = ?`).bind(name)] : []),
    ]);
  }
  const n = await env.DB.prepare(`SELECT favorites FROM packages WHERE name = ?`).bind(name).first<{ favorites: number }>();
  return json({ name, favorited: keep, favorites: n?.favorites ?? 0 }, 200, 'no-store');
}

/** The package name after /v1/me/favorites/, or null. */
function favoritePath(pathname: string): string | null {
  if (!pathname.startsWith('/v1/me/favorites/')) return null;
  const name = pathname.slice('/v1/me/favorites/'.length).split('/').map(decodeURIComponent).join('/');
  return NAME.test(name) ? name : null;
}

async function logout(env: Env, req: Request): Promise<Response> {
  const t = (req.headers.get('authorization') ?? '').slice(7).trim();
  await env.DB.prepare(`DELETE FROM sessions WHERE token_hash = ?`)
    .bind(await hex(t))
    .run();
  return json({ ok: true }, 200, 'no-store');
}

const PACKAGE_ACTIONS = ['unlist', 'relist', 'cover'];

/** <name>[/<version>[/yank]] or <name>/<unlist|relist> after /v1/packages/, a name being @scope/name or name. */
function packagePath(rest: string): { name: string; version?: string; action?: string } | null {
  const s = rest.split('/').map(decodeURIComponent);
  const n = s[0].startsWith('@') ? 2 : 1;
  const name = s.slice(0, n).join('/');
  if (!NAME.test(name)) return null;
  if (s.length === n + 1 && PACKAGE_ACTIONS.includes(s[n])) return { name, action: s[n] };
  const [version, action, ...more] = s.slice(n);
  if (more.length || (version !== undefined && !VERSION.test(version))) return null;
  return { name, version, action };
}

export default {
  async fetch(req: Request, env: Env, ctx: Ctx): Promise<Response> {
    const u = new URL(req.url);
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    if (u.pathname === '/' || u.pathname === '/v1') return json({ name: 'MOGA Hub', api: '/v1/packages' });
    if (env.RATE) {
      const ip = req.headers.get('cf-connecting-ip') ?? 'local';
      if (!(await env.RATE.limit({ key: ip })).success) return fail(429, 'too many requests; try again in a minute');
    }
    try {
      if (req.method === 'GET') {
        if (u.pathname === '/v1/packages') return await search(env, u);
        const b = /^\/v1\/blobs\/([^/]+)$/.exec(u.pathname);
        if (b) return await blob(env, ctx, req, b[1]);
        const st = /^\/v1\/stage\/([^/]+)$/.exec(u.pathname);
        if (st) return await stage(env, st[1]);
        const pv = /^\/v1\/previews\/([^/]+)\/([^/]+)$/.exec(u.pathname);
        if (pv) return await preview(env, pv[1], pv[2]);
        if (u.pathname.startsWith('/v1/covers/')) return await cover(env, u.pathname.slice('/v1/'.length));
        const av = /^\/v1\/avatars\/([^/]+)$/.exec(u.pathname);
        if (av) return await avatar(env, decodeURIComponent(av[1]));
        if (u.pathname.startsWith('/v1/packages/')) {
          const p = packagePath(u.pathname.slice('/v1/packages/'.length));
          if (!p || p.action) return fail(404, 'not found');
          return p.version ? await manifest(env, p.name, p.version) : await info(env, u, p.name);
        }
        if (u.pathname === '/v1/me' || u.pathname === '/v1/me/packages' || u.pathname === '/v1/me/favorites') {
          const who = await whoIs(req, env);
          if (!who) return fail(401, 'not signed in');
          if (u.pathname === '/v1/me/favorites') return await favorites(env, u, who);
          return u.pathname === '/v1/me' ? json(await me(env, u, who.id), 200, 'no-store') : await myPackages(env, u, who);
        }
        return fail(404, 'not found');
      }
      if (req.method === 'POST') {
        if (u.pathname === '/v1/auth/device') return await device(env);
        if (u.pathname === '/v1/auth/token') return await token(env, req);
        const who = await whoIs(req, env);
        if (!who) return fail(401, 'sign in first (or publish with MOGA_HUB_TOKEN)');
        if (u.pathname === '/v1/auth/logout') return await logout(env, req);
        if (u.pathname === '/v1/me') return await setMe(env, req, u, who);
        if (u.pathname === '/v1/packages') return await publish(env, req, who);
        if (u.pathname.startsWith('/v1/packages/')) {
          const p = packagePath(u.pathname.slice('/v1/packages/'.length));
          if (p?.version && p.action === 'yank') return await yank(env, req, who, p.name, p.version);
          if (p && !p.version && p.action === 'cover') return await setCover(env, req, u, who, p.name, false);
          if (p && !p.version && p.action) return await setListed(env, who, p.name, p.action === 'relist');
        }
        return fail(404, 'not found');
      }
      const fav = favoritePath(u.pathname);
      if (fav && (req.method === 'PUT' || req.method === 'DELETE')) {
        const who = await whoIs(req, env);
        if (!who) return fail(401, 'sign in first');
        return await favorite(env, who, fav, req.method === 'PUT');
      }
      if (req.method === 'DELETE') {
        const p = u.pathname.startsWith('/v1/packages/') ? packagePath(u.pathname.slice('/v1/packages/'.length)) : null;
        if (!p || p.version || (p.action && p.action !== 'cover')) return fail(404, 'not found');
        const who = await whoIs(req, env);
        if (!who) return fail(401, 'sign in first');
        return p.action === 'cover' ? await setCover(env, req, u, who, p.name, true) : await remove(env, who, p.name);
      }
      return fail(405, 'method not allowed');
    } catch (e) {
      console.error(e);
      return fail(500, 'the hub failed; try again');
    }
  },
};
