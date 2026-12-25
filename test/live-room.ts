// Live sync's room in memory for tests: a RoomCore (hub/room.ts) behind sockets that deliver in order, as a WebSocket
// does, and a few helpers to make a project folder, write it as an operation does and compare copies.
import { mock } from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ACCESS_ENDED, projectDependency, sourceGroups, supportOf } from '../ops/sync-kinds.ts';
import { LiveSync, type Socket } from '../ops/live-sync.ts';
import { forProject, joinedAs, LOG, RoomCore, type FromRoom, type RoomStore, type Seen, type ToRoom } from '../hub/room.ts';
import { readOnly, type Applied, type Files, type Kept } from '../core/sync-patch.ts';
import { forReader } from '../hub/room-seat.ts';
let virtual = false;
/** Runs this test file on a clock of its own: setTimeout, setInterval and Date move only when the file ticks, so a
 * wait of live sync's (a retry, a look for stamps, an answer's deadline) takes no real time, and a settle costs what
 * its work costs instead of 100 ms. The files' own reads and writes still run for real: each tick lets the event loop
 * turn a few times after moving the clock, so what they start completes before the next 5 ms. */
export function virtualClock() {
  mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'] });
  virtual = true;
}
const turn = () => new Promise((r) => setImmediate(r));
/** 5 ms: on the file's own clock (virtualClock), or on the real one. */
export async function tick() {
  if (!virtual) return new Promise((r) => setTimeout(r, 5));
  mock.timers.tick(5);
  for (let i = 0; i < 4; i++) await turn();
}
/** 100 ms, for the copies and the room to finish what they started. */
export async function settle() {
  for (let i = 0; i < 20; i++) await tick();
}
/** p, with the clock moving until it settles: work that waits on a timer of its own (a lock taken by another, a retry)
 * goes on as it would on the real clock. */
export async function ticking<T>(p: Promise<T>): Promise<T> {
  let done = false;
  const out = p.finally(() => (done = true));
  out.catch(() => {}); // the caller hears of it below, once the clock has stopped moving
  while (!done) await tick();
  return out;
}
/** ms, in ticks: a retry or a deadline reached as live sync reaches it. */
export async function wait(ms: number) {
  for (let t = 0; t < ms; t += 5) await tick();
}

