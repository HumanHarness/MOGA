// Live sync, this copy's side (docs/decisions/sync.md): keeps a project's files in step with its room on the Hub
// (hub/room.ts). What this copy wrote is sent as changes per property (core/sync-patch.ts); what the room applied, from
// any copy, is written here. This copy's edits not yet answered by the room are kept on top of what it receives, so
// another copy's change never undoes one made here, and a change the room answered otherwise is taken as the room has it.
//
// The room's copy of the files (`shadow`, kept in the MOGA home so it outlives a restart) is what both sides agree on;
// what this copy changed is always the difference between it and the files on disk, so nothing is queued apart from the
// files themselves: an edit made while the app was closed, by an agent or in an editor, is sent when it opens.
//
// Atomic (sync.md#atomic): the files are read and written under the project's lock (history.exclusiveDir), so a read
// never sees half of an operation and an operation never sees half of a remote change; one message carries what the
// operations since the last one changed, and the room applies it as one revision. A remote change is recorded in the
// history as its own commit.
import fs from 'node:fs';
import path from 'node:path';
import {
  applyAll,
  diffFiles,
  formatFile,
  isBytes,
  parseFile,
  same,
  type Applied,
  type Bytes,
  type Files,
  type FromRoom,
  type Origin,
  type ToRoom,
} from '../core/sync-patch.ts';
import { thisDevice } from './device.ts';
import { LIVE_ROOTS, syncedBytes, syncedNow } from './sync-kinds.ts';
import { hubUrl, token } from './hub.ts';
import { bindingOf, cloudSave, fetchBytes, hashFile, uploadFile, type Cached, type ManifestFile, type Progress } from './cloud.ts';
import { home, idOf } from './projects.ts';
import { Project } from './project.ts';
import * as history from './history.ts';

/** What a socket must do for live sync: the browser's WebSocket and Node's are both this. */
export type Socket = {
  send(text: string): void;
  close(): void;
  onopen: (() => void) | null;
  onmessage: ((e: { data: unknown }) => void) | null;
  onclose: (() => void) | null;
  onerror: ((e: unknown) => void) | null;
};

export type SyncState = 'connecting' | 'live' | 'offline' | 'error';
/** joining: this copy has nothing of the project yet (a new device), so it shows 同步中 and takes no edits until the
 * room's project arrives. */
/** dropped: how many of this copy's changes the room could not apply since it started (an element another copy
 * deleted meanwhile); they stay in this copy's history. */
/** uploading: this copy's file on its way to the Hub; incoming: other copies' (by file); fetching: files this copy is
 * getting; full: set when the Hub refused an upload for want of space (sync.md#media-states). */
export type SyncStatus = {
  room: string;
  state: SyncState;
  rev: number;
  joining?: true;
  dropped?: number;
  uploading?: { file: string; done: number; total: number };
  incoming?: Record<string, { done: number; total: number }>;
  fetching?: string[];
  full?: string;
  error?: string;
};

/** How a copy moves a file's bytes (sync.md#media): up to the Hub's chunks before the change that points at them is
 * sent, down from them once the room says a file is new. */
export type MediaMover = {
  upload(abs: string, rel: string, f: ManifestFile, progress: (done: number, total: number) => void): Promise<void>;
  fetch(rel: string, f: ManifestFile): Promise<Uint8Array>;
};
/** What the room and this copy last agreed on; fetching: files whose bytes were still on their way here. */
export type Agreed = { rev: number; files: Files; fetching?: Record<string, Bytes> };

export type LiveSyncOptions = {
  token: () => string | undefined;
  connect: () => Socket;
  /** Runs fn while no other operation changes the project (history.exclusiveDir); tests run it at once. */
  lock?: <T>(fn: () => T) => Promise<T>;
  /** Where the change about to be sent came from (this device, the commits it carries); asked inside the lock, once
   * per message sent. */
  origin?: () => Origin | undefined;
  /** Records another copy's change in this project's history, inside the lock: `from` is where it came from, absent
   * for the room's own project taken in whole. */
  commit?: (from: Origin | undefined) => void;
  /** What the room and this copy last agreed on, from before a restart. */
  agreed?: Agreed | null;
  /** Told what the room and this copy agree on now, to keep it. */
  onAgreed?: (a: Agreed) => void;
  /** Told after this copy wrote what the room sent (the Studio shows it). */
  onRemote?: (files: string[]) => void;
  /** Told whenever the state changes. */
  onState?: (s: SyncStatus) => void;
  /** How long a write waits for the ones that come with it before they are sent together (ms). */
  gather?: number;
  /** Media: without it this copy carries documents only (its media files stay as they are). */
  media?: MediaMover;
  /** Files not to send yet, though changed: a conversation while a turn runs in it, sent whole once the turn ends. */
  holds?: (rel: string) => boolean;
};

