// Public read-only links to cloud projects (docs/decisions/hub.md#public-shares): a paid owner lets anyone holding a link
// see a cloud project as it is now, signed in or not, as Figma's view links do: the web version's viewer shows it
// (app.trymoga.app/s/<token>) and, while the project is live-synced, joins its room read-only and follows every change.
// What the link shows is the project's room when it is newer than its newest cloud save, else that save: the work
// always, its chats, version history, documents and the library's feedback only when its owner ticks them (include,
// sharePartOf), never renders, golden frames or anything hidden, and moga.json cleaned of its owner's paths. Nothing is copied: the link reads the chunks the
// project uses now, so it costs its owner no space. The token is not the project's id, so the link gives away nothing
// else, and resetting it ends every copy of the old link.
//
// Who may: the project's space decides, read again on every open, so a plan that lapses or an organization that tightens
// its policy pauses every link at once (410) and loosening or paying again brings them back with the same token.
//   - a person's project: Plus, Pro or Studio (the trial too); never Free
//   - an organization's: one on a plan, whose policy (`publicShare`, set by its admins) is `members` (any member shares)
//     or `admins` (only admins share); `off`, the default, keeps its projects to its members' own links
//   - MOGA's: always
// MOGA takes down any link (taken_down, with a reason its owner reads). Turning on, changing, resetting, stopping and every
// policy change are kept in the audit trail, whoever did them.
//
//   GET    /v1/projects/<id>/share                  the link as its owner sees it, and whether it may be shared (member)
//   POST   /v1/projects/<id>/share { include?, allow_copy?, start? }  share the project, or change what the link shows
//   DELETE /v1/projects/<id>/share                  stop sharing: the link ends
//   POST   /v1/projects/<id>/share/reset            a new token: the old link ends
//   GET    /v1/shares/<token>                       anyone: the project's name, its publisher, its files now (inline or
//                                                   as chunks), whether it is live (a room to follow)
//   GET    /v1/chunks/<hash>?share=<token>          anyone: a chunk those files use (projects.ts asks sharedChunk)
//   WS     /v1/rooms/<project> hello { share }      anyone: follows the room read-only (room.ts asks viewerMay)
//   POST   /v1/shares/<token>/copy { space? }       the project as it is now, as a new cloud project of one's own (signed in)
//   GET    /v1/orgs/<id>/policy                     an organization's sharing policy                         (member)
//   PUT    /v1/orgs/<id>/policy { public_share }    off, admins or members                                   (admin)
//   PUT    /v1/admin/shares/<token> { reason }      MOGA takes a link down (reason) or puts it back (null)   (MOGA)
import { fail, governs, json, now, OWNER, publisherOf, type Ctx, type Env, type Row, type Who } from './base.ts';
import { audit } from './audit.ts';
import { ORG_ID, orgQuota } from './orgs.ts';
import { mb, planOf, quotaOf } from './plans.ts';
import { chunkSizes, link, orgAsk, reads, spaceUsed, type OrgProfile } from './space.ts';
import { may, whoIs } from './who.ts';
import { chunksOf, isBytes, type Change, type Files } from '../core/sync-patch.ts';
import { portableConfigOf, SHARE_PARTS, sharePartOf, type SharePart } from '../ops/package-format.ts';

const TOKEN = /^sh_[a-z2-7]{22}$/;
const PROJECT_ID = /^pj[a-z2-7]{20}$/;
export const POLICIES = ['off', 'admins', 'members'] as const;
export type Policy = (typeof POLICIES)[number];
const random = (prefix: string, n: number) =>
  prefix + [...crypto.getRandomValues(new Uint8Array(n))].map((b) => 'abcdefghijklmnopqrstuvwxyz234567'.charAt(b & 31)).join('');
const newToken = () => random('sh_', 22);

/** Why a space's projects cannot be shared publicly now, or who in it may share them. */
export type Shareable = { ok: true; by: 'members' | 'admins' } | { ok: false; reason: 'plan' | 'policy'; error: string };

