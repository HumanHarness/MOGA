// Whole projects on MOGA Hub: cloud saves, and the ones made public before projects were packages (DP14). Two acts on one upload:
//   - saving to the cloud keeps a snapshot of the project's files that only its owner sees and opens, on any computer
//     they sign in on. Each person may keep up to their quota (users.quota, else HUB_QUOTA, else 5 GB), counted by
//     their space (space.ts) over the distinct chunks of all their snapshots, rooms and private packages (review.ts),
//     so a video kept in ten snapshots counts once.
//   - publishing makes one snapshot public: listed for anyone to find and open a copy of. Later saves stay private
//     until the owner publishes again; unpublishing makes the project private again.
// A snapshot is a manifest (snapshots/<id>.json in R2: { format: 1, name, files: { "<path>": { size, sha256, chunks } } })
// over chunks: each file cut into pieces of at most CHUNK bytes, each kept once in R2 at chunks/<sha256 hex>, whichever
// projects use it. A save sends only the chunks the Hub lacks (chunks/missing), then the manifest. A project keeps its
// KEEP newest snapshots and the published one; a chunk no snapshot uses is deleted an hour after it was uploaded.
//
//   POST   /v1/chunks/missing { hashes }        which of these chunks the Hub lacks                    (signed in)
//   PUT    /v1/chunks/<sha256-hex>              one chunk, at most CHUNK bytes, checked against its hash (signed in)
//   GET    /v1/chunks/<sha256-hex>?project=<id> a chunk of a public snapshot (anyone) or of your own project; Range
//   GET    /v1/chunks/<sha256-hex>?package=<hash>  a piece of a listed package's media file (anyone); Range
//   POST   /v1/projects { name }                a new cloud project; 403 { limit: 'projects', projects, max } past the
//                                        plan's count of cloud projects (Free: 3, plans.ts projectsOf)       (signed in)
//   GET    /v1/projects?q=&sort=&official=&limit=&offset=  public projects: sort updated (default, newest published),
//                                        hot (opens in the last 7 days), rising (the gain over the week before) or opens
//   GET    /v1/projects/<id>                    a public project; its owner also sees its snapshots and the latest
//   DELETE /v1/projects/<id>                    delete it with its snapshots                           (owner)
//   POST   /v1/projects/<id>/snapshots { manifest, public? }  save a snapshot (its chunks all on the Hub)  (owner)
//   GET    /v1/projects/<id>/snapshots/<sid>[?open=1]  a manifest: the public one (anyone), any (owner); open=1
//                                                  counts an opened copy
//   POST   /v1/projects/<id>/publish            gone (410): a project is published as a package of kind project, and
//                                        the public projects moved there (move-projects.ts)
//   POST   /v1/projects/<id>/unpublish          private again                                          (owner)
//   POST   /v1/projects/<id>/cover              its cover: a PNG, JPEG or WebP as the body, up to 2 MB  (owner)
//   DELETE /v1/projects/<id>/cover
//   (public links to a project, /v1/projects/<id>/share and /v1/shares/<token>: shares.ts)
//   GET    /v1/me/projects[?space=<org>|all]    your cloud projects, with what you use and may keep (bytes, and
//                                        max_projects / counted: cloud projects)                      (signed in)
//   POST   /v1/projects/<id>/reserve { sha256, size }  room for one file of its live-synced room before its first
//                                        chunk (sync.md#media-quota); 413 { used, quota, need } when it does not fit (owner)
//   POST   /v1/projects/<id>/move { space }     to another space: yours or an organization's (orgs.ts)  (owner; org admin)
import { dayOf, RISING_FLOOR } from './listing.ts';
import { chunkSizes, holds, link, reads, release, reserve, spaceUsed, unlink } from './space.ts';
import { ORG_ID } from './orgs.ts';
import { mb, projectLimit, projectsOf, quotaOf } from './plans.ts';

export { chunkSizes };
import { fail, imageType, json, MAX_COVER, now, OWNER, publisherOf, serveImmutable, type Ctx, type Env, type Row, type Who } from './base.ts';
import { may, whoIs } from './who.ts';
import { sharedChunk } from './shares.ts';
import { DELETED, lifeOf, moveProject, RESUME_AFTER_MS } from './project-life.ts';
import { moveIn, setLife, setMeta, spacesOf } from './room-meta.ts';

export const CHUNK = 32 * 1024 * 1024;
export const MAX_FILE = 2 * 1024 ** 3;
export const MAX_FILES = 20_000;
/** How many snapshots a project keeps besides the published one. */
export const KEEP = 10;
export const PROJECT_SORTS = ['updated', 'hot', 'rising', 'opens'] as const;
type ProjectSort = (typeof PROJECT_SORTS)[number];
/** Hot and rising read the opens per day, as the packages' rankings read their downloads (docs/decisions/hub.md#popularity). */
const ORDER: Record<ProjectSort, string> = {
  updated: 'p.published_at DESC',
  hot: 'recent DESC, p.opens DESC, p.published_at DESC',
  rising: 'recent - earlier DESC, recent DESC, p.published_at DESC',
  opens: 'p.opens DESC, p.published_at DESC',
};