export class LiveSync {
  readonly dir: string;
  readonly room: string;
  private o: LiveSyncOptions;
  /** The project as the room has it, at `rev`; null until the room first answered. */
  private shadow: Files | null = null;
  private rev = 0;
  private seq = 0;
  /** The change this copy sent and the room has not answered yet (its seq), 0 when none: one at a time, so a change
   * is never sent twice and never lands after another copy's later one. */
  private waiting = 0;
  /** This copy's name in the room. */
  private you = '';
  /** Files written here since the room last agreed with them. */
  private dirty = new Set<string>();
  /** True while this copy writes what the room sent, so those writes are not sent back. */
  private writing = false;
  /** Everything this copy does with the files, one after another: what the room says, what is sent. */
  private chain: Promise<void> = Promise.resolve();
  private socket: Socket | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private retry = 0;
  private stopped = false;
  private dropped = 0;
  /** Bytes files on their way here: the room's pointer for each, which reading the file answers meanwhile (so a file
   * not yet here is never taken for one removed here). */
  private fetching = new Map<string, Bytes>();
  private fetches = new Set<Promise<void>>();
  private active = new Set<string>();
  private hashes: Record<string, Cached> = {};
  private uploading: SyncStatus['uploading'];
  private incoming: Record<string, { done: number; total: number }> = {};
  private full?: string;
  state: SyncState = 'connecting';
  error?: string;

  constructor(dir: string, room: string, o: LiveSyncOptions) {
    this.dir = dir;
    this.room = room;
    this.o = o;
    if (o.agreed) {
      this.shadow = o.agreed.files;
      this.rev = o.agreed.rev;
      // what changed here while this copy was away is found by comparing every file; a file still on its way is not
      // a change here
      for (const [f, b] of Object.entries(o.agreed.fetching ?? {})) this.fetching.set(f, b);
      for (const f of [...this.localPaths(), ...Object.keys(this.shadow)]) this.dirty.add(f);
    }
  }

  start() {
    this.stopped = false;
    this.open();
    // files whose bytes were on their way when this copy stopped
    if (this.o.media) for (const [f, b] of this.fetching) this.fetch(f, b, undefined);
    return this;
  }
  stop() {
    this.stopped = true;
    this.socket?.close();
    this.socket = null;
  }
  status(): SyncStatus {
    return {
      room: this.room,
      state: this.state,
      rev: this.rev,
      ...(this.shadow ? {} : { joining: true }),
      ...(this.dropped ? { dropped: this.dropped } : {}),
      ...(this.uploading ? { uploading: this.uploading } : {}),
      ...(Object.keys(this.incoming).length ? { incoming: { ...this.incoming } } : {}),
      ...(this.fetching.size ? { fetching: [...this.fetching.keys()] } : {}),
      ...(this.full ? { full: this.full } : {}),
      ...(this.error ? { error: this.error } : {}),
    };
  }
  /** Resolves once everything this copy has to do with the files so far is done, files on their way included. */
  async idle(): Promise<void> {
    while (true) {
      await this.chain;
      if (!this.fetches.size) return;
      await Promise.all(this.fetches);
    }
  }

  /** Whether this copy carries the file: documents always, media when it can move bytes. */
  private carries(rel: string) {
    return syncedNow(rel) || (!!this.o.media && syncedBytes(rel));
  }

  /** Something wrote this path (absolute): sent to the room once the writes around it are done. */
  noteWrite(abs: string) {
    if (this.writing) return;
    const rel = path.relative(this.dir, abs).split(path.sep).join('/');
    if (rel.startsWith('..') || path.isAbsolute(rel)) return;
    // a folder written or removed whole stands for every file known under it
    const under = [...this.localPaths(), ...Object.keys(this.shadow ?? {})].filter((p) => rel === '' || p.startsWith(rel + '/'));
    let any = false;
    for (const f of [rel, ...under])
      if (this.carries(f)) {
        this.dirty.add(f);
        any = true;
      }
    if (any) this.schedule();
  }

