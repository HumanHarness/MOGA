// Cloud projects on MOGA Hub (DP14): saving to the cloud keeps a snapshot of the project's files that only the people of
// its space see and open, on any computer they sign in on. Each space may keep up to its quota, counted by the space
// (space.ts) over the distinct chunks of all its snapshots, rooms and private packages (review.ts), so a video kept in
// ten snapshots counts once. A project is made public as a package of kind project (Marketplace), or followed by a
// public link (shares.ts).
// A snapshot is a manifest (snapshots/<id>.json in R2: { format: 1, name, files: { "<path>": { size, sha256, chunks } } })
// over chunks: each file cut into pieces of at most CHUNK bytes, each kept once in R2 at chunks/<sha256 hex>, whichever
// projects use it. A save sends only the chunks the Hub lacks (chunks/missing), then the manifest. A project keeps its
// KEEP newest snapshots; a chunk no snapshot uses is deleted an hour after it was uploaded.
//
// Where a project is kept (docs/decisions/hub.md#project-rooms, #project-lists, #room-saves): its room keeps its record
// (whose it is, its life) and its saves, each saved in the room's turn (room-meta.ts); its space keeps it in its list
// (space-projects.ts). D1 keeps no row per project or save.
//
//   POST   /v1/chunks/missing { hashes }        which of these chunks the Hub lacks                    (signed in)
//   PUT    /v1/chunks/<sha256-hex>              one chunk, at most CHUNK bytes (CHUNK + SEALED sealed), checked against its hash (signed in)
//   GET    /v1/chunks/<sha256-hex>?project=<id> a chunk of your own project; Range
//   GET    /v1/chunks/<sha256-hex>?package=<hash>  a piece of a listed package's media file (anyone); Range
//   POST   /v1/projects { name, space? }        a new cloud project; 403 { limit: 'projects', projects, max } past the
//                                        plan's count of cloud projects (Free: 3, plans.ts projectsOf)       (signed in)
//   GET    /v1/projects/<id>                    the project with its snapshots                         (owner)
//   DELETE /v1/projects/<id>                    delete it with its snapshots                           (owner)
//   POST   /v1/projects/<id>/snapshots { manifest }  save a snapshot (its chunks all on the Hub)        (owner)
//   GET    /v1/projects/<id>/snapshots/<sid>    a manifest                                             (owner)
//   POST   /v1/projects/<id>/cover              its cover: a PNG, JPEG or WebP as the body, up to 2 MB  (owner)
//   DELETE /v1/projects/<id>/cover
//   (public links to a project, /v1/projects/<id>/share and /v1/shares/<token>: shares.ts)
//   GET    /v1/me/projects[?space=<org>|all]    your cloud projects, with what you use and may keep (bytes, and
//                                        max_projects / counted: cloud projects)                      (signed in)
//   POST   /v1/projects/<id>/reserve { sha256, size }  room for one file of its live-synced room before its first
//                                        chunk (sync.md#media-quota); 413 { used, quota, need } when it does not fit (owner)
//   POST   /v1/projects/<id>/move { space }     to another space: yours or an organization's (orgs.ts)  (owner; org admin)
//   (cloud renders, a render's video kept in a space to download, /v1/me/renders… and /v1/renders/…: renders.ts)
import type { ProjectSupport } from '../core/sync-patch.ts';
import { UPGRADE } from '../ops/sync-kinds.ts';
import { LEGACY_HELD, legacyOwnedBy } from './legacy.ts';
import { holds, listAsk, reads, release, reserve, spaceUsed } from './space.ts';
import { renderRoute } from './renders.ts';
import { chunkSizes, claimChunk, landChunk, sweepChunks } from './ledger.ts';
import { ORG_ID } from './orgs.ts';
import { closedSpace, mb, projectLimit, projectsOf, quotaOf } from './plans.ts';

import { fail, imageType, json, MAX_COVER, now, serveImmutable, type Ctx, type Env, type Row, type Who } from './base.ts';
import { may, whoIs } from './who.ts';
import { sharedChunk } from './shares.ts';
import { DELETED, lifeOf } from './project-life.ts';
import { letGo } from './project-delete.ts';
import { metaOf, moveIn, saveIn, setMeta, snapsOf, type MetaAnswer, type ProjectMeta } from './room-meta.ts';
import type { Listed } from './space-projects.ts';