export async function shareable(env: Env, owner: string): Promise<Shareable> {
  if (owner === 'moga') return { ok: true, by: 'members' };
  if (ORG_ID.test(owner)) {
    const o = env.SPACES ? (await orgAsk(env, owner, { op: 'org' })).org : null;
    if (!o?.plan) return { ok: false, reason: 'plan', error: 'this organization is on no plan; public links need Team or Enterprise' };
    const p = o.publicShare ?? 'off';
    if (p === 'off') return { ok: false, reason: 'policy', error: "this organization's policy keeps its projects to its members" };
    return { ok: true, by: p };
  }
  const plan = (await planOf(env, owner)).plan;
  if (plan === 'free') return { ok: false, reason: 'plan', error: 'public links are part of Plus, Pro and Studio' };
  return { ok: true, by: 'members' };
}

const shareOf = (env: Env, project: string) => env.DB.prepare(`SELECT * FROM shares WHERE project = ?`).bind(project).first<Row>();
const byToken = (env: Env, token: string) => (TOKEN.test(token) ? env.DB.prepare(`SELECT * FROM shares WHERE token = ?`).bind(token).first<Row>() : null);

/** A project is deleted: its link goes with it. */
export const dropShare = (env: Env, project: string) => env.DB.prepare(`DELETE FROM shares WHERE project = ?`).bind(project).run();

// ---- what a link shows -------------------------------------------------------------------------------------------

/** The parts a link shows besides the work, as kept in shares.include. */
export const partsOf = (include: unknown): SharePart[] =>
  String(include ?? '')
    .split(',')
    .filter((x): x is SharePart => (SHARE_PARTS as readonly string[]).includes(x));
const kept = (path: string, include: SharePart[]) => {
  const part = sharePartOf(path);
  return part === 'work' || (!!part && include.includes(part));
};

/** A file as others may see it: left out (undefined) when its part is not shown, moga.json without local paths. */
export function publicFile(path: string, v: unknown, include: SharePart[] = []): unknown {
  if (!kept(path, include)) return undefined;
  if (path !== 'moga.json') return v;
  if (v && typeof v === 'object' && !isBytes(v)) return portableConfigOf(v as Record<string, unknown>);
  if (typeof v === 'string') {
    try {
      return JSON.stringify(portableConfigOf(JSON.parse(v)), null, 2) + '\n';
    } catch {
      return undefined;
    }
  }
  return undefined;
}

/** The files others may see, of a project's files as its room or a save holds them. */
export function publicFiles(files: Files, include: SharePart[] = []): Files {
  const out: Files = {};
  for (const [p, v] of Object.entries(files)) {
    const x = publicFile(p, v, include);
    if (x !== undefined) out[p] = x;
  }
  return out;
}

/** A change others may see: only those to files they see; one that sets moga.json is sent as the whole cleaned file. */
export function publicChanges(changes: Change[], files: Files, include: SharePart[] = []): Change[] {
  const out: Change[] = [];
  let config = false;
  for (const c of changes) {
    if (!kept(c.file, include)) continue;
    if (c.file === 'moga.json') config = true;
    else out.push(c);
  }
  if (config) {
    const v = publicFile('moga.json', files['moga.json']);
    out.push(v === undefined ? { file: 'moga.json', path: [], del: true } : { file: 'moga.json', path: [], value: v });
  }
  return out;
}

/** The room's project as it is now (null: no Hub rooms, or a room that never held it). */
async function roomNow(env: Env, project: string): Promise<{ rev: number; at: string | null; files: Files } | null> {
  if (!env.ROOMS) return null;
  const r = await env.ROOMS.get(env.ROOMS.idFromName(project)).fetch(new Request('https://room/view'));
  if (!r.ok) return null;
  const v = (await r.json()) as { rev: number; at: string | null; files: Files };
  return v.rev > 0 ? v : null;
}

type Shown = { source: 'room' | 'save'; rev: number | null; updated: string | null; files: Files; chunks: Set<string> };
/** What a project's link shows now, a few seconds old at most (a viewer reads many chunks at once). */
const shownCache = new Map<string, { at: number; v: Shown | null }>();