/** A room in memory; org: the project is that organization's, and a token `person:<id>` is one of its members. */
export function memoryRoom(owner = 'u1', keep = LOG, org?: string) {
  let saved = {
    dependencies: false,
    sources: [] as string[],
    rev: 0,
    owner: null as string | null,
    files: {} as Files,
    seen: {} as Record<string, Seen>,
    kept: [] as Kept[],
  };
  let log: Applied[] = [];
  /** The room's next write of a change fails (its storage, or the Hub's count of its media, threw). */
  let failing = false;
  /** The room takes the next change and answers nothing (it failed before it could say so). */
  let muted = false;
  /** Every change the room applied. */
  const all: Applied[] = [];
  const store: RoomStore = {
    load: async () => structuredClone(saved),
    save: async (rev, o, files, applied, seen, kept) => {
      if (applied && failing) {
        failing = false;
        throw new Error('storage failed');
      }
      saved = {
        dependencies: saved.dependencies || Object.keys(files).some(projectDependency),
        sources: [...new Set([...saved.sources, ...sourceGroups(Object.keys(files))])],
        rev,
        owner: o,
        files: { ...saved.files, ...files },
        seen: { ...saved.seen, ...(seen ? { [seen[0]]: seen[1] } : {}) },
        kept: [...saved.kept.filter((k) => !kept?.drop.includes(k.id)), ...structuredClone(kept?.put ?? [])],
      };
      for (const [k, v] of Object.entries(files)) if (v === undefined) delete saved.files[k];
      if (applied) log = [...log, structuredClone(applied)].slice(-keep);
      if (applied) all.push(structuredClone(applied));
    },
    ...(org ? { ownerOf: async () => org } : {}),
    since: async (rev) => {
      const out = log.filter((a) => a.rev > rev);
      return out[0]?.rev === rev + 1 ? out : null;
    },
  };
  let core = new RoomCore(store);
  /** What the room said to copies on hello, in order (state or catchup). */
  const joins: string[] = [];
  const sockets = new Map<
    string,
    {
      s: Socket;
      joined: boolean;
      up: boolean;
      device?: string;
      keys?: boolean;
      projectFiles?: boolean;
      projectSources?: boolean;
      reads?: string;
      /** its copy's name in the room, the process its hello named, and whether it only views (Room's `read`) */
      name?: string;
      proc?: string;
      read?: boolean;
    }
  >();
  let chain = Promise.resolve();
  let n = 0;
  /** The others hear that this copy left, as Room.webSocketClose tells them. */
  const left = (copy: string | undefined) => {
    if (!copy || [...sockets.values()].some((x) => x.joined && x.name === copy)) return;
    for (const x of sockets.values()) if (x.joined) deliver(x.s, { t: 'presence', by: copy, list: [] });
  };
  /** People the organization let go: their hellos are refused (no membership), until admitted again. */
  const gone = new Set<string>();
  const tokens = new Map<string, string | undefined>();
  return {
    get core() {
      return core;
    },
    joins,
    applied: all,
    /** What the room keeps in its storage. */
    get saved() {
      return saved;
    },
    /** The room's next write of a change fails. */
    failNext() {
      failing = true;
    },
    /** The room answers nothing to the next change. */
    muteNext() {
      muted = true;
    },
    /** The Durable Object starts again: a new room from what it kept. */
    restart() {
      core = new RoomCore(store);
    },
    readDevice(device: string, limit: number | null) {
      const copy = [...sockets.values()].find((x) => x.joined && x.device === device);
      if (!copy) throw new Error('No joined copy on ' + device);
      this.read(copy.s, limit);
    },
    /** The room makes the copy on this socket a reader (limit) or an editor again (null), as Room does on a plan change. */
    read(socket: Socket, limit: number | null) {
      for (const x of sockets.values()) if (x.s === socket) x.read = limit !== null;
      deliver(socket, { t: 'read', limit });
    },
    /** The organization lets this person go (Room's member-left, RoomAccess.withdraw): each of their joined sockets
     * hears the refusal and closes, and every hello of theirs is refused until `admit`. */
    remove(person: string) {
      gone.add(person);
      for (const [id, x] of sockets)
        if (x.joined && tokens.get(id) === `person:${person}`) {
          sockets.delete(id);
          left(x.name);
          deliver(x.s, ACCESS_ENDED);
          setTimeout(() => x.s.onclose?.(), 0);
        }
    },
    /** The person is a member again (added back in WorkOS); no socket of theirs hears it. */
    admit(person: string) {
      gone.delete(person);
    },
    /** Cuts every socket, as a network drop does. */
    drop() {
      for (const x of sockets.values()) {
        x.up = false;
        x.s.onclose?.();
      }
      sockets.clear();
    },
    /** old: the copy on this socket is from before keyframes were said per prop (its hello leaves out keys). */
    connect(token: string | undefined, old = false): Socket {
      const id = `c${++n}`;
      let name = id;
      const s: Socket = {
        onopen: null,
        onmessage: null,
        onclose: null,
        onerror: null,
        close: () => {
          const was = sockets.get(id);
          if (!was) return;
          sockets.delete(id);
          left(was.name);
          setTimeout(() => s.onclose?.(), 0);
          // as Room.webSocketClose: the asks waiting for its device hear it is away, if no copy of it is left
          const device = was.device;
          if (was.joined && device)
            chain = chain.then(async () => {
              const here = (d: string) => [...sockets.values()].some((x) => x.joined && x.device === d);
              for (const { msg } of await core.left(device, here)) for (const x of sockets.values()) if (x.joined) deliver(x.s, msg);
            });
        },
        send: (text) => {
          const m = JSON.parse(text) as ToRoom;
          if (old && m.t === 'hello') delete m.keys;
          chain = chain.then(async () => {
            if (!sockets.get(id)?.up) return;
            if (m.t === 'change' && muted) {
              muted = false;
              return;
            }
            const person = token?.startsWith('person:') ? token.slice(7) : null;
            const outsider = token?.startsWith('outsider:') ? token.slice(9) : null;
            const who =
              m.t === 'hello' || sockets.get(id)!.joined
                ? token === 'good'
                  ? { id: owner, admin: false }
                  : person && org && !gone.has(person)
                    ? {
                        id: person,
                        admin: false,
                        orgs: { [org]: 'member' as const },
                      }
                    : person || outsider
                      ? { id: (person ?? outsider)!, admin: false }
                      : null
                : null;
            if (m.t === 'hello') {
              sockets.get(id)!.device = m.device?.id;
              sockets.get(id)!.proc = m.proc;
              Object.assign(sockets.get(id)!, { reads: undefined }, supportOf(m));
            }
            // a copy from before (old: its hello leaves out keys) hears what it can apply, as Room sends it
            if (m.t === 'hello') sockets.get(id)!.keys = m.keys === true && !old;
            const reads = (copy: string) => {
              const x = [...sockets.values()].filter((y) => y.joined && y.name === copy);
              return x.length ? x.every((y) => !!y.read) : undefined;
            };
            const me = sockets.get(id)!;
            // as Room.handle: a socket that only views says only what a reader may
            const said = me.read && m.t !== 'hello' ? forReader(m) : m;
            if (said === null) return;
            if (said === 'refuse') return void deliver(me.s, { t: 'error', error: readOnly(1), code: 'read' });
            const out = await core.receive(m.t === 'hello' ? id : name, who, said, (d) => [...sockets.values()].some((x) => x.joined && x.device === d), {
              device: me.device,
              proc: me.proc,
              reads,
              reader: !!me.read,
            });
            if (m.t === 'hello') name = me.name = joinedAs(out) ?? id;
            if (m.t === 'hello') joins.push(...out.map((o) => o.msg.t));
            if (m.t === 'hello' && !out.some((o) => o.msg.t === 'error')) sockets.get(id)!.joined = true;
            for (const { to, msg, legacy } of out) {
              // a socket that closed while the room worked hears nothing
              const targets = [...sockets].filter(([k, x]) => (to === 'all' ? x.joined : k === id)).map(([, x]) => x);
              for (const t of targets) {
                let say = t.keys || !legacy ? msg : legacy;
                // a room from before, to a copy from before: it never said keys
                if (!t.keys && (say.t === 'state' || say.t === 'catchup')) say = { ...say, keys: undefined };
                const message = forProject(say, t);
                if (message.t === 'error') t.joined = false;
                deliver(t.s, message);
              }
            }
          });
        },
      };
      sockets.set(id, { s, joined: false, up: true });
      tokens.set(id, token);
      setTimeout(() => s.onopen?.(), 0);
      return s;
    },
  };
}
export const deliver = (s: Socket, msg: FromRoom) => setTimeout(() => s.onmessage?.({ data: JSON.stringify(msg) }), 0);

