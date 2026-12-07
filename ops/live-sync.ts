// Live sync, the projects this MOGA keeps in sync (docs/decisions/sync.md): which project is in which room
// (rooms.json in the MOGA home), on for one project or for every one, the one copy per folder in the host (the app, the
// web version) with what it agreed with its room kept across restarts, and the asks to chats whose home is another
// device. One copy, what it says to its room and how it merges, is ops/live-copy.ts.
import fs from 'node:fs';
import path from 'node:path';
import type { Ask, Device, Origin } from '../core/sync-patch.ts';
import { thisDevice } from './device.ts';
import { setUpload, type MediaUpload } from './media-ids.ts';
import { hubUrl, token } from './hub.ts';
import { bindingOf, cloudSave, fetchBytes, reserveFile, uploadFile, type Progress } from './cloud.ts';
import { home, idOf } from './projects.ts';
import { Project } from './project.ts';
import * as history from './history.ts';
import { atomicWrites } from './write-atomic.ts';
import { LiveSync, type Agreed, type MediaMover, type Socket, type SyncStatus } from './live-copy.ts';

export { LiveSync, type Agreed, type LiveSyncOptions, type MediaMover, type Socket, type SyncState, type SyncStatus } from './live-copy.ts';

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
    // and what this process writes beside a file and renames over it (a conversation as it is saved), which Linux's
    // watch stops reporting
    const root = path.resolve(dir) + path.sep;
    const heard = (file: string) => path.resolve(file).startsWith(root) && f(path.resolve(file));
    atomicWrites.add(heard);
    return () => (w.close(), atomicWrites.delete(heard));
  },
};
/** A conversation is sent whole when its turn ends (sync.md#chats): the agent says whether a turn runs in a project,
 * and pokes live sync when one ends. */
export const turns = { running: (_dir: string) => false };
export function turnEnded(dir: string) {
  (running.get(path.resolve(dir)) ?? running.get(dir))?.sync.poke();
}

/** How the host runs an ask whose chat's home is this device (the app sets it: chat_send, waiting for the turn). */
export const asks = {
  run: async (_dir: string, _chat: string, _input: Record<string, unknown>): Promise<void> => {},
  stop: (_dir: string, _chat: string): void => {},
};
/** The engines whose conversation lives on the computer that started it (its CLI's session): a message to one from
 * another device runs there. An API engine's turn runs on the copy it was sent from. */
const HOME_ENGINES = new Set(['claude', 'codex']);

/** Passes a message to a chat on to its home device, when it is another one and the chat's engine keeps its session
 * there: answers the ask. Otherwise this copy runs the message (an API engine, its own key): what this copy had sent
 * to the home device and still waits is taken back and carried into it (the home device offline, the person goes on
 * here), answered as carried. */
export function liveAsk(
  dir: string,
  chat: { id: string; engine: string; home?: Device },
  input: Record<string, unknown>,
): { ask: Ask } | { carried: string[] } {
  const sync = (running.get(dir) ?? running.get(path.resolve(dir)))?.sync;
  const engine = typeof input.engine === 'string' ? input.engine : chat.engine;
  if (!sync) return { carried: [] };
  if (!chat.home || chat.home.id === thisDevice().id || !HOME_ENGINES.has(engine)) return { carried: sync.takeBack(chat.id) };
  const { stream: _stream, background: _background, ...rest } = input;
  return { ask: sync.ask(chat.id, chat.home, rest) };
}
/** Stops a chat's turn on its home device when that is another one (answers true); false: stop it here. */
export function liveStop(dir: string, chat: { id: string; engine: string; home?: Device }): boolean {
  const sync = (running.get(dir) ?? running.get(path.resolve(dir)))?.sync;
  if (!sync || !chat.home || chat.home.id === thisDevice().id || !HOME_ENGINES.has(chat.engine)) return false;
  sync.stopTurn(chat.id);
  return true;
}
/** A chat as this copy shows it, with what waits for its home device and the turn running elsewhere. */
export function liveShow<C extends { id: string; messages: unknown[] }>(dir: string, chat: C): C {
  const sync = (running.get(dir) ?? running.get(path.resolve(dir)))?.sync;
  return sync ? (sync.show(chat as never) as C) : chat;
}

/** Told when another copy's change was written into a project here. */
export const remoteWrites = new Set<(dir: string, files: string[]) => void>();
/** Whether this process keeps projects in sync: the app (`moga serve`) and the web version do; a CLI command or an
 * agent's MCP server only edits the files, which the app's watcher sends. One copy per folder, never two. media: how it
 * moves media files: all of them (the app), or 'lazy' (the web version, whose storage is small: it sends its own and
 * fetches another device's when it plays or exports it, liveBring). */
/** How a live-synced copy moves media through the Hub (sync.md#media): room in the space first, then the chunks; a
 * file that does not fit says so on its entry through `say` (sync.md#media-quota), cleared once it fits. */