/** The project as a link shows it: its room when that is newer than its newest save, else that save; private files left out. */
export async function shown(env: Env, p: Row, include: SharePart[], fresh = false): Promise<Shown | null> {
  const id = `${String(p.id)}|${include.join(',')}`;
  const hit = shownCache.get(id);
  if (!fresh && hit && Date.now() - hit.at < 5_000) return hit.v;
  const room = await roomNow(env, String(p.id));
  let v: Shown | null = null;
  if (room && (!p.latest || !room.at || room.at >= String(p.updated_at))) {
    const files = publicFiles(room.files, include);
    v = { source: 'room', rev: room.rev, updated: room.at, files, chunks: chunksOf(files) };
  } else if (p.latest) {
    const m = await env.BLOBS.get(`snapshots/${String(p.latest)}.json`);
    if (m) {
      const manifest = JSON.parse(new TextDecoder().decode(await m.arrayBuffer())) as {
        files: Record<string, { size: number; sha256: string; chunks: string[] }>;
      };
      const files: Files = {};
      for (const [path, f] of Object.entries(manifest.files)) {
        if (!kept(path, include)) continue;
        if (path === 'moga.json') {
          // read and cleaned here: its bytes would carry its owner's paths
          const parts = await Promise.all(f.chunks.map((c) => env.BLOBS.get(`chunks/${c.slice(7)}`).then((o) => o?.arrayBuffer())));
          if (parts.some((x) => !x)) continue;
          const text = new TextDecoder().decode(new Uint8Array(parts.flatMap((x) => [...new Uint8Array(x!)])));
          const c = publicFile(path, text, include);
          if (c !== undefined) files[path] = c;
        } else files[path] = { $bytes: { size: f.size, sha256: f.sha256, chunks: f.chunks } };
      }
      v = { source: 'save', rev: null, updated: String(p.updated_at), files, chunks: chunksOf(files) };
    }
  }
  shownCache.set(id, { at: Date.now(), v });
  return v;
}

/** Whether a link is live: there, not taken down, and its project's space may share now. The project, when it is. */
async function live(env: Env, token: string): Promise<{ share: Row; project: Row } | null> {
  const s = await byToken(env, token);
  if (!s || s.taken_down) return null;
  const p = await env.DB.prepare(`SELECT * FROM projects WHERE id = ?`).bind(s.project).first<Row>();
  if (!p || !(await shareable(env, String(p.owner))).ok) return null;
  return { share: s, project: p };
}

/** Whether a chunk is one of the files a live link shows (GET /v1/chunks/<hash>?share=<token>). */
export async function sharedChunk(env: Env, token: string, hash: string): Promise<boolean> {
  const l = await live(env, token);
  if (!l) return false;
  const v = await shown(env, l.project, partsOf(l.share.include));
  if (!v?.chunks.has(hash)) return false;
  return reads(env, String(l.project.owner), [`s:${String(l.project.latest)}`, `r:${String(l.project.id)}`], hash, String(l.project.id));
}

/** Whether a link lets someone follow this room read-only now (room.ts, on a viewer's hello and every minute after). */
export async function viewerMay(env: Env, token: string, project: string): Promise<SharePart[] | null> {
  const l = await live(env, token).catch(() => null);
  return l && l.project.id === project ? partsOf(l.share.include) : null;
}

// ---- the owner's side --------------------------------------------------------------------------------------------

/** The link as its owner sees it. */
async function ownView(env: Env, p: Row) {
  const s = await shareOf(env, String(p.id));
  const can = await shareable(env, String(p.owner));
  const allowed = can.ok ? { allowed: true, by: can.by } : { allowed: false, reason: can.reason, error: can.error };
  if (!s) return { project: p.id, shared: false, ...allowed };
  return {
    project: p.id,
    shared: true,
    token: s.token,
    path: `/s/${String(s.token)}`,
    allow_copy: !!s.allow_copy,
    start: s.start ?? null,
    include: partsOf(s.include),
    state: s.taken_down ? 'taken_down' : can.ok ? 'live' : 'paused',
    ...(s.taken_down ? { taken_down: s.taken_down } : {}),
    views: s.views,
    created: s.created_at,
    updated: s.updated_at,
    ...allowed,
  };
}

