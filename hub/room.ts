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
// A hello fences pending changes by copy id and sequence number, including across reconnects (sync.md#reconnect).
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
  valueAt,
  type Applied,
  type Files,
  type FromRoom,
  type Kept,
  type ToRoom,
} from '../core/sync-patch.ts';
import { relocate } from '../core/tsx-refactor.ts';

export type { FromRoom, ToRoom };
import { type Env, type Who } from './base.ts';
import { may, whoIs } from './who.ts';
import { ACCESS_ENDED, RoomAccess, hereIn, sameSender, competingSender, type Socket, type Attachment, type Viewer } from './room-access.ts';
import { DELETED } from './project-life.ts';
import { alive, devicesOf } from './plans.ts';
import { keepRoomBytes } from './space.ts';
import { fits, forReader, netOf, recheck, seatFor, takenOver } from './room-seat.ts';
import { projectDependency, sourceGroups, requiresUpgrade, COPY_BUSY, UPGRADE } from '../ops/sync-kinds.ts';
import { publicChanges, publicFiles, viewerMay } from './shares.ts';
import { ShareCore, type ShareAsk, type ShareRec } from './room-share.ts';
import { MetaCore, type MetaAsk } from './room-meta.ts';
import { applyFor, type Applies, type Applying } from './room-apply.ts';
import { incompatible, recoverable, reversible, forProject, legacyChanges, origin, overs, PATH, validChanges, validUndo } from './room-check.ts';

export { forProject, legacyChanges };
import { resumeDeletion } from './project-delete.ts';
import { movedOver, RoomKept, type KeptWrite } from './room-kept.ts';
import { durableStore, LOG, SEEN_FOR, type Seen } from './room-store.ts';
export { LOG, SEEN_FOR };
import { RoomAsks, type AskStore, type Peer, type Waiting } from './room-asks.ts';
import { keepRoom } from './room-keep.ts';
import { dataKeys, sealedStorage } from './at-rest.ts';

/** What the room says, and to whom ('all', or a copy's name); legacy: the same said to a copy from before, which cannot
 * read a prop's keyframes changed alone (a hello without `keys`). */
export type Out = { to: string; msg: FromRoom; legacy?: FromRoom };

export type { Seen };
/** The last of a copy's numbers the room applied. */
const doneOf = (s: Seen | undefined) => (s && !s.forgot ? (s.done ?? s.seq) : undefined);
// a number past its fence fenced too: a copy the room forgot heard so, and is known again
const fence = ({ forgot, ...had }: Seen, seq: number): Seen => ({ ...had, seq, at: Date.now(), ...(forgot && { done: had.seq }) });

class AccessEnded extends Error {}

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

/** A catch-up at most this long; a longer one is sent as the whole project. */
const MAX_CATCHUP = 4 * 1024 * 1024;

/** A message at most this long (a whole project can be sent at once when a copy starts the room). */
export const MAX_MESSAGE = 8 * 1024 * 1024;
/** A copy's id, as a copy says it on hello. */
const COPY = /^[A-Za-z0-9_-]{8,64}$/;
// A shared prefix cannot establish that a reconnect is the same process.
const processId = (value: unknown) => (typeof value === 'string' && value.length > 0 && value.length <= 64 ? value : undefined);

export class RoomCore {
  private loaded: Promise<void> | null = null;
  private rev = 0;
  private owner: string | null = null;
  private files: Files = {};
  private dependencies = false;
  private sources = new Set<string>();
  readonly asks: RoomAsks;
  /** Per copy id that said hello with it: the last number of its changes applied or fenced. */
  private seen = new Map<string, Seen>();
  /** The values the room replaced whole, kept to put back (room-kept.ts). */
  private kept = new RoomKept();
  private store: RoomStore;
  /** The message being answered: the next waits for it (see receive). */
  private turn: Promise<unknown> = Promise.resolve();
  constructor(store: RoomStore) {
    this.store = store;
    this.asks = new RoomAsks(store);
  }

  private load() {
    return (this.loaded ??= this.store.load().then((s) => {
      this.rev = s.rev;
      this.owner = s.owner;
      this.files = s.files;
      this.dependencies = !!s.dependencies;
      this.sources = new Set(s.sources);
      this.asks.restore(s.asks ?? []);
      for (const [k, v] of Object.entries(s.seen ?? {})) this.seen.set(k, v);
      this.kept.restore(s.kept);
    }));
  }

