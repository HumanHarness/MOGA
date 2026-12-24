// A cloud project's own record, kept in its room (docs/decisions/hub.md#project-rooms): whose space it is in, its name,
// its newest cloud save and its life (hub/project-life.ts). The room is the one place that says whose a project is and
// whether it is live: a copy joining, a public link opening and a media file linked all read it here, in the room's
// own storage, and never D1. Its space keeps it in its list (space-projects.ts, docs/decisions/hub.md#project-lists),
// written after the room by the same steps. While it is deleting, the room's alarm carries the deletion on.
//
// A room with no record holds no project: nobody joins it, no link opens it. Deleting the project keeps the record
// when the room is emptied, its life `deleting`, then `gone`, so a room whose project is gone refuses everyone however
// long after. formal/delete/Delete.tla checks it (Tomb).
import type { Files, ProjectSupport } from '../core/sync-patch.ts';
import { requiresUpgrade } from '../ops/sync-kinds.ts';
import { PROJECT, RESUME_AFTER_MS, type ProjectLife } from './project-life.ts';
import type { Env, Row } from './base.ts';
import type { ShareStore } from './room-share.ts';
import { exportScopes, link, listAsk, unlink, type Item } from './space.ts';
import { dropLegacyProject, legacyProject } from './legacy.ts';
import { SHARE_PARTS, type SharePart } from '../ops/package-format.ts';

export type ProjectMeta = {
  id: string;
  /** whose space it is in: a person's id, an organization's, or 'moga' */
  owner: string;
  name: string;
  /** its newest cloud save (snapshots/<id>.json), null before the first */
  latest: string | null;
  /** when it last changed on the Hub (a save, a move, a rename) */
  updated: string;
  life: ProjectLife;
  /** the other spaces that may still hold its bytes: one a move is copying it into, or one it left and has not let go
   * of yet (formal/move/Move.tla, Intent). Empty once a move ends; a deletion lets go of them too. */
  also?: string[];
};

/** A cloud save of the project: its manifest is snapshots/<id>.json in R2, the chunks it uses the space's s:<id>. */
export type Snap = { id: string; size: number; files: number; public: boolean; created: string };
/** How many saves a project keeps: the newest. */
export const KEEP = 10;

export type MetaAsk =
  /** id: the project the room is for, so a room not yet given its project kept in D1 before takes it first (legacy.ts) */
  | { op: 'get'; id?: string }
  /** its saves, newest first */
  | { op: 'snaps'; id?: string }
  /** a save: its chunks taken in the owner's space within quota, then kept as the newest (unless public: a cleaned copy
   * for others that leaves the newest save as it was); refused when base is not the newest save, unless force, and
   * when the project is no longer in space `owner`, whose quota this is (moved since: ask again) */
  | {
      op: 'save';
      id: string;
      owner: string;
      snap: Snap;
      support?: ProjectSupport;
      name: string;
      items: Item[];
      quota: number | null;
      base?: string | null;
      force?: boolean;
    }
  /** owner: whose it is when the room holds no record yet (a save heals a project whose room never got one) */
  | { op: 'set'; id: string; meta: Partial<Pick<ProjectMeta, 'name' | 'latest' | 'updated'>>; owner?: string }
  | { op: 'life'; id: string; life: ProjectLife }
  /** moves it to space `to`: its saves' scopes and its room's, within the quota there */
  | { op: 'move'; id: string; to: string; quota: number | null };
export type MetaAnswer = { meta: ProjectMeta | null; error?: string; used?: number; snaps?: Snap[]; dropped?: string[]; missing?: string[] };

/** How long a project made and never saved is kept (docs/decisions/sync.md#create): its maker saves it in seconds. */
export const UNSAVED_MS = 86_400_000;

/** A save the room makes of what it holds: its manifest already in R2, its chunks on the Hub. */
export type Kept = { snap: Snap; items: Item[] };