export type ManifestFile = { size: number; sha256: string; chunks: string[] };
export type Manifest = { format: 1; name: string; files: Record<string, ManifestFile> };

const HASH = /^sha256-[0-9a-f]{64}$/;
const PROJECT_ID = /^pj[a-z2-7]{20}$/;
const SNAPSHOT_ID = /^sn[a-z2-7]{20}$/;
const newId = (prefix: string) =>
  prefix + [...crypto.getRandomValues(new Uint8Array(20))].map((b) => 'abcdefghijklmnopqrstuvwxyz234567'.charAt(b & 31)).join('');

/** A path a manifest may name: relative, forward slashes, no empty, . or .. segment, no control characters. */
export function safePath(p: string): boolean {
  if (!p || p.length > 512 || p.startsWith('/') || p.includes('\\') || [...p].some((ch) => ch.charCodeAt(0) < 32) || /^[A-Za-z]:/.test(p)) return false;
  return p.split('/').every((s) => s !== '' && s !== '.' && s !== '..');
}

/** Why a manifest cannot be saved, or what it holds. */
export function readManifest(m: unknown): { error: string } | { manifest: Manifest; chunks: Set<string>; size: number; files: number } {
  const x = m as Partial<Manifest> | null;
  if (!x || typeof x !== 'object' || x.format !== 1 || typeof x.files !== 'object' || !x.files) return { error: 'not a project manifest (format 1)' };
  const name = String(x.name ?? '').trim();
  if (!name || name.length > 120) return { error: 'a project is named in 1 to 120 characters' };
  const entries = Object.entries(x.files);
  if (!entries.length) return { error: 'a snapshot holds at least one file' };
  if (entries.length > MAX_FILES) return { error: `a snapshot holds at most ${MAX_FILES} files` };
  if (!x.files['moga.json']) return { error: 'not a MOGA project: it has no moga.json' };
  const chunks = new Set<string>();
  let size = 0;
  for (const [p, f] of entries) {
    if (!safePath(p)) return { error: `${p}: not a path inside the project` };
    if (!f || !Number.isInteger(f.size) || f.size < 0 || f.size > MAX_FILE) return { error: `${p}: a file is at most 2 GB` };
    if (!HASH.test(String(f.sha256))) return { error: `${p}: its sha256 is missing` };
    if (!Array.isArray(f.chunks) || f.chunks.length !== Math.ceil(f.size / CHUNK) || !f.chunks.every((c) => HASH.test(c)))
      return { error: `${p}: its chunks do not match its size` };
    for (const c of f.chunks) chunks.add(c);
    size += f.size;
  }
  return { manifest: { format: 1, name, files: x.files as Record<string, ManifestFile> }, chunks, size, files: entries.length };
}

export { mb, quotaOf };

const SELECT = `SELECT p.*, s.size AS public_size, s.files AS public_files, ${OWNER} FROM projects p
  LEFT JOIN snapshots s ON s.id = p.published LEFT JOIN users u ON u.id = p.owner`;

/** A project as anyone sees it once it is public. */
const card = (r: Row, base: string) => ({
  id: r.id,
  name: r.name,
  title: r.title || r.name,
  description: r.description,
  tags: String(r.tags ?? '')
    .split(',')
    .filter(Boolean),
  license: r.license,
  snapshot: r.published,
  size: r.public_size ?? 0,
  files: r.public_files ?? 0,
  opens: r.opens ?? 0,
  ...(r.recent !== undefined ? { recent: Number(r.recent) } : {}),
  publisher: publisherOf(r, base),
  ...(r.owner === 'moga' ? { official: true } : {}),
  published: r.published_at,
  cover: r.cover ? `${base}/v1/${String(r.cover)}` : undefined,
});

/** A project as its owner sees it: public or not, its newest snapshot and its size. */
const own = (r: Row, base: string) => ({
  ...card(r, base),
  // one that moved into the Marketplace is shared there, as its package
  public: !!r.published && !r.package,
  ...(r.package ? { package: r.package } : {}),
  latest: r.latest,
  // whose space keeps it: the person's id, or an organization's
  space: r.owner,
  latestSize: r.size,
  updated: r.updated_at,
  created: r.created_at,
});

/** A live project (one being deleted is no one's to read or write: project-life.ts). */
async function load(env: Env, id: string) {
  return PROJECT_ID.test(id) ? env.DB.prepare(`${SELECT} WHERE p.id = ? AND p.deleting_at IS NULL`).bind(id).first() : null;
}
/** A project live or being deleted: only deleting it again (which carries the deletion on) reads one being deleted. */
async function loadAny(env: Env, id: string) {
  return PROJECT_ID.test(id) ? env.DB.prepare(`${SELECT} WHERE p.id = ?`).bind(id).first() : null;
}

/** The project when `who` owns it (or is MOGA), else the answer to give. */
async function owned(env: Env, who: Who | null, id: string, deleting = false): Promise<Row | Response> {
  if (!who) return fail(401, 'sign in first');
  const p = await (deleting ? loadAny : load)(env, id);
  if (!p) return fail(404, 'no such project');
  if (!may(who, String(p.owner))) return fail(403, 'this project belongs to someone else');
  return p;
}