  /** Sends what is held back once nothing holds it (a turn ended). */
  poke() {
    if (this.dirty.size) this.schedule();
  }

  private schedule() {
    if (this.timer) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      this.queue(() => this.flush());
    }, this.o.gather ?? 30);
  }

  private queue(fn: () => void | Promise<void>) {
    this.chain = this.chain.then(fn).catch(() => {});
  }
  private lock<T>(fn: () => T): Promise<T> {
    return this.o.lock ? this.o.lock(fn) : Promise.resolve(fn());
  }

  /** Sends what changed here since the room last agreed: read under the project's lock, so only whole operations. */
  private async flush() {
    if (!this.shadow || this.state !== 'live' || this.waiting || !this.dirty.size) return;
    const shadow = this.shadow;
    const ready = [...this.dirty].filter((f) => !this.o.holds?.(f));
    if (!ready.length) return;
    const out = await this.lock(() => {
      const local = this.read(ready);
      const changes = diffFiles(shadow, local, ready);
      for (const f of ready) if (same(shadow[f], local[f])) this.dirty.delete(f);
      return { changes, from: changes.length ? this.o.origin?.() : undefined };
    });
    if (!out.changes.length || this.waiting) return;
    const seq = (this.waiting = ++this.seq);
    // a file's bytes go up to the Hub first, so no copy ever hears of a file it cannot fetch
    for (const c of out.changes) {
      if (!('value' in c) || !isBytes(c.value) || !this.o.media) continue;
      const f = c.value.$bytes;
      try {
        await this.o.media.upload(path.join(this.dir, c.file), c.file, f, (done, total) => {
          this.uploading = { file: c.file, done, total };
          this.send({ t: 'progress', file: c.file, done, total });
          this.emit();
        });
        this.full = undefined;
      } catch (e) {
        // not sent: the file stays changed here and goes again later (a cut upload resumes at the next chunk)
        const message = (e as Error).message;
        if (/full|413/.test(message)) this.full = c.file;
        this.uploading = undefined;
        if (this.waiting === seq) this.waiting = 0;
        this.emit();
        setTimeout(() => !this.stopped && this.schedule(), 30_000);
        return;
      } finally {
        this.uploading = undefined;
      }
    }
    if (this.waiting !== seq) return;
    this.send({ t: 'change', seq, changes: out.changes, ...(out.from ? { from: out.from } : {}) });
  }

  private open() {
    this.state = 'connecting';
    this.emit();
    const s = this.o.connect();
    this.socket = s;
    s.onopen = () => {
      this.retry = 0;
      // a copy that has the project says which revision, and catches up from it; a new one gets the whole project
      this.send({ t: 'hello', token: this.o.token(), ...(this.shadow ? { rev: this.rev } : {}) });
    };
    s.onmessage = (e) => {
      let m: FromRoom;
      try {
        m = JSON.parse(String(e.data)) as FromRoom;
      } catch {
        return;
      }
      this.queue(() => this.receive(m));
    };
    s.onerror = () => {};
    s.onclose = () => {
      if (this.socket !== s) return;
      this.socket = null;
      if (this.stopped || this.state === 'error') return;
      this.state = 'offline';
      this.emit();
      // back in 1, 2, 4 … 30 seconds; what changed here meanwhile stays on disk and is sent once back
      const wait = Math.min(30_000, 1000 * 2 ** this.retry++);
      setTimeout(() => !this.stopped && this.open(), wait);
    };
  }

  private send(m: ToRoom) {
    this.socket?.send(JSON.stringify(m));
  }
  private emit() {
    this.o.onState?.(this.status());
  }
  private agreed() {
    if (this.shadow) this.o.onAgreed?.({ rev: this.rev, files: this.shadow, ...(this.fetching.size ? { fetching: Object.fromEntries(this.fetching) } : {}) });
  }

  /** What the room said. */
  private async receive(m: FromRoom) {
    if (m.t === 'error') {
      this.state = 'error';
      this.error = m.error;
      this.emit();
      this.socket?.close();
      return;
    }
    if (m.t === 'state') {
      this.you = m.you;
      // a change sent before the room went away is either in this state or still on disk here, to be sent again
      this.waiting = 0;
      await this.lock(() => {
        if (!this.shadow) {
          if (m.rev === 0 && !Object.keys(m.files).length) {
            // a new room: this copy's project starts it
            this.shadow = {};
            for (const f of this.localPaths()) this.dirty.add(f);
          } else {
            // joining a room: this copy becomes the room's project
            this.shadow = m.files;
            this.writeLocal(new Set([...this.localPaths(), ...Object.keys(m.files)]), m.files, true);
          }
        } else {
          // back after a gap (or a restart): what changed here is kept on top of the room's project as it is now
          const files = new Set([...this.dirty, ...Object.keys(this.shadow), ...Object.keys(m.files)]);
          const mine = diffFiles(this.shadow, this.read(this.dirty), this.dirty);
          this.shadow = m.files;
          const next = this.pick(files);
          // a change of this copy's to what another copy removed meanwhile cannot stay: dropped, and counted
          this.dropped += mine.length - applyAll(next, mine).length;
          this.writeLocal(files, next, true);
        }
        this.rev = m.rev;
      });
      this.state = 'live';
      this.error = undefined;
      this.emit();
      this.agreed();
      await this.flush();
      return;
    }
    if (m.t === 'progress') {
      if (m.by === this.you) return;
      this.incoming[m.file] = { done: m.done, total: m.total };
      this.emit();
      return;
    }
    if (m.t === 'catchup') {
      // back with the project at a revision the room still had: what changed since, in order, then live; what changed
      // here meanwhile is still on disk and is sent after it
      if (!this.shadow) return;
      this.you = m.you;
      this.waiting = 0;
      for (const a of m.applied) if (!(await this.applyRemote(a))) return;
      if (this.rev !== m.rev) {
        this.send({ t: 'resync' });
        return;
      }
      this.state = 'live';
      this.error = undefined;
      this.emit();
      this.agreed();
      await this.flush();
      return;
    }
    if (m.t === 'applied') {
      if (!(await this.applyRemote(m))) return;
      if (m.by === this.you && m.seq === this.waiting) {
        this.waiting = 0;
        this.dropped += m.dropped ?? 0;
      }
      this.emit();
      this.agreed();
      await this.flush();
    }
  }

  /** Writes one change the room applied (from any copy) here, keeping this copy's own on top. False when it cannot
   * follow: a revision went missing, and the whole project is asked for again. */
  private async applyRemote(m: Applied): Promise<boolean> {
    if (!this.shadow) return false;
    if (m.rev <= this.rev) return true;
    if (m.rev !== this.rev + 1) {
      this.send({ t: 'resync' });
      return false;
    }
    const shadow = this.shadow;
    for (const c of m.changes) delete this.incoming[c.file];
    await this.lock(() => {
      const files = new Set([...this.dirty, ...m.changes.map((c) => c.file)]);
      const mine = diffFiles(shadow, this.read(this.dirty), this.dirty);
      applyAll(shadow, m.changes);
      this.rev = m.rev;
      const next = this.pick(files);
      // a change of this copy's to what another copy removed meanwhile cannot stay: dropped, and counted
      this.dropped += mine.length - applyAll(next, mine).length;
      // this copy's own change, answered, is already on disk and in its history: nothing to record
      this.writeLocal(files, next, m.by === this.you ? false : true, m.from);
      for (const f of this.dirty) if (same(shadow[f], next[f])) this.dirty.delete(f);
    });
    return true;
  }

  /** A copy of the room's files at these paths. */
  private pick(files: Iterable<string>): Files {
    const out: Files = {};
    for (const f of files) if (this.shadow![f] !== undefined) out[f] = structuredClone(this.shadow![f]);
    return out;
  }

  /** The files on disk at these paths (absent ones left out). */
  private read(files: Iterable<string>): Files {
    const out: Files = {};
    for (const f of files) {
      try {
        if (!syncedBytes(f)) out[f] = parseFile(f, fs.readFileSync(path.join(this.dir, f), 'utf8'));
        else if (this.fetching.has(f)) out[f] = this.fetching.get(f);
        else {
          const { size, sha256, chunks } = hashFile(path.join(this.dir, f), f, this.hashes);
          out[f] = { $bytes: { size, sha256, chunks } } satisfies Bytes;
        }
      } catch {}
    }
    return out;
  }

  /** Gets a file's bytes the room points at, outside the lock (it may take minutes), and puts them in place whole once
   * they are here and still the ones the room points at; then the change is recorded. */
  private fetch(f: string, want: Bytes, from: Origin | undefined) {
    const key = `${f}\0${want.$bytes.sha256}`;
    this.fetching.set(f, want);
    this.emit();
    if (this.active.has(key)) return;
    this.active.add(key);
    const job = (async () => {
      let bytes: Uint8Array;
      try {
        bytes = await this.o.media!.fetch(f, want.$bytes);
      } catch {
        // tried again in a while (a cut download resumes at the next chunk); meanwhile it stays on its way
        setTimeout(() => !this.stopped && same(this.fetching.get(f), want) && this.fetch(f, want, from), 10_000);
        return;
      }
      await new Promise<void>((done) =>
        this.queue(async () => {
          await this.lock(() => {
            if (!same(this.fetching.get(f), want) || !same(this.shadow?.[f], want)) return;
            const p = path.join(this.dir, f);
            fs.mkdirSync(path.dirname(p), { recursive: true });
            this.writing = true;
            try {
              fs.writeFileSync(`${p}.partial`, bytes);
              fs.renameSync(`${p}.partial`, p);
              this.o.commit?.(from);
            } finally {
              this.writing = false;
            }
            this.fetching.delete(f);
          });
          this.o.onRemote?.([f]);
          this.emit();
          done();
        }),
      );
    })();
    this.fetches.add(job);
    void job.finally(() => {
      this.fetches.delete(job);
      this.active.delete(key);
    });
  }

  /** Makes the files at these paths on disk what `want` says (absent: removed), touching only those that differ, and
   * records them as one commit when `record`, said to come from `from`. */
  private writeLocal(files: Set<string>, want: Files, record: boolean, from?: Origin) {
    const have = this.read(files);
    const wrote: string[] = [];
    this.writing = true;
    try {
      for (const f of files) {
        if (!this.carries(f) || same(have[f], want[f])) continue;
        const p = path.join(this.dir, f);
        if (isBytes(want[f])) {
          // bytes come from the Hub, not the room: fetched, then put in place
          this.fetch(f, want[f], from);
          continue;
        }
        if (want[f] === undefined) {
          this.fetching.delete(f);
          fs.rmSync(p, { force: true });
        } else {
          fs.mkdirSync(path.dirname(p), { recursive: true });
          fs.writeFileSync(p, formatFile(f, want[f]));
        }
        wrote.push(f);
      }
      if (wrote.length && record) this.o.commit?.(from);
    } finally {
      this.writing = false;
    }
    if (wrote.length) this.o.onRemote?.(wrote);
  }

  /** Every synced file of the project on disk. */
  private localPaths(): string[] {
    const out: string[] = [];
    const walk = (rel: string) => {
      let st: fs.Stats;
      try {
        st = fs.statSync(path.join(this.dir, rel));
      } catch {
        return;
      }
      if (st.isDirectory()) for (const n of fs.readdirSync(path.join(this.dir, rel)) as string[]) walk(`${rel}/${n}`);
      else if (this.carries(rel)) out.push(rel);
    };
    for (const f of LIVE_ROOTS) walk(f);
    return out;
  }
}