  /** Before either old sender can reconnect, reserve the one number still in flight.
   * Already committed numbers have no trustworthy process identity in the old log. */
  async separate(copy: string, who: string) {
    await this.load();
    const was = this.seen.get(copy);
    if (was && was.who !== who) return;
    const through = Math.min(Number.MAX_SAFE_INTEGER, (was?.seq ?? 0) + 1);
    const landed = Math.max(was?.collision?.landed ?? 0, was?.forgot ? was.seq : (doneOf(was) ?? 0));
    const seen: Seen = { who, seq: through, done: 0, at: Date.now(), collision: { through, landed, rev: this.rev } };
    await this.store.save(this.rev, this.owner, {}, undefined, [copy, seen]);
    this.seen.set(copy, seen);
  }

  /** The project as the room has it now (a public link's viewer reads it, filtered: shares.ts). */
  async view(): Promise<{ rev: number; files: Files }> {
    await this.load();
    return { rev: this.rev, files: this.files };
  }

  /** A copy said something; answers what to send and to whom ('all', or a copy's id). `who` is who the copy signed in as at
   * hello (the Durable Object keeps it with the socket, so it outlives the room's sleep). `copy` is the copy's name: its socket's
   * on hello, then the `you` the hello's answer said (its id when it gave one; kept with the socket too). `online`: whether a device
   * is here (a signed-in hello's too); without it no sweep follows, but a hello or ask message judges leases as if none were. */
  receive(copy: string, who: Who | null, m: ToRoom, online?: (device: string) => boolean, peer: Peer = {}): Promise<Out[]> {
    // one message at a time, start to end. A Durable Object takes the next message while one waits on anything but its own storage
    // (D1, another object): a change that waited there for its media's chunks to be counted would get its revision after one that
    // came later but changed the files first, and every copy would apply the two in the other order than the room did, ending
    // different from it (docs/decisions/sync.md#atomic). Then the leases of holders away too long end (room-asks.ts expire; no alarm)
    const ends = async () => (online ? this.asks.expire(online, who ? m : undefined) : []);
    const run = this.turn.then(async () => [...(await this.answer(copy, who, m, online ?? (() => false), peer)), ...(await ends())]);
    this.turn = run.catch(() => {});
    return run;
  }

  /** A device's last copy left (its socket closed): the asks waiting for it are told as away (room-asks.ts left). */
  left(device: string, online: (device: string) => boolean): Promise<Out[]> {
    const run = this.turn.then(async () => (await this.load(), this.asks.left(device, online)));
    this.turn = run.catch(() => {});
    return run;
  }