export const CHUNK = 32 * 1024 * 1024;
/** What an end-to-end encrypted project's chunk adds to its piece (the AES-GCM tag, ops/seal.ts): the Hub never reads a
 * chunk, so a sealed one is any other chunk, named by the sha256 of its bytes, up to CHUNK + SEALED bytes. */
export const SEALED = 16;
export const MAX_FILE = 2 * 1024 ** 3;
export const MAX_FILES = 20_000;
/** How many snapshots a project keeps. */
export { KEEP } from './room-meta.ts';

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

/** A project as the people of its space see it. The fields of a public card it once had stay, empty, for the clients
 * that read them. */
const own = (r: Row, base: string) => ({
  id: r.id,
  name: r.name,
  title: r.name,
  description: '',
  tags: [],
  license: null,
  snapshot: null,
  size: 0,
  files: 0,
  opens: 0,
  published: null,
  public: false,
  cover: r.cover ? `${base}/v1/${String(r.cover)}` : undefined,
  latest: r.latest,
  // whose space keeps it: the person's id, or an organization's
  space: r.owner,
  latestSize: r.size,
  updated: r.updated_at,
  created: r.created_at,
});

/** A project as its room's record and its space's list have it, as one row (deleting_at: when its deletion started). */
const rowOf = (m: ProjectMeta, l: Listed | null | undefined): Row => ({
  id: m.id,
  owner: m.owner,
  name: m.name,
  latest: m.latest,
  size: l?.size ?? 0,
  cover: l?.cover ?? null,
  created_at: l?.created ?? m.updated,
  updated_at: m.updated,
  deleting_at: m.life === 'live' ? null : (l?.deleting ?? m.updated),
  also: m.also ?? [],
});

/** A project live or being deleted, read from its room and its space; null when there is none, or it is gone. */
async function loadAny(env: Env, id: string): Promise<Row | null> {
  const m = PROJECT_ID.test(id) ? await metaOf(env, id) : null;
  if (!m || m.life === 'gone') return null;
  return rowOf(m, (await listAsk(env, m.owner, { op: 'project', id })).project);
}
/** A live project (one being deleted is no one's to read or write: project-life.ts). */
async function load(env: Env, id: string) {
  const p = await loadAny(env, id);
  return p && lifeOf(p) === 'live' ? p : null;
}

/** The project when `who` may work on it (its space is theirs, or they are MOGA), else the answer to give. deleting:
 * one being deleted too (only deleting it again, which carries the deletion on, and a late reservation read one). */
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
  let used = 0;
  for (const space of [who.id, ...Object.keys(who.orgs ?? {})]) {
    quota = await quotaOf(env, space === who.id ? who : { id: space, admin: false });
    if (quota === null || (await holds(env, space, hash)) || (used = await spaceUsed(env, space)) < quota) {
      room = true;
      break;
    }
  }
  // `full` tells a full space from the other 413 below (a chunk too large), which a client must not read as full; the
  // numbers are the last space's, as a refused save's are, for the Studio to say
  if (!room)
    return json(
      { error: `your cloud space (${mb(quota ?? 0)}) is full; delete a cloud project or a private package first`, full: true, used, quota },
      413,
      'no-store',
    );
  const declared = Number(req.headers.get('content-length') ?? 0);
  if (declared > CHUNK + SEALED) return fail(413, `a chunk is at most ${mb(CHUNK)}`);
  const bytes = new Uint8Array(await req.arrayBuffer());
  if (bytes.length > CHUNK + SEALED) return fail(413, `a chunk is at most ${mb(CHUNK)}`);
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes as Uint8Array<ArrayBuffer>));
  const got = 'sha256-' + [...digest].map((x) => x.toString(16).padStart(2, '0')).join('');
  if (got !== hash) return fail(400, `the chunk is ${got}, not ${hash}`);
  // its row claimed before the bytes are written, so the sweep never deletes them after; refused while the sweep is
  // taking it (ledger.ts, formal/ledger Claim): sent again in a moment, it lands
  if (!(await claimChunk(env, hash))) return busy();
  await env.BLOBS.put(`chunks/${hash.slice(7)}`, bytes, { httpMetadata: { contentType: 'application/octet-stream' } });
  // a reserved chunk already has its row (size 0, counted by its space): it gets its size now
  if (!(await landChunk(env, hash, bytes.length))) return busy();
  return json({ hash, size: bytes.length }, 201, 'no-store');
}

