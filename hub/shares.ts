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
// Where a link lives: in its project's room (hub/room-share.ts), not in D1. The link names the room by its Durable Object
// id and proves itself with a secret (`sh_<room id>.<secret>`), so opening one reads no table to find it and writes none:
// the room checks the secret and counts the visit, for its owner alone. A room exists for every cloud project, synced live
// or not; deleting the project empties its room, link and counts with it.
//
//   GET    /v1/projects/<id>/share                  the link as its owner sees it, and whether it may be shared (member)
//   POST   /v1/projects/<id>/share { include?, allow_copy?, allow_download?, start? }  share the project, or change what the link shows
//   DELETE /v1/projects/<id>/share                  stop sharing: the link ends
//   POST   /v1/projects/<id>/share/reset            a new token: the old link ends
//   GET    /v1/shares/<token>                       anyone: the project's name, its publisher, its files now (inline or
//                                                   as chunks), whether it is live (a room to follow)
//   GET    /v1/chunks/<hash>?share=<token>          anyone: a chunk those files use (projects.ts asks sharedChunk)
//   WS     /v1/rooms/<project> hello { share }      anyone: follows the room read-only (room.ts asks viewerMay)
//   POST   /v1/shares/<token>/copy                  may I copy it: its files, for MOGA to save as one's own   (signed in)
//   GET    /v1/orgs/<id>/policy                     an organization's sharing policy                         (member)
//   PUT    /v1/orgs/<id>/policy { public_share }    off, admins or members                                   (admin)
//   PUT    /v1/admin/shares/<token> { reason }      MOGA takes a link down (reason) or puts it back (null)   (MOGA)
import { profileOf } from './people.ts';
import { fail, governs, json, publisherOf, type Ctx, type Env, type Row, type Who } from './base.ts';
import { liveMeta, metaOf, rowOf, type ProjectMeta } from './room-meta.ts';
import { LEGACY_LINK, legacyLink } from './legacy.ts';
import { audit } from './audit.ts';
import { ORG_ID, orgQuota } from './orgs.ts';
import { planOf } from './plans.ts';
import { orgAsk, reads, type OrgProfile } from './space.ts';
import { may, whoIs } from './who.ts';
import { chunksOf, isBytes, type Change, type Files } from '../core/sync-patch.ts';
import { portableConfigOf, SHARE_PARTS, sharePartOf, type SharePart } from '../ops/package-format.ts';
import { SHARE_TOKEN, tokenOf, type ShareAsk, type ShareRec, type ShareStats } from './room-share.ts';

const PROJECT_ID = /^pj[a-z2-7]{20}$/;
export const POLICIES = ['off', 'admins', 'members'] as const;
export type Policy = (typeof POLICIES)[number];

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

// ---- the room that keeps a link -----------------------------------------------------------------------------------

type Rooms = NonNullable<Env['ROOMS']>;
const rooms = (env: Env): Rooms => {
  if (!env.ROOMS) throw new Error('this Hub has no rooms: public links live in them');
  return env.ROOMS;
};
/** A project's room id, as its link names it. */
const roomIdOf = (env: Env, project: string) => String(rooms(env).idFromName(project));
async function ask<T>(env: Env, id: unknown, a: ShareAsk): Promise<T> {
  const r = await rooms(env)
    .get(id)
    .fetch(new Request('https://room/share', { method: 'POST', body: JSON.stringify(a) }));
  if (!r.ok) throw new Error(`room: ${r.status} ${await r.text()}`);
  return (await r.json()) as T;
}
const askProject = <T>(env: Env, project: string, a: ShareAsk) => ask<T>(env, rooms(env).idFromName(project), a);

/** The room a link names and the secret it holds; null for anything that is not a link of this Hub's. A link made
 * before rooms kept links (sh_<secret>) is found by D1's one index of them, its room given its project first (legacy.ts). */
