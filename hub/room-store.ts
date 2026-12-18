// Where a room's Durable Object keeps the project between wake-ups (hub/room.ts RoomStore): its files, revision and
// owner, the change log, each copy's last number and the agent asks, all sealed with HUB_DATA_KEY (at-rest.ts).
import type { Applied, Files } from '../core/sync-patch.ts';
import { projectDependency, sourceGroups } from '../ops/sync-kinds.ts';
import type { sealedStorage } from './at-rest.ts';
import type { Env } from './base.ts';
import type { RoomAccess } from './room-access.ts';
import type { AskStore, Waiting } from './room-asks.ts';
import type { MetaCore } from './room-meta.ts';
import { keepRoomBytes } from './space.ts';

/** Per copy id: the last number of its changes the room applied or will never apply (a hello said the copy had given
 * it: the fence), the last it applied (done; a record from before has none, and its seq is taken), who the copy signed
 * in as (only they use the id), and when (ms) it was last heard of. A hello's answer says done, never the fence: a
 * copy whose answer was lost says hello again with the same number, and must not hear that the room applied it. */
export type Seen = { seq: number; done?: number; skipped?: number[]; who: string; at: number };

/** Where a room keeps the project between wake-ups: its revision, owner and files, and the last changes it applied. */
export interface RoomStore extends AskStore {
  load(): Promise<{
    dependencies?: boolean;
    sources?: string[];
    rev: number;
    owner: string | null;
    files: Files;
    asks?: Waiting[];
    seen?: Record<string, Seen>;
  }>;
  /** Keeps the new revision and the files that changed (undefined: removed), and the change that made it, to send
   * to a copy catching up (the oldest beyond LOG let go); seen: a copy's last number, kept in the same write. */
  save(rev: number, owner: string | null, files: Record<string, unknown>, applied?: Applied, seen?: [string, Seen]): Promise<void>;
  /** The changes kept after this revision, in order; null when they no longer reach back to it. */
  since(rev: number): Promise<Applied[] | null>;
  /** The chunks the project's bytes now point at that they did not (added), and those no file points at any more
   * (gone): the Hub keeps the first in the owner's space and the second 30 days (sync.md#media). */
  bytes?(added: string[], gone: string[]): Promise<void>;
  /** Whose space the project is in now (its cloud project's owner: a person, or an organization whose members all
   * join), asked on each hello so a project moved to another space is joined by that space's people. false: the
   * project is being deleted or is gone (project-life.ts), and nobody joins. */
  ownerOf?(): Promise<string | null | false>;
}

/** How many of its last changes a room keeps for copies catching up; one further behind gets the whole project. */
export const LOG = 1000;
/** A copy's id not heard of for this long is let go (ms): a copy back after that is a new one to the room. */
export const SEEN_FOR = 30 * 24 * 3600 * 1000;

/** A revision as a storage key that sorts in order. */
const logKey = (rev: number) => String(rev).padStart(12, '0');

export function sealedRoomStore(sealed: ReturnType<typeof sealedStorage>, env: Env, meta: MetaCore, access: RoomAccess): RoomStore {
  const waiting = async () => [...(await sealed.list<Waiting>({ prefix: 'a:' })).values()];
  return {
    access,
    waiting,
    async bytes(added, gone) {
      // kept under the project in its owner's space; a project being deleted links nothing more (project-life.ts)
      const m = await meta.get();
      if (m?.life === 'live' && env.DB) await keepRoomBytes(env, m.id, m.owner, added, gone);
    },
    ownerOf: async () => ((m) => (m?.life === 'live' ? m.owner : false))(await meta.get()),
    async load() {
      const files: Files = {};
      for (const [k, v] of await sealed.list<unknown>({ prefix: 'f:' })) files[k.slice(2)] = v;
      const asks = (await waiting()).sort((a, b) => (a.at < b.at ? -1 : 1));
      // a copy id not heard of for SEEN_FOR is let go: a tab or an app run each have one, and they come and go
      const seen: Record<string, Seen> = {};
      const old: string[] = [];
      for (const [k, v] of await sealed.list<Seen>({ prefix: 's:' }))
        if (Date.now() - v.at > SEEN_FOR) old.push(k);
        else seen[k.slice(2)] = v;
      if (old.length) await sealed.delete(old);
      const dependencies = await sealed.get<boolean>('dependencies');
      const sources = [...(await sealed.list<string>({ prefix: 'source:' })).values()];
      const rev = (await sealed.get<number>('rev')) ?? 0;
      return { rev, dependencies, sources, owner: (await sealed.get<string>('owner')) ?? null, files, asks, seen };
    },
    async ask(id, ask) {
      if (ask) await sealed.put({ [`a:${id}`]: ask });
      else await sealed.delete([`a:${id}`]);
    },
    async save(rev, owner, files, applied, seen) {
      const gone = Object.keys(files)
        .filter((f) => files[f] === undefined)
        .map((f) => `f:${f}`);
      // the change LOG revisions back is let go as this one is kept
      if (applied && rev > LOG) gone.push(`l:${logKey(rev - LOG)}`);
      await sealed.put({
        rev,
        ...(Object.keys(files).some(projectDependency) && { dependencies: true }),
        ...Object.fromEntries(sourceGroups(Object.keys(files)).map((g) => ['source:' + g, g])),
        // when the project last changed here, so a public link shows the room or the newest save, whichever is newer
        ...(applied || Object.keys(files).length ? { at: new Date().toISOString() } : {}),
        ...(applied ? { [`l:${logKey(rev)}`]: applied } : {}),
        ...(seen ? { [`s:${seen[0]}`]: seen[1] } : {}),
        ...(owner ? { owner } : {}),
        ...Object.fromEntries(
          Object.entries(files)
            .filter(([, v]) => v !== undefined)
            .map(([f, v]) => [`f:${f}`, v]),
        ),
      });
      if (gone.length) await sealed.delete(gone);
    },
    async since(rev) {
      const out = [...(await sealed.list<Applied>({ prefix: 'l:', start: `l:${logKey(rev + 1)}` })).values()];
      return out[0]?.rev === rev + 1 ? out : null;
    },
  };
}
