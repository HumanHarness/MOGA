// MOGA Hub (DP14): the online library of component packages, at hub.trymoga.app. Anyone may search it, look at a
// package and download one; publishing and taking down need a token. Packages and their pictures are kept in R2 by
// content hash, so a key never changes what it holds and is served with a year-long cache; what is listed, which
// version is the newest and how often each was imported live in D1. A package is checked here exactly as MOGA checks
// it before importing (ops/package-format.ts) and listed at once (no review: publishers are vetted instead).
//
//   GET  /v1/packages?q=&limit=&offset=      search the listed packages, newest first
//   GET  /v1/packages/<name>                 a package and its versions
//   GET  /v1/packages/<name>/<version>       one version's manifest
//   GET  /v1/blobs/<hash>                    the .mogapkg (counts an import; a version taken down is gone)
//   GET  /v1/previews/<hash>/<light|dark>.png
//   POST /v1/packages                        publish: the .mogapkg as the body              (token)
//   POST /v1/packages/<name>/<version>/yank  take a version down: { reason }               (token)
import { NAME, readPackage, VERSION } from '../ops/package-format.ts';

type Row = Record<string, unknown>;
type Stmt = {
  bind(...v: unknown[]): Stmt;
  first<T = Row>(): Promise<T | null>;
  all<T = Row>(): Promise<{ results: T[] }>;
  run(): Promise<unknown>;
};
export type D1 = { prepare(sql: string): Stmt; batch(s: Stmt[]): Promise<unknown> };
type Obj = { arrayBuffer(): Promise<ArrayBuffer> };
export type R2 = {
  get(key: string): Promise<Obj | null>;
  put(key: string, value: Uint8Array, o?: { httpMetadata?: { contentType?: string } }): Promise<unknown>;
};
type Limiter = { limit(o: { key: string }): Promise<{ success: boolean }> };
export type Env = { DB: D1; BLOBS: R2; RATE?: Limiter; HUB_ADMIN_TOKEN?: string };
type Ctx = { waitUntil(p: Promise<unknown>): void };

const cors = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'authorization, content-type',
  'access-control-allow-methods': 'GET, POST, OPTIONS',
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

