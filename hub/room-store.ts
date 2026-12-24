// Where a room keeps its project in its Durable Object's own storage, sealed at rest (at-rest.ts): its revision, owner
// and `f:<path>` per file, its change log (`l:`), who was seen (`s:`), agent asks (`a:`) and the values it replaced and
// keeps (`k:`, room-kept.ts). hub/room.ts Room gives it to RoomCore as its RoomStore.
import { type Applied, type Files, type Kept } from '../core/sync-patch.ts';
import { projectDependency, sourceGroups } from '../ops/sync-kinds.ts';
import { loadKept, type KeptWrite } from './room-kept.ts';
import { type AskStore, type Waiting } from './room-asks.ts';

/** Per copy id: the last number of its changes the room applied or will never apply (a hello said the copy had given
 * it: the fence), the last it applied (done; a record from before has none, and its seq is taken), who the copy signed
 * in as (only they use the id), and when (ms) it was last heard of. A hello's answer says done, never the fence: a
 * copy whose answer was lost says hello again with the same number, and must not hear that the room applied it.
 * forgot: the hello's answer said the room did not know what it applied (it had let go of the id); answered again to
 * every hello until the copy gives a number past the fence (it heard the answer), never a done it does not know. */
export type Seen = {
  seq: number;
  done?: number;
  /** Written with exclusive admission. Legacy receipts could have come from another sender. */
  exclusive?: true;
  skipped?: number[];
  nowhere?: string[];
  who: string;
  at: number;
  forgot?: true;
  /** Old senders shared this range. Even a later log cannot attribute a receipt inside it. */
  collision?: {
    through: number;
    landed: number;
    rev: number;
    writer?: string;
    /** two senders were seen on it; otherwise only an old Worker's record, which could not say */ apart?: true;
  };
};
/** The last of a copy's numbers the room applied. */
export const doneOf = (s: Seen | undefined) => (s && !s.forgot ? (s.done ?? s.seq) : undefined);
// a number past its fence fenced too: a copy the room forgot heard so, and is known again
export const fence = ({ forgot, ...had }: Seen, seq: number): Seen => ({ ...had, seq, at: Date.now(), ...(forgot && { done: had.seq }) });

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
    /** the values the room replaced whole and keeps to put back (room-kept.ts) */
    kept?: Kept[];
  }>;
  /** Keeps the new revision and the files that changed (undefined: removed), and the change that made it, to send
   * to a copy catching up (the oldest beyond LOG let go); seen: a copy's last number, kept in the same write; kept: the
   * replaced values kept (put) and let go (drop) by that change, in the same write. */
  save(rev: number, owner: string | null, files: Record<string, unknown>, applied?: Applied, seen?: [string, Seen], kept?: KeptWrite): Promise<void>;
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

type Sealed = {
  get<T>(key: string): Promise<T | undefined>;
  list<T>(o: { prefix: string; start?: string }): Promise<Map<string, T>>;
  put(entries: Record<string, unknown>): Promise<void>;
  delete(keys: string[]): Promise<number>;
};