  private async answer(copy: string, who: Who | null, m: ToRoom, online: (device: string) => boolean, peer: Peer): Promise<Out[]> {
    await this.load();
    const back = (msg: FromRoom) => [{ to: copy, msg }];
    if (m.t === 'hello') {
      if (!who) return back({ t: 'error', error: 'sign in to MOGA Hub to sync this project' });
      const known = await this.store.ownerOf?.();
      // a deleted project's room lets nobody in: without this the first to come would own what is left of it
      if (known === false) return back({ t: 'error', error: DELETED.error, code: 'deleted' });
      const owner = known ?? this.owner;
      if (owner && !may(who, owner)) return back(ACCESS_ENDED);
      if (requiresUpgrade(this.files, m)) return back(UPGRADE);
      if (this.owner !== (owner ?? who.id)) {
        this.owner = owner ?? who.id;
        await this.store.save(this.rev, this.owner, {});
      }
      // a copy with an id is named by it, unless someone else signed in with it
      const id = typeof m.copy === 'string' && COPY.test(m.copy) && (this.seen.get(m.copy)?.who ?? who.id) === who.id ? m.copy : null;
      const name = id ?? copy;
      const seq = Number.isSafeInteger(m.seq) && m.seq! > 0 ? m.seq! : 0;
      const was = id ? this.seen.get(id) : undefined;
      // forgot before and a number past its fence: the copy heard that answer, and none of its later numbers landed
      const last = was?.forgot && seq > was.seq ? was.seq : doneOf(was);
      const conflict = was?.collision;
      // Never replay an ambiguous by/seq. An edit known absent is remeasured;
      // an uncertain one follows the existing keep-aside path, even on repeated hello.
      // Failed media uploads can consume numbers without reaching the room.
      // A pre-wake agreement can therefore also claim a later sender's number.
      const proc = processId(m.proc);
      const reserved = conflict && seq <= conflict.through;
      const stale = conflict && (m.rev === undefined || m.rev <= conflict.rev) && (!proc || proc !== conflict.writer);
      const ambiguous = reserved || (stale && seq <= (last ?? 0));
      const uncertain = seq > 0 && (!reserved || seq <= conflict.landed);
      const joined = ambiguous
        ? { ...this.state(name, 0), skipped: undefined, ...(uncertain && { forgot: true as const }) }
        : await this.join(name, m.rev, last, m, !!id);
      if (id) {
        // what it answers (the last number applied, or forgot) is kept, so a copy whose answer was lost hears it again; every
        // number it gave so far is fenced: one still on its way on a socket it gave up never lands, and is measured again
        const told = joined.t === 'state' || joined.t === 'catchup' ? joined : undefined;
        const forgot = told?.t === 'state' ? told.forgot : undefined;
        const seen: Seen = { ...was, seq: Math.max(was?.seq ?? 0, seq), who: who.id, at: Date.now(), ...(!ambiguous && { done: told?.last ?? 0, forgot }) };
        this.seen.set(id, seen);
        await this.store.save(this.rev, this.owner, {}, undefined, [id, seen]);
      }
      this.asks.joined(name, m.device?.id, proc);
      const pending = await this.asks.pending(this.owner, copy, m.device?.id, online, proc);
      const fence = id && (joined.t === 'state' || joined.t === 'catchup') ? this.seen.get(id)!.seq : 0;
      return pending[0]?.msg.t === 'error' ? pending : [{ to: copy, msg: fence > seq ? ({ ...joined, fence } as FromRoom) : joined }, ...pending];
    }
    if (!who || !may(who, this.owner)) return back({ t: 'error', error: 'say hello first' });
    if ((m.t === 'resync' || m.t === 'change') && requiresUpgrade(this.files, m)) return back(UPGRADE);
    if (m.t === 'resync') return back(this.state(copy, doneOf(this.seen.get(copy))));
    if (m.t === 'ask' || m.t === 'done' || m.t === 'turn' || m.t === 'stop' || m.t === 'take' || m.t === 'check' || m.t === 'confirm' || m.t === 'giveup')
      return this.asks.receive(copy, who, this.owner, m, online, peer);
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
      if (!(await validChanges(m.changes)) || !validUndo(m, this.rev)) return back({ t: 'error', error: 'a change is not one this room takes' });
      if (incompatible(m.changes, m)) return back(UPGRADE);
      // a copy with an id: a number applied or fenced already is not applied (again), and said so: silence held the copy
      // ANSWER_MS (#2042). It sends again past the fence, which a hello's answer says when past the hello's (Room.tla Twin.cfg)
      const had = this.seen.get(copy);
      if (had && !(Number.isSafeInteger(m.seq) && m.seq > had.seq)) return back({ t: 'ignored', seq: m.seq, fence: had.seq });
      // a first upload into a room another copy filled since it was found empty (sync.md#layers): not over that project;
      // the copy gets it instead, and keeps what changed there on top. Its number is fenced, so it never lands later
      if (m.seed === true && (this.rev > 0 || Object.keys(this.files).length)) {
        const seen = had && fence(had, m.seq);
        if (seen) this.seen.set(copy, seen);
        if (seen) await this.store.save(this.rev, this.owner, {}, undefined, [copy, seen]);
        return back({ ...this.state(copy, doneOf(seen)), refused: true });
      }
      // made under an ask's lease that is not current now (taken over, unknown, cancelled): none of it applies, and its
      // number is fenced so it never lands later (sync.md#chats)
      const lease = m.lease && typeof m.lease.ask === 'string' && typeof m.lease.epoch === 'number' ? m.lease : undefined;
      const lost = lease && this.asks.holds(copy, lease);
      if (lease && lost) {
        if (had) {
          const seen = fence(had, m.seq);
          this.seen.set(copy, seen);
          await this.store.save(this.rev, this.owner, {}, undefined, [copy, seen]);
        }
        return back({ t: 'fenced', seq: m.seq, id: lease.ask, why: lost });
      }
      const out = await this.take(copy, who, m, had, peer.proc);
      const applied = out[0]?.msg;
      if (lease && applied?.t === 'applied') await this.asks.landed(lease, applied.rev, applied.from);
      return out;
    }
    return back({ t: 'error', error: 'unknown message' });
  }

  /** Applies a copy's change, numbers it and keeps it, or, when the Hub's count of its media (bytes: D1 and the owner's
   * space) or the room's own write fails, applies none of it: files, revision and record of the copy put back, so memory
   * is storage, and the copy hears `retry` (it says hello again). Before, the change stayed in memory with no revision
   * and no answer, and a restart lost it (formal/sync Ghost.cfg, NoWatchdog.cfg). */
  private async take(copy: string, who: Who, m: Extract<ToRoom, { t: 'change' }>, had: Seen | undefined, proc?: string): Promise<Out[]> {
    const rev = this.rev;
    const before = new Map(m.changes.map((c) => [c.file, c.file in this.files ? { v: structuredClone(this.files[c.file]) } : null]));
    const media = m.changes.some((c) => isBytes(this.files[c.file]) || ('value' in c && isBytes(c.value)));
    const chunks = media ? chunksOf(this.files) : null;
    let counted: [string[], string[]] | null = null;
    try {
      const skipped: number[] = [];
      const changes = recoverable(await reversible(this.rev, copy, m, skipped, (n) => this.store.since(n)), m.recover, this.dependencies, this.sources);
      // A move must use the same checked attribution every copy receives on replay.
      const from = origin(m.from);
      const edits = await relocate(this.files, changes, { ...m, from }, rev, LOG, (n) => this.store.since(n));
      const stamped = stamp(edits.changes, rev + 1);
      const priors = stamped.map((c) => ({ c, prior: structuredClone(valueAt(this.files[c.file], c.path)) }));
      // the files before (relocate moves a change's path within its file, never to another file)
      const prior: Files = Object.fromEntries([...before].map(([f, b]) => [f, b?.v]));
      const applied = applyAll(this.files, stamped);
      if (chunks) {
        const has = chunksOf(this.files);
        const added = [...has].filter((c) => !chunks.has(c));
        const gone = [...chunks].filter((c) => !has.has(c));
        await this.store.bytes?.(added, gone);
        counted = [added, gone];
      }
      // The ledger and the change log can finish after the writer lost access. Check before
      // assigning a revision so denial rolls back both the draft and the space's chunk count.
      if (this.store.access && this.owner?.startsWith('org_') && (media || m.undo || (m.tsx && m.tsx.rev !== rev))) {
        this.store.access.begin();
        if (!(await this.store.access.allowed(who))) throw new AccessEnded();
      }
      this.rev++;
      const touched = new Set(applied.map((c) => c.file));
      const dropped = m.changes.length - applied.length;
      // what this change replaced that its copy had not seen, said and kept whoever sent it (room-kept.ts)
      const sent = movedOver(overs(m.over) ?? [], changes, edits.changes);
      const told = await this.kept.judge(copy, m, sent, from?.device, this.files, priors, prior, (n) => this.store.since(n), rev);
      const msg: Applied = {
        t: 'applied',
        rev: this.rev,
        by: copy,
        seq: m.seq,
        changes: applied,
        ...(edits.moved && { moved: true }),
        ...(from ? { from } : {}),
        ...(dropped ? { dropped, ...(skipped.length && { skipped }) } : {}),
        ...told.fields,
      };
      const seen: Seen | undefined = had && {
        who: had.who,
        ...(had.collision && { collision: { ...had.collision, writer: proc } }),
        seq: m.seq,
        done: m.seq,
        at: Date.now(),
        ...(skipped.length && { skipped }),
      };
      await this.store.save(this.rev, this.owner, Object.fromEntries([...touched].map((f) => [f, this.files[f]])), msg, seen && [copy, seen], told.save);
      told.commit();
      this.dependencies ||= applied.some((c) => projectDependency(c.file));
      for (const group of sourceGroups(touched)) this.sources.add(group);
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
      if (e instanceof AccessEnded) return [{ to: copy, msg: ACCESS_ENDED }];
      console.error(`room: a change from ${copy} was not applied: ${(e as Error).message}`);
      return [{ to: copy, msg: { t: 'error', error: 'the room could not keep this change; sending it again', code: 'retry' } }];
    }
  }

  /** What a copy that says hello gets: the changes since the revision it has when the room still keeps them all (a
   * copy back after a while, the desktop app opening), the whole project otherwise (a new copy, or one too far
   * behind). The room's files are always its newest snapshot, so a new copy never replays history. named: the copy said
   * its id; last undefined then means the room let go of it (SEEN_FOR): what it applied from it is read from the changes
   * since its revision (sent or not), or, when the log no longer reaches back, the answer says the room does not know (`forgot`). */
  private async join(
    copy: string,
    rev: number | undefined,
    last: number | undefined,
    hello: Extract<ToRoom, { t: 'hello' }>,
    named = false,
  ): Promise<FromRoom> {
    let forgot = named && last === undefined && Number.isSafeInteger(hello.seq) && hello.seq! > 0;
    if (named) last ??= 0;
    if (typeof rev === 'number' && Number.isInteger(rev) && rev >= 0 && rev <= this.rev) {
      const applied = rev === this.rev ? [] : await this.store.since(rev);
      const collision = this.seen.get(copy)?.collision;
      if (forgot && applied) [last, forgot] = [Math.max(0, ...applied.filter((a) => a.by === copy).map((a) => a.seq ?? 0)), false];
      // a copy from before cannot apply a prop's keyframes changed alone: it gets the whole project instead
      if (
        applied &&
        !(collision && applied.some((a) => a.by === copy && (a.seq ?? 0) <= collision.through)) &&
        JSON.stringify(applied).length <= MAX_CATCHUP &&
        (hello.keys === true || !applied.some((a) => a.changes.some(byProp))) &&
        !applied.some((a) => incompatible(a.changes, hello))
      )
        return { t: 'catchup', you: copy, rev: this.rev, applied, ...(last === undefined ? {} : { last }), keys: true, ...this.kept.now() };
    }
    return { ...this.state(copy, last), ...(forgot && { forgot: true as const }) };
  }

  /** last: the last of the copy's numbers the room applied (or fenced), for a copy that has an id. */
  private state(copy: string, last: number | undefined): Extract<FromRoom, { t: 'state' }> {
    const flags = { ...(this.dependencies && { dependencies: true as const }), ...(this.sources.size && { sources: [...this.sources] }) };
    const skipped = last === undefined ? undefined : this.seen.get(copy)?.skipped;
    const answer = last === undefined ? {} : { last, ...(skipped && { skipped }) };
    return { t: 'state', ...flags, ...answer, you: copy, rev: this.rev, files: this.files, keys: true, ...this.kept.now() };
  }
}

