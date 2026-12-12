// Live sync's room (docs/decisions/sync.md#room): one per project with live sync on, a Durable Object on the Hub.
// Every copy of the project (a browser tab, the desktop app, a local agent) holds a WebSocket to it and sends what it
// changed (core/sync-patch.ts); the room applies each change in the order it arrives, raises the revision, and sends
// what it applied to every copy, the sender included (its answer). Two changes to one property: the later wins.
//
// The room also keeps the project's record (hub/room-meta.ts: whose it is, whether it is live; never read in D1) and its
// public link with its visits counted (hub/room-share.ts), asked by the Worker at POST /meta and /share in its turn.
// The Hub's MCP server (mcp-projects.ts) edits the project too, at POST /apply: what an operation it ran for a signed-in
// person changed, applied as one more copy's change.
//
// A viewer is anyone holding a project's public link (hub/shares.ts): it says hello { share: <token> } with no token of a
// person, takes no device of the plan's, hears the project's files and each change to them, without the parts its owner
// did not tick and with moga.json cleaned (publicFiles, publicChanges), and nothing else: no asks, turns or progress. It
// sends nothing but resync. Every minute it is checked again, so a stopped link, a lapsed plan or a stricter policy
// closes it.
//
//   copy → room   { t: 'hello', token, rev?, copy?, seq?, keys? }   join, signed in as the project's owner; rev: what
//                                                     it has; copy: its id while it runs; seq: the last number it
//                                                     gave; keys: it reads a prop's keyframes changed alone (`@<prop>`)
//                 { t: 'change', seq, changes, seed? }   what this copy changed, numbered by it; seed: its first
//                                                     upload into a room it found empty
//                 { t: 'resync' }                     send me the whole project again (a revision went missing)
//                 { t: 'progress', file, done, total, name? }   a file's bytes on their way to the Hub from device name (passed on, not kept)
//                 { t: 'ask', ask }                   a message to a chat, for its home device to run (kept until done)
//                 { t: 'turn', chat, messages }       a turn as it grows (the person's message, the reply so far), from the device running it (passed on)
//                 { t: 'done', id }                   the home device ran an ask
//                 { t: 'stop', chat }                 stop the turn running in a chat (passed on to every copy)
//                 { t: 'presence', list, device?, fresh? }   who is on the project on this copy's device (passed on,
//                                                     not kept); fresh: it just joined, the others tell theirs back
//   room → copy   { t: 'state', you, rev, files, last?, keys, refused? }   the whole project (on hello and resync,
//                                                     and refused: instead of a seed that came too late)
//                 { t: 'catchup', you, rev, applied, last?, keys }   what changed since the rev a copy said it has (on
//                                                     hello); last: the last of this copy's numbers the room applied;
//                                                     keys: the room takes a prop's keyframes changed alone
//                 { t: 'applied', rev, by, seq, changes, dropped? }   one change applied (by: the copy it came from;
//                                                     dropped: how many of its changes found what they change gone)
//                 { t: 'progress', by, file, done, total }   another copy's upload
//                 { t: 'ask', ask, online }           an ask waiting (to every copy; to its home device, to run it);
//                                                     online: whether the home device is here to run it now
//                 { t: 'turn', by, chat, messages }   a turn as it grows
//                 { t: 'done', id }                   an ask was run
//                 { t: 'presence', by, list, device? }   who is on another copy's device; an empty list as it closes
//                 { t: 'error', error }
//
// A copy that says hello with its id (copy) is named by it, not by its socket, and the room keeps the last number of
// its changes it applied, with the files (sync.md#reconnect): back on a new socket, the copy hears from that number
// whether the change it had on its way was applied, and the room ignores any number up to the one the hello said, so a
// change still on its way on the socket the copy gave up is never applied after it.
//
// An element's keyframes (`anim`) are said per prop (`@<prop>`, sync.md#keyframes) by a copy whose hello says `keys`. A
// copy from before cannot apply that: it hears such a change as the whole array as the room has it after the change
// (`legacy` beside the message), and a catch-up holding one as the whole project.
//
// RoomCore is the room without Cloudflare (tests drive it); Room is the Durable Object around it.
import {
  applyAll,
  byProp,
  chunksOf,
  isBytes,
  presenceList,
  readOnly,
  stamp,
  unborn,
  unbornFor,
  type Applied,
  type Ask,
  type Files,
  type FromRoom,
  type ToRoom,
} from '../core/sync-patch.ts';

export type { FromRoom, ToRoom };
import { type Env, type Who } from './base.ts';
import { may, whoIs } from './who.ts';
import { keepRoomBytes } from './space.ts';
import { DELETED } from './project-life.ts';
import { alive, devicesOf } from './plans.ts';
import { fits, forReader, netOf, recheck, seatFor, takenOver } from './room-seat.ts';
import { publicChanges, publicFiles, viewerMay } from './shares.ts';
import { ShareCore, type ShareAsk, type ShareRec } from './room-share.ts';
import { MetaCore, type MetaAsk } from './room-meta.ts';
import { applyFor, type Applies, type Applying } from './room-apply.ts';
import { legacyChanges, origin, overs, PATH, valid } from './room-check.ts';