/** What a room does beside answering: wake itself at a time (its alarm), carry on a deletion (project-delete.ts), and
 * keep its documents as a save (room-keep.ts; null when it holds none). */
export type MetaHooks = {
  wake(t: number): Promise<void>;
  resume(env: Env, meta: ProjectMeta): Promise<void>;
  keep?(env: Env, meta: ProjectMeta): Promise<Kept | null>;
};

export class MetaCore {
  private s: ShareStore;
  private env: Env | undefined;
  private hooks: MetaHooks | undefined;
  /** env: the Hub's, whose spaces a move copies the project between (none: a room that moves nothing) */
  constructor(store: ShareStore, env?: Env, hooks?: MetaHooks) {
    this.s = store;
    this.env = env;
    this.hooks = hooks;
  }

  /** The room's alarm, tried again an hour later should it fail: a project still deleting (the Worker cut off) has its
   * deletion carried on; a live one, a day after it was made, is settled. */
  async alarm() {
    const m = await this.get();
    if (!m || !this.env || !this.hooks) return;
    const again = () => this.hooks!.wake(Date.now() + 3_600_000);
    if (m.life !== 'live') return void (await this.hooks.resume(this.env, m).catch(again));
    await this.settle(this.env, this.hooks, m).catch(again);
  }

  /** A day after it was made (docs/decisions/sync.md#create, formal/create/Create.tla Sweep): a project its maker never
   * saved gets its room's documents as its first save, or is let go when the room holds none; a saved one is listed in
   * its space, should its maker have stopped between its save and the list. A rescued project is listed whatever the
   * plan's limit says: it is the person's work. */
  private async settle(env: Env, hooks: MetaHooks, had: ProjectMeta) {
    let m = had;
    if (m.latest === null) {
      const kept = (await hooks.keep?.(env, m)) ?? null;
      // read again: its maker's save may have come in meanwhile
      const now = await this.get();
      if (!now || now.life !== 'live') return;
      m = now;
      if (m.latest === null && !kept) return hooks.resume(env, m);
      if (m.latest === null && kept) {
        const r = await this.save(m, { op: 'save', id: m.id, owner: m.owner, snap: kept.snap, name: m.name, items: kept.items, quota: null, base: null });
        if (r.error) throw new Error(r.error);
        m = r.meta!;
      } else if (kept) await env.BLOBS.delete(`snapshots/${kept.snap.id}.json`);
    }
    const size = (await this.snaps())[0]?.size ?? 0;
    const row = { id: m.id, name: m.name, latest: m.latest, size, cover: null, created: m.updated, updated: m.updated, deleting: null };
    await listAsk(env, m.owner, { op: 'project_add', row, max: null });
  }

  /** The project's record; null when the room holds no project. */
  async get(): Promise<ProjectMeta | null> {
    return (await this.s.get<ProjectMeta>('meta')) ?? null;
  }

  /** The project's saves, newest first (kept beside the record, and with it when the room is emptied). */
  async snaps(): Promise<Snap[]> {
    return (await this.s.get<Snap[]>('snaps')) ?? [];
  }