/** The room's load, save and log over its sealed storage; waiting: the agent asks it keeps. */
export function durableStore(sealed: Sealed, waiting: () => Promise<Waiting[]>, attached: () => Set<string> = () => new Set()) {
  return {
    async load() {
      const files: Files = {};
      for (const [k, v] of await sealed.list<unknown>({ prefix: 'f:' })) files[k.slice(2)] = v;
      const asks = (await waiting()).sort((a, b) => (a.at < b.at ? -1 : 1));
      // a copy id not heard of for SEEN_FOR is let go: a tab or an app run each have one, and they come and go
      const seen: Record<string, Seen> = {};
      const rev = (await sealed.get<number>('rev')) ?? 0;
      const active = attached();
      const old: string[] = [];
      // A ping can keep a socket alive past SEEN_FOR. Also retain the
      // collision while a pre-upgrade revision can still replay the log.
      for (const [k, v] of await sealed.list<Seen>({ prefix: 's:' }))
        if (Date.now() - v.at > SEEN_FOR && !active.has(k.slice(2)) && (!v.collision || rev - v.collision.rev > LOG)) old.push(k);
        else {
          // Both senders may have disconnected before this Worker first loads the room.
          if (!v.exclusive && !v.collision) v.collision = { through: v.seq, landed: v.forgot ? v.seq : (v.done ?? v.seq), rev };
          seen[k.slice(2)] = v;
        }
      if (old.length) await sealed.delete(old);
      const dependencies = await sealed.get<boolean>('dependencies');
      const sources = [...(await sealed.list<string>({ prefix: 'source:' })).values()];
      const kept = await loadKept(sealed);
      return { rev, dependencies, sources, owner: (await sealed.get<string>('owner')) ?? null, files, asks, seen, kept };
    },
    async ask(id: string, ask: Waiting | null) {
      if (ask) await sealed.put({ [`a:${id}`]: ask });
      else await sealed.delete([`a:${id}`]);
    },
    async save(rev: number, owner: string | null, files: Record<string, unknown>, applied?: Applied, seen?: [string, Seen], kept?: KeptWrite) {
      const gone = Object.keys(files)
        .filter((f) => files[f] === undefined)
        .map((f) => `f:${f}`);
      if (kept) gone.push(...kept.drop.map((id) => `k:${id}`));
      // the change LOG revisions back is let go as this one is kept
      if (applied && rev > LOG) gone.push(`l:${logKey(rev - LOG)}`);
      await sealed.put({
        rev,
        ...(Object.keys(files).some(projectDependency) && { dependencies: true }),
        ...Object.fromEntries(sourceGroups(Object.keys(files)).map((g) => ['source:' + g, g])),
        // when the project last changed here, so a public link shows the room or the newest save, whichever is newer
        ...(applied || Object.keys(files).length ? { at: new Date().toISOString() } : {}),
        ...(applied ? { [`l:${logKey(rev)}`]: applied } : {}),
        ...(seen ? { [`s:${seen[0]}`]: { ...seen[1], exclusive: true } } : {}),
        ...Object.fromEntries((kept?.put ?? []).map((k) => [`k:${k.id}`, k])),
        ...(owner ? { owner } : {}),
        ...Object.fromEntries(
          Object.entries(files)
            .filter(([, v]) => v !== undefined)
            .map(([f, v]) => [`f:${f}`, v]),
        ),
      });
      if (gone.length) await sealed.delete(gone);
    },
    async since(rev: number) {
      const out = [...(await sealed.list<Applied>({ prefix: 'l:', start: `l:${logKey(rev + 1)}` })).values()];
      return out[0]?.rev === rev + 1 ? out : null;
    },
  };
}

// A lost receipt cannot be attributed by copy id and sequence alone across an upgrade.
// Even with no surviving sockets a pre-upgrade agreement may claim a later number:
// failed media uploads can consume numbers without reaching the room.
export function receipt(
  was: Seen | undefined,
  seq: number,
  last: number | undefined,
  rev: number,
  hello: { rev?: number; keepUncertain?: true; proc?: unknown },
  proc?: string,
) {
  const conflict = was?.collision;
  if (!conflict) return 'normal';
  // it names no process, so its id was never another's (room-access.ts sameSender): the old record is its own (#2642)
  if (hello.proc === undefined && !hello.keepUncertain && !conflict.apart && !conflict.writer) return 'normal';
  const reserved = seq <= conflict.through;
  const stale = (hello.rev === undefined || hello.rev <= conflict.rev) && (!proc || proc !== conflict.writer);
  if (!reserved && !(stale && seq <= (last ?? 0))) return 'normal';
  if (hello.keepUncertain !== true) {
    // No files, replay or positive receipt in this answer. A client with a change in flight remeasures it.
    if (hello.rev === rev && seq === was.seq) return 'current';
    if (seq < was.seq || (seq > 0 && (!reserved || seq <= conflict.landed))) return 'upgrade';
  }
  return seq > 0 && (!reserved || seq <= conflict.landed) ? 'unknown' : 'absent';
}