export function hubMedia(room: string, say: (rel: string, upload: MediaUpload | null) => Promise<void>, lazy = false): MediaMover {
  return {
    upload: (abs, rel, f, progress) =>
      reserveFile(room, f)
        .then(
          () => say(rel, null),
          (e: Error & { full?: { need?: number } }) => {
            if (e.full) void say(rel, { device: thisDevice().name, state: 'over-quota', ...(e.full.need ? { need: e.full.need } : {}) });
            throw e;
          },
        )
        .then(() => uploadFile(abs, rel, f, { progress: (p) => progress(p.done, p.total ?? f.size) }))
        .then(() => {}),
    fetch: (rel, f, progress) => {
      let done = 0;
      return fetchBytes(room, rel, f, { onBytes: (n) => progress?.((done += n)) });
    },
    lazy,
  };
}

export const host: { on: boolean; media: boolean | 'lazy' } = { on: false, media: true };

/** Who hears that what a file shows changed in a project (by its resolved folder) without the Studio seeing a write: a
 * chat whose reply another device is making, a media file on its way here or to the Hub. The Studio's event streams. */
export const heard = new Set<(dir: string, file: string) => void>();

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
  /** Writes why a file is only here on its entry, as an operation would (under the project's lock), and sends it. */
  const say = async (rel: string, upload: MediaUpload | null) => {
    if (await history.exclusiveAfter(dir, () => setUpload(dir, rel, upload))) sync.noteWrite(path.join(dir, 'library', 'media.json'));
  };
  const sync = new LiveSync(dir, room, {
    token,
    connect: () => new WebSocket(roomUrl(room)) as unknown as Socket,
    media: host.media ? hubMedia(room, say, host.media === 'lazy') : undefined,
    lock: (fn) => history.exclusiveAfter(dir, fn),
    holds: (rel) => rel.startsWith('chats/') && turns.running(dir),
    device: thisDevice(),
    run: (chat, input) => asks.run(dir, chat, input),
    stop: (chat) => asks.stop(dir, chat),
    onChat: (chat) => heard.forEach((f) => f(path.resolve(dir), `chats/${chat}.json`)),
    origin: () => {
      // the commits made here since the last message: whose they are travels with the change
      const commits = history.commitsAfter(project, sent).filter((c) => !c.synced && c.op !== 'start');
      sent = history.head(project)?.id ?? sent;
      return { device: thisDevice(), commits: commits.map((c) => ({ op: c.op, message: c.message, author: c.author })) };
    },
    commit: (from) => {
      // a copy that has no history yet (one that just joined) starts it with the project as it came, so what changes
      // from here on is recorded, with its device
      if (!history.head(project)) history.checkpoint(project);
      else history.record(project, { ...commitOf(from), synced: true });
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
    onRemote: (files) => {
      remoteWrites.forEach((f) => f(dir, files));
      for (const file of files) if (!file.endsWith('.json')) heard.forEach((f) => f(path.resolve(dir), file));
    },
    onState: (s) => mediaMoved(dir, s),
  });
  const unwatch = writes.watch(dir, (abs) => sync.noteWrite(abs));
  running.set(dir, { sync, unwatch });
  return sync.start();
}
/** Files on their way, here, or up to the Hub from here or another device, said to the Studio at most once a second
 * each. */
const told = new Map<string, number>();
function mediaMoved(dir: string, s: SyncStatus) {
  const now = Date.now();
  for (const file of [...Object.keys(s.incoming ?? {}), ...Object.keys(s.fetching ?? {}), ...(s.uploading ? [s.uploading.file] : [])]) {
    const key = `${dir}\0${file}`;
    if (now - (told.get(key) ?? 0) < 1000) continue;
    told.set(key, now);
    heard.forEach((f) => f(path.resolve(dir), file));
  }
}

/** Gets a media file the project names that this copy left in the cloud (the web version, to play or export it);
 * true once it is here, or was all along. */
export function liveBring(dir: string, rel: string): Promise<boolean> {
  const r = running.get(dir) ?? [...running].find(([d]) => path.resolve(d) === path.resolve(dir))?.[1];
  return r ? r.sync.bring(rel) : Promise.resolve(fs.existsSync(path.join(dir, rel)));
}

/** The media files of a project on their way, as live sync knows them: another device uploading (incoming, by its
 * name) and this copy fetching. Nothing when the project is not live here. */
export function liveMedia(dir: string): Pick<SyncStatus, 'incoming' | 'fetching' | 'away'> {
  const r = running.get(dir) ?? [...running].find(([d]) => path.resolve(d) === path.resolve(dir))?.[1];
  const s = r?.sync.status();
  return { incoming: s?.incoming, fetching: s?.fetching, away: s?.away };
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