  /** Answers one ask, in the room's turn: what the room holds after it. */
  async answer(a: MetaAsk, room?: { view(): Promise<{ files: Files }> }): Promise<MetaAnswer> {
    const had = (await this.get()) ?? (a.id ? await this.carry(a.id) : null);
    if (a.op === 'get') return { meta: had };
    if (a.op === 'snaps') return { meta: had, snaps: await this.snaps() };
    if (had && had.id !== a.id) return { meta: had, error: `this room holds ${had.id}` };
    // the room is named by its project on first use, as a WebSocket's join names it (its media's chunks are kept under it)
    if (!(await this.s.get<string>('name'))) await this.s.put({ name: a.id });
    if (a.op === 'life') {
      const from = had?.life ?? 'live';
      // a move not in PROJECT (project-life.ts) changes nothing: a gone project never comes back
      if (from !== a.life && !PROJECT[from].includes(a.life)) return { meta: had, error: `a ${from} project cannot become ${a.life}` };
      // a room with no record keeps one too: a deleted project's room refuses everyone, whatever it held before
      const meta: ProjectMeta = { ...(had ?? { id: a.id, owner: '', name: '', latest: null, updated: '' }), life: a.life };
      // its saves are let go of while it is deleting (project-delete.ts reads them here); gone, there are none
      const snaps = a.life === 'gone' ? [] : await this.snaps();
      await this.s.put({ meta, snaps });
      // from now, should the deletion stop half way, the room carries it on itself
      if (a.life === 'deleting' && from === 'live') await this.hooks?.wake(Date.now() + RESUME_AFTER_MS);
      return { meta, snaps };
    }
    if (had && had.life !== 'live') return { meta: had, error: 'this project is being deleted' };
    if (a.op === 'move') return had ? this.move(had, a) : { meta: null, error: 'no such project' };
    if (a.op === 'save') return had ? this.save(had, a, room) : { meta: null, error: 'no such project' };
    const owner = had?.owner ?? a.owner;
    if (!owner) return { meta: null, error: 'a new project names its owner' };
    const meta: ProjectMeta = { id: a.id, name: '', latest: null, updated: '', ...had, ...a.meta, owner, life: 'live' };
    await this.s.put({ meta });
    // a project just made is settled a day later: saved by then, or let go (settle)
    if (!had && meta.latest === null) await this.hooks?.wake(Date.now() + UNSAVED_MS);
    return { meta };
  }

  /** Takes the project kept in D1 before rooms kept projects (legacy.ts), in the room's turn, when the room has no
   * record (formal/carry/Carry.tla): its line in its space's list, its public link, its saves' and media's chunks held in
   * its space, then the record and saves last, so a room with a record has taken everything and is never written by a
   * carry again; then D1's rows go. Cut off anywhere, the next ask takes it again: each step keeps what is there. */
  async carry(id: string): Promise<ProjectMeta | null> {
    const env = this.env;
    if (!env?.DB) return null;
    const l = await legacyProject(env, id);
    if (!l) return null;
    const deleting = l.deleting_at ?? null;
    const latest = l.snaps.some((x) => x.id === l.latest) ? l.latest : (l.snaps[0]?.id ?? null);
    // listed once saved (a project made and never saved is not listed: the room's alarm saves or lets it go)
    if (latest)
      await listAsk(env, l.owner, {
        op: 'project_add',
        row: { id, name: l.name, latest, size: l.size, cover: l.cover, created: l.created_at, updated: l.updated_at, deleting },
        max: null,
      });
    if (l.share && !(await this.s.get('sh:rec'))) {
      const include = l.share.include.split(',').filter((p): p is SharePart => (SHARE_PARTS as readonly string[]).includes(p));
      await this.s.put({
        'sh:rec': {
          secret: l.share.token.slice(3),
          allow_copy: !!l.share.allow_copy,
          allow_download: !!l.share.allow_download,
          start: l.share.start,
          include,
          taken_down: l.share.taken_down,
          by: l.share.created_by,
          created: l.share.created_at,
          updated: l.share.updated_at,
        },
        'sh:views': l.share.views,
      });
    }
    for (const [scope, items] of Object.entries(l.scopes)) await link(env, l.owner, scope, items);
    const snaps: Snap[] = l.snaps.slice(0, KEEP).map((x) => ({ id: x.id, size: x.size, files: x.files, public: !!x.public, created: x.created_at }));
    const meta: ProjectMeta = { id, owner: l.owner, name: l.name, latest, updated: l.updated_at, life: deleting ? 'deleting' : 'live' };
    if (!(await this.s.get<string>('name'))) await this.s.put({ name: id });
    await this.s.put({ meta, snaps });
    // a deletion under way before carries on by the room's alarm (project-delete.ts), as does one never saved: the
    // alarm saves what its room holds or lets it go, as for a project made and never saved
    if (deleting || !latest) await this.hooks?.wake(Date.now());
    await dropLegacyProject(env, id);
    return meta;
  }