async function missing(env: Env, req: Request): Promise<Response> {
  const b = (await req.json().catch(() => ({}))) as { hashes?: unknown };
  const hashes = Array.isArray(b.hashes) ? [...new Set(b.hashes.map(String))] : [];
  if (!hashes.length || hashes.length > 2000 || !hashes.every((h) => HASH.test(h))) return fail(400, 'hashes: 1 to 2000 chunk hashes (sha256-<hex>)');
  const have = await chunkSizes(env, hashes);
  return json({ missing: hashes.filter((h) => !have.has(h)) }, 200, 'no-store');
}

async function putChunk(env: Env, req: Request, who: Who, hash: string): Promise<Response> {
  // a chunk is not anyone's until a save, a room or a package uses it: refused only when every space this person
  // may fill is full (their own first, then their organizations')
  // a chunk a space already holds (a reservation's, sync.md#media-quota) has its room: taken when it was reserved
  let room = false;
  let quota: number | null = null;
  for (const space of [who.id, ...Object.keys(who.orgs ?? {})]) {
    quota = await quotaOf(env, space === who.id ? who : { id: space, admin: false });
    if (quota === null || (await holds(env, space, hash)) || (await spaceUsed(env, space)) < quota) {
      room = true;
      break;
    }
  }
  if (!room) return fail(413, `your cloud space (${mb(quota ?? 0)}) is full; delete a cloud project or a private package first`);
  const declared = Number(req.headers.get('content-length') ?? 0);
  if (declared > CHUNK) return fail(413, `a chunk is at most ${mb(CHUNK)}`);
  const bytes = new Uint8Array(await req.arrayBuffer());
  if (bytes.length > CHUNK) return fail(413, `a chunk is at most ${mb(CHUNK)}`);
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes as Uint8Array<ArrayBuffer>));
  const got = 'sha256-' + [...digest].map((x) => x.toString(16).padStart(2, '0')).join('');
  if (got !== hash) return fail(400, `the chunk is ${got}, not ${hash}`);
  await env.BLOBS.put(`chunks/${hash.slice(7)}`, bytes, { httpMetadata: { contentType: 'application/octet-stream' } });
  // a reserved chunk already has its row (size 0, counted by its space): it gets its size now
  await env.DB.prepare(
    `INSERT INTO chunks (hash, size, created_at) VALUES (?, ?, ?) ON CONFLICT (hash) DO UPDATE SET size = excluded.size WHERE chunks.size = 0`,
  )
    .bind(hash, bytes.length, now())
    .run();
  return json({ hash, size: bytes.length }, 201, 'no-store');
}

async function getChunk(env: Env, req: Request, u: URL, hash: string): Promise<Response> {
  // a piece of a bundle's media file: anyone's, while a listed version with that content is on the Hub
  const pkg = u.searchParams.get('package');
  if (pkg !== null) {
    const ok = await env.DB.prepare(
      `SELECT 1 AS ok FROM package_chunks pc JOIN versions v ON v.hash = pc.package JOIN packages p ON p.name = v.name
       WHERE pc.package = ? AND pc.hash = ? AND v.state IN ('listed', 'pending') AND p.listed LIMIT 1`,
    )
      .bind(pkg, hash)
      .first();
    if (!ok) return fail(404, 'no such chunk');
    return serveImmutable(env, req, `chunks/${hash.slice(7)}`, `"${hash}"`, 'application/octet-stream');
  }
  // a chunk of the snapshot a public link shows: anyone's, while the link is live (shares.ts)
  const share = u.searchParams.get('share');
  if (share !== null) {
    if (!(await sharedChunk(env, share, hash))) return fail(404, 'no such chunk');
    return serveImmutable(env, req, `chunks/${hash.slice(7)}`, `"${hash}"`, 'application/octet-stream');
  }
  const id = u.searchParams.get('project') ?? '';
  if (!PROJECT_ID.test(id)) return fail(400, 'name the project the chunk is for (?project=<id>)');
  // the space keeping the project says which chunks its snapshots and its room use
  const p = await env.DB.prepare(`SELECT owner, published FROM projects WHERE id = ?`).bind(id).first<{ owner: string; published: string | null }>();
  if (!p) return fail(404, 'no such chunk');
  const open = !!p.published && (await reads(env, p.owner, [`s:${p.published}`], hash));
  if (!open) {
    // in one of the project's snapshots, or pointed at by its room's files now or in the last 30 days (live sync)
    if (!may(await whoIs(req, env), p.owner)) return fail(404, 'no such chunk');
    const { results } = await env.DB.prepare(`SELECT id FROM snapshots WHERE project = ?`).bind(id).all<{ id: string }>();
    if (!(await reads(env, p.owner, [...results.map((s) => `s:${s.id}`), `r:${id}`], hash, id))) return fail(404, 'no such chunk');
  }
  return serveImmutable(env, req, `chunks/${hash.slice(7)}`, `"${hash}"`, 'application/octet-stream');
}