async function project(env: Env, who: Who | null, id: string): Promise<Row | Response> {
  if (!who) return fail(401, 'sign in first');
  const p = PROJECT_ID.test(id) ? await env.DB.prepare(`SELECT * FROM projects WHERE id = ?`).bind(id).first<Row>() : null;
  if (!p || !may(who, String(p.owner))) return fail(404, 'no such project');
  return p;
}

/** May `who` turn on or change this project's link now? null when they may, else the refusal. */
async function mayShare(env: Env, who: Who, p: Row): Promise<Response | null> {
  const s = await shareable(env, String(p.owner));
  if (!s.ok) return json({ error: s.error, reason: s.reason }, s.reason === 'plan' ? 402 : 403, 'no-store');
  if (s.by === 'admins' && !may(who, String(p.owner), 'admin'))
    return json({ error: "only this organization's admins share its projects publicly", reason: 'policy' }, 403, 'no-store');
  return null;
}

async function share(env: Env, req: Request, who: Who, p: Row): Promise<Response> {
  const refused = await mayShare(env, who, p);
  if (refused) return refused;
  const b = (await req.json().catch(() => ({}))) as { allow_copy?: boolean; start?: string | null; include?: string[] };
  if (b.include !== undefined && (!Array.isArray(b.include) || !b.include.every((x) => (SHARE_PARTS as readonly string[]).includes(x))))
    return fail(400, `include: any of ${SHARE_PARTS.join(', ')} (the work itself is always shown)`);
  if (b.start !== undefined && b.start !== null && (typeof b.start !== 'string' || b.start.length > 200)) return fail(400, 'start: a composition name');
  if (!p.latest && !(await roomNow(env, String(p.id)))) return fail(409, 'save the project to the cloud first: a link shows its cloud copy');
  const had = await shareOf(env, String(p.id));
  const t = now();
  const token = (had?.token as string | undefined) ?? newToken();
  await env.DB.prepare(
    `INSERT INTO shares (token, project, created_by, allow_copy, start, include, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (project) DO UPDATE SET created_by = excluded.created_by, allow_copy = excluded.allow_copy, start = excluded.start,
       include = excluded.include, updated_at = excluded.updated_at`,
  )
    .bind(
      token,
      p.id,
      who.by ?? who.id,
      (b.allow_copy ?? (had ? !!had.allow_copy : true)) ? 1 : 0,
      b.start !== undefined ? b.start : ((had?.start as string | null | undefined) ?? null),
      (b.include ? [...new Set(b.include)].sort() : partsOf(had?.include)).join(','),
      t,
      t,
    )
    .run();
  await audit(env, who, had ? 'share.update' : 'share', String(p.id), { token, space: p.owner }, true);
  return json(await ownView(env, p), had ? 200 : 201, 'no-store');
}

async function stop(env: Env, who: Who, p: Row): Promise<Response> {
  const had = await shareOf(env, String(p.id));
  // stopping is always allowed to whoever may work on the project: a stricter policy never traps a link open
  if (had) {
    await dropShare(env, String(p.id));
    await audit(env, who, 'share.stop', String(p.id), { token: had.token, space: p.owner }, true);
  }
  return json(await ownView(env, p), 200, 'no-store');
}

async function reset(env: Env, who: Who, p: Row): Promise<Response> {
  const had = await shareOf(env, String(p.id));
  if (!had) return fail(404, 'this project has no public link');
  const token = newToken();
  await env.DB.prepare(`UPDATE shares SET token = ?, updated_at = ? WHERE project = ?`).bind(token, now(), p.id).run();
  await audit(env, who, 'share.reset', String(p.id), { was: had.token, token, space: p.owner }, true);
  return json(await ownView(env, p), 200, 'no-store');
}

// ---- anyone's side -----------------------------------------------------------------------------------------------