  /** A save, in the room's turn (formal/move/Move.tla, Save): its chunks are taken in the space the record names now,
   * so a move can never leave it in the space the project left; the newest KEEP are kept and the rest let go. */
  private async save(had: ProjectMeta, a: Extract<MetaAsk, { op: 'save' }>, room?: { view(): Promise<{ files: Files }> }): Promise<MetaAnswer> {
    const env = this.env;
    if (!env) return { meta: had, error: 'this Hub keeps no saves' };
    // two computers saving the same project: a save names the save it started from; one in since refuses it
    if (!a.snap.public && !a.force && a.base !== undefined && (a.base ?? null) !== had.latest) return { meta: had, error: 'conflict' };
    if (had.owner !== a.owner) return { meta: had, error: 'moved' };
    // A conversion can reach the room before the next private save, or a save before
    // the room. Check both in this same turn. Force only overrides the base check.
    const copy = a.support ?? {};
    if (room && !a.snap.public) {
      if (requiresUpgrade((await room.view()).files, copy)) return { meta: had, error: 'upgrade' };
      if (had.latest && !(copy.projectFiles && copy.projectSources && copy.reads)) {
        const last = await env.BLOBS.get(`snapshots/${had.latest}.json`);
        if (!last || requiresUpgrade(JSON.parse(new TextDecoder().decode(await last.arrayBuffer())).files, copy)) return { meta: had, error: 'upgrade' };
      }
    }
    const took = await link(env, had.owner, `s:${a.snap.id}`, a.items, a.quota);
    // a chunk the sweep took since the save checked it (ledger.ts): sent again, then saved again
    if (took.missing) return { meta: had, error: 'missing', missing: took.missing };
    if (!took.ok) return { meta: had, error: 'quota', used: took.used + took.adds };
    const all = [a.snap, ...(await this.snaps())];
    const meta = a.snap.public ? had : { ...had, name: a.name, latest: a.snap.id, updated: a.snap.created };
    const snaps = all.slice(0, KEEP);
    const dropped = all.slice(KEEP).map((x) => x.id);
    await this.s.put({ meta, snaps });
    for (const sid of dropped) for (const space of spacesOf(meta)) await unlink(env, space, `s:${sid}`);
    if (dropped.length) await env.BLOBS.delete(dropped.map((sid) => `snapshots/${sid}.json`));
    return { meta, snaps, dropped };
  }

  /** A move, start to end in the room's turn (formal/move/Move.tla): no copy's message links a file in the space it is
   * leaving between its steps, and a deletion waits for it. The record names the space it is going to before anything
   * is copied there, and the one it left until that lets go: cut off anywhere, the move asked again finishes, and a
   * deletion lets go of every space named. */
  private async move(had: ProjectMeta, a: Extract<MetaAsk, { op: 'move' }>): Promise<MetaAnswer> {
    const env = this.env;
    if (!env) return { meta: had, error: 'this Hub moves no projects' };
    const all = [...(await this.snaps()).map((x) => `s:${x.id}`), `r:${a.id}`];
    const keep = async (m: ProjectMeta) => (await this.s.put({ meta: m }), m);
    let m = had;
    if (m.owner !== a.to) {
      const from = m.owner;
      m = await keep({ ...m, also: [...new Set([...(m.also ?? []), a.to])] });
      const scopes = await exportScopes(env, from, all);
      for (const [scope, items] of Object.entries(scopes)) {
        const r = await link(env, a.to, scope, items, a.quota);
        if (!r.ok) {
          // it does not fit there: what was copied goes, and it stays where it was
          for (const s of all) await unlink(env, a.to, s);
          m = await keep({ ...m, also: (m.also ?? []).filter((x) => x !== a.to) });
          return { meta: m, error: r.missing ? 'missing' : 'quota', used: r.used };
        }
      }
      // the new space lists it (space-projects.ts), as the old one did; one not saved yet is listed by its first save
      const t = new Date().toISOString();
      const was = (await listAsk(env, from, { op: 'project', id: a.id })).project;
      const row = was ?? { id: a.id, name: m.name, latest: m.latest, size: 0, cover: null, created: m.updated, updated: t, deleting: null };
      if (was || m.latest !== null) await listAsk(env, a.to, { op: 'project_add', row: { ...row, updated: t, deleting: null }, max: null });
      m = await keep({ ...m, owner: a.to, updated: t, also: [...new Set([...(m.also ?? []).filter((x) => x !== a.to), from])] });
    }
    // every other space lets go of it and stops listing it (a room's files let go in the last 30 days included: it is
    // counted here now)
    for (const other of m.also ?? [])
      if (other !== m.owner) {
        for (const s of all) await unlink(env, other, s);
        await listAsk(env, other, { op: 'project_drop', id: a.id });
      }
    m = await keep({ ...m, also: [] });
    return { meta: m };
  }
}