export { legacyChanges };
import { resumeDeletion } from './project-delete.ts';
import { keepRoom } from './room-keep.ts';
import type { SharePart } from '../ops/package-format.ts';
import { dataKeys, sealedStorage } from './at-rest.ts';

/** What the room says, and to whom ('all', or a copy's name); legacy: the same said to a copy from before, which cannot
 * read a prop's keyframes changed alone (a hello without `keys`). */
export type Out = { to: string; msg: FromRoom; legacy?: FromRoom };

/** Per copy id: the last number of its changes the room applied or will never apply (a hello said the copy had given
 * it: the fence), the last it applied (done; a record from before has none, and its seq is taken), who the copy signed
 * in as (only they use the id), and when (ms) it was last heard of. A hello's answer says done, never the fence: a
 * copy whose answer was lost says hello again with the same number, and must not hear that the room applied it. */
export type Seen = { seq: number; done?: number; who: string; at: number };
/** The last of a copy's numbers the room applied. */
const doneOf = (s: Seen | undefined) => (s ? (s.done ?? s.seq) : undefined);

/** Where a room keeps the project between wake-ups: its revision, owner and files, and the last changes it applied. */
export interface RoomStore {
  load(): Promise<{ rev: number; owner: string | null; files: Files; asks?: Ask[]; seen?: Record<string, Seen> }>;
  /** Keeps an ask until its home device ran it (null: done). */
  ask?(id: string, ask: Ask | null): Promise<void>;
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
/** A catch-up at most this long; a longer one is sent as the whole project. */
const MAX_CATCHUP = 4 * 1024 * 1024;

/** A message at most this long (a whole project can be sent at once when a copy starts the room). */
export const MAX_MESSAGE = 8 * 1024 * 1024;
/** A copy's id, as a copy says it on hello. */
const COPY = /^[A-Za-z0-9_-]{8,64}$/;
/** A copy's id not heard of for this long is let go (ms): a copy back after that is a new one to the room. */
export const SEEN_FOR = 30 * 24 * 3600 * 1000;

export class RoomCore {
  private loaded: Promise<void> | null = null;
  private rev = 0;
  private owner: string | null = null;
  private files: Files = {};
  private asks = new Map<string, Ask>();
  /** Per copy id that said hello with it: the last number of its changes applied or fenced. */
  private seen = new Map<string, Seen>();
  private store: RoomStore;
  /** The message being answered: the next waits for it (see receive). */
  private turn: Promise<unknown> = Promise.resolve();
  constructor(store: RoomStore) {
    this.store = store;
  }

  private load() {
    return (this.loaded ??= this.store.load().then((s) => {
      this.rev = s.rev;
      this.owner = s.owner;
      this.files = s.files;
      for (const a of s.asks ?? []) this.asks.set(a.id, a);
      for (const [k, v] of Object.entries(s.seen ?? {})) this.seen.set(k, v);
    }));
  }

  /** The project as the room has it now (a public link's viewer reads it, filtered: shares.ts). */
  async view(): Promise<{ rev: number; files: Files }> {
    await this.load();
    return { rev: this.rev, files: this.files };
  }

  /** A copy said something; answers what to send and to whom ('all', or a copy's id). `who` is who the copy signed in
   * as when it said hello (the Durable Object keeps it with the socket, so it outlives the room's sleep). `copy` is the
   * copy's name: its socket's on hello, and from then on the `you` the hello's answer said (its id when it gave one;
   * the Durable Object keeps it with the socket too). */
  receive(copy: string, who: Who | null, m: ToRoom, online: (device: string) => boolean = () => false): Promise<Out[]> {
    // one message at a time, start to end. A Durable Object takes the next message while one waits on anything but its
    // own storage (D1, another object): a change that waited there for its media's chunks to be counted would get its
    // revision after one that came later but changed the files first, and every copy would apply the two in the other
    // order than the room did, ending different from it (docs/decisions/sync.md#atomic)
    const run = this.turn.then(() => this.answer(copy, who, m, online));
    this.turn = run.catch(() => {});
    return run;
  }