const noindex = (r: Response) => (r.headers.set('x-robots-tag', 'noindex, nofollow'), r);

/** What anyone opening a link sees: the project's name, who made it, and its files now. */
async function open(env: Env, ctx: Ctx, req: Request, u: URL, token: string): Promise<Response> {
  const s = await byToken(env, token);
  if (!s) return noindex(fail(404, 'no such link; it may have been stopped or reset'));
  if (s.taken_down) return noindex(json({ error: 'MOGA took this link down', state: 'taken_down', reason: s.taken_down }, 410, 'no-store'));
  const p = await env.DB.prepare(`SELECT p.*, ${OWNER} FROM projects p LEFT JOIN users u ON u.id = p.owner WHERE p.id = ?`).bind(s.project).first<Row>();
  if (!p) return noindex(fail(404, 'no such link'));
  const can = await shareable(env, String(p.owner));
  if (!can.ok) return noindex(json({ error: "the owner's link is paused", state: 'paused', reason: can.reason }, 410, 'no-store'));
  const v = await shown(env, p, partsOf(s.include), true);
  if (!v) return noindex(fail(404, 'this project has nothing in the cloud yet'));
  const org = ORG_ID.test(String(p.owner)) ? (await orgAsk(env, String(p.owner), { op: 'org' })).org : null;
  const asker = await whoIs(req, env);
  if (!asker || !may(asker, String(p.owner))) ctx.waitUntil(env.DB.prepare(`UPDATE shares SET views = views + 1 WHERE token = ?`).bind(token).run());
  return noindex(
    json(
      {
        token,
        project: p.id,
        name: p.name,
        publisher: org ? { name: org.name } : publisherOf(p, u.origin),
        source: v.source,
        // a live-synced project: the viewer follows its room with hello { share: token } from this revision on
        ...(v.source === 'room' ? { room: `${u.origin.replace(/^http/, 'ws')}/v1/rooms/${String(p.id)}`, rev: v.rev } : {}),
        updated: v.updated,
        include: partsOf(s.include),
        files: v.files,
        chunks: `${u.origin}/v1/chunks/{hash}?share=${token}`,
        allow_copy: !!s.allow_copy,
        start: s.start ?? null,
      },
      200,
      'no-store',
    ),
  );
}

/** What a link shows now, as a new cloud project of the signed-in person (or an organization of theirs): its media's
 * chunks counted in their space, its text files sent back to be saved by MOGA as any save is (the copy's first save). */
async function copy(env: Env, req: Request, u: URL, who: Who, token: string): Promise<Response> {
  const l = await live(env, token);
  if (!l) return fail(404, 'no such link, or it is paused');
  if (!l.share.allow_copy) return fail(403, 'its owner does not let this project be copied');
  const b = (await req.json().catch(() => ({}))) as { space?: string };
  const space = b.space ?? who.id;
  if (!may(who, space)) return fail(403, 'you are not in that organization');
  const v = await shown(env, l.project, partsOf(l.share.include), true);
  if (!v) return fail(404, 'this project has nothing in the cloud yet');
  const hashes = [...v.chunks];
  const sizes = await chunkSizes(env, hashes);
  const quota = await quotaOf(env, space === who.id ? who : { id: space, admin: false });
  // the copy's media is its new owner's at once (held by a scope of the new project until its first save replaces it)
  const pid = random('pj', 20);
  const took = await link(
    env,
    space,
    `r:${pid}`,
    hashes.map((h) => ({ hash: h, size: sizes.get(h) ?? 0 })),
    quota,
  );
  if (!took.ok)
    return json({ error: `a copy needs ${mb(took.used + took.adds)} of cloud space and you have ${mb(quota ?? 0)}`, used: took.used, quota }, 413, 'no-store');
  const t = now();
  await env.DB.prepare(`INSERT INTO projects (id, owner, name, created_at, updated_at) VALUES (?, ?, ?, ?, ?)`).bind(pid, space, l.project.name, t, t).run();
  return json(
    {
      project: pid,
      name: l.project.name,
      include: partsOf(l.share.include),
      from: { token, project: l.project.id },
      files: v.files,
      used: await spaceUsed(env, space),
      quota,
    },
    201,
    'no-store',
  );
}