/** The name a hello's answer gave the copy (its id, or its socket's), for what it says next; none when turned away. */
export function joinedAs(out: Out[]): string | undefined {
  for (const { msg } of out) if (msg.t === 'state' || msg.t === 'catchup') return msg.you;
  return undefined;
}

/** How often a viewer's link is checked again while it follows the room (ms). */
const VIEWER_CHECK_MS = 60_000;

// What a Durable Object is given, as far as the room uses it (Cloudflare's own types are not a dependency here).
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
  private access: RoomAccess;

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
    this.access = new RoomAccess(env, meta);
    const waiting = async () => [...(await sealed.list<Waiting>({ prefix: 'a:' })).values()];
    this.store = {
      access: this.access,
      waiting,
      async bytes(added, gone) {
        // kept under the project in its owner's space; a project being deleted links nothing more (project-life.ts)
        const m = await meta.get();
        if (m?.life === 'live' && env.DB) await keepRoomBytes(env, m.id, m.owner, added, gone);
      },
      ownerOf: async () => ((m) => (m?.life === 'live' ? m.owner : false))(await meta.get()),
      ...durableStore(sealed, waiting, () => {
        const active = new Set<string>();
        for (const ws of state.getWebSockets()) {
          const a = ws.deserializeAttachment() as Attachment | null;
          if (a?.who && a.copy) active.add(a.copy);
        }
        return active;
      }),
    };
    this.core = new RoomCore(this.store);
    this.share = new ShareCore(s);
    this.restored = state.getWebSockets().slice();
  }

  // Capture the whole inherited set, including sockets whose close wakes us.
  // Run before the first turn, even if it is a broadcast or a close. On a
  // storage failure no turn may proceed until the fence is durable.
  private restored: Socket[];
  private async recoverSenders() {
    const groups = new Map<string, { ws: Socket; a: Attachment }[]>();
    for (const ws of this.restored) {
      const a = ws.deserializeAttachment() as Attachment | null;
      if (!a?.who || !a.copy || a.departed || a.view) continue;
      const key = JSON.stringify([a.who.id, a.copy]);
      const group = groups.get(key) ?? [];
      group.push({ ws, a });
      groups.set(key, group);
    }
    for (const group of groups.values()) {
      const first = group[0]!.a;
      if (group.every(({ a }) => a === first || sameSender(first, a))) continue;
      await this.core.separate(first.copy!, first.who!.id);
      for (const { ws, a } of group) {
        ws.serializeAttachment({ ...a, who: null, departed: true });
        try {
          ws.send(JSON.stringify(COPY_BUSY));
        } catch {
          // Already closing.
        }
        try {
          ws.close(4409, 'copy busy');
        } catch {
          // Still revoke every other socket in the group.
        }
      }
    }
    this.restored = [];
  }

  private inTurn<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.turn.then(async () => {
      if (this.restored.length) await this.recoverSenders();
      this.access.begin();
      return fn();
    });
    this.turn = run.catch(() => {});
    return run;
  }

  async fetch(req: Request): Promise<Response> {
    // the record (projects.ts asks) and the link (shares.ts), in the room's turn: a message that read the project live ends
    // before it turns deleting (project-life.ts), an open is counted in one step, a link checked comes with the record
    const at = new URL(req.url).pathname;
    if (at === '/member-left' && req.method === 'POST') {
      const { org, user } = (await req.json()) as { org: string; user: string };
      await this.inTurn(async () => {
        await this.access.removed(this.state.getWebSockets(), org, user);
        await this.fanOut(await this.core.asks.cancel(org, user));
      });
      return new Response(null, { status: 204 });
    }
    if ((at === '/meta' || at === '/share') && req.method === 'POST') {
      const a = (await req.json()) as MetaAsk | ShareAsk;
      const answer = async () => {
        if (at === '/meta') return this.meta.answer(a as MetaAsk, this.core);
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
      return Response.json(await this.inTurn(() => this.apply(a)));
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
  private here = hereIn(() => this.state.getWebSockets());

  /** Applies changes the Hub made for a signed-in person (room-apply.ts) and sends them to every copy. */
  private async apply(a: Applying): Promise<Applies> {
    const m = await this.meta.get();
    if (!m || m.life !== 'live') return { error: DELETED.error };
    if (!(await this.access.allowed(a.who))) return { error: ACCESS_ENDED.error };
    const { out, said } = await applyFor(this.core, a, this.here);
    this.access.begin();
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
    return this.inTurn(() => this.handle(ws, data));
  }

  private async handle(ws: Socket, data: string | ArrayBuffer) {
    // copy: the copy's name the hello's answer said (its id, or this socket's), once it joined
    // keys: the copy reads a prop's keyframes changed alone (its hello said so)
    // view: a public link's viewer, with the parts it shows and when it was last checked (shares.ts)
    const a = ws.deserializeAttachment() as Attachment;
    if (a.departed || this.closed.has(ws)) return;
    // A detached sender is absent from admission checks, even before its close callback.
    if (a.who && !this.state.getWebSockets().includes(ws)) return;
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
    if (m.t !== 'hello' && a.who && !(await this.access.admitted(ws, a))) return;
    if (m.t === 'hello') {
      a.who = m.token ? await whoIs(new Request('https://room/', { headers: { authorization: `Bearer ${m.token}` } }), this.env) : null;
      if (a.who && !(await this.access.admitted(ws, a))) return;
      if (this.closed.has(ws) || !this.state.getWebSockets().includes(ws)) return;
      // a hello that names no device is a device of its own: together, such copies would edit as one (formal/access)
      a.device = typeof m.device?.id === 'string' ? m.device.id : `anon:${a.id}`;
      a.proc = processId(m.proc);
      a.fullProc = true;
      const others = this.editing().filter((o) => o.ws !== ws);
      if (competingSender(ws, a, m.copy, others)) return;
      a.fp = typeof m.fp === 'string' ? m.fp.slice(0, 64) : '';
      a.seat = seatFor(a);
      for (const { ws: other, ...x } of takenOver(others, a)) this.demote(other, x, (await this.limit()) ?? 0, true);
      a.moved = false;
      a.keys = m.keys === true;
      a.born = m.born === true;
      a.projectFiles = m.projectFiles === true;
      a.projectSources = m.projectSources === true;
      // how many devices edit the project at once is the owner's plan's (plans.ts); one more is turned away. A copy gone
      // silent is closed and counts no more
      const limit = a.who ? await this.limit() : null;
      if (this.closed.has(ws) || !this.state.getWebSockets().includes(ws)) return;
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
      this.access.begin();
      if (!(await this.access.admitted(ws, a))) return;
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
    // what a lease is checked against (room-asks.ts): this socket's device and process, and whether a copy only views
    const reads = (copy: string) => {
      const x = this.state
        .getWebSockets()
        .map((s) => s.deserializeAttachment() as Attachment)
        .filter((x) => x.who && x.copy === copy);
      return x.length ? x.every((y) => !!y.read) : undefined;
    };
    const out = await this.core.receive(m.t === 'hello' ? a.id : (a.copy ?? a.id), a.who, m, this.here, {
      device: a.device,
      proc: a.proc,
      reads,
    });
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
    // Permission at entry cannot authorize a reply after waiting for a plan, a snapshot or a write.
    if (m.t === 'hello' || m.t === 'change' || m.t === 'done') this.access.begin();
    // A refused hello can still cancel a queued request on other copies.
    const direct = !a.who || !out.some((o) => o.to !== 'all') || (await this.access.admitted(ws, a));
    for (const o of out) {
      if (o.to === 'all') await this.fanOut([o]);
      else if (direct && !this.closed.has(ws)) ws.send(JSON.stringify(unbornFor(a.keys ? o.msg : (o.legacy ?? o.msg), a.born)));
    }
  }

  /** Sends what the room decided to every copy that joined (a copy from before, what it can apply) and every viewer. */
  private async fanOut(out: Out[]) {
    for (const { msg, legacy } of out) {
      for (const s of this.state.getWebSockets()) {
        const x = s.deserializeAttachment() as Attachment;
        if (x.who) {
          if (!(await this.access.admitted(s, x)) || this.closed.has(s)) continue;
          if (forProject(msg, x) === UPGRADE) {
            s.serializeAttachment({ ...x, who: null });
            s.send(JSON.stringify(UPGRADE));
          } else s.send(JSON.stringify(unbornFor(x.keys ? msg : (legacy ?? msg), x.born)));
        } else if (x.view && msg.t === 'applied') await this.toViewer(s, x as { view: Viewer }, msg);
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
        ws.serializeAttachment({ ...x, who: null, departed: true });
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
      if (!(await this.access.admitted(r.ws, r.ws.deserializeAttachment() as Attachment))) continue;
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
    // what was replaced and kept (device names, the values themselves) is for the project's editors, never its link
    const { from: _from, by: _by, seq: _seq, over: _over, kept: _kept, settled: _settled, ...rest } = msg;
    s.send(JSON.stringify({ ...rest, by: 'owner', seq: 0, changes: publicChanges(msg.changes, files, x.view.include) } satisfies FromRoom));
  }

  private closed = new WeakSet<Socket>();
  async webSocketClose(ws: Socket) {
    if (this.closed.has(ws)) return;
    this.closed.add(ws);
    // Serialize attachment updates too. A hello awaiting membership or a
    // plan must never write a stale signed-in attachment over a close.
    await this.inTurn(async () => {
      const x = ws.deserializeAttachment() as Attachment;
      ws.serializeAttachment({ ...x, who: null, departed: false });
      if (!x.departed) ws.close();
      if (!x.who && !x.departed) return;
      const joined = this.state.getWebSockets().filter((s) => s !== ws && (s.deserializeAttachment() as Attachment).who);
      if (x.copy && !joined.some((s) => (s.deserializeAttachment() as Attachment).copy === x.copy)) {
        const gone = JSON.stringify({ t: 'presence', by: x.copy, list: [] } satisfies FromRoom);
        for (const s of joined) if (await this.access.admitted(s, s.deserializeAttachment() as Attachment)) s.send(gone);
      }
      if (!x.read) await this.promote();
      // the asks waiting for its device hear that it is away, if no copy of it is left
      const here = (d: string) => joined.some((s) => (s.deserializeAttachment() as Attachment).device === d);
      if (x.device) await this.fanOut(await this.core.left(x.device, here));
    });
  }
}