async function create(env: Env, req: Request, u: URL, who: Who): Promise<Response> {
  const b = (await req.json().catch(() => ({}))) as { name?: string; space?: string };
  const name = String(b.name ?? '').trim();
  if (!name || name.length > 120) return fail(400, 'a project is named in 1 to 120 characters');
  // whose space keeps it: the person's own, or an organization's they belong to
  const space = b.space ?? who.id;
  if (!may(who, space)) return fail(403, 'you are not in that organization');
  const id = newId('pj');
  const t = now();
  // Free keeps 3 cloud projects (docs/decisions/hub.md#project-limit): counted and inserted in one statement, so two
  // saves at once cannot both take the last place
  const max = await projectsOf(env, who, space);
  await env.DB.prepare(`INSERT INTO projects (id, owner, name, created_at, updated_at) SELECT ?, ?, ?, ?, ? WHERE ? IS NULL OR (${COUNT}) < ?`)
    .bind(id, space, name, t, t, max, space, max)
    .run();
  const made = await load(env, id);
  if (!made) return projectLimit(max ?? 0, await countIn(env, space));
  // its record in its room (room-meta.ts), which says whose it is from now on; cut off before it, the first save writes it
  await setMeta(env, id, { name, updated: t }, space);
  return json(own(made, u.origin), 201, 'no-store');
}

/** The cloud projects a space keeps, as its plan counts them: live ones (not being deleted) that did not move into the
 * Marketplace as a package. */
const COUNT = `SELECT count(*) FROM projects WHERE owner = ? AND deleting_at IS NULL AND package IS NULL`;
async function countIn(env: Env, space: string) {
  return Number((await env.DB.prepare(`SELECT (${COUNT}) AS n`).bind(space).first<{ n: number }>())?.n ?? 0);
}

/** Deletes chunks no space and no package holds, an hour after they were uploaded or let go (a save may still be
 * sending its manifest, a publish its package, a copy its change); a room's deleted file stays held 30 days (space.ts).
 * snapshot_chunks and room_chunks still guard what spaces not yet built held, until the cron empties them. */
async function sweep(env: Env) {
  const hour = new Date(Date.now() - 3_600_000).toISOString();
  const { results } = await env.DB.prepare(
    `SELECT hash FROM chunks WHERE spaces = 0 AND created_at < ? AND (released_at IS NULL OR released_at < ?)
     AND hash NOT IN (SELECT hash FROM package_chunks) AND hash NOT IN (SELECT hash FROM snapshot_chunks) AND hash NOT IN (SELECT hash FROM room_chunks) LIMIT 500`,
  )
    .bind(hour, hour)
    .all<{ hash: string }>();
  if (!results.length) return;
  await env.BLOBS.delete(results.map((r) => `chunks/${r.hash.slice(7)}`));
  for (let i = 0; i < results.length; i += 90) {
    const part = results.slice(i, i + 90).map((r) => r.hash);
    await env.DB.prepare(`DELETE FROM chunks WHERE hash IN (${part.map(() => '?').join(',')})`)
      .bind(...part)
      .run();
  }
}

async function dropSnapshots(env: Env, owner: string, ids: string[]) {
  if (!ids.length) return;
  for (const s of ids) await unlink(env, owner, `s:${s}`);
  const marks = ids.map(() => '?').join(',');
  await env.DB.prepare(`DELETE FROM snapshots WHERE id IN (${marks})`)
    .bind(...ids)
    .run();
  await env.BLOBS.delete(ids.map((s) => `snapshots/${s}.json`));
}

