// A cloud project's own record, kept in its room (docs/decisions/hub.md#project-rooms): whose space it is in, its name,
// its newest cloud save and its life (hub/project-life.ts). The room is the one place that says whose a project is and
// whether it is live: a copy joining, a public link opening and a media file linked all read it here, in the room's
// own storage, and never D1. Its space keeps it in its list (space-projects.ts, docs/decisions/hub.md#project-lists),
// written after the room by the same steps. While it is deleting, the room's alarm carries the deletion on.
//
// A room with no record holds no project: nobody joins it, no link opens it. Deleting the project keeps the record
// when the room is emptied, its life `deleting`, then `gone`, so a room whose project is gone refuses everyone however
// long after. formal/delete/Delete.tla checks it (Tomb).
import { PROJECT, RESUME_AFTER_MS, type ProjectLife } from './project-life.ts';
import type { Env, Row } from './base.ts';
import type { ShareStore } from './room-share.ts';
import { exportScopes, link, listAsk, unlink } from './space.ts';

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

export type MetaAsk =
  | { op: 'get' }
  /** owner: whose it is when the room holds no record yet (a save heals a project whose room never got one) */
  | { op: 'set'; id: string; meta: Partial<Pick<ProjectMeta, 'name' | 'latest' | 'updated'>>; owner?: string }
  | { op: 'life'; id: string; life: ProjectLife }
  /** moves it to space `to`: its snapshots' scopes (D1 lists them) and its room's, within the quota there */
  | { op: 'move'; id: string; to: string; scopes: string[]; quota: number | null };
export type MetaAnswer = { meta: ProjectMeta | null; error?: string; used?: number };

/** What a room does beside answering: wake itself at a time (its alarm), and carry on a deletion (project-delete.ts). */
export type MetaHooks = { wake(t: number): Promise<void>; resume(env: Env, meta: ProjectMeta): Promise<void> };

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

  /** The room's alarm: a project still deleting (the Worker cut off) has its deletion carried on, tried again an hour
   * later should that fail too. */
  async alarm() {
    const m = await this.get();
    if (!m || m.life === 'live' || !this.env || !this.hooks) return;
    await this.hooks.resume(this.env, m).catch(() => this.hooks!.wake(Date.now() + 3_600_000));
  }

  /** The project's record; null when the room holds no project. */
  async get(): Promise<ProjectMeta | null> {
    return (await this.s.get<ProjectMeta>('meta')) ?? null;
  }

  /** Answers one ask, in the room's turn: what the room holds after it. */
  async answer(a: MetaAsk): Promise<MetaAnswer> {
    const had = await this.get();
    if (a.op === 'get') return { meta: had };
    if (had && had.id !== a.id) return { meta: had, error: `this room holds ${had.id}` };
    // the room is named by its project on first use, as a WebSocket's join names it (its media's chunks are kept under it)
    if (!(await this.s.get<string>('name'))) await this.s.put({ name: a.id });
    if (a.op === 'life') {
      const from = had?.life ?? 'live';
      // a move not in PROJECT (project-life.ts) changes nothing: a gone project never comes back
      if (from !== a.life && !PROJECT[from].includes(a.life)) return { meta: had, error: `a ${from} project cannot become ${a.life}` };
      // a room with no record keeps one too: a deleted project's room refuses everyone, whatever it held before
      const meta: ProjectMeta = { ...(had ?? { id: a.id, owner: '', name: '', latest: null, updated: '' }), life: a.life };
      await this.s.put({ meta });
      // from now, should the deletion stop half way, the room carries it on itself
      if (a.life === 'deleting' && from === 'live') await this.hooks?.wake(Date.now() + RESUME_AFTER_MS);
      return { meta };
    }
    if (had && had.life !== 'live') return { meta: had, error: 'this project is being deleted' };
    if (a.op === 'move') return had ? this.move(had, a) : { meta: null, error: 'no such project' };
    const owner = had?.owner ?? a.owner;
    if (!owner) return { meta: null, error: 'a new project names its owner' };
    const meta: ProjectMeta = { id: a.id, name: '', latest: null, updated: '', ...had, ...a.meta, owner, life: 'live' };
    await this.s.put({ meta });
    return { meta };
  }

  /** A move, start to end in the room's turn (formal/move/Move.tla): no copy's message links a file in the space it is
   * leaving between its steps, and a deletion waits for it. The record names the space it is going to before anything
   * is copied there, and the one it left until that lets go: cut off anywhere, the move asked again finishes, and a
   * deletion lets go of every space named. */
  private async move(had: ProjectMeta, a: Extract<MetaAsk, { op: 'move' }>): Promise<MetaAnswer> {
    const env = this.env;
    if (!env) return { meta: had, error: 'this Hub moves no projects' };
    const all = [...a.scopes, `r:${a.id}`];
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
          return { meta: m, error: 'quota', used: r.used };
        }
      }
      // the new space lists it (space-projects.ts), as the old one did
      const t = new Date().toISOString();
      const was = (await listAsk(env, from, { op: 'project', id: a.id })).project;
      const row = was ?? { id: a.id, name: m.name, latest: m.latest, size: 0, cover: null, created: m.updated, updated: t, deleting: null };
      await listAsk(env, a.to, { op: 'project_add', row: { ...row, updated: t, deleting: null }, max: null });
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
export const metaOf = async (env: Env, id: string) => (await ask(env, id, { op: 'get' })).meta;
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
export const moveIn = (env: Env, id: string, to: string, scopes: string[], quota: number | null) => ask(env, id, { op: 'move', id, to, scopes, quota });

/** Every space that may hold a project's bytes, by its record: its owner's and any a move named. */
export const spacesOf = (m: ProjectMeta | null) => (m ? [m.owner, ...(m.also ?? [])] : []);

/** The record as the rows the Hub's readers take (shares.ts shown): id, owner, name, latest, updated_at. */
export const rowOf = (m: ProjectMeta): Row => ({ id: m.id, owner: m.owner, name: m.name, latest: m.latest, updated_at: m.updated });