// ---- the Worker's side --------------------------------------------------------------------------------------------

async function ask(env: Env, id: string, a: MetaAsk): Promise<MetaAnswer> {
  if (!env.ROOMS) throw new Error('this Hub has no rooms: a cloud project lives in one');
  const r = await env.ROOMS.get(env.ROOMS.idFromName(id)).fetch(new Request('https://room/meta', { method: 'POST', body: JSON.stringify(a) }));
  if (!r.ok) throw new Error(`room: ${r.status} ${await r.text()}`);
  return (await r.json()) as MetaAnswer;
}

/** A project's record, from its room; null: no such project. */
export const metaOf = async (env: Env, id: string) => (await ask(env, id, { op: 'get', id })).meta;
/** A live project's record; null when there is none or it is being deleted. */
export const liveMeta = async (env: Env, id: string) => {
  const m = await metaOf(env, id);
  return m?.life === 'live' ? m : null;
};
/** Writes part of a project's record into its room, before its space's list, which follows it. owner: whose it is, should the
 * room hold no record yet (only a move changes it: moveIn). A project being deleted takes nothing (throws). */
export async function setMeta(env: Env, id: string, meta: Partial<Pick<ProjectMeta, 'name' | 'latest' | 'updated'>>, owner?: string) {
  const r = await ask(env, id, { op: 'set', id, meta, ...(owner ? { owner } : {}) });
  if (r.error) throw new Error(r.error);
  return r.meta!;
}
/** Moves a project's life in its room (project-life.ts): deleting before anything is let go, gone at the end. A move
 * PROJECT does not allow answers an error and the record as it is. */
export const setLife = (env: Env, id: string, life: ProjectLife) => ask(env, id, { op: 'life', id, life });

/** Moves a project to another space, in its room (MetaCore.move): its room's chunks and these snapshots' (s:<id>). */
export const moveIn = (env: Env, id: string, to: string, quota: number | null) => ask(env, id, { op: 'move', id, to, quota });
/** A project's saves, newest first, from its room. */
export const snapsOf = async (env: Env, id: string) => (await ask(env, id, { op: 'snaps', id })).snaps ?? [];
/** Saves a project, in its room (MetaCore.save). */
export const saveIn = (env: Env, a: Extract<MetaAsk, { op: 'save' }>) => ask(env, a.id, a);

/** Every space that may hold a project's bytes, by its record: its owner's and any a move named. */
export const spacesOf = (m: ProjectMeta | null) => (m ? [m.owner, ...(m.also ?? [])] : []);

/** The record as the rows the Hub's readers take (shares.ts shown): id, owner, name, latest, updated_at. */
export const rowOf = (m: ProjectMeta): Row => ({ id: m.id, owner: m.owner, name: m.name, latest: m.latest, updated_at: m.updated });