async function save(env: Env, ctx: Ctx, req: Request, u: URL, who: Who, p: Row): Promise<Response> {
  const b = (await req.json().catch(() => null)) as { manifest?: unknown; public?: boolean; base?: string | null; force?: boolean } | null;
  // Two computers saving the same project: a save names the snapshot it started from (base); when another save came
  // in since, it is refused unless forced. Nothing is lost either way: the other save stays in the history.
  if (!b?.public && !b?.force && b?.base !== undefined && (b.base ?? null) !== (p.latest ?? null))
    return json(
      { error: 'the cloud has a newer save of this project (from another computer); open it, or save anyway (force)', conflict: true, latest: p.latest },
      409,
      'no-store',
    );
  const read = readManifest(b?.manifest);
  if ('error' in read) return fail(400, read.error);
  const { manifest, chunks, size, files } = read;
  const all = [...chunks];
  const have = await chunkSizes(env, all);
  const lacking = all.filter((h) => !have.has(h));
  if (lacking.length) return json({ error: `${lacking.length} chunks are not on the Hub yet; send them first`, missing: lacking }, 409, 'no-store');
  for (const [path, f] of Object.entries(manifest.files)) {
    const sum = f.chunks.reduce((n, c) => n + (have.get(c) ?? 0), 0);
    if (sum !== f.size) return fail(400, `${path}: its chunks hold ${sum} bytes, not ${f.size}`);
  }
  const id = newId('sn');
  const t = now();
  const owner = String(p.owner);
  // the space takes room for the snapshot first, in one step that refuses it when the space would go over its quota
  // the space it is saved into: the owner's (an organization's for its members), unlimited for MOGA's own
  const quota = await quotaOf(env, owner === 'moga' ? { id: owner, admin: true } : { id: owner, admin: false });
  const took = await link(
    env,
    owner,
    `s:${id}`,
    all.map((h) => ({ hash: h, size: have.get(h)! })),
    quota,
  );
  if (!took.ok) {
    const used = took.used + took.adds;
    return json(
      { error: `this save needs ${mb(used)} of cloud space and you have ${mb(quota!)}; delete a cloud project or leave large media out`, used, quota },
      413,
      'no-store',
    );
  }
  // which chunks it uses the space keeps (s:<id>); D1 has one row for the snapshot
  await env.BLOBS.put(`snapshots/${id}.json`, new TextEncoder().encode(JSON.stringify(manifest)), { httpMetadata: { contentType: 'application/json' } });
  await env.DB.prepare(`INSERT INTO snapshots (id, project, size, files, public, created_at) VALUES (?, ?, ?, ?, ?, ?)`)
    .bind(id, p.id, size, files, b?.public ? 1 : 0, t)
    .run();
  // a public snapshot is a cleaned copy for others (no chats, no paths): the owner's newest save stays what it was. The
  // room's record first (room-meta.ts), then D1's index
  if (!b?.public) {
    try {
      await setMeta(env, String(p.id), { name: manifest.name, latest: id, updated: t }, owner);
    } catch {
      return fail(410, DELETED.error);
    }
    await env.DB.prepare(`UPDATE projects SET latest = ?, size = ?, name = ?, updated_at = ? WHERE id = ?`).bind(id, size, manifest.name, t, p.id).run();
  }
  // keep the KEEP newest and the published one
  const { results } = await env.DB.prepare(`SELECT id FROM snapshots WHERE project = ? ORDER BY created_at DESC, rowid DESC`).bind(p.id).all<{ id: string }>();
  const old = results
    .slice(KEEP)
    .map((r) => r.id)
    .filter((s) => s !== p.published);
  await dropSnapshots(env, owner, old);
  ctx.waitUntil(sweep(env));
  return json({ project: p.id, snapshot: id, size, files, used: await spaceUsed(env, owner), quota, dropped: old.length }, 201, 'no-store');
}

async function manifestOf(env: Env, ctx: Ctx, req: Request, u: URL, p: Row, sid: string): Promise<Response> {
  if (!SNAPSHOT_ID.test(sid)) return fail(404, 'no such snapshot');
  const isPublic = p.published === sid;
  const who = isPublic ? null : await whoIs(req, env);
  if (!isPublic && !may(who, String(p.owner))) return fail(404, 'no such snapshot');
  const s = await env.DB.prepare(`SELECT id FROM snapshots WHERE id = ? AND project = ?`).bind(sid, p.id).first();
  if (!s) return fail(404, 'no such snapshot');
  const o = await env.BLOBS.get(`snapshots/${sid}.json`);
  if (!o) return fail(404, 'no such snapshot');
  if (isPublic && u.searchParams.get('open') === '1') {
    const asker = await whoIs(req, env);
    if (asker?.id !== p.owner)
      ctx.waitUntil(
        env.DB.batch([
          env.DB.prepare(`UPDATE projects SET opens = opens + 1 WHERE id = ?`).bind(p.id),
          env.DB.prepare(`INSERT INTO project_opens (project, day, count) VALUES (?, ?, 1) ON CONFLICT (project, day) DO UPDATE SET count = count + 1`).bind(
            p.id,
            dayOf(),
          ),
        ]),
      );
  }
  return new Response(await o.arrayBuffer(), {
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': isPublic ? 'public, max-age=300' : 'no-store',
      'access-control-allow-origin': '*',
    },
  });
}

async function info(env: Env, req: Request, u: URL, p: Row): Promise<Response> {
  const who = await whoIs(req, env);
  if (may(who, String(p.owner))) {
    const { results } = await env.DB.prepare(`SELECT id, size, files, public, created_at FROM snapshots WHERE project = ? ORDER BY created_at DESC, rowid DESC`)
      .bind(p.id)
      .all();
    return json(
      { ...own(p, u.origin), snapshots: results.map((s) => ({ id: s.id, size: s.size, files: s.files, public: !!s.public, created: s.created_at })) },
      200,
      'no-store',
    );
  }
  if (!p.published) return fail(404, 'no such project');
  return json(card(p, u.origin));
}