/** Who may write: for now MOGA itself, by token; signed-in publishers (WorkOS) come next and are checked here. */
function writer(req: Request, env: Env): string | null {
  const auth = req.headers.get('authorization') ?? '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7) : '';
  return env.HUB_ADMIN_TOKEN && token && token === env.HUB_ADMIN_TOKEN ? 'moga' : null;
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

const card = (r: Row, base: string) => {
  const previews = JSON.parse(String(r.previews ?? '[]')) as string[];
  return {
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
    updated: r.updated_at,
    previews: Object.fromEntries(previews.map((p) => [p.replace('.png', ''), `${base}/v1/previews/${r.hash}/${p}`])),
  };
};

async function search(env: Env, u: URL): Promise<Response> {
  const q = (u.searchParams.get('q') ?? '').trim().toLowerCase();
  const limit = Math.min(100, Math.max(1, Number(u.searchParams.get('limit')) || 50));
  const offset = Math.max(0, Number(u.searchParams.get('offset')) || 0);
  const like = `%${q.replace(/[%_\\]/g, (c) => '\\' + c)}%`;
  const { results } = await env.DB.prepare(
    `SELECT p.*, v.hash, v.size, v.previews FROM packages p JOIN versions v ON v.name = p.name AND v.version = p.latest
     WHERE p.latest IS NOT NULL AND (? = '' OR lower(p.name) LIKE ? ESCAPE '\\' OR lower(p.title) LIKE ? ESCAPE '\\'
       OR lower(p.description) LIKE ? ESCAPE '\\' OR lower(p.tag) LIKE ? ESCAPE '\\')
     ORDER BY p.updated_at DESC LIMIT ? OFFSET ?`,
  )
    .bind(q, like, like, like, like, limit, offset)
    .all();
  return json({ packages: results.map((r) => card(r, u.origin)) });
}

async function info(env: Env, u: URL, name: string): Promise<Response> {
  const p = await env.DB.prepare(`SELECT * FROM packages WHERE name = ?`).bind(name).first();
  if (!p) return fail(404, `no package ${name}`);
  const { results } = await env.DB.prepare(`SELECT version, hash, size, previews, state, reason, created_at FROM versions WHERE name = ?`).bind(name).all();
  const versions = results
    .sort((a, b) => compareVersions(String(b.version), String(a.version)))
    .map((v) => ({
      version: v.version,
      hash: v.hash,
      size: v.size,
      state: v.state,
      ...(v.reason ? { reason: v.reason } : {}),
      published: v.created_at,
      url: v.state === 'listed' ? `${u.origin}/v1/blobs/${v.hash}` : undefined,
    }));
  const head = results.find((v) => v.version === p.latest);
  return json({ ...card({ ...p, hash: head?.hash, size: head?.size, previews: head?.previews }, u.origin), versions });
}

async function manifest(env: Env, name: string, version: string): Promise<Response> {
  const v = await env.DB.prepare(`SELECT manifest, state, reason FROM versions WHERE name = ? AND version = ?`).bind(name, version).first();
  if (!v) return fail(404, `no version ${name}@${version}`);
  return json({ ...JSON.parse(String(v.manifest)), state: v.state, ...(v.reason ? { reason: v.reason } : {}) }, 200, 'public, max-age=300');
}

async function blob(env: Env, ctx: Ctx, hash: string): Promise<Response> {
  if (!/^sha256-[0-9a-f]{64}$/.test(hash)) return fail(400, 'not a package hash');
  const v = await env.DB.prepare(`SELECT name, state, reason FROM versions WHERE hash = ? ORDER BY state = 'listed' DESC LIMIT 1`).bind(hash).first();
  if (!v) return fail(404, 'no such package');
  if (v.state !== 'listed') return fail(410, `taken down${v.reason ? `: ${v.reason}` : ''}`);
  const o = await env.BLOBS.get(`blobs/${hash}.mogapkg`);
  if (!o) return fail(404, 'no such package');
  ctx.waitUntil(env.DB.prepare(`UPDATE packages SET imports = imports + 1 WHERE name = ?`).bind(v.name).run());
  return new Response(await o.arrayBuffer(), { headers: { 'content-type': 'application/zip', 'cache-control': 'no-store', ...cors } });
}

async function preview(env: Env, hash: string, file: string): Promise<Response> {
  if (!/^sha256-[0-9a-f]{64}$/.test(hash) || !/^(light|dark)\.png$/.test(file)) return fail(400, 'not a preview');
  const o = await env.BLOBS.get(`previews/${hash}/${file}`);
  if (!o) return fail(404, 'no such preview');
  // a cover can be replaced (it is outside the package hash), so it is cached for an hour, not for good
  return new Response(await o.arrayBuffer(), { headers: { 'content-type': 'image/png', 'cache-control': 'public, max-age=3600', ...cors } });
}

async function publish(env: Env, req: Request, who: string): Promise<Response> {
  const bytes = new Uint8Array(await req.arrayBuffer());
  if (bytes.length > 16 * 1024 * 1024) return fail(413, 'the package is too large');
  let pkg;
  try {
    pkg = readPackage(bytes);
  } catch (e) {
    return fail(400, (e as Error).message);
  }
  const m = pkg.manifest;
  const had = await env.DB.prepare(`SELECT hash FROM versions WHERE name = ? AND version = ?`).bind(m.name, m.version).first<{ hash: string }>();
  if (had && had.hash !== m.hash) return fail(409, `${m.name}@${m.version} is already published with other content; publish a new version`);
  if (had) {
    // the same content again: its covers (outside the hash) may be new, so they replace the old ones
    for (const [file, b] of Object.entries(pkg.previews)) await env.BLOBS.put(`previews/${m.hash}/${file}`, b, { httpMetadata: { contentType: 'image/png' } });
    if (Object.keys(pkg.previews).length)
      await env.DB.prepare(`UPDATE versions SET previews = ? WHERE name = ? AND version = ?`)
        .bind(JSON.stringify(Object.keys(pkg.previews)), m.name, m.version)
        .run();
    return json({ name: m.name, version: m.version, hash: m.hash, already: true }, 200, 'no-store');
  }
  const owner = await env.DB.prepare(`SELECT tag FROM packages WHERE name = ?`).bind(m.name).first();
  await env.BLOBS.put(`blobs/${m.hash}.mogapkg`, bytes, { httpMetadata: { contentType: 'application/zip' } });
  for (const [file, b] of Object.entries(pkg.previews)) await env.BLOBS.put(`previews/${m.hash}/${file}`, b, { httpMetadata: { contentType: 'image/png' } });
  const t = now();
  const scope = m.name.startsWith('@') ? m.name.split('/')[0] : null;
  await env.DB.batch([
    owner
      ? env.DB.prepare(`UPDATE packages SET tag = ?, title = ?, description = ?, license = ?, updated_at = ? WHERE name = ?`).bind(
          m.tag,
          m.title,
          m.description,
          m.license,
          t,
          m.name,
        )
      : env.DB.prepare(
          `INSERT INTO packages (name, scope, kind, tag, title, description, license, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ).bind(m.name, scope, m.kind, m.tag, m.title, m.description, m.license, t, t),
    env.DB.prepare(`INSERT INTO versions (name, version, hash, size, manifest, previews, publisher, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).bind(
      m.name,
      m.version,
      m.hash,
      bytes.length,
      JSON.stringify(m),
      JSON.stringify(Object.keys(pkg.previews)),
      who,
      t,
    ),
  ]);
  const latest = await refreshLatest(env, m.name);
  return json({ name: m.name, version: m.version, hash: m.hash, latest, previews: Object.keys(pkg.previews) }, 201, 'no-store');
}

async function yank(env: Env, req: Request, name: string, version: string): Promise<Response> {
  const body = (await req.json().catch(() => ({}))) as { reason?: string };
  const reason = String(body.reason ?? '').slice(0, 500);
  const v = await env.DB.prepare(`SELECT version FROM versions WHERE name = ? AND version = ?`).bind(name, version).first();
  if (!v) return fail(404, `no version ${name}@${version}`);
  await env.DB.prepare(`UPDATE versions SET state = 'yanked', reason = ? WHERE name = ? AND version = ?`)
    .bind(reason || null, name, version)
    .run();
  return json({ name, version, state: 'yanked', latest: await refreshLatest(env, name) }, 200, 'no-store');
}

/** <name>[/<version>[/yank]] after /v1/packages/, a name being @scope/name or name. */
function packagePath(rest: string): { name: string; version?: string; action?: string } | null {
  const s = rest.split('/').map(decodeURIComponent);
  const n = s[0].startsWith('@') ? 2 : 1;
  const name = s.slice(0, n).join('/');
  if (!NAME.test(name)) return null;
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
        if (b) return await blob(env, ctx, b[1]);
        const pv = /^\/v1\/previews\/([^/]+)\/([^/]+)$/.exec(u.pathname);
        if (pv) return await preview(env, pv[1], pv[2]);
        if (u.pathname.startsWith('/v1/packages/')) {
          const p = packagePath(u.pathname.slice('/v1/packages/'.length));
          if (!p || p.action) return fail(404, 'not found');
          return p.version ? await manifest(env, p.name, p.version) : await info(env, u, p.name);
        }
        return fail(404, 'not found');
      }
      if (req.method === 'POST') {
        const who = writer(req, env);
        if (!who) return fail(401, 'publishing needs a token');
        if (u.pathname === '/v1/packages') return await publish(env, req, who);
        if (u.pathname.startsWith('/v1/packages/')) {
          const p = packagePath(u.pathname.slice('/v1/packages/'.length));
          if (p?.version && p.action === 'yank') return await yank(env, req, p.name, p.version);
        }
        return fail(404, 'not found');
      }
      return fail(405, 'method not allowed');
    } catch (e) {
      console.error(e);
      return fail(500, 'the hub failed; try again');
    }
  },
};