const busy = () => json({ error: 'the Hub is cleaning up this chunk; send it again in a moment', retry: true }, 503, 'no-store');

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
  const m = await metaOf(env, id);
  if (!m || m.life !== 'live' || !may(await whoIs(req, env), m.owner)) return fail(404, 'no such chunk');
  // in one of the project's snapshots, or pointed at by its room's files now or in the last 30 days (live sync)
  const snaps = await snapsOf(env, id);
  if (!(await reads(env, m.owner, [...snaps.map((s) => `s:${s.id}`), `r:${id}`], hash, id))) return fail(404, 'no such chunk');
  return serveImmutable(env, req, `chunks/${hash.slice(7)}`, `"${hash}"`, 'application/octet-stream');
}

async function create(env: Env, req: Request, u: URL, who: Who): Promise<Response> {
  const b = (await req.json().catch(() => ({}))) as { name?: string; space?: string };
  const name = String(b.name ?? '').trim();
  if (!name || name.length > 120) return fail(400, 'a project is named in 1 to 120 characters');
  // whose space keeps it: the person's own, or an organization's they belong to
  const space = b.space ?? who.id;
  if (!may(who, space)) return fail(403, 'you are not in that organization');
  // Free keeps 3 cloud projects (docs/decisions/hub.md#project-limit): one past them is not made. Its first save counts
  // again, in one step with listing it (save), so two made at once cannot both take the last place
  const max = await projectsOf(env, who, space);
  if (max !== null) {
    const have = await countIn(env, space);
    if (have >= max) return projectLimit(max, have);
  }
  // its first save would be refused: said before a record is made for it
  const closed = await closedSpace(env, space);
  if (closed) return closed;
  const id = newId('pj');
  const t = now();
  // only its record in its room (room-meta.ts), which says whose it is: its space lists it at its first save
  // (docs/decisions/sync.md#create), so a maker cut off before saving leaves nothing in any list. A day later its room
  // keeps what it holds as its first save, or lets it go (MetaCore.settle)
  const meta = await setMeta(env, id, { name, updated: t }, space);
  const row: Listed = { id, name, latest: null, size: 0, cover: null, created: t, updated: t, deleting: null };
  return json(own(rowOf(meta, row), u.origin), 201, 'no-store');
}

/** The cloud projects a space keeps, as its plan counts them: live ones (not being deleted). */
const countIn = async (env: Env, space: string) => (await listAsk(env, space, { op: 'projects' })).count;

/** Deletes chunks no space and no package holds, an hour after they were uploaded, touched or let go (a save may still be
 * sending its manifest, a publish its package, a copy its change), shard by shard of the chunk ledger (ledger.ts
 * sweepChunks): the daily cron. D1 spares the ones a package lists or a project not yet carried over uses; a room's
 * deleted file stays held 30 days (space.ts). */
export async function sweep(env: Env, now = Date.now()) {
  await sweepChunks(
    env,
    async (hashes) => {
      const keep = new Set<string>();
      for (let i = 0; i < hashes.length; i += 90) {
        const part = hashes.slice(i, i + 90);
        const marks = part.map(() => '?').join(',');
        const { results } = await env.DB.prepare(
          `SELECT hash FROM package_chunks WHERE hash IN (${marks}) UNION SELECT hash FROM (${LEGACY_HELD}) WHERE hash IN (${marks})`,
        )
          .bind(...part, ...part)
          .all<{ hash: string }>();
        for (const r of results) keep.add(r.hash);
      }
      return keep;
    },
    now,
  );
}