async function search(env: Env, u: URL): Promise<Response> {
  const q = (u.searchParams.get('q') ?? '').trim().toLowerCase();
  const sort = (u.searchParams.get('sort') ?? 'updated') as ProjectSort;
  if (!PROJECT_SORTS.includes(sort)) return fail(400, `sort is one of ${PROJECT_SORTS.join(', ')}`);
  const official = u.searchParams.get('official') === '1';
  const limit = Math.min(100, Math.max(1, Number(u.searchParams.get('limit')) || 30));
  const offset = Math.max(0, Number(u.searchParams.get('offset')) || 0);
  const like = `%${q.replace(/[%_\\]/g, (c) => '\\' + c)}%`;
  const ranked = sort === 'hot' || sort === 'rising';
  const week = dayOf(6),
    fortnight = dayOf(13);
  const { results } = await env.DB.prepare(
    `SELECT * FROM (${SELECT}) p
     ${
       ranked
         ? `LEFT JOIN (SELECT project, sum(CASE WHEN day >= ? THEN count ELSE 0 END) AS recent, sum(CASE WHEN day < ? THEN count ELSE 0 END) AS earlier
              FROM project_opens WHERE day >= ? GROUP BY project) d ON d.project = p.id`
         : ''
     }
     WHERE p.published IS NOT NULL AND p.package IS NULL AND p.deleting_at IS NULL ${official ? `AND p.owner = 'moga'` : ''}
       AND (? = '' OR lower(p.title) LIKE ? ESCAPE '\\' OR lower(p.description) LIKE ? ESCAPE '\\' OR lower(p.tags) LIKE ? ESCAPE '\\' OR lower(p.name) LIKE ? ESCAPE '\\')
       ${sort === 'rising' ? 'AND coalesce(d.recent, 0) >= ? AND coalesce(d.recent, 0) > coalesce(d.earlier, 0)' : ''}
     ORDER BY ${ORDER[sort]} LIMIT ? OFFSET ?`,
  )
    .bind(...(ranked ? [week, week, fortnight] : []), q, like, like, like, like, ...(sort === 'rising' ? [RISING_FLOOR] : []), limit, offset)
    .all();
  return json({ sort, projects: results.map((r) => card(ranked ? { ...r, recent: r.recent ?? 0 } : r, u.origin)) });
}

/** A person's cloud projects (?space=<org id>: an organization's of theirs; all: theirs and their organizations'), with
 * what that space uses and may keep. */
async function mine(env: Env, u: URL, who: Who): Promise<Response> {
  const asked = u.searchParams.get('space') ?? who.id;
  if (asked !== 'all' && !may(who, asked)) return fail(404, 'no such organization');
  const spaces = asked === 'all' ? [who.id, ...Object.keys(who.orgs ?? {})] : [asked];
  const { results } = await env.DB.prepare(
    `${SELECT} WHERE p.owner IN (${spaces.map(() => '?').join(',')}) AND p.deleting_at IS NULL ORDER BY p.updated_at DESC`,
  )
    .bind(...spaces)
    .all();
  const space = asked === 'all' ? who.id : asked;
  return json(
    {
      projects: results.map((r) => own(r, u.origin)),
      used: await spaceUsed(env, space),
      quota: await quotaOf(env, space === who.id ? who : { id: space, admin: false }),
      // how many cloud projects that space may keep (Free: 3), and how many count against it; null: no limit
      max_projects: await projectsOf(env, who, space),
      counted: await countIn(env, space),
    },
    200,
    'no-store',
  );
}

/** Moves a project to another space (yours, or an organization's you are in): its snapshots' and room's chunks are
 * counted there instead, refused when they would leave it over its quota. Taking one out of an organization needs its
 * admin. The bytes stay where they are in R2, and the room stays the same: it is named by the project, not its owner. */
async function move(env: Env, req: Request, u: URL, who: Who, p: Row): Promise<Response> {
  const to = String(((await req.json().catch(() => ({}))) as { space?: string }).space ?? '');
  const from = String(p.owner);
  if (!to || to === from) return fail(400, 'space: the space to move it to (your id or an organization of yours)');
  if (!may(who, to)) return fail(403, 'you are not in that organization');
  if (ORG_ID.test(from) && !may(who, from, 'admin')) return fail(403, "only an organization's admin takes a project out of it");
  // taken out of an organization into a person's own space, it counts there as a new one would
  const max = await projectsOf(env, who, to);
  if (max !== null) {
    const have = await countIn(env, to);
    if (have >= max) return projectLimit(max, have);
  }
  // in its room, in its turn (room-meta.ts MetaCore.move): its snapshots' and room's chunks counted there instead, the
  // old space let go of; then D1's index follows. Cut off anywhere, moving it again finishes it
  const { results: snaps } = await env.DB.prepare(`SELECT id FROM snapshots WHERE project = ?`).bind(p.id).all<{ id: string }>();
  const quota = await quotaOf(env, to === who.id ? who : { id: to, admin: false });
  const r = await moveIn(
    env,
    String(p.id),
    to,
    snaps.map((s) => `s:${s.id}`),
    quota,
  );
  if (r.error === 'quota')
    return json({ error: `it needs more room than ${mb(quota ?? 0)} leaves there; free some first`, used: r.used, quota }, 413, 'no-store');
  if (r.error) return fail(410, DELETED.error);
  await env.DB.prepare(`UPDATE projects SET owner = ?, updated_at = ? WHERE id = ?`).bind(to, r.meta!.updated, p.id).run();
  return json(own((await load(env, String(p.id)))!, u.origin), 200, 'no-store');
}