async function parse(env: Env, token: string): Promise<{ id: unknown; secret: string } | null> {
  const old = LEGACY_LINK.exec(token);
  if (old && env.ROOMS) {
    const project = await legacyLink(env, token);
    if (!project) return null;
    await metaOf(env, project);
    return { id: rooms(env).idFromName(project), secret: old[1]! };
  }
  const m = SHARE_TOKEN.exec(token);
  if (!m || !env.ROOMS) return null;
  try {
    return { id: env.ROOMS.idFromString ? env.ROOMS.idFromString(m[1]!) : env.ROOMS.idFromName(m[1]!), secret: m[2]! };
  } catch {
    return null;
  }
}

/** The link a token names, as its room keeps it, and the project the room holds (null: no such link, or ended). */
async function byToken(env: Env, token: string): Promise<{ share: ShareRec; project: Row; secret: string; id: unknown } | null> {
  const t = await parse(env, token);
  if (!t) return null;
  const r = await ask<{ share: ShareRec | null; meta?: ProjectMeta | null }>(env, t.id, { op: 'check', secret: t.secret });
  // a link to a project being deleted opens nothing (project-life.ts)
  return r.share && r.meta?.life === 'live' ? { share: r.share, project: rowOf(r.meta), secret: t.secret, id: t.id } : null;
}

// ---- what a link shows -------------------------------------------------------------------------------------------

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

type RoomView = { rev: number; at: string | null; files: Files };

/** The room's project as it is now: null when this Hub has no rooms or the room never held it, undefined when the room
 * did not answer. */
async function roomRead(env: Env, project: string): Promise<RoomView | null | undefined> {
  if (!env.ROOMS) return null;
  try {
    const r = await env.ROOMS.get(env.ROOMS.idFromName(project)).fetch(new Request('https://room/view'));
    if (!r.ok) return undefined;
    const v = (await r.json()) as RoomView;
    return v.rev > 0 ? v : null;
  } catch {
    return undefined;
  }
}

/** The room's project as it is now (null: no Hub rooms, a room that never held it, or one that did not answer). */
const roomNow = async (env: Env, project: string) => (await roomRead(env, project)) ?? null;

/** A save's manifest (null: gone). */
async function manifestOf(env: Env, snapshot: string): Promise<{ files: Record<string, { size: number; sha256: string; chunks: string[] }> } | null> {
  const m = await env.BLOBS.get(`snapshots/${snapshot}.json`);
  return m ? JSON.parse(new TextDecoder().decode(await m.arrayBuffer())) : null;
}