  private async answer(copy: string, who: Who | null, m: ToRoom, online: (device: string) => boolean): Promise<Out[]> {
    await this.load();
    const back = (msg: FromRoom) => [{ to: copy, msg }];
    if (m.t === 'hello') {
      if (!who) return back({ t: 'error', error: 'sign in to MOGA Hub to sync this project' });
      const known = await this.store.ownerOf?.();
      // a deleted project's room lets nobody in: without this the first to come would own what is left of it
      if (known === false) return back({ t: 'error', error: DELETED.error, code: 'deleted' });
      const owner = known ?? this.owner;
      if (owner && !may(who, owner)) return back({ t: 'error', error: 'this project is not yours' });
      if (this.owner !== (owner ?? who.id)) {
        this.owner = owner ?? who.id;
        await this.store.save(this.rev, this.owner, {});
      }
      // a copy with an id is named by it, unless someone else signed in with it
      const id = typeof m.copy === 'string' && COPY.test(m.copy) && (this.seen.get(m.copy)?.who ?? who.id) === who.id ? m.copy : null;
      const name = id ?? copy;
      const joined = await this.join(name, m.rev, id ? (doneOf(this.seen.get(id)) ?? 0) : undefined, m.keys === true);
      if (id) {
        // what it answers says the last number applied; then every number the copy gave so far is fenced: a change
        // still on its way on a socket it gave up is never applied now, and the copy measures it again from the answer
        const seq = Number.isSafeInteger(m.seq) && m.seq! > 0 ? m.seq! : 0;
        const was = this.seen.get(id);
        const seen: Seen = { seq: Math.max(was?.seq ?? 0, seq), done: doneOf(was) ?? 0, who: who.id, at: Date.now() };
        this.seen.set(id, seen);
        await this.store.save(this.rev, this.owner, {}, undefined, [id, seen]);
      }
      // the asks waiting, said to the copy that joins: run by it when it is their home device
      const mine = typeof m.device?.id === 'string' ? m.device.id : '';
      return [
        { to: copy, msg: joined },
        ...[...this.asks.values()].map((ask) => ({ to: copy, msg: { t: 'ask', ask, online: online(ask.home.id) || ask.home.id === mine } as FromRoom })),
      ];
    }
    if (!who || !may(who, this.owner)) return back({ t: 'error', error: 'say hello first' });
    if (m.t === 'resync') return back(this.state(copy, doneOf(this.seen.get(copy))));
    if (m.t === 'ask') {
      const a = m.ask;
      if (!a || typeof a.id !== 'string' || typeof a.chat !== 'string' || typeof a.home?.id !== 'string' || !a.input || typeof a.input !== 'object')
        return back({ t: 'error', error: 'an ask is not one this room takes' });
      const ask: Ask = {
        id: a.id.slice(0, 64),
        chat: a.chat.slice(0, 64),
        home: { id: a.home.id.slice(0, 64), name: String(a.home.name ?? '').slice(0, 80) },
        input: a.input,
        at: String(a.at ?? ''),
      };
      this.asks.set(ask.id, ask);
      await this.store.ask?.(ask.id, ask);
      return [{ to: 'all', msg: { t: 'ask', ask, online: online(ask.home.id) } }];
    }
    if (m.t === 'done') {
      if (!this.asks.delete(m.id)) return [];
      await this.store.ask?.(m.id, null);
      return [{ to: 'all', msg: { t: 'done', id: m.id } }];
    }
    if (m.t === 'stop') {
      if (typeof m.chat !== 'string') return [];
      return [{ to: 'all', msg: { t: 'stop', chat: m.chat } }];
    }
    if (m.t === 'turn') {
      if (typeof m.chat !== 'string' || !Array.isArray(m.messages)) return [];
      return [{ to: 'all', msg: { t: 'turn', by: copy, chat: m.chat, messages: m.messages } }];
    }
    if (m.t === 'progress') {
      if (typeof m.file !== 'string' || !PATH.test(m.file) || !Number.isFinite(m.done) || !Number.isFinite(m.total)) return [];
      const name = typeof m.name === 'string' ? { name: m.name.slice(0, 80) } : {};
      return [{ to: 'all', msg: { t: 'progress', by: copy, file: m.file, done: m.done, total: m.total, ...name } }];
    }
    if (m.t === 'presence') {
      const list = presenceList(m.list);
      if (!list) return [];
      const device = typeof m.device === 'string' ? { device: m.device.slice(0, 80) } : {};
      return [{ to: 'all', msg: { t: 'presence', by: copy, list, ...device, ...(m.fresh === true ? { fresh: true as const } : {}) } }];
    }
    if (m.t === 'change') {
      if (!Array.isArray(m.changes) || !m.changes.every(valid)) return back({ t: 'error', error: 'a change is not one this room takes' });
      // a copy with an id: a number applied already, or given up at its hello, is not applied (again)
      const had = this.seen.get(copy);
      if (had && !(Number.isSafeInteger(m.seq) && m.seq > had.seq)) return [];
      // a first upload into a room another copy filled since it was found empty (sync.md#layers): not over that project;
      // the copy gets it instead, and keeps what changed there on top. Its number is fenced, so it never lands later
      if (m.seed === true && (this.rev > 0 || Object.keys(this.files).length)) {
        const seen: Seen | undefined = had && { ...had, seq: m.seq, at: Date.now() };
        if (seen) this.seen.set(copy, seen);
        if (seen) await this.store.save(this.rev, this.owner, {}, undefined, [copy, seen]);
        return back({ ...this.state(copy, doneOf(seen)), refused: true });
      }
      return this.take(copy, m, had);
    }
    return back({ t: 'error', error: 'unknown message' });
  }