const conflict = (latest: unknown) =>
  json(
    { error: 'the cloud has a newer save of this project (from another computer); open it, or save anyway (force)', conflict: true, latest },
    409,
    'no-store',
  );

async function save(env: Env, ctx: Ctx, req: Request, u: URL, who: Who, p: Row): Promise<Response> {
  const b = (await req.json().catch(() => null)) as (ProjectSupport & { manifest?: unknown; public?: boolean; base?: string | null; force?: boolean }) | null;
  const read = readManifest(b?.manifest);
  if ('error' in read) return fail(400, read.error);
  // a save already behind is told so before its chunks are checked (the room checks again: MetaCore.save)
  if (!b?.public && !b?.force && b?.base !== undefined && (b.base ?? null) !== (p.latest ?? null)) return conflict(p.latest);
  const { manifest, chunks, size, files } = read;
  const all = [...chunks];
  const have = await chunkSizes(env, all);
  const lacking = all.filter((h) => !have.has(h));
  if (lacking.length) return json({ error: `${lacking.length} chunks are not on the Hub yet; send them first`, missing: lacking }, 409, 'no-store');
  for (const [path, f] of Object.entries(manifest.files)) {
    const sum = f.chunks.reduce((n, c) => n + (have.get(c) ?? 0), 0);
    // a sealed file's chunks each hold SEALED bytes more than its pieces
    if (sum !== f.size && sum !== f.size + SEALED * f.chunks.length) return fail(400, `${path}: its chunks hold ${sum} bytes, not ${f.size}`);
  }
  const id = newId('sn');
  const t = now();
  const key = `snapshots/${id}.json`;
  await env.BLOBS.put(key, new TextEncoder().encode(JSON.stringify(manifest)), { httpMetadata: { contentType: 'application/json' } });
  // the manifest first, then the save in the project's room, in its turn (room-meta.ts MetaCore.save): its chunks taken
  // in the space the room names now within its quota, kept as the newest, the oldest past KEEP let go. Two computers
  // saving the same project: a save names the save it started from (base); when another came in since, it is refused
  // unless forced. Nothing is lost either way: the other save stays in the history.
  const items = all.map((h) => ({ hash: h, size: have.get(h)! }));
  const snap = { id, size, files, public: !!b?.public, created: t };
  const support = { projectFiles: b?.projectFiles === true, projectSources: b?.projectSources === true };
  const keep = { support, ...(b?.base !== undefined ? { base: b.base ?? null } : {}), ...(b?.force ? { force: true } : {}) };
  let owner = String(p.owner);
  let quota: number | null = null;
  let r: MetaAnswer = { meta: null, error: 'moved' };
  // moved to another space since it was read: saved there, within that space's quota
  for (let i = 0; i < 3 && r.error === 'moved'; i++) {
    if (i) {
      owner = r.meta!.owner;
      // The move can take a project out of the saving member's organization.
      if (!may(who, owner)) {
        await env.BLOBS.delete(key);
        return fail(403, 'this project belongs to someone else');
      }
    }
    // the space it is saved into: the owner's (an organization's for its members), unlimited for MOGA's own
    quota = await quotaOf(env, owner === 'moga' ? { id: owner, admin: true } : { id: owner, admin: false });
    r = await saveIn(env, { op: 'save', id: String(p.id), owner, snap, name: manifest.name, items, quota, ...keep });
  }
  if (r.error) {
    await env.BLOBS.delete(key);
    if (r.error === 'upgrade') return fail(409, UPGRADE.error);
    if (r.error === 'conflict') return conflict(r.meta?.latest ?? null);
    if (r.error === 'quota')
      return (
        (await closedSpace(env, owner)) ??
        json(
          {
            error: `this save needs ${mb(r.used ?? 0)} of cloud space and you have ${mb(quota!)}; delete a cloud project or leave large media out`,
            full: true,
            used: r.used,
            quota,
          },
          413,
          'no-store',
        )
      );
    if (r.error === 'moved') return fail(409, 'the project moved while it was saved; save again');
    if (r.error === 'missing')
      return json({ error: `${r.missing!.length} chunks are not on the Hub yet; send them first`, missing: r.missing }, 409, 'no-store');
    return fail(410, DELETED.error);
  }
  // a public snapshot is a cleaned copy for others (no chats, no paths): the owner's newest save stays what it was. Its
  // space's list follows the room
  const space = r.meta!.owner;
  if (!b?.public) {
    // its first save lists it in its space (create), counted against the plan's limit in the same step
    const listed = (await listAsk(env, space, { op: 'project', id: String(p.id) })).project;
    if (!listed) {
      const max = await projectsOf(env, who, space);
      const row: Listed = { id: String(p.id), name: manifest.name, latest: id, size, cover: null, created: String(p.created_at), updated: t, deleting: null };
      const added = await listAsk(env, space, { op: 'project_add', row, max });
      if (!added.ok) {
        // past the limit (another project took the last place since it was made): it goes, its save with it
        await letGo(env, { ...p, owner: space });
        return projectLimit(max ?? 0, added.count);
      }
    } else await listAsk(env, space, { op: 'project_set', id: String(p.id), set: { name: manifest.name, latest: id, size, updated: t } });
  }
  return json({ project: p.id, snapshot: id, size, files, used: await spaceUsed(env, space), quota, dropped: r.dropped?.length ?? 0 }, 201, 'no-store');
}