// ---- the projects this MOGA keeps in sync ----

const syncDir = () => path.join(home(), 'sync');
const roomsFile = () => path.join(syncDir(), 'rooms.json');
const agreedFile = (room: string) => path.join(syncDir(), `${room}.json`);
/** Each project's room by its id; false: the person turned it off, so live sync for every project leaves it off. */
type Rooms = Record<string, string | false>;
function rooms(): Rooms {
  try {
    return JSON.parse(fs.readFileSync(roomsFile(), 'utf8')) as Rooms;
  } catch {
    return {};
  }
}
function saveRooms(r: Rooms) {
  fs.mkdirSync(syncDir(), { recursive: true });
  fs.writeFileSync(roomsFile(), JSON.stringify(r, null, 2) + '\n');
}
function readAgreed(room: string): (Agreed & { through?: string | null }) | null {
  try {
    return JSON.parse(fs.readFileSync(agreedFile(room), 'utf8')) as Agreed & { through?: string | null };
  } catch {
    return null;
  }
}

/** The commit another device's change is recorded as here: its author, operation and words when it carried one
 * commit; several, as one commit in their words, by their author when they share one; the device it came from. */
export function commitOf(from: Origin | undefined): { author: history.Author; op: string; message: string; device?: Origin['device'] } {
  const cs = from?.commits ?? [];
  if (!from) return { author: { kind: 'person', surface: 'sync' }, op: 'sync', message: '同步了云端的版本' };
  if (cs.length === 1) return { author: cs[0]!.author as history.Author, op: cs[0]!.op, message: cs[0]!.message, device: from.device };
  const one = cs.length && cs.every((c) => JSON.stringify(c.author) === JSON.stringify(cs[0]!.author));
  return {
    author: one ? (cs[0]!.author as history.Author) : { kind: 'person', surface: 'sync' },
    op: 'sync',
    message: cs.length ? cs.map((c) => c.message).join('；') : `${from.device.name} 改的`,
    device: from.device,
  };
}