  /** Applies a copy's change, numbers it and keeps it, or, when the Hub's count of its media (bytes: D1 and the owner's
   * space) or the room's own write fails, applies none of it: the room's files, revision and record of the copy are
   * put back as they were, so what it holds in memory is what its storage holds, and the copy hears `retry` instead of
   * nothing (it says hello again, and sends what is still changed there). Before, the files kept the change in memory
   * with no revision and no answer: copies that joined then saw it and those already in did not, a restart lost it, and
   * the copy waited on its answer for good (formal/sync Ghost.cfg, NoWatchdog.cfg). */
  private async take(copy: string, m: Extract<ToRoom, { t: 'change' }>, had: Seen | undefined): Promise<Out[]> {
    const rev = this.rev;
    const before = new Map(m.changes.map((c) => [c.file, c.file in this.files ? { v: structuredClone(this.files[c.file]) } : null]));
    const media = m.changes.some((c) => isBytes(this.files[c.file]) || ('value' in c && isBytes(c.value)));
    const chunks = media ? chunksOf(this.files) : null;
    let counted: [string[], string[]] | null = null;
    try {
      // items it makes stamped with this revision (BORN): a later change to one removed and made again since is dropped
      const applied = applyAll(this.files, stamp(m.changes, rev + 1));
      if (chunks) {
        const has = chunksOf(this.files);
        const added = [...has].filter((c) => !chunks.has(c));
        const gone = [...chunks].filter((c) => !has.has(c));
        await this.store.bytes?.(added, gone);
        counted = [added, gone];
      }
      this.rev++;
      const touched = new Set(applied.map((c) => c.file));
      // where it came from is passed on as the copy said it, for the other copies' histories; the room keeps none of it
      const from = origin(m.from);
      const dropped = m.changes.length - applied.length;
      const over = overs(m.over);
      const msg: Applied = {
        t: 'applied',
        rev: this.rev,
        by: copy,
        seq: m.seq,
        changes: applied,
        ...(from ? { from } : {}),
        ...(dropped ? { dropped } : {}),
        ...(over ? { over } : {}),
      };
      const seen: Seen | undefined = had && { ...had, seq: m.seq, done: m.seq, at: Date.now() };
      await this.store.save(this.rev, this.owner, Object.fromEntries([...touched].map((f) => [f, this.files[f]])), msg, seen && [copy, seen]);
      if (seen) this.seen.set(copy, seen);
      return [{ to: 'all', msg, ...(applied.some(byProp) ? { legacy: { ...msg, changes: legacyChanges(applied, this.files) } } : {}) }];
    } catch (e) {
      for (const [f, b] of before) {
        if (b) this.files[f] = b.v;
        else delete this.files[f];
      }
      this.rev = rev;
      // the space counted the chunks but the room did not keep the change: counted back, as well as it can be
      if (counted) await this.store.bytes?.(counted[1], counted[0]).catch(() => {});
      console.error(`room: a change from ${copy} was not applied: ${(e as Error).message}`);
      return [{ to: copy, msg: { t: 'error', error: 'the room could not keep this change; sending it again', code: 'retry' } }];
    }
  }

  /** What a copy that says hello gets: the changes since the revision it has when the room still keeps them all (a
   * copy back after a while, the desktop app opening), the whole project otherwise (a new copy, or one too far
   * behind). The room's files are always its newest snapshot, so a new copy never replays history. */
  private async join(copy: string, rev: number | undefined, last: number | undefined, keys: boolean): Promise<FromRoom> {
    if (typeof rev === 'number' && Number.isInteger(rev) && rev >= 0 && rev <= this.rev) {
      const applied = rev === this.rev ? [] : await this.store.since(rev);
      // a copy from before cannot apply a prop's keyframes changed alone: it gets the whole project instead
      if (applied && JSON.stringify(applied).length <= MAX_CATCHUP && (keys || !applied.some((a) => a.changes.some(byProp))))
        return { t: 'catchup', you: copy, rev: this.rev, applied, ...(last === undefined ? {} : { last }), keys: true };
    }
    return this.state(copy, last);
  }