async function policy(env: Env, req: Request, who: Who | null, org: string): Promise<Response> {
  if (!who || !may(who, org)) return fail(404, 'no such organization');
  const v = await orgAsk(env, org, { op: 'org' });
  if (!v.org) return fail(404, 'no such organization');
  if (req.method === 'GET') return json({ id: org, public_share: v.org.publicShare ?? 'off', plan: v.org.plan ?? null }, 200, 'no-store');
  if (!may(who, org, 'admin')) return fail(403, "only an organization's admins set its sharing policy");
  const b = (await req.json().catch(() => ({}))) as { public_share?: string };
  const p = b.public_share as Policy;
  if (!POLICIES.includes(p)) return fail(400, `public_share is one of ${POLICIES.join(', ')}`);
  const was = v.org.publicShare ?? 'off';
  const set: Partial<OrgProfile> = { publicShare: p };
  const after = (await orgAsk(env, org, { op: 'org', set })).org!;
  await audit(env, who, 'share.policy', org, { from: was, to: p }, true);
  return json({ id: org, public_share: after.publicShare ?? 'off', plan: after.plan ?? null, quota: orgQuota(after) }, 200, 'no-store');
}

async function takeDown(env: Env, req: Request, who: Who | null, token: string): Promise<Response> {
  if (!who || !governs(who)) return fail(403, 'only MOGA takes a link down');
  const s = await byToken(env, token);
  if (!s) return fail(404, 'no such link');
  const b = (await req.json().catch(() => ({}))) as { reason?: string | null };
  const reason = b.reason === null ? null : String(b.reason ?? '').trim() || null;
  if (b.reason !== null && !reason) return fail(400, 'reason: why it is taken down (null puts it back)');
  await env.DB.prepare(`UPDATE shares SET taken_down = ? WHERE token = ?`).bind(reason, token).run();
  await audit(env, who, reason ? 'share.takedown' : 'share.restore', String(s.project), { token, reason }, true);
  return json({ token, project: s.project, taken_down: reason }, 200, 'no-store');
}

/** Answers a request about public links, or null when it is about something else. */
export async function shareRoute(req: Request, env: Env, ctx: Ctx, u: URL): Promise<Response | null> {
  const path = u.pathname;
  const m = req.method;
  const own = /^\/v1\/projects\/([^/]+)\/share(\/reset)?$/.exec(path);
  if (own) {
    const who = await whoIs(req, env);
    const p = await project(env, who, own[1]!);
    if (p instanceof Response) return p;
    if (own[2]) return m === 'POST' ? reset(env, who!, p) : fail(405, 'method not allowed');
    if (m === 'GET') return json(await ownView(env, p), 200, 'no-store');
    if (m === 'POST') return share(env, req, who!, p);
    if (m === 'DELETE') return stop(env, who!, p);
    return fail(405, 'method not allowed');
  }
  const pub = /^\/v1\/shares\/([^/]+)(\/copy)?$/.exec(path);
  if (pub) {
    const token = decodeURIComponent(pub[1]!);
    if (pub[2]) {
      if (m !== 'POST') return fail(405, 'method not allowed');
      const who = await whoIs(req, env);
      return who ? copy(env, req, u, who, token) : fail(401, 'sign in to copy this project');
    }
    return m === 'GET' ? open(env, ctx, req, u, token) : fail(405, 'method not allowed');
  }
  const pol = /^\/v1\/orgs\/([^/]+)\/policy$/.exec(path);
  if (pol) {
    if (m !== 'GET' && m !== 'PUT') return fail(405, 'method not allowed');
    return policy(env, req, await whoIs(req, env), decodeURIComponent(pol[1]!));
  }
  const td = /^\/v1\/admin\/shares\/([^/]+)$/.exec(path);
  if (td) return m === 'PUT' ? takeDown(env, req, await whoIs(req, env), decodeURIComponent(td[1]!)) : fail(405, 'method not allowed');
  return null;
}