/** A room's name: letters, digits, `-` and `_`. */
export const ROOM = /^[A-Za-z0-9_-]{8,64}$/;

/** How this MOGA hears of the files written in a project: the web version's file system tells every write; on a
 * computer, a watcher on the folder (any process: the app, the CLI, an agent's MCP server, an editor). Answers how to
 * stop listening. */
export const writes: { watch: (dir: string, f: (abs: string) => void) => () => void } = {
  watch(dir, f) {
    const w = fs.watch(dir, { recursive: true }, (_, name) => name && f(path.join(dir, String(name))));
    // a folder gone by the time it is listed (Linux) is an error event: without a listener it ends the process
    w.on('error', () => {});
    return () => w.close();
  },
};
/** A conversation is sent whole when its turn ends (sync.md#chats): the agent says whether a turn runs in a project,
 * and pokes live sync when one ends. */
export const turns = { running: (_dir: string) => false };
export function turnEnded(dir: string) {
  (running.get(path.resolve(dir)) ?? running.get(dir))?.sync.poke();
}

/** Told when another copy's change was written into a project here. */
export const remoteWrites = new Set<(dir: string, files: string[]) => void>();
/** Whether this process keeps projects in sync: the app (`moga serve`) and the web version do; a CLI command or an
 * agent's MCP server only edits the files, which the app's watcher sends. One copy per folder, never two. media: it
 * moves media files too (the app does; the web version not yet: its storage is small, and it is to fetch a file when
 * it plays or exports it). */