/** Deletes a cloud project (project-life.ts): marks it, purges its room in the room's turn, lets its space go of it at
 * once (its bytes leave the quota), then deletes the row. Every step is safe to run again: deleting it again, or the
 * daily cron (resumeDeletions), carries on one that stopped half way. */
async function remove(env: Env, ctx: Ctx, p: Row): Promise<Response> {
  const snapshots = await letGo(env, p);
  ctx.waitUntil(sweep(env));
  return json({ id: p.id, deleted: true, snapshots }, 200, 'no-store');
}

async function letGo(env: Env, p: Row): Promise<number> {
  const id = String(p.id);
  // 1. D1's index says deleting: the lists leave it out, a save and a read stop, the daily cron finds it if this stops
  let life = lifeOf(p);
  if (life === 'live') {
    life = moveProject(life, 'deleting', id);
    await env.DB.prepare(`UPDATE projects SET deleting_at = ? WHERE id = ?`).bind(now(), id).run();
  } else life = moveProject(life, 'deleting', id);
  // 2. the room's record says deleting, in its turn: a message under way that read it live ends first, and from then a
  // hello, a link of its media and a public link all stop (room-meta.ts)
  const was = await setLife(env, id, 'deleting');
  if (was.error && was.meta?.life !== 'gone') throw new Error(was.error);
  // 3. the room: its copies told "deleted" and closed, its storage emptied (its public link and counts with it) but
  // for its record
  const r = await env.ROOMS!.get(env.ROOMS!.idFromName(id)).fetch(new Request('https://room/purge', { method: 'POST' }));
  if (!r.ok) throw new Error(`the room did not empty (${r.status}); deleting again carries on`);
  // 4. the space lets go of it now (drop: not kept 30 days), and of its snapshots: every space its record names (a move
  // cut off half way names two, formal/move/Move.tla), and the one D1 says
  const owners = [...new Set([String(p.owner), ...spacesOf(was.meta)])];
  const { results } = await env.DB.prepare(`SELECT id FROM snapshots WHERE project = ?`).bind(id).all<{ id: string }>();
  for (const owner of owners) {
    await dropSnapshots(
      env,
      owner,
      results.map((r) => r.id),
    );
    await unlink(env, owner, `r:${id}`, undefined, true);
    // its uploads' reservations too: their quota comes back now, and a chunk sent for one is no longer held
    await release(env, owner, id);
  }
  if (p.cover) await env.BLOBS.delete(String(p.cover));
  // 5. the room's record says gone: it stays, so the room refuses everyone however long after
  moveProject(life, 'gone', id);
  const gone = await setLife(env, id, 'gone');
  if (gone.error) throw new Error(gone.error);
  // 6. D1's row goes last
  await env.DB.batch([env.DB.prepare(`DELETE FROM projects WHERE id = ?`).bind(id), env.DB.prepare(`DELETE FROM project_opens WHERE project = ?`).bind(id)]);
  return results.length;
}

/** The daily cron: carries on every deletion that stopped half way (a Worker cut off, a room that did not answer). */
export async function resumeDeletions(env: Env, afterMs = RESUME_AFTER_MS) {
  const before = new Date(Date.now() - afterMs).toISOString();
  const { results } = await env.DB.prepare(`${SELECT} WHERE p.deleting_at IS NOT NULL AND p.deleting_at < ?`).bind(before).all();
  for (const p of results) await letGo(env, p).catch(() => {});
  if (results.length) await sweep(env);
}

async function setCover(env: Env, req: Request, u: URL, p: Row, clear: boolean): Promise<Response> {
  let key: string | null = null;
  if (!clear) {
    const b = new Uint8Array(await req.arrayBuffer());
    if (b.length > MAX_COVER) return fail(413, 'a cover is at most 2 MB');
    const type = imageType(b);
    if (!type) return fail(400, 'a cover is a PNG, JPEG or WebP picture');
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', b as Uint8Array<ArrayBuffer>));
    key = `covers/${String(p.id)}/${Array.from(digest.slice(0, 16), (x) => x.toString(16).padStart(2, '0')).join('')}.${type}`;
    await env.BLOBS.put(key, b, { httpMetadata: { contentType: `image/${type}` } });
  }
  await env.DB.prepare(`UPDATE projects SET cover = ?, updated_at = ? WHERE id = ?`).bind(key, now(), p.id).run();
  if (p.cover && p.cover !== key) await env.BLOBS.delete(String(p.cover));
  return json({ id: p.id, cover: key ? `${u.origin}/v1/${key}` : null }, 200, 'no-store');
}

/** Answers a request about whole projects, or null when it is about something else. */
/** Takes room in the project's space for one file of its room before its first chunk is sent (sync.md#media-quota):
 * its chunks' sizes, less those the space holds already, count from now; refused at once when they do not fit. The
 * reservation is let go when the room links the file, or a day after its last chunk. */