  /** last: the last of the copy's numbers the room applied (or fenced), for a copy that has an id. */
  private state(copy: string, last: number | undefined): Extract<FromRoom, { t: 'state' }> {
    return { t: 'state', you: copy, rev: this.rev, files: this.files, ...(last === undefined ? {} : { last }), keys: true };
  }
}

/** The name a hello's answer gave the copy (its id, or its socket's), for what it says next; none when turned away. */
export function joinedAs(out: Out[]): string | undefined {
  for (const { msg } of out) if (msg.t === 'state' || msg.t === 'catchup') return msg.you;
  return undefined;
}

/** A public link's viewer on a socket: its token, the parts its link shows, when it was last checked (ms). */
type Viewer = { token: string; include: SharePart[]; checked: number };
/** How often a viewer's link is checked again while it follows the room (ms). */
const VIEWER_CHECK_MS = 60_000;

/** A revision as a storage key that sorts in order. */
const logKey = (rev: number) => String(rev).padStart(12, '0');

// What a Durable Object is given, as far as the room uses it (Cloudflare's own types are not a dependency here).
type Socket = {
  send(data: string): void;
  close(code?: number, reason?: string): void;
  serializeAttachment(v: unknown): void;
  deserializeAttachment(): unknown;
};
type DOState = {
  /** the room's Durable Object id: a public link names the room by it */
  id?: { toString(): string };
  acceptWebSocket(ws: Socket): void;
  getWebSockets(): Socket[];
  /** Cloudflare's answer to a ping without waking the room, and when it last gave it (Workers runtime only). */
  setWebSocketAutoResponse?(pair: unknown): void;
  getWebSocketAutoResponseTimestamp?(ws: Socket): Date | null;
  storage: {
    get<T>(key: string): Promise<T | undefined>;
    list<T>(o: { prefix: string; start?: string }): Promise<Map<string, T>>;
    put(entries: Record<string, unknown>): Promise<void>;
    delete(keys: string[]): Promise<number>;
    deleteAll(): Promise<void>;
    setAlarm(t: number): Promise<void>;
  };
};
declare const WebSocketPair: { new (): [Socket, Socket] };
/** A socket's own record: who and which device it is, its copy, whether it reads keyframes per prop, a viewer's link;
 * when it joined and was last heard from (a ping answered by Cloudflare counts too), and when its plan was last read. */
type Attachment = {
  id: string;
  who: Who | null;
  device: string | null;
  /** the device as the plan counts it: its sign-in's session (one per sign-in, so a client cannot say it is another
   * device), its fingerprint and the network it came from (so one sign-in copied to another machine is another device);
   * else the device it said (the admin token's) */
  seat?: string | null;
  /** the network the socket came from (Cloudflare's CF-Connecting-IP: an IPv4 address, an IPv6 /64) and the fingerprint
   * its hello said (ops/device.ts) */
  net?: string;
  fp?: string;
  copy?: string | null;
  keys?: boolean;
  /** reads birth stamps (BORN); a copy from before gets none */ born?: boolean;
  view?: Viewer;
  joined?: number;
  seen?: number;
  checked?: number;
  /** past the plan's limit: it only views the project and changes nothing, notes included (readOnly) */
  read?: boolean;
  /** a reader because the same sign-in took it over from another network (room-seat.ts takenOver), not the plan */
  moved?: boolean;
};
/** How often a joined copy's plan is read again: a downgrade turns away the devices past the new limit. */
const PLAN_CHECK_MS = 60_000;

/** The room as Cloudflare runs it: WebSockets the runtime may hibernate between messages, the project in the Durable
 * Object's own storage (`rev`, `owner`, and `f:<path>` per file). */
export class Room {
  private core: RoomCore;
  private store: RoomStore;
  private state: DOState;
  private env: Env;
  /** the project's public link and its counts (room-share.ts) */
  private share: ShareCore;
  /** the project's record: whose, its name, its newest save, its life (room-meta.ts) */
  private meta: MetaCore;