export const host = { on: false, media: true };

const running = new Map<string, { sync: LiveSync; unwatch: () => void }>();

export const roomUrl = (room: string) => `${hubUrl().replace(/^http/, 'ws')}/v1/rooms/${room}`;

function begin(dir: string, room: string): LiveSync {
  end(dir);
  let saving: ReturnType<typeof setTimeout> | null = null;
  let last: Agreed | null = null;
  const project = new Project(dir);
  const kept = readAgreed(room);
  /** The last commit here whose change was sent (or that came from the room). */
  let sent: string | null = kept?.through ?? history.head(project)?.id ?? null;
  const sync = new LiveSync(dir, room, {
    token,
    connect: () => new WebSocket(roomUrl(room)) as unknown as Socket,
    media: host.media
      ? {
          upload: (abs, rel, f, progress) => uploadFile(abs, rel, f, { progress: (p) => progress(p.done, p.total ?? f.size) }).then(() => {}),
          fetch: (rel, f) => fetchBytes(room, rel, f),
        }
      : undefined,
    lock: (fn) => history.exclusiveAfter(dir, fn),
    holds: (rel) => rel.startsWith('chats/') && turns.running(dir),
    origin: () => {
      // the commits made here since the last message: whose they are travels with the change
      const commits = history.commitsAfter(project, sent).filter((c) => !c.synced && c.op !== 'start');
      sent = history.head(project)?.id ?? sent;
      return { device: thisDevice(), commits: commits.map((c) => ({ op: c.op, message: c.message, author: c.author })) };
    },
    commit: (from) => {
      // only a project that keeps a history records the change
      if (!history.head(project)) return;
      history.record(project, { ...commitOf(from), synced: true });
      sent = history.head(project)!.id;
    },
    agreed: kept,
    onAgreed: (a) => {
      last = a;
      saving ??= setTimeout(() => {
        saving = null;
        fs.mkdirSync(syncDir(), { recursive: true });
        fs.writeFileSync(agreedFile(room), JSON.stringify({ ...last, through: sent }));
      }, 500);
    },
    onRemote: (files) => remoteWrites.forEach((f) => f(dir, files)),
  });
  const unwatch = writes.watch(dir, (abs) => sync.noteWrite(abs));
  running.set(dir, { sync, unwatch });
  return sync.start();
}
function end(dir: string) {
  const r = running.get(dir);
  if (!r) return;
  r.unwatch();
  r.sync.stop();
  running.delete(dir);
}

