// Live sync, this copy's side (docs/decisions/sync.md): keeps a project's files in step with its room on the Hub
// (hub/room.ts). What this copy writes is sent as changes per property (core/sync-patch.ts); what the room applied,
// from any copy, is written here. This copy's edits not yet answered by the room are kept on top of what it receives,
// so another copy's change never undoes one made here, and a change the room answered otherwise is taken as the room
// has it.
//
// The room's copy of the files (`shadow`) is what both sides agree on; what this copy changed is always the difference
// between it and the files on disk, so nothing is queued apart from the files themselves.
import fs from 'node:fs';
import path from 'node:path';
import { applyAll, diffFiles, formatFile, parseFile, same, type Files, type FromRoom, type ToRoom } from '../core/sync-patch.ts';
import { hubUrl, session } from './hub.ts';
import { home, idOf } from './projects.ts';

/** The files a room holds: the project's documents, not its media, renders, history or chats (those come later). */
export function synced(rel: string): boolean {
  if (rel === 'moga.json' || rel === 'TASTE.md') return true;
  const [top, , sub] = rel.split('/');
  if (top === 'components') return sub !== '.build' && !rel.includes('/.build/');
  return top === 'compositions' || top === 'assets' || top === 'locales';
}
const TOPS = ['compositions', 'assets', 'locales', 'components'];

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
export type SyncStatus = { room: string; state: SyncState; rev: number; error?: string };

export type LiveSyncOptions = {
  token: () => string | undefined;
  connect: () => Socket;
  /** Told after this copy wrote what the room sent (the Studio shows it). */
  onRemote?: (files: string[]) => void;
  /** Told whenever the state changes. */
  onState?: (s: SyncStatus) => void;
  /** How long a write waits for the ones that come with it before they are sent together (ms). */
  gather?: number;
};

export class LiveSync {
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
  private socket: Socket | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private retry = 0;
  private stopped = false;
  state: SyncState = 'connecting';
  error?: string;

  readonly dir: string;
  readonly room: string;
  private o: LiveSyncOptions;
  constructor(dir: string, room: string, o: LiveSyncOptions) {
    this.dir = dir;
    this.room = room;
    this.o = o;
  }

  start() {
    this.stopped = false;
    this.open();
    return this;
  }
  stop() {
    this.stopped = true;
    this.socket?.close();
    this.socket = null;
  }
  status(): SyncStatus {
    return { room: this.room, state: this.state, rev: this.rev, ...(this.error ? { error: this.error } : {}) };
  }

  /** Something wrote this path (absolute): sent to the room once the writes around it are done. */
  noteWrite(abs: string) {
    if (this.writing) return;
    const rel = path.relative(this.dir, abs).split(path.sep).join('/');
    if (rel.startsWith('..') || path.isAbsolute(rel)) return;
    // a folder written or removed whole stands for every file known under it
    const under = [...this.localPaths(), ...Object.keys(this.shadow ?? {})].filter((p) => rel === '' || p.startsWith(rel + '/'));
    const files = [rel, ...under];
    let any = false;
    for (const f of files)
      if (synced(f)) {
        this.dirty.add(f);
        any = true;
      }
    if (any) this.schedule();
  }