  constructor(state: DOState, env: Env) {
    this.state = state;
    this.env = env;
    // each copy pings every 30 s (ops/live-sync.ts): answered here without waking the room, and its time kept, so a copy
    // that went silent (a crashed tab) gives its device's place back (alive, plans.ts)
    const Pair = (globalThis as { WebSocketRequestResponsePair?: new (req: string, res: string) => unknown }).WebSocketRequestResponsePair;
    if (Pair) state.setWebSocketAutoResponse?.(new Pair('{"t":"ping"}', '{"t":"pong"}'));
    const s = state.storage;
    // the project, its change log and agent asks are sealed with HUB_DATA_KEY (at-rest.ts)
    const sealed = sealedStorage(s, dataKeys(env));
    // the room's alarm carries on a deletion that stopped half way (project-delete.ts), and a day after the project was
    // made keeps what the room holds as its first save, or lets it go, should its maker never have saved it (room-keep.ts)
    const meta = (this.meta = new MetaCore(s, env, {
      wake: (t) => s.setAlarm(t),
      resume: resumeDeletion,
      keep: async (e, m) => keepRoom(e, m, (await this.core.view()).files),
    }));
    this.store = {
      async bytes(added, gone) {
        // kept under the project in its owner's space; a project being deleted links nothing more (project-life.ts)
        const m = await meta.get();
        if (m?.life === 'live' && env.DB) await keepRoomBytes(env, m.id, m.owner, added, gone);
      },
      ownerOf: async () => ((m) => (m?.life === 'live' ? m.owner : false))(await meta.get()),
      async load() {
        const files: Files = {};
        for (const [k, v] of await sealed.list<unknown>({ prefix: 'f:' })) files[k.slice(2)] = v;
        const asks = [...(await sealed.list<Ask>({ prefix: 'a:' })).values()].sort((a, b) => (a.at < b.at ? -1 : 1));
        // a copy id not heard of for SEEN_FOR is let go: a tab or an app run each have one, and they come and go
        const seen: Record<string, Seen> = {};
        const old: string[] = [];
        for (const [k, v] of await sealed.list<Seen>({ prefix: 's:' }))
          if (Date.now() - v.at > SEEN_FOR) old.push(k);
          else seen[k.slice(2)] = v;
        if (old.length) await sealed.delete(old);
        return { rev: (await sealed.get<number>('rev')) ?? 0, owner: (await sealed.get<string>('owner')) ?? null, files, asks, seen };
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
    this.core = new RoomCore(this.store);
    this.share = new ShareCore(s);
  }

  private inTurn<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.turn.then(fn);
    this.turn = run.catch(() => {});
    return run;
  }

  async fetch(req: Request): Promise<Response> {
    // the record (projects.ts asks) and the link (shares.ts), in the room's turn: a message that read the project live ends
    // before it turns deleting (project-life.ts), an open is counted in one step, a link checked comes with the record
    const at = new URL(req.url).pathname;
    if ((at === '/meta' || at === '/share') && req.method === 'POST') {
      const a = (await req.json()) as MetaAsk | ShareAsk;
      const answer = async () => {
        if (at === '/meta') return this.meta.answer(a as MetaAsk);
        const out = (await this.share.answer(a as ShareAsk)) as { share?: ShareRec | null };
        return a.op === 'check' && out.share ? { ...out, meta: await this.meta.get() } : out;
      };
      return Response.json(await this.inTurn(answer));
    }
    // the Hub's own read of the project for a public link (shares.ts); the Worker passes only WebSockets on to a room
    if (at === '/view' && req.headers.get('upgrade')?.toLowerCase() !== 'websocket')
      return Response.json({ ...(await this.core.view()), at: (await this.state.storage.get<string>('at')) ?? null });
    // the Hub deleting the project (projects.ts remove): every copy told and closed, the storage emptied
    if (at === '/purge' && req.method === 'POST') return Response.json(await this.purge());
    // an operation the Hub's MCP server ran on the project for a signed-in person (mcp-projects.ts): applied as one
    // more copy's change, in the room's turn, and sent to every copy
    if (at === '/apply' && req.method === 'POST') {
      const a = (await req.json()) as Applying;
      const run = this.turn.then(() => this.apply(a));
      this.turn = run.catch(() => {});
      return Response.json(await run);
    }
    if (req.headers.get('upgrade')?.toLowerCase() !== 'websocket') return new Response('expected a WebSocket', { status: 426 });
    // the room's name (its cloud project's id), kept once: the Hub keeps its media's chunks under it
    const name = /\/v1\/rooms\/([A-Za-z0-9_-]{8,64})$/.exec(at)?.[1];
    // a room holding no live project lets nobody in (project-life.ts), and empties what it still holds but its record
    // a project kept in D1 before rooms kept projects is taken first, in the room's turn (legacy.ts)
    const m = (await this.meta.get()) ?? (name ? (await this.inTurn(() => this.meta.answer({ op: 'get', id: name }))).meta : null);
    if (!m || m.life !== 'live' || (name && name !== m.id)) {
      const [client, server] = new WebSocketPair();
      this.state.acceptWebSocket(server);
      server.send(JSON.stringify({ t: 'error', error: DELETED.error, code: 'deleted' } satisfies FromRoom));
      server.close(DELETED.code, 'deleted');
      if (m && m.life !== 'live' && (await this.state.storage.get('rev')) !== undefined) await this.purge();
      return new Response(null, { status: 101, webSocket: client } as ResponseInit);
    }
    const [client, server] = new WebSocketPair();
    this.state.acceptWebSocket(server);
    server.serializeAttachment({ id: crypto.randomUUID(), who: null, device: null, copy: null, keys: false, net: netOf(req.headers.get('cf-connecting-ip')) });
    return new Response(null, { status: 101, webSocket: client } as ResponseInit);
  }

  alarm = () => this.meta.alarm();

  /** Applies changes the Hub made for a signed-in person (room-apply.ts) and sends them to every copy. */
  private async apply(a: Applying): Promise<Applies> {
    const m = await this.meta.get();
    if (!m || m.life !== 'live') return { error: DELETED.error };
    const { out, said } = await applyFor(this.core, a);
    await this.fanOut(out);
    return said;
  }

  /** Empties the room of a deleted project (project-life.ts, step 3), in its turn: a message already under way, which
   * may have read the project as live, ends first, so nothing is linked under the project after its space lets go. Each
   * copy hears "deleted" and keeps its folder; then the storage goes, all but the project's record and saves (room-meta.ts): a
   * room with no record would be anyone's to start. Safe to run again. */
  purge(): Promise<{ closed: number }> {
    const run = this.turn.then(async () => {
      const said = JSON.stringify({ t: 'error', error: DELETED.error, code: 'deleted' } satisfies FromRoom);
      let closed = 0;
      for (const ws of this.state.getWebSockets()) {
        try {
          ws.send(said);
          ws.close(DELETED.code, 'deleted');
        } catch {
          // already gone
        }
        closed++;
      }
      const [meta, snaps] = [await this.meta.get(), await this.meta.snaps()];
      await this.state.storage.deleteAll();
      if (meta) await this.state.storage.put({ meta, name: meta.id, snaps });
      // what this instance had loaded goes too: a socket that comes before it sleeps finds the project gone (ownerOf)
      this.core = new RoomCore(this.store);
      return { closed };
    });
    this.turn = run.catch(() => {});
    return run;
  }

  /** The message being handled: the next waits for it, so what the room sends goes out in the order it decided it,
   * and two devices joining at once are counted one after the other against the plan's limit. */
  private turn: Promise<unknown> = Promise.resolve();

  webSocketMessage(ws: Socket, data: string | ArrayBuffer) {
    const run = this.turn.then(() => this.handle(ws, data));
    this.turn = run.catch(() => {});
    return run;
  }

  private async handle(ws: Socket, data: string | ArrayBuffer) {
    // copy: the copy's name the hello's answer said (its id, or this socket's), once it joined
    // keys: the copy reads a prop's keyframes changed alone (its hello said so)
    // view: a public link's viewer, with the parts it shows and when it was last checked (shares.ts)
    const a = ws.deserializeAttachment() as Attachment;
    a.seen = Date.now();
    ws.serializeAttachment(a);
    let m: ToRoom;
    try {
      const text = typeof data === 'string' ? data : new TextDecoder().decode(data);
      if (text.length > MAX_MESSAGE) throw new Error('too long');
      m = JSON.parse(text) as ToRoom;
    } catch {
      return ws.send(JSON.stringify({ t: 'error', error: 'not a message this room reads' } satisfies FromRoom));
    }
    // a ping Cloudflare did not answer itself (a Hub on Node): its time is kept above
    if ((m as { t: string }).t === 'ping') return ws.send('{"t":"pong"}');
    if ((m.t === 'hello' && typeof m.share === 'string') || (a.view && m.t === 'resync')) {
      // a viewer: no person, no device, no edits; the project as its link shows it
      const token = m.t === 'hello' ? (m.share as string) : a.view!.token;
      const include = this.env.DB ? await viewerMay(this.env, await this.share.linkOf(token, this.state.id?.toString()), await this.meta.get()) : null;
      if (!include) {
        ws.serializeAttachment({ ...a, who: null, view: undefined });
        return ws.send(JSON.stringify({ t: 'error', error: 'this link no longer opens the project' } satisfies FromRoom));
      }
      a.who = null;
      a.view = { token, include, checked: Date.now() };
      ws.serializeAttachment(a);
      const v = await this.core.view();
      return ws.send(JSON.stringify({ t: 'state', you: a.id, rev: v.rev, files: unborn(publicFiles(v.files, include)), keys: true } satisfies FromRoom));
    }
    if (a.view) return ws.send(JSON.stringify({ t: 'error', error: 'a public link only views this project' } satisfies FromRoom));
    if (m.t === 'hello') {
      a.who = m.token ? await whoIs(new Request('https://room/', { headers: { authorization: `Bearer ${m.token}` } }), this.env) : null;
      // a hello that names no device is a device of its own: together, such copies would edit as one (formal/access)
      a.device = typeof m.device?.id === 'string' ? m.device.id : `anon:${a.id}`;
      // the device as the plan counts it (room-seat.ts), and the copies it takes over
      a.fp = typeof m.fp === 'string' ? m.fp.slice(0, 64) : '';
      a.seat = seatFor(a);
      for (const { ws: other, ...x } of takenOver(
        this.editing().filter((o) => o.ws !== ws),
        a,
      ))
        this.demote(other, x, (await this.limit()) ?? 0, true);
      a.moved = false;
      a.keys = m.keys === true;
      a.born = m.born === true;
      // how many devices edit the project at once is the owner's plan's (plans.ts); one more is turned away. A copy gone
      // silent is closed and counts no more
      const limit = a.who ? await this.limit() : null;
      // one more device than the plan allows joins as a reader: it sees every change but changes
      // nothing, notes included, so the person reviewing in a browser while their agent edits elsewhere is never shut out
      a.read = !fits(
        this.editing().filter((o) => o.ws !== ws),
        a,
        limit,
      );
      a.joined = Date.now();
      a.checked = Date.now();
      ws.serializeAttachment(a);
    } else if (a.who && Date.now() - (a.checked ?? 0) > PLAN_CHECK_MS) {
      // the plan read again now and then: a downgrade turns away the devices that joined last, past the new limit, and
      // a reader edits again once the plan has room for it (an organization paid again after it was suspended)
      const limit = await this.limit();
      a.checked = Date.now();
      ws.serializeAttachment(a);
      const next = recheck(
        this.editing().filter((o) => o.ws !== ws),
        a,
        limit,
      );
      if (next === 'read') this.demote(ws, a, limit!);
      else if (next === 'edit') {
        a.read = false;
        a.moved = false;
        ws.serializeAttachment(a);
        ws.send(JSON.stringify({ t: 'read', limit: null } satisfies FromRoom));
      }
    }
    // a reader writes nothing, notes included, and says only what changes nothing (room-seat.ts forReader)
    if (a.read) {
      const said = forReader(m);
      if (said === null) return;
      if (said === 'refuse')
        return ws.send(JSON.stringify({ t: 'error', error: readOnly((await this.limit()) ?? 0, a.moved), code: 'read' } satisfies FromRoom));
      m = said;
    }
    const here = () => this.state.getWebSockets().map((x) => x.deserializeAttachment() as { who: Who | null; device: string | null });
    const out = await this.core.receive(m.t === 'hello' ? a.id : (a.copy ?? a.id), a.who, m, (device) => here().some((x) => x.who && x.device === device));
    // a copy the room turned away hears nothing more of the project
    if (m.t === 'hello' && out.some((o) => o.msg.t === 'error')) {
      a.who = null;
      ws.serializeAttachment(a);
    } else if (m.t === 'hello') {
      a.copy = joinedAs(out) ?? null;
      ws.serializeAttachment(a);
      // before its project: whether this copy only views (and after a reconnect, whether it edits again)
      out.unshift({ to: a.copy ?? a.id, msg: { t: 'read', limit: a.read ? ((await this.limit()) ?? 0) : null } });
    }
    for (const o of out) {
      if (o.to === 'all') await this.fanOut([o]);
      else ws.send(JSON.stringify(unbornFor(a.keys ? o.msg : (o.legacy ?? o.msg), a.born)));
    }
  }

  /** Sends what the room decided to every copy that joined (a copy from before, what it can apply) and every viewer. */
  private async fanOut(out: Out[]) {
    for (const { msg, legacy } of out) {
      for (const s of this.state.getWebSockets()) {
        const x = s.deserializeAttachment() as { who: Who | null; keys?: boolean; born?: boolean; view?: Viewer };
        if (x.who) s.send(JSON.stringify(unbornFor(x.keys ? msg : (legacy ?? msg), x.born)));
        else if (x.view && msg.t === 'applied') await this.toViewer(s, x as { view: Viewer }, msg);
      }
    }
  }

  /** On how many devices at once the owner's plan lets this project be edited; null: no limit. */
  private async limit(): Promise<number | null> {
    const owner = this.env.DB ? (await this.meta.get())?.owner : null;
    return owner ? await devicesOf(this.env, owner) : null;
  }

  /** The copies editing now, each with its socket; one heard from too long ago (a crashed tab) is closed here. */
  private editing(): (Attachment & { ws: Socket })[] {
    const out: (Attachment & { ws: Socket })[] = [];
    for (const ws of this.state.getWebSockets()) {
      const x = ws.deserializeAttachment() as Attachment;
      if (!x.who) continue;
      const pinged = this.state.getWebSocketAutoResponseTimestamp?.(ws)?.getTime() ?? 0;
      if (alive(Math.max(x.seen ?? x.joined ?? Date.now(), pinged))) out.push({ ...x, ws });
      else {
        ws.serializeAttachment({ ...x, who: null });
        ws.close(4408, 'silent too long');
      }
    }
    return out;
  }

  /** Makes a copy a reader, its device past the plan's limit after a downgrade, or taken over by its own sign-in from
   * another network (moved): it keeps hearing the project and takes notes, and changes nothing else (readOnly). */
  private demote(ws: Socket, a: Attachment, limit: number, moved = false) {
    a.read = true;
    a.moved = moved;
    ws.serializeAttachment(a);
    ws.send(JSON.stringify({ t: 'read', limit, ...(moved ? { moved: true as const } : {}) } satisfies FromRoom));
  }

  /** A device's place freed (a copy closed): the reader that joined first edits again, when the plan has room for it. */
  private async promote() {
    const readers = this.editing()
      .filter((x) => x.read)
      .sort((x, y) => (x.joined ?? 0) - (y.joined ?? 0));
    if (!readers.length) return;
    const limit = await this.limit();
    for (const r of readers) {
      if (
        !fits(
          this.editing().filter((o) => o.ws !== r.ws),
          r,
          limit,
        )
      )
        continue;
      const { ws, ...a } = r;
      ws.serializeAttachment({ ...a, read: false, moved: false, checked: Date.now() });
      ws.send(JSON.stringify({ t: 'read', limit: null } satisfies FromRoom));
    }
  }

  /** A change, as a public link's viewer may hear it (every change, so its revisions have no gap; those to parts it does
   * not show come empty). Checked again once a minute: a stopped link, a lapsed plan or a stricter policy closes it. */
  private async toViewer(s: Socket, x: { view: Viewer }, msg: Applied) {
    if (Date.now() - x.view.checked > VIEWER_CHECK_MS) {
      const include = await viewerMay(this.env, await this.share.linkOf(x.view.token, this.state.id?.toString()), await this.meta.get());
      if (!include) {
        s.send(JSON.stringify({ t: 'error', error: 'this link no longer opens the project' } satisfies FromRoom));
        s.serializeAttachment({ ...x, view: undefined });
        return s.close(4403, 'link closed');
      }
      x.view = { ...x.view, include, checked: Date.now() };
      s.serializeAttachment(x);
    }
    const { files } = await this.core.view();
    const { from: _from, by: _by, seq: _seq, ...rest } = msg;
    s.send(JSON.stringify({ ...rest, by: 'owner', seq: 0, changes: publicChanges(msg.changes, files, x.view.include) } satisfies FromRoom));
  }

  webSocketClose(ws: Socket) {
    ws.close();
    // its device's place may be free now: a reader takes it, in turn with the room's other messages
    const x = ws.deserializeAttachment() as Attachment;
    ws.serializeAttachment({ ...x, who: null });
    // the others drop who was on the project through it
    // (unless the copy is back already on a new socket, the old one closing late)
    const joined = this.state.getWebSockets().filter((s) => s !== ws && (s.deserializeAttachment() as Attachment).who);
    if (x.who && x.copy && !joined.some((s) => (s.deserializeAttachment() as Attachment).copy === x.copy)) {
      const gone = JSON.stringify({ t: 'presence', by: x.copy, list: [] } satisfies FromRoom);
      for (const s of joined) s.send(gone);
    }
    if (x.who && !x.read) this.turn = this.turn.then(() => this.promote()).catch(() => {});
    return this.turn;
  }
}