async function reserveUpload(env: Env, req: Request, p: Row): Promise<Response> {
  // a deleted project takes no more uploads; 410, not 404, so the copy does not take it for a Hub without reservations
  if (lifeOf(p) !== 'live') return fail(410, DELETED.error);
  const b = (await req.json().catch(() => null)) as { sha256?: unknown; size?: unknown; chunks?: unknown } | null;
  const size = Number(b?.size);
  const chunks = Array.isArray(b?.chunks) ? b.chunks.map(String) : [];
  if (typeof b?.sha256 !== 'string' || !HASH.test(b.sha256) || !Number.isSafeInteger(size) || size < 0) return fail(400, 'sha256 and size of the file');
  if (chunks.length !== Math.ceil(size / CHUNK) || !chunks.every((c) => HASH.test(c))) return fail(400, "chunks: the file's chunk hashes, in order");
  const items = chunks.map((hash, i) => ({ hash, size: i < chunks.length - 1 ? CHUNK : size - CHUNK * (chunks.length - 1) }));
  const owner = String(p.owner);
  const quota = await quotaOf(env, owner === 'moga' ? { id: owner, admin: true } : { id: owner, admin: false });
  const r = await reserve(env, owner, `u:${p.id}:${b.sha256}`, items, quota);
  // deleted while this was under way: letGo may have released already, so this reservation goes now
  if (lifeOf(await loadAny(env, String(p.id))) !== 'live') {
    await release(env, owner, String(p.id));
    return fail(410, DELETED.error);
  }
  if (!r.ok) {
    const need = r.used + r.adds - (quota ?? 0);
    return json(
      { error: `the cloud space is full: ${mb(r.adds)} more does not fit in ${mb(quota ?? 0)}`, full: true, used: r.used, quota, need },
      413,
      'no-store',
    );
  }
  return json({ ok: true, used: r.used, quota, adds: r.adds }, 200, 'no-store');
}

export async function projectRoute(req: Request, env: Env, ctx: Ctx, u: URL): Promise<Response | null> {
  const path = u.pathname;
  const m = req.method;
  if (path === '/v1/me/projects' && m === 'GET') {
    const who = await whoIs(req, env);
    return who ? mine(env, u, who) : fail(401, 'not signed in');
  }
  if (path === '/v1/chunks/missing' && m === 'POST') {
    if (!(await whoIs(req, env))) return fail(401, 'sign in first');
    return missing(env, req);
  }
  const c = /^\/v1\/chunks\/(sha256-[0-9a-f]{64})$/.exec(path);
  if (c) {
    if (m === 'GET') return getChunk(env, req, u, c[1]);
    if (m === 'PUT') {
      const who = await whoIs(req, env);
      return who ? putChunk(env, req, who, c[1]) : fail(401, 'sign in first');
    }
    return fail(405, 'method not allowed');
  }
  if (path.startsWith('/v1/chunks/')) return fail(400, 'not a chunk hash (sha256-<hex>)');
  if (path === '/v1/projects') {
    if (m === 'GET') return search(env, u);
    if (m === 'POST') {
      const who = await whoIs(req, env);
      return who ? create(env, req, u, who) : fail(401, 'sign in first');
    }
    return fail(405, 'method not allowed');
  }
  const r = /^\/v1\/projects\/([^/]+)(?:\/(snapshots|publish|unpublish|cover|move|reserve)(?:\/([^/]+))?)?$/.exec(path);
  if (!r) return path.startsWith('/v1/projects/') ? fail(404, 'not found') : null;
  const [, id, action, sid] = r;
  if (m === 'GET' && !action) {
    const p = await load(env, id);
    return p ? info(env, req, u, p) : fail(404, 'no such project');
  }
  if (m === 'GET' && action === 'snapshots' && sid) {
    const p = await load(env, id);
    return p ? manifestOf(env, ctx, req, u, p, sid) : fail(404, 'no such project');
  }
  const p = await owned(env, await whoIs(req, env), id, (m === 'DELETE' && !action) || (m === 'POST' && action === 'reserve'));
  if (p instanceof Response) return p;
  const who = (await whoIs(req, env))!;
  if (m === 'DELETE' && !action) return remove(env, ctx, p);
  if (m === 'POST' && action === 'move' && !sid) return move(env, req, u, who, p);
  if (m === 'POST' && action === 'snapshots' && !sid) return save(env, ctx, req, u, who, p);
  if (m === 'POST' && action === 'reserve' && !sid) return reserveUpload(env, req, p);
  // a project goes public as a package now (kind project): one library, docs/decisions/hub.md#project-packages
  if (m === 'POST' && action === 'publish' && !sid)
    return fail(410, 'publish the project to the Marketplace as a project package (hub_publish { whole_project: true }); public projects moved there');
  if (m === 'POST' && action === 'unpublish' && !sid) {
    await env.DB.prepare(`UPDATE projects SET published = NULL, updated_at = ? WHERE id = ?`).bind(now(), p.id).run();
    return json(own((await load(env, id))!, u.origin), 200, 'no-store');
  }
  if (action === 'cover' && !sid && (m === 'POST' || m === 'DELETE')) return setCover(env, req, u, p, m === 'DELETE');
  return fail(405, 'method not allowed');
}