  private schedule() {
    if (this.timer) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      this.flush();
    }, this.o.gather ?? 30);
  }

  /** Sends what changed here since the room last agreed. */
  flush() {
    if (!this.shadow || this.state !== 'live' || this.waiting || !this.dirty.size) return;
    const local = this.read(this.dirty);
    const changes = diffFiles(this.shadow, local, this.dirty);
    for (const f of this.dirty) if (same(this.shadow[f], local[f])) this.dirty.delete(f);
    if (!changes.length) return;
    this.waiting = ++this.seq;
    this.send({ t: 'change', seq: this.seq, changes });
  }

  private open() {
    this.state = 'connecting';
    this.emit();
    const s = this.o.connect();
    this.socket = s;
    s.onopen = () => {
      this.retry = 0;
      this.send({ t: 'hello', token: this.o.token(), rev: this.rev });
    };
    s.onmessage = (e) => {
      try {
        this.receive(JSON.parse(String(e.data)) as FromRoom);
      } catch {
        // not a message from a room: nothing to do with it
      }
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

  /** What the room said. */
  receive(m: FromRoom) {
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
      if (!this.shadow) {
        if (m.rev === 0 && !Object.keys(m.files).length) {
          // a new room: this copy's project starts it
          this.shadow = {};
          for (const f of this.localPaths()) this.dirty.add(f);
        } else {
          // joining a room: this copy becomes the room's project
          this.shadow = m.files;
          this.writeLocal(new Set([...this.localPaths(), ...Object.keys(m.files)]), m.files);
        }
      } else {
        // back after a gap: what changed here is kept on top of the room's project as it is now
        const files = new Set([...this.dirty, ...Object.keys(this.shadow), ...Object.keys(m.files)]);
        const mine = diffFiles(this.shadow, this.read(this.dirty), this.dirty);
        this.shadow = m.files;
        const next = this.pick(files);
        applyAll(next, mine);
        this.writeLocal(files, next);
      }
      this.rev = m.rev;
      this.state = 'live';
      this.error = undefined;
      this.emit();
      this.flush();
      return;
    }
    if (m.t === 'applied') {
      if (!this.shadow) return;
      if (m.rev !== this.rev + 1) {
        // a change went missing: ask for the whole project again
        this.send({ t: 'resync' });
        return;
      }
      const files = new Set([...this.dirty, ...m.changes.map((c) => c.file)]);
      const mine = diffFiles(this.shadow, this.read(this.dirty), this.dirty);
      applyAll(this.shadow, m.changes);
      this.rev = m.rev;
      const next = this.pick(files);
      applyAll(next, mine);
      this.writeLocal(files, next);
      for (const f of this.dirty) if (same(this.shadow[f], next[f])) this.dirty.delete(f);
      if (m.by === this.you && m.seq === this.waiting) this.waiting = 0;
      this.emit();
      this.flush();
      return;
    }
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
      const p = path.join(this.dir, f);
      try {
        out[f] = parseFile(f, fs.readFileSync(p, 'utf8'));
      } catch {}
    }
    return out;
  }

  /** Makes the files at these paths on disk what `want` says (absent: removed), touching only those that differ. */
  private writeLocal(files: Set<string>, want: Files) {
    const have = this.read(files);
    const wrote: string[] = [];
    this.writing = true;
    try {
      for (const f of files) {
        if (!synced(f) || same(have[f], want[f])) continue;
        const p = path.join(this.dir, f);
        if (want[f] === undefined) fs.rmSync(p, { force: true });
        else {
          fs.mkdirSync(path.dirname(p), { recursive: true });
          fs.writeFileSync(p, formatFile(f, want[f]));
        }
        wrote.push(f);
      }
    } finally {
      this.writing = false;
    }
    if (wrote.length) this.o.onRemote?.(wrote);
  }

  /** Every synced file of the project on disk. */
  private localPaths(): string[] {
    const out: string[] = [];
    const walk = (rel: string) => {
      const p = path.join(this.dir, rel);
      let st: fs.Stats;
      try {
        st = fs.statSync(p);
      } catch {
        return;
      }
      if (st.isDirectory()) for (const n of fs.readdirSync(p) as string[]) walk(rel ? `${rel}/${n}` : n);
      else if (synced(rel)) out.push(rel);
    };
    for (const f of ['moga.json', 'TASTE.md', ...TOPS]) walk(f);
    return out;
  }
}

// ---- the projects this MOGA keeps in sync ----

const roomsFile = () => path.join(home(), 'sync', 'rooms.json');
function rooms(): Record<string, string> {
  try {
    return JSON.parse(fs.readFileSync(roomsFile(), 'utf8')) as Record<string, string>;
  } catch {
    return {};
  }
}
function saveRooms(r: Record<string, string>) {
  fs.mkdirSync(path.dirname(roomsFile()), { recursive: true });
  fs.writeFileSync(roomsFile(), JSON.stringify(r, null, 2) + '\n');
}

/** A room's name: letters, digits, `-` and `_`. */
export const ROOM = /^[A-Za-z0-9_-]{8,64}$/;

/** Where this MOGA hears of the files it writes: set by the web version (its in-memory file system tells every write)
 * and, later, by a watcher on the desktop. Answers how to stop listening. */
export const writes: { watch: ((f: (abs: string) => void) => () => void) | null } = { watch: null };
/** Told when another copy's change was written into a project here. */
export const remoteWrites = new Set<(dir: string, files: string[]) => void>();

const running = new Map<string, { sync: LiveSync; unwatch: () => void }>();

export const roomUrl = (room: string) => `${hubUrl().replace(/^http/, 'ws')}/v1/rooms/${room}`;

function begin(dir: string, room: string): LiveSync {
  end(dir);
  const sync = new LiveSync(dir, room, {
    token: () => session()?.token,
    connect: () => new WebSocket(roomUrl(room)) as unknown as Socket,
    onRemote: (files) => remoteWrites.forEach((f) => f(dir, files)),
  });
  const unwatch = writes.watch?.((abs) => sync.noteWrite(abs)) ?? (() => {});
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

/** Live sync for a project: on (joining `room`, or the project's own room, or a new one) or off. */
export function setLiveSync(dir: string, on: boolean, room?: string): SyncStatus | { state: 'off' } {
  const id = idOf(dir);
  const r = rooms();
  if (!on) {
    end(dir);
    delete r[id];
    saveRooms(r);
    return { state: 'off' };
  }
  if (!session()) throw new Error('sign in to MOGA Hub first (hub_sign_in): a synced project is kept under your account');
  if (room !== undefined && !ROOM.test(room)) throw new Error('room is 8 to 64 letters, digits, - or _');
  const name = room ?? r[id] ?? crypto.randomUUID();
  if (r[id] !== name) {
    r[id] = name;
    saveRooms(r);
  }
  const live = running.get(dir);
  return (live?.sync.room === name ? live.sync : begin(dir, name)).status();
}

/** How a project's live sync is doing; off when it is not synced. */
export function liveSyncStatus(dir: string): SyncStatus | { state: 'off' } {
  return running.get(dir)?.sync.status() ?? (rooms()[idOf(dir)] ? { room: rooms()[idOf(dir)]!, state: 'offline', rev: 0 } : { state: 'off' });
}

/** Starts live sync for a project that has it on, as it opens. */
export function resumeLiveSync(dir: string) {
  const room = rooms()[idOf(dir)];
  if (room && !running.has(dir) && session()) begin(dir, room);
}