/** A small file of a save, whole as text (null: a chunk is gone). */
async function textOf(env: Env, f: { chunks: string[] }): Promise<string | null> {
  const parts = await Promise.all(f.chunks.map((c) => env.BLOBS.get(`chunks/${c.slice(7)}`).then((o) => o?.arrayBuffer())));
  if (parts.some((x) => !x)) return null;
  return new TextDecoder().decode(new Uint8Array(parts.flatMap((x) => [...new Uint8Array(x!)])));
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
    const manifest = await manifestOf(env, String(p.latest));
    if (manifest) {
      const files: Files = {};
      for (const [path, f] of Object.entries(manifest.files)) {
        if (!kept(path, include)) continue;
        if (path === 'moga.json') {
          // read and cleaned here: its bytes would carry its owner's paths
          const text = await textOf(env, f);
          if (text === null) continue;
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
async function live(env: Env, token: string): Promise<{ share: ShareRec; project: Row } | null> {
  const s = await byToken(env, token);
  if (!s || s.share.taken_down || !(await shareable(env, String(s.project.owner))).ok) return null;
  return { share: s.share, project: s.project };
}

/** Whether a chunk is one of the files a live link shows (GET /v1/chunks/<hash>?share=<token>). */
export async function sharedChunk(env: Env, token: string, hash: string): Promise<boolean> {
  const l = await live(env, token);
  if (!l) return false;
  const v = await shown(env, l.project, l.share.include);
  if (!v?.chunks.has(hash)) return false;
  return reads(env, String(l.project.owner), [`s:${String(l.project.latest)}`, `r:${String(l.project.id)}`], hash, String(l.project.id));
}

/** Whether the link a room keeps lets someone follow it read-only now (room.ts, on a viewer's hello and every minute
 * after; the room checked the secret itself and read its project's record): the parts it shows, or null. */
export async function viewerMay(env: Env, share: ShareRec | null, project: ProjectMeta | null): Promise<SharePart[] | null> {
  if (!share || share.taken_down || project?.life !== 'live') return null;
  return (await shareable(env, project.owner).catch(() => ({ ok: false }))).ok ? share.include : null;
}

// ---- the owner's side --------------------------------------------------------------------------------------------

/** The link as its owner sees it, with its counts (theirs alone: MOGA reads none of them). */
async function ownView(env: Env, p: Row) {
  const r = await askProject<{ share: ShareRec | null } & ShareStats>(env, String(p.id), { op: 'get' });
  const s = r.share;
  const can = await shareable(env, String(p.owner));
  const allowed = can.ok ? { allowed: true, by: can.by } : { allowed: false, reason: can.reason, error: can.error };
  if (!s) return { project: p.id, shared: false, ...allowed };
  const token = tokenOf(roomIdOf(env, String(p.id)), s.secret);
  return {
    project: p.id,
    shared: true,
    token,
    path: `/s/${token}`,
    allow_copy: s.allow_copy,
    allow_download: s.allow_download,
    start: s.start,
    include: s.include,
    state: s.taken_down ? 'taken_down' : can.ok ? 'live' : 'paused',
    ...(s.taken_down ? { taken_down: s.taken_down } : {}),
    // opens by anyone outside the project's space since the link was turned on, and per UTC day the last 30 days
    views: r.views,
    days: r.days,
    created: s.created,
    updated: s.updated,
    ...allowed,
  };
}

async function project(env: Env, who: Who | null, id: string): Promise<Row | Response> {
  if (!who) return fail(401, 'sign in first');
  const m = PROJECT_ID.test(id) ? await liveMeta(env, id) : null;
  const p = m ? rowOf(m) : null;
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

/** Whether a moga.json, as a room or a save holds it, says its project is end-to-end encrypted (ops/seal.ts); null when
 * it cannot be read. */
function sealedConfig(v: unknown): boolean | null {
  if (typeof v === 'string')
    try {
      v = JSON.parse(v);
    } catch {
      return null;
    }
  if (v === undefined) return false;
  return v && typeof v === 'object' && !Array.isArray(v) && !isBytes(v) ? !!(v as { e2ee?: unknown }).e2ee : null;
}

/** Why a link to this project would show an end-to-end encrypted one, whose media a visitor holds no key to (null: it
 * would not). Asked here, whatever the asking MOGA knows: turning encryption on writes moga.json, which reaches the room
 * from the copy joined with it and makes no save, so a device not syncing now has only an older folder and save to go
 * by. The room's moga.json is the project as every copy has it now; a link is never made while it says sealed, nor while
 * a save newer than the room does, nor while either cannot be read. */
async function sealedNow(env: Env, p: Row, room: RoomView | null | undefined): Promise<{ why: string; status: number } | null> {
  const unread = (what: string) => ({ why: `cannot tell whether this project is end-to-end encrypted: ${what}; try again`, status: 503 });
  if (room === undefined) return unread('its room did not answer');
  if (room) {
    const s = sealedConfig(room.files['moga.json']);
    if (s === null) return unread("its room's moga.json could not be read");
    if (s) return { why: 'as its room says', status: 409 };
  }
  // the save is what the link shows when it is newer than the room (shown)
  if (!p.latest || (room && (!room.at || room.at >= String(p.updated_at)))) return null;
  const manifest = await manifestOf(env, String(p.latest));
  const f = manifest?.files['moga.json'];
  const s = !manifest ? null : f ? sealedConfig(await textOf(env, f)) : false;
  if (s === null) return unread("its newest cloud save's moga.json could not be read");
  return s ? { why: 'as its newest cloud save says', status: 409 } : null;
}

async function share(env: Env, req: Request, who: Who, p: Row): Promise<Response> {
  const refused = await mayShare(env, who, p);
  if (refused) return refused;
  const b = (await req.json().catch(() => ({}))) as { allow_copy?: boolean; allow_download?: boolean; start?: string | null; include?: string[] };
  if (b.include !== undefined && (!Array.isArray(b.include) || !b.include.every((x) => (SHARE_PARTS as readonly string[]).includes(x))))
    return fail(400, `include: any of ${SHARE_PARTS.join(', ')} (the work itself is always shown)`);
  if (b.start !== undefined && b.start !== null && (typeof b.start !== 'string' || b.start.length > 200)) return fail(400, 'start: a composition name');
  const room = await roomRead(env, String(p.id));
  if (!p.latest && room === null) return fail(409, 'save the project to the cloud first: a link shows its cloud copy');
  const sealed = await sealedNow(env, p, room);
  if (sealed)
    return json(
      {
        error:
          sealed.status === 409
            ? `this project is end-to-end encrypted (${sealed.why}), so a public link could not show its media: turn that off first (e2ee_project { on: false })`
            : sealed.why,
        reason: 'e2ee',
      },
      sealed.status,
      'no-store',
    );
  const set = {
    ...(b.allow_copy !== undefined ? { allow_copy: !!b.allow_copy } : {}),
    ...(b.allow_download !== undefined ? { allow_download: !!b.allow_download } : {}),
    ...(b.start !== undefined ? { start: b.start } : {}),
    ...(b.include ? { include: b.include as SharePart[] } : {}),
  };
  const r = await askProject<{ share: ShareRec; created: boolean }>(env, String(p.id), { op: 'set', project: String(p.id), by: who.by ?? who.id, set });
  const token = tokenOf(roomIdOf(env, String(p.id)), r.share.secret);
  await audit(env, who, r.created ? 'share' : 'share.update', String(p.id), { token, space: p.owner }, true);
  return json(await ownView(env, p), r.created ? 201 : 200, 'no-store');
}

async function stop(env: Env, who: Who, p: Row): Promise<Response> {
  // stopping is always allowed to whoever may work on the project: a stricter policy never traps a link open
  const r = await askProject<{ had: ShareRec | null }>(env, String(p.id), { op: 'stop' });
  if (r.had) await audit(env, who, 'share.stop', String(p.id), { token: tokenOf(roomIdOf(env, String(p.id)), r.had.secret), space: p.owner }, true);
  return json(await ownView(env, p), 200, 'no-store');
}

async function reset(env: Env, who: Who, p: Row): Promise<Response> {
  const r = await askProject<{ share: ShareRec | null; was?: string }>(env, String(p.id), { op: 'reset', by: who.by ?? who.id });
  if (!r.share) return fail(404, 'this project has no public link');
  const room = roomIdOf(env, String(p.id));
  await audit(env, who, 'share.reset', String(p.id), { was: tokenOf(room, r.was!), token: tokenOf(room, r.share.secret), space: p.owner }, true);
  return json(await ownView(env, p), 200, 'no-store');
}

// ---- anyone's side -----------------------------------------------------------------------------------------------

const noindex = (r: Response) => (r.headers.set('x-robots-tag', 'noindex, nofollow'), r);

/** What anyone opening a link sees: the project's name, who made it, and its files now. */
async function open(env: Env, ctx: Ctx, req: Request, u: URL, token: string): Promise<Response> {
  const found = await byToken(env, token);
  if (!found) return noindex(fail(404, 'no such link; it may have been stopped or reset'));
  const s = found.share;
  if (s.taken_down) return noindex(json({ error: 'MOGA took this link down', state: 'taken_down', reason: s.taken_down }, 410, 'no-store'));
  const p = found.project;
  const can = await shareable(env, String(p.owner));
  if (!can.ok) return noindex(json({ error: "the owner's link is paused", state: 'paused', reason: can.reason }, 410, 'no-store'));
  const v = await shown(env, p, s.include, true);
  if (!v) return noindex(fail(404, 'this project has nothing in the cloud yet'));
  const org = ORG_ID.test(String(p.owner)) ? (await orgAsk(env, String(p.owner), { op: 'org' })).org : null;
  // a person's name and picture, from their own space (people.ts)
  const prof = org ? null : await profileOf(env, String(p.owner));
  const person = prof ? { owner_name: prof.name, owner_avatar: prof.avatar, owner_updated: prof.updated } : null;
  const asker = await whoIs(req, env);
  // a visit counted for the owner, in the link's room (once a day per visitor; the room checks the secret again as it counts)
  if (!asker || !may(asker, String(p.owner)))
    ctx.waitUntil(ask(env, found.id, { op: 'count', secret: found.secret, ip: req.headers.get('cf-connecting-ip') ?? '' }).catch(() => {}));
  return noindex(
    json(
      {
        token,
        project: p.id,
        name: p.name,
        publisher: org ? { name: org.name } : publisherOf({ ...p, ...person }, u.origin),
        source: v.source,
        // a live-synced project: the viewer follows its room with hello { share: token } from this revision on
        ...(v.source === 'room' ? { room: `${u.origin.replace(/^http/, 'ws')}/v1/rooms/${String(p.id)}`, rev: v.rev } : {}),
        updated: v.updated,
        include: s.include,
        files: v.files,
        chunks: `${u.origin}/v1/chunks/{hash}?share=${token}`,
        allow_copy: s.allow_copy,
        // may the viewer download the whole project, media included, as one .moga file (off unless its owner allows it)
        allow_download: s.allow_download,
        start: s.start,
      },
      200,
      'no-store',
    ),
  );
}

/** May the signed-in person copy what a link shows into their own cloud? Answers its files as the link shows them; the
 * copy is then saved by their MOGA as any first save is (cloud_save into their space, against their quota), with
 * moga.json saying where it came from. */
async function copy(env: Env, token: string): Promise<Response> {
  const l = await live(env, token);
  if (!l) return fail(404, 'no such link, or it is paused');
  if (!l.share.allow_copy) return fail(403, 'its owner does not let this project be copied');
  const v = await shown(env, l.project, l.share.include, true);
  if (!v) return fail(404, 'this project has nothing in the cloud yet');
  const size = Object.values(v.files).reduce<number>((n, f) => n + (isBytes(f) ? f.$bytes.size : 0), 0);
  return json({ token, project: l.project.id, name: l.project.name, include: l.share.include, size, files: v.files }, 200, 'no-store');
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
  const t = await parse(env, token);
  if (!t) return fail(404, 'no such link');
  const b = (await req.json().catch(() => ({}))) as { reason?: string | null };
  const reason = b.reason === null ? null : String(b.reason ?? '').trim() || null;
  if (b.reason !== null && !reason) return fail(400, 'reason: why it is taken down (null puts it back)');
  const r = await ask<{ share: ShareRec | null; project?: string | null }>(env, t.id, { op: 'down', secret: t.secret, reason });
  if (!r.share) return fail(404, 'no such link');
  await audit(env, who, reason ? 'share.takedown' : 'share.restore', String(r.project), { token, reason }, true);
  return json({ token, project: r.project, taken_down: reason }, 200, 'no-store');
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
      return who ? copy(env, token) : fail(401, 'sign in to copy this project');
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