async function manifestOf(env: Env, req: Request, p: Row, sid: string): Promise<Response> {
  if (!SNAPSHOT_ID.test(sid)) return fail(404, 'no such snapshot');
  if (!may(await whoIs(req, env), String(p.owner))) return fail(404, 'no such snapshot');
  if (!(await snapsOf(env, String(p.id))).some((s) => s.id === sid)) return fail(404, 'no such snapshot');
  const o = await env.BLOBS.get(`snapshots/${sid}.json`);
  if (!o) return fail(404, 'no such snapshot');
  return new Response(await o.arrayBuffer(), {
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'access-control-allow-origin': '*' },
  });
}

async function info(env: Env, req: Request, u: URL, p: Row): Promise<Response> {
  if (!may(await whoIs(req, env), String(p.owner))) return fail(404, 'no such project');
  return json({ ...own(p, u.origin), snapshots: await snapsOf(env, String(p.id)) }, 200, 'no-store');
}

/** A person's cloud projects (?space=<org id>: an organization's of theirs; all: theirs and their organizations'), with
 * what that space uses and may keep. */
async function mine(env: Env, u: URL, who: Who): Promise<Response> {
  const asked = u.searchParams.get('space') ?? who.id;
  if (asked !== 'all' && !may(who, asked)) return fail(404, 'no such organization');
  const spaces = asked === 'all' ? [who.id, ...Object.keys(who.orgs ?? {})] : [asked];
  // a project kept in D1 before rooms kept projects is taken by its room first, which lists it (legacy.ts)
  for (const owner of spaces) for (const id of await legacyOwnedBy(env, owner)) await metaOf(env, id);
  // each space's own list (a move cut off half way lists the project in both until it is moved again)
  const lists = await Promise.all(spaces.map(async (owner) => ({ owner, list: (await listAsk(env, owner, { op: 'projects' })).projects ?? [] })));
  const rows = lists.flatMap(({ owner, list }) =>
    list.map((l) => ({ id: l.id, owner, name: l.name, latest: l.latest, size: l.size, cover: l.cover, created_at: l.created, updated_at: l.updated })),
  );
  rows.sort((a, b) => (a.updated_at < b.updated_at ? 1 : a.updated_at > b.updated_at ? -1 : 0));
  const space = asked === 'all' ? who.id : asked;
  return json(
    {
      projects: rows.map((r) => own(r, u.origin)),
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
  // a move cut off half way is in the new space already: asked again, it finishes letting the old one go
  const again = to === from && (p.also as string[]).length > 0;
  if (!to || (to === from && !again)) return fail(400, 'space: the space to move it to (your id or an organization of yours)');
  if (!may(who, to)) return fail(403, 'you are not in that organization');
  if (ORG_ID.test(from) && !may(who, from, 'admin')) return fail(403, "only an organization's admin takes a project out of it");
  // taken out of an organization into a person's own space, it counts there as a new one would
  const max = again ? null : await projectsOf(env, who, to);
  if (max !== null) {
    const have = await countIn(env, to);
    if (have >= max) return projectLimit(max, have);
  }
  // in its room, in its turn (room-meta.ts MetaCore.move): its snapshots' and room's chunks counted there instead and
  // the new space lists it, then the old space lets go of both. Cut off anywhere, moving it again finishes it
  // one whose bytes that space holds already adds nothing to its quota, so an organization that keeps nothing new is asked
  // before; a move cut off half way is in it already and is finished
  const closed = again ? null : await closedSpace(env, to);
  if (closed) return closed;
  const quota = await quotaOf(env, to === who.id ? who : { id: to, admin: false });
  const r = await moveIn(env, String(p.id), to, quota);
  if (r.error === 'quota')
    return json({ error: `it needs more room than ${mb(quota ?? 0)} leaves there; free some first`, used: r.used, quota }, 413, 'no-store');
  if (r.error === 'missing') return fail(503, 'some of its media is being cleaned up on the Hub; move it again in a minute');
  if (r.error) return fail(410, DELETED.error);
  return json(own((await load(env, String(p.id)))!, u.origin), 200, 'no-store');
}

/** Deletes a cloud project (project-delete.ts letGo). Every step is safe to run again: deleting it again, or its room's
 * alarm, carries on one that stopped half way. */
async function remove(env: Env, ctx: Ctx, p: Row): Promise<Response> {
  const snapshots = await letGo(env, p);
  return json({ id: p.id, deleted: true, snapshots }, 200, 'no-store');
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
  await listAsk(env, String(p.owner), { op: 'project_set', id: String(p.id), set: { cover: key } });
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
  if (r.missing) return fail(503, 'the Hub is cleaning up a chunk of this file; send it again in a minute');
  if (!r.ok) {
    const need = r.used + r.adds - (quota ?? 0);
    return (
      (await closedSpace(env, owner)) ??
      json({ error: `the cloud space is full: ${mb(r.adds)} more does not fit in ${mb(quota ?? 0)}`, full: true, used: r.used, quota, need }, 413, 'no-store')
    );
  }
  return json({ ok: true, used: r.used, quota, adds: r.adds }, 200, 'no-store');
}

export async function projectRoute(req: Request, env: Env, ctx: Ctx, u: URL): Promise<Response | null> {
  const path = u.pathname;
  const m = req.method;
  // a cloud render's routes (renders.ts): its bytes are chunks like a save's
  const rendered = await renderRoute(req, env, u);
  if (rendered) return rendered;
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
    if (m === 'POST') {
      const who = await whoIs(req, env);
      return who ? create(env, req, u, who) : fail(401, 'sign in first');
    }
    return fail(405, 'method not allowed');
  }
  const r = /^\/v1\/projects\/([^/]+)(?:\/(snapshots|cover|move|reserve)(?:\/([^/]+))?)?$/.exec(path);
  if (!r) return path.startsWith('/v1/projects/') ? fail(404, 'not found') : null;
  const [, id, action, sid] = r;
  if (m === 'GET' && !action) {
    const p = await load(env, id);
    return p ? info(env, req, u, p) : fail(404, 'no such project');
  }
  if (m === 'GET' && action === 'snapshots' && sid) {
    const p = await load(env, id);
    return p ? manifestOf(env, req, p, sid) : fail(404, 'no such project');
  }
  const p = await owned(env, await whoIs(req, env), id, (m === 'DELETE' && !action) || (m === 'POST' && action === 'reserve'));
  if (p instanceof Response) return p;
  const who = (await whoIs(req, env))!;
  if (m === 'DELETE' && !action) return remove(env, ctx, p);
  if (m === 'POST' && action === 'move' && !sid) return move(env, req, u, who, p);
  if (m === 'POST' && action === 'snapshots' && !sid) return save(env, ctx, req, u, who, p);
  if (m === 'POST' && action === 'reserve' && !sid) return reserveUpload(env, req, p);
  if (action === 'cover' && !sid && (m === 'POST' || m === 'DELETE')) return setCover(env, req, u, p, m === 'DELETE');
  return fail(405, 'method not allowed');
}