export function project(files: Record<string, unknown>): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-sync-'));
  for (const [f, v] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
    fs.writeFileSync(path.join(dir, f), typeof v === 'string' ? v : JSON.stringify(v, null, 2) + '\n');
  }
  return dir;
}
/** Writes a file as an operation would, and tells the copy, as the web version's file system does. */
export function write(sync: LiveSync, f: string, v: unknown) {
  const p = path.join(sync.dir, f);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, JSON.stringify(v, null, 2) + '\n');
  sync.noteWrite(p);
}

// a small seeded random
export function rng(seed: number) {
  let s = seed >>> 0;
  return () => (s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32;
}
export const F = 'compositions/main.json';
export function snapshot(dir: string) {
  const out: Record<string, unknown> = {};
  const walk = (d: string) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      const rel = path.relative(dir, p).split(path.sep).join('/');
      if (rel.startsWith('.moga') || rel.startsWith('history') || rel.startsWith('.')) continue;
      if (e.isDirectory()) walk(p);
      else out[rel] = fs.readFileSync(p, 'utf8');
    }
  };
  walk(dir);
  return out;
}

/** Makes reading `abs` fail as a file another app holds exclusively does (EBUSY; EACCES and EPERM alike) while
 * writing it stays possible; answers what lets it be read again. */
export function busy(abs: string) {
  const { openSync, readFileSync } = fs;
  const reads = (p: unknown, flag: unknown) => typeof p === 'string' && path.resolve(p) === abs && (flag === undefined || flag === 'r');
  const no = () => Object.assign(new Error(`EBUSY: resource busy or locked, open '${abs}'`), { code: 'EBUSY' });
  fs.openSync = ((p: fs.PathLike, flag?: fs.OpenMode, mode?: fs.Mode) => {
    if (reads(p, flag)) throw no();
    return openSync(p, flag ?? 'r', mode);
  }) as typeof fs.openSync;
  fs.readFileSync = ((p: fs.PathOrFileDescriptor, o?: unknown) => {
    if (reads(p, (o as { flag?: string } | undefined)?.flag)) throw no();
    return readFileSync(p, o as never);
  }) as typeof fs.readFileSync;
  return () => {
    fs.openSync = openSync;
    fs.readFileSync = readFileSync;
  };
}