const nameOf = (dir: string) => {
  try {
    return (JSON.parse(fs.readFileSync(path.join(dir, 'moga.json'), 'utf8')) as { name?: string }).name || path.basename(dir);
  } catch {
    return path.basename(dir);
  }
};

/** Live sync for a project (docs/decisions/sync.md#opt-in): on or off. On, a project is its cloud project's room:
 * one not yet in the cloud is saved there first (with progress), and that save is where the room starts; `room` joins
 * another copy's room instead, which makes this project that one. In a process that is not the host (a CLI command),
 * only the setting changes, and the app picks it up. */
export async function setLiveSync(
  dir: string,
  on: boolean,
  room?: string,
  o: Progress = {},
): Promise<SyncStatus | { state: 'off' } | { room: string; state: 'on' }> {
  const id = idOf(dir);
  const r = rooms();
  if (!on) {
    end(dir);
    if (r[id]) fs.rmSync(agreedFile(r[id]), { force: true });
    r[id] = false;
    saveRooms(r);
    return { state: 'off' };
  }
  if (!token()) throw new Error('sign in to MOGA Hub first (hub_sign_in): a synced project is kept under your account');
  if (room !== undefined && !ROOM.test(room)) throw new Error('room is 8 to 64 letters, digits, - or _');
  const name = room ?? bindingOf(dir)?.project ?? (await cloudSave(dir, nameOf(dir), o)).project;
  if (r[id] !== name) {
    // joining another room: what this copy agreed with its old room says nothing about the new one
    if (r[id]) fs.rmSync(agreedFile(r[id]), { force: true });
    r[id] = name;
    saveRooms(r);
  }
  if (!host.on) return { room: name, state: 'on' };
  const live = running.get(dir);
  return (live?.sync.room === name ? live.sync : begin(dir, name)).status();
}

/** How a project's live sync is doing; off when it is not synced. */
export function liveSyncStatus(dir: string): SyncStatus | { state: 'off' } {
  const room = rooms()[idOf(dir)];
  return running.get(dir)?.sync.status() ?? (room ? { room, state: 'offline', rev: readAgreed(room)?.rev ?? 0 } : { state: 'off' });
}

/** Whether a project has live sync on (auto sync leaves it alone). */
export const isLive = (dir: string) => !!rooms()[idOf(dir)];

const allFile = () => path.join(home(), 'cloud', 'sync.json');
/** Whether the person turned live sync on for every project (an account setting, kept with auto sync's). */
export function liveAll(): boolean {
  try {
    return (JSON.parse(fs.readFileSync(allFile(), 'utf8')) as { live?: boolean }).live === true;
  } catch {
    return false;
  }
}

/** Starts live sync for a project that has it on, as it opens, in the host. */
export function resumeLiveSync(dir: string) {
  if (!host.on) return;
  const room = rooms()[idOf(dir)];
  if (room && running.get(dir)?.sync.room !== room && token()) begin(dir, room);
}

/** Keeps the host's projects in sync as the settings change (live_sync from the CLI, signing in): every few seconds,
 * each open project with live sync on runs, and one turned off stops. */
export function keepLive(dirs: () => string[]): () => void {
  host.on = true;
  const starting = new Set<string>();
  const tick = () => {
    const r = rooms();
    const all = liveAll() && !!token();
    for (const d of dirs()) {
      const room = r[idOf(d)];
      if (room) resumeLiveSync(d);
      else if (room === undefined && all && !starting.has(d)) {
        // live sync for every project: one the person never turned off starts with no click (saved to the cloud first)
        starting.add(d);
        void setLiveSync(d, true)
          .catch(() => {})
          .finally(() => starting.delete(d));
      } else end(d);
    }
  };
  const timer = setInterval(tick, 3000);
  (timer as { unref?: () => void }).unref?.();
  tick();
  return () => clearInterval(timer);
}
