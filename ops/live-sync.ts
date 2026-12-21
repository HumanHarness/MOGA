// Live sync, the projects this MOGA keeps in sync (docs/decisions/sync.md): every cloud project is live-synced, as a
// Figma file is, with no switch: its room is its cloud project (or the room rooms.json in the MOGA home names, for one
// that joined another copy's room); the one copy per folder in the host (the app, the
// web version) with what it agreed with its room kept across restarts, and the asks to chats whose home is another
// device. One copy, what it says to its room and how it merges, is ops/live-copy.ts.
import fs from 'node:fs';
import path from 'node:path';
import {
  applyAll,
  formatFile,
  isDevicesFull,
  isProjectDeleted,
  parseFile,
  type Ask,
  type Device,
  type Files,
  type Landed,
  type Origin,
} from '../core/sync-patch.ts';
import { fingerprint, thisDevice } from './device.ts';
import { mediaTable, setUpload, withCopies, type MediaUpload } from './media-ids.ts';
import { liveMediaFrom } from './media-away.ts';
import { hubStatus, hubUrl, session, token } from './hub.ts';
import { bindingOf, cloudProjects, cloudSave, deleteCloudProject, firstSaveRunning, reserveFile, unbind, uploadFile, type Progress } from './cloud.ts';
import { liveDownload } from './cloud-files.ts';
import { fetchFile } from './cloud-fetch.ts';
import { idOf, onMoved } from './projects.ts';
import { projectE2ee, sealOf, trySealOf } from './seal.ts';
import { Project, viewOnly, type ShareView } from './project.ts';
import * as history from './history.ts';
import { atomicWrites, writeFileAtomic } from './write-atomic.ts';
import { checkedPath } from './branch-migrate.ts';
import { onWritten, WRITTEN } from './write-signal.ts';
import { putBackKept, restorable } from './live-over.ts';
import { LiveSync, type Agreed, type MediaMover, type Socket, type SyncStatus } from './live-copy.ts';
import { askOffline, GATE_WORDS, unknownOutcome } from './ask-words.ts';
import { personsEdits, theirEdits } from './live-fence.ts';
import { presenceLink, type PresenceLink } from './presence-live.ts';
import { dropFramesOfGoneNotes } from './note-frame-files.ts';
import { keptLink, linkOf, markUnmade, moveLink, unmade, type LinkState } from './project-link.ts';
import * as owner from './live-owner.ts';
import { coded } from '../core/error-code.ts';

export { LiveSync, type Agreed, type CopyRecord, type LiveSyncOptions, type MediaMover, type Socket, type SyncState, type SyncStatus } from './live-copy.ts';

/** Each project's room by its id, when it joined a room other than its own cloud project's (false: from before every
 * cloud project was live, when one could be turned off; read as no entry). */
type Rooms = Record<string, string | false>;
function rooms(): Rooms {
  try {
    return JSON.parse(fs.readFileSync(owner.roomsFile(), 'utf8')) as Rooms;
  } catch {
    return {};
  }
}
function saveRooms(r: Rooms) {
  fs.mkdirSync(owner.syncDir(), { recursive: true });
  fs.writeFileSync(owner.roomsFile(), JSON.stringify(r, null, 2) + '\n');
}
// a project moved to another folder keeps the room it joined
onMoved.add((from, to) => {
  const r = rooms();
  if (!(idOf(from) in r)) return;
  r[idOf(to)] = r[idOf(from)]!;
  delete r[idOf(from)];
  saveRooms(r);
});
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
 * computer, an operation in any process (the app, the CLI, an agent's MCP server) says it wrote (ops/write-signal.ts),
 * and what this process writes beside a file and renames over it (a conversation as it is saved) is told at once. No
 * folder watcher: live sync finds what anything else wrote (an editor, git) by its files' stamps (ops/live-stamps.ts).
 * Answers how to stop listening. */
export const writes: { watch: (dir: string, f: (abs: string) => void) => () => void } = {
  watch(dir, f) {
    const marker = path.join(path.resolve(dir), WRITTEN);
    const stop = onWritten(dir, () => f(marker));
    const root = path.resolve(dir) + path.sep;
    const heard = (file: string) => path.resolve(file).startsWith(root) && f(path.resolve(file));
    atomicWrites.add(heard);
    return () => {
      stop();
      atomicWrites.delete(heard);
    };
  },
};

/** A conversation is sent whole when its turn ends (sync.md#chats): the agent says whether a turn runs in a project,
 * and pokes live sync when one ends. */
export const turns = { running: (_dir: string) => false };
export const holdChats = (dir: string) => (rel: string) => rel.startsWith('chats/') && turns.running(dir);
export function turnEnded(dir: string) {
  (running.get(path.resolve(dir)) ?? running.get(dir))?.sync.poke();
}

/** How the host runs an ask whose chat's home is this device (the app sets it: chat_send, waiting for the turn). */
export const asks = {
  run: async (_dir: string, _chat: string, _input: Record<string, unknown>, _id?: string): Promise<void> => {},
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
): { ask: Ask } | { carried: string[] } | { confirmed: string } {
  const sync = (running.get(dir) ?? running.get(path.resolve(dir)))?.sync;
  const engine = typeof input.engine === 'string' ? input.engine : chat.engine;
  if (!sync) return { carried: [] };
  // an earlier message's outcome is unknown: nothing more is sent to this chat until a person (or agent) has looked at
  // it and confirms it is to run again (sync.md#chats); never redone by itself
  // (the home running an ask it was sent, `message`, is past that check: it was sent before)
  const doubt = typeof input.message === 'string' ? undefined : sync.asks.unknown(chat.id);
  if (doubt) {
    if (input.confirm !== doubt.id) throw unknownOutcome(doubt);
    if (!sync.asks.confirm(doubt.id)) throw sync.state === 'live' ? unknownOutcome(doubt) : askOffline();
    if (!String(input.text ?? '').trim()) return { confirmed: doubt.id };
  }
  if (!chat.home || chat.home.id === thisDevice().id || !HOME_ENGINES.has(engine)) return { carried: sync.asks.takeBack(chat.id) };
  const { stream: _stream, background: _background, confirm: _confirm, ...rest } = input;
  return { ask: sync.ask(chat.id, chat.home, rest) };
}
/** The gate of a chat's turn (agent/turn.ts TurnInput.gate) when it runs another device's ask: the room is asked
 * before each tool (live-asks.ts gate), a fresh answer reused for the next few; none for any other turn. */
export const turnGates = {
  toolsEnded: (dir: string, message: string) => (running.get(dir) ?? running.get(path.resolve(dir)))?.sync.asks.toolsEnded(dir, message),
  of(dir: string, chat: string, message: string): ((tool: string) => Promise<string | null>) | undefined {
    const g = (running.get(dir) ?? running.get(path.resolve(dir)))?.sync.asks.gate(chat, message);
    return (
      g &&
      (async (tool) => {
        const why = await g(tool);
        return why ? GATE_WORDS[why] : null;
      })
    );
  },
};
/** A person gives up on a chat's message whose home went silent, or whose outcome is unknown: false when there is none.
 * Throws ask/offline when there is one but the room cannot be reached to say so. */
export function liveAbandon(dir: string, chat: string): boolean {
  const sync = (running.get(dir) ?? running.get(path.resolve(dir)))?.sync;
  const stuck = sync?.asks.stuck(chat);
  if (!stuck) return false;
  if (!sync!.asks.abandon(stuck)) throw askOffline();
  return true;
}
/** What get_chat says of a chat's message with an unknown outcome. */
export function liveUnknown(dir: string, chat: string): { waiting: string; state: 'unknown'; commits: Landed[] } | undefined {
  const doubt = (running.get(dir) ?? running.get(path.resolve(dir)))?.sync.asks.unknown(chat);
  return doubt && { waiting: doubt.id, state: 'unknown', commits: doubt.commits };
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
  return sync ? (sync.asks.show(chat as never) as C) : chat;
}

/** Told when another copy's change was written into a project here. */
export const remoteWrites = new Set<(dir: string, files: string[]) => void>();
export function reportRemote(dir: string, files: string[]) {
  dropFramesOfGoneNotes(dir, files);
  remoteWrites.forEach((f) => f(dir, files));
  for (const file of files) if (!file.endsWith('.json')) heard.forEach((f) => f(path.resolve(dir), file));
}
/** Whether this process keeps projects in sync: the app (`moga serve`) and the web version do; a CLI command or an
 * agent's MCP server only edits the files, which the app's watcher sends. One copy per folder, never two. media: how it
 * moves media files: all of them (the app), or 'lazy' (the web version, whose storage is small: it sends its own and
 * fetches another device's when it plays or exports it, liveBring). */
/** How a live-synced copy moves media through the Hub (sync.md#media): room in the space first, then the chunks; a
 * file that does not fit says so on its entry through `say` (sync.md#media-quota), cleared once it fits. */
export function hubMedia(
  room: string,
  say: (rel: string, upload: MediaUpload | null) => Promise<void>,
  lazy = false,
  share?: string,
  dir?: string,
): MediaMover {
  return {
    // an end-to-end encrypted project's bytes go sealed (seal.ts); sealOf refuses before anything is sent when this
    // device cannot seal them, so they never go plain
    upload: (abs, rel, f, progress) =>
      Promise.resolve()
        .then(() => (dir ? sealOf(dir) : null))
        .then((seal) =>
          reserveFile(room, f)
            .then(
              () => say(rel, null),
              (e: Error & { full?: { need?: number } }) => {
                if (e.full) void say(rel, { device: thisDevice().name, state: 'over-quota', ...(e.full.need ? { need: e.full.need } : {}) });
                throw e;
              },
            )
            .then(() => uploadFile(abs, rel, f, { progress: (p) => progress(p.done, p.total ?? f.size), seal })),
        )
        .then(() => {}),
    fetch: (rel, f, into, progress, halted) => {
      let done = 0;
      const onBytes = (n: number) => progress?.((done += n));
      const seal = dir ? trySealOf(dir) : null;
      // a sealed project's chunks do not open without its key: none fetched until it is here (each try would fetch
      // the whole file again for nothing); the copy keeps it on its way and tries again (live-copy.ts fetch)
      if (dir && !seal && projectE2ee(dir)) return Promise.reject(new Error(`${rel} is end-to-end encrypted and this device has no key for it`));
      // a shared view reads by its link's token, not the person's own access to the room
      const fetch = () => fetchFile(share ? `share=${share}` : room, rel, f, into, { onBytes, seal });
      return liveDownload(dir, rel, f, fetch, halted);
    },
    // cleared as for a full space: once its upload is under way (reserveFile)
    held: (rel) => say(rel, { device: thisDevice().name, state: 'locked' }),
    named: (rel) => say(rel, null),
    lazy,
  };
}

/** keep: how this host keeps a small file where it outlives the process before the promise resolves (sync.md#reconnect):
 * set where one process is this computer's one copy of a project (`moga serve`, the phone app's engine), never in a
 * browser tab, whose storage the other tabs share. */
export const host: { on: boolean; media: boolean | 'lazy'; keep?: (file: string, text: string) => Promise<void> } = { on: false, media: true };

/** Who hears that what a file shows changed in a project (by its resolved folder) without the Studio seeing a write: a
 * chat whose reply another device is making, a media file on its way here or to the Hub. The Studio's event streams. */
export const heard = new Set<(dir: string, file: string) => void>();

const running = new Map<
  string,
  { sync: LiveSync; unwatch: () => void; at: number; paused?: boolean; resumed?: number; account?: string; switched?: boolean }
>();
const OTHER_ACCOUNT = 'This copy is syncing with another account. Sign back in to that account to continue.';

/** Browser tabs share their sign-in. Retain a live copy and its pending edits for
 * its own account, even when another tab signs out or switches accounts. */
export function syncAccountChanged() {
  const account = session()?.user.id;
  for (const r of running.values()) {
    if (!r.account) continue;
    if (r.account !== account && !r.switched) {
      r.switched = true;
      if (!r.paused) r.sync.stop();
    } else if (r.account === account && r.switched) {
      r.switched = false;
      if (!r.paused) r.sync.start();
    }
  }
}
/** How long a project's link may stay offline, asking the room again and again, before it stops asking: the person
 * reconnects by hand (live_sync_reconnect, 重新连接 in the cloud panel), so a Hub that cannot be reached costs nothing for
 * as long as the Studio stays open (cost/reconnect-forever). */
export const LINK_GIVE_UP_MS = 10 * 60_000;
/** Since when the link has been offline: from its first offline, through the tries between (connecting), until live. */
export const offlineFrom = (since: number | null, state: string, now: number) => (state === 'offline' ? (since ?? now) : state === 'live' ? null : since);
/** Whether to stop asking: offline LINK_GIVE_UP_MS since the later of the first offline and the person's last 重新连接. */
export const pauses = (since: number | null, resumed: number | undefined, now: number) =>
  since !== null && now - Math.max(since, resumed ?? 0) >= LINK_GIVE_UP_MS;

/** How often a copy says it is still here (hub/room.ts answers without waking): a copy silent for 90 s gives its
 * device's place back, so a tab that crashed does not hold it. */
const PING_MS = 30_000;
/** How soon a copy turned away for the plan's device limit asks again (a device may have closed the project since). */
const AGAIN_MS = 60_000;
function pinging(ws: WebSocket, lifetime: AbortSignal): Socket {
  const timer = setInterval(() => ws.readyState === 1 && ws.send('{"t":"ping"}'), PING_MS);
  (timer as { unref?: () => void }).unref?.();
  lifetime.addEventListener('abort', () => clearInterval(timer), { once: true });
  return ws as unknown as Socket;
}

/** Why nothing in a project may change now: its room turned this device away, or let it in as a reader (read), the
 * plan's devices all editing it. Edits made here meanwhile would be another version of the project; it edits again by
 * itself. null when it may. A reader takes no notes either. */
export function refusedHere(dir: string): { why: string; read: boolean } | null {
  const r = running.get(dir) ?? running.get(path.resolve(dir));
  if (r?.switched) return { why: OTHER_ACCOUNT, read: true };
  const s = r?.sync.status();
  if (s?.read) return { why: s.read, read: true };
  return isDevicesFull(s?.error) ? { why: s!.error!, read: false } : null;
}

/** Why nothing in a project may change now, or null: the one answer the agent, the CLI and the Studio go by
 * (docs/decisions/sync.md#project-link). A public link's view, a device its room made a reader (past the plan's devices,
 * or an organization that may not edit now) and a device turned away change nothing, notes included. A local, left or
 * leaving folder may change: its edits stay on this computer. */
export function readOnlyWhy(dir: string): { why: string } | null {
  const v = viewOf(dir);
  if (v) return { why: viewOnly(v)! };
  const r = refusedHere(dir);
  return r ? { why: r.why } : null;
}

/** Refuses any change to a project that may not change now (readOnlyWhy, or a view held in memory): the registry asks
 * it before every changing operation, apart from who claimed what (agent/claims.ts). */
export function mayWrite(p: { dir: string; config: { view?: ShareView } }) {
  const why = viewOnly(p.config.view) ?? readOnlyWhy(p.dir)?.why;
  if (!why) return;
  if (/is a view of a public link/.test(why)) throw coded('project/read_only_view', {}, why);
  if (/edited from another network signed in as you/.test(why)) throw coded('project/read_only_moved', {}, why);
  if (/organization may not edit/.test(why)) throw coded('project/read_only_org', {}, why);
  const devices = /open on (\d+) device/.exec(why);
  if (devices) throw coded('project/read_only_devices', { n: Number(devices[1]) }, why);
  throw coded('project/read_only_view', {}, why);
}

export const roomUrl = (room: string) => `${hubUrl().replace(/^http/, 'ws')}/v1/rooms/${room}`;

/** The public link a project was opened from (cloud-share.ts shareOpen): it follows that link's room as a viewer. */
function viewOf(dir: string): ShareView | null {
  try {
    return (JSON.parse(fs.readFileSync(path.join(dir, 'moga.json'), 'utf8')) as { view?: ShareView }).view ?? null;
  } catch {
    return null;
  }
}

function begin(dir: string, room: string): LiveSync {
  end(dir);
  const release = host.keep && !viewOf(dir) ? owner.ownCopy(owner.copyFile(room) + '.lock') : () => {};
  try {
    const sync = openCopy(dir, room, release);
    owner.blockedCopies.delete(room);
    return sync;
  } catch (e) {
    release();
    throw e;
  }
}
function openCopy(dir: string, room: string, release: () => void): LiveSync {
  let closed = false;
  const isClosed = () => closed;
  let saving: ReturnType<typeof setTimeout> | null = null;
  let last: Agreed | null = null;
  let offlineSince: number | null = null;
  const project = new Project(dir);
  // a viewer keeps nothing agreed (its owner's copy on this computer may share the room): it takes the room whole on
  // joining, and sends nothing (live-copy.ts share)
  const view = viewOf(dir);
  const kept = view ? null : owner.readAgreed(owner.agreedFile(room));
  const keep = view ? undefined : host.keep;
  /** The last commit here whose change was sent (or that came from the room). */
  let sent: string | null = kept?.through ?? history.head(project)?.id ?? null;
  const told = new Set<string>();
  /** Writes why a file is only here on its entry, as an operation would (under the project's lock), and sends it. */
  const say = async (rel: string, upload: MediaUpload | null) => {
    if (await history.exclusiveAfter(dir, () => setUpload(dir, rel, upload))) sync.noteWrite(path.join(dir, 'library', 'media.json'));
  };
  // who is on the project here, told to the other devices, and theirs heard (ops/presence-live.ts)
  let present: PresenceLink | undefined;
  const sync = new LiveSync(dir, room, {
    token,
    ...(view ? { share: view.token } : {}),
    connect: (lifetime) => pinging(new WebSocket(view ? `${view.hub.replace(/^http/, 'ws')}/v1/rooms/${room}` : roomUrl(room)), lifetime),
    media: host.media ? hubMedia(room, say, host.media === 'lazy', view?.token, dir) : undefined,
    lock: (fn) => history.exclusiveAfter(dir, fn),
    holds: holdChats(dir),
    device: thisDevice(),
    fp: fingerprint(),
    run: (chat, input, id) => asks.run(dir, chat, input, id),
    stop: (chat) => asks.stop(dir, chat),
    onChat: (chat) => heard.forEach((f) => f(path.resolve(dir), `chats/${chat}.json`)),
    origin: (files) => {
      // the commits made here since the last message: whose they are travels with the change; with files, only those
      // that touched them (the rest go with the change that carries their files)
      const after = history.commitsAfter(project, sent).filter((c) => !c.synced && c.op !== 'start' && !told.has(c.id));
      const commits = files ? after.filter((c) => c.changes.some((x) => files.includes(x.path))) : after;
      for (const c of commits) told.add(c.id);
      if (commits.length === after.length) {
        sent = history.head(project)?.id ?? sent;
        told.clear();
      }
      return { device: thisDevice(), commits: commits.map((c) => ({ op: c.op, message: c.message, author: c.author })) };
    },
    theirs: (run, files) => theirEdits(project, run, files),
    persons: (run, files) => personsEdits(project, run, files),
    commit: (from, superseded) => {
      // a copy that has no history yet (one that just joined) starts it with the project as it came, so what changes
      // from here on is recorded, with its device
      if (!history.head(project)) history.checkpoint(project);
      else history.record(project, { ...commitOf(from), synced: true, superseded });
      sent = history.head(project)!.id;
    },
    agreed: kept,
    ...(keep ? owner.copyRecord(room, keep, isClosed, () => last, kept) : {}),
    onAgreed: (a) => {
      if (view || closed) return;
      last = a;
      saving ??= setTimeout(() => {
        saving = null;
        owner.saveAgreement(room, JSON.stringify({ ...last, through: sent }), keep);
      }, 500);
    },
    onRemote: (files) => reportRemote(dir, files),
    onState: (s) => {
      present?.state(s.state);
      offlineSince = offlineFrom(offlineSince, s.state, Date.now());
      const r = running.get(dir);
      if (r?.sync === sync && pauses(offlineSince, r.resumed, Date.now())) pause(dir);
      return s.state === 'error' && isProjectDeleted(s.error) ? leftCloud(dir, room) : mediaMoved(dir, s);
    },
    onPresence: (by, list, device, fresh) => present?.heard(by, list, device, fresh),
  });
  sync.start();
  present = presenceLink(dir, (list, fresh) => sync.sayPresence(list, fresh));
  const watching = writes.watch(dir, (abs) => sync.noteWrite(abs));
  const unwatch = () => {
    watching();
    present?.stop();
    closed = true;
    if (saving) clearTimeout(saving);
    release();
  };
  running.set(dir, { sync, unwatch, at: Date.now(), account: view ? undefined : session()?.user.id });
  return sync;
}
/** Files on their way, here, or up to the Hub from here or another device, said to the Studio at most once a second
 * each. */
const told = new Map<string, number>();
/** A folder's link to the cloud (ops/project-link.ts): local, joining, live, viewing, leaving or left. */
export const linkState = (dir: string): LinkState => linkOf(dir, roomOf(dir), !!viewOf(dir));

/** The folder no longer names the room: not joined, not bound, not a link's view; its files' "over quota" or "kept off
 * the cloud" meant that room's space, so neither says anything now. */
function dropRoom(dir: string, room: string) {
  forgetRoom(room);
  unbind(dir, room);
  if (viewOf(dir)?.project === room) {
    const f = path.join(dir, 'moga.json');
    const { view: _, ...rest } = JSON.parse(fs.readFileSync(f, 'utf8')) as { view?: ShareView };
    writeFileAtomic(f, JSON.stringify(rest, null, 2) + '\n');
  }
  for (const e of Object.values(mediaTable(dir))) if (e.upload) setUpload(dir, e.path, null);
}

/** The room said this folder's cloud project was deleted (on this computer or another): the folder stays, now a project
 * of this computer alone, and nothing here joins that room again (sync.md#delete). Kept as left across restarts until
 * the person saw it (seenLeft). */
export function leftCloud(dir: string, room: string) {
  const from = linkState(dir);
  if (from === 'live' || from === 'viewing') moveLink(dir, from, 'left', room);
  dropRoom(dir, room);
  setTimeout(() => end(dir), 0);
}

/** The person saw that the folder's cloud project was deleted: it is a project of this computer like any other. */
export function seenLeft(dir: string): { link: LinkState } {
  const s = linkState(dir);
  return { link: s === 'left' ? moveLink(dir, 'left', 'local') : s };
}

/** Deletes a cloud project (cloud_delete) for every folder here that syncs it: each is leaving while the Hub deletes it
 * (a restart then knows), then local; when the Hub refuses, each is live again, as it was. */
export async function leaveCloud<T>(room: string, dirs: string[], remove: () => Promise<T>): Promise<T> {
  const here = [...new Set(dirs.map((d) => path.resolve(d)))].filter((d) => roomOf(d) === room && linkState(d) === 'live');
  for (const d of here) moveLink(d, 'live', 'leaving', room);
  let r: T;
  try {
    r = await remove();
  } catch (e) {
    for (const d of here) if (linkState(d) === 'leaving') moveLink(d, 'leaving', 'live');
    throw e;
  }
  for (const d of here) {
    const s = linkState(d);
    if (s === 'leaving' || s === 'left') moveLink(d, s, 'local');
    dropRoom(d, room);
    end(d);
  }
  forgetRoom(room);
  return r;
}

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

/** Lets a media file of a live-synced project go from this device, left in the cloud (the web version's storage
 * budget, web/src/budget.ts): only when the cloud has these very bytes (LiveCopy.evict). True when it went. */
export function liveEvict(dir: string, rel: string): Promise<boolean> {
  const r = running.get(dir) ?? [...running].find(([d]) => path.resolve(d) === path.resolve(dir))?.[1];
  return r ? r.sync.evict(rel) : Promise.resolve(false);
}

/** A copy made outside this module (a check's, joined to a room in memory) known by its folder as one begun here is:
 * liveMedia, liveBring and liveEvict find it. Returns how to let it go. */
export function adopt(dir: string, sync: LiveSync): () => void {
  running.set(dir, { sync, unwatch: () => {}, at: Date.now() });
  return () => void running.delete(dir);
}

/** The folders of the projects kept in sync here now. */
export const liveDirs = () => [...running.keys()];

/** The media files of a project on their way, as live sync knows them: another device uploading (incoming, by its
 * name) and this copy fetching. Nothing when the project is not live here. */
export function liveMedia(dir: string): Pick<SyncStatus, 'incoming' | 'fetching' | 'away'> {
  const r = running.get(dir) ?? [...running].find(([d]) => path.resolve(d) === path.resolve(dir))?.[1];
  const s = r?.sync.status();
  return { incoming: s?.incoming, fetching: s?.fetching, away: s?.away };
}
liveMediaFrom(liveMedia);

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

/** Live sync for a project (docs/decisions/sync.md#opt-in). A cloud project is always live-synced; turning it on puts
 * a project not yet in the cloud there (with progress), and that save is where its room starts; `room` joins another
 * copy's room instead, which makes this project that one. It cannot be turned off: a project kept off the cloud is one
 * never saved there, or a copy of it (cloud_delete removes the cloud project). In a process that is not the host (a CLI
 * command), only the setting changes, and the app picks it up. */
export async function setLiveSync(
  dir: string,
  on: boolean,
  room?: string,
  o: Progress & { fresh?: boolean } = {},
): Promise<SyncStatus | { state: 'off' } | { room: string; state: 'on' }> {
  const id = idOf(dir);
  const r = rooms();
  if (!on) {
    if (!roomOf(dir)) return { state: 'off' };
    throw new Error(
      'a cloud project is always live-synced, as a Figma file is: to keep working without the cloud, work in a copy that was never saved there, or delete the cloud project (cloud_delete)',
    );
  }
  if (running.get(dir)?.switched) throw new Error(OTHER_ACCOUNT);
  if (!token()) throw coded('account/signed_out', {}, 'sign in to MOGA Hub first (hub_sign_in): a synced project is kept under your account');
  if (room !== undefined && !ROOM.test(room)) throw new Error('room is 8 to 64 letters, digits, - or _');
  // local or left: joining until it is in its room; a failed save or join leaves it local
  const from = linkState(dir);
  const joining = from === 'local' || from === 'left';
  if (from === 'leaving') throw new Error('this project is being deleted from the cloud: wait for that to finish, then turn it on again');
  const had = bindingOf(dir)?.project;
  // a new cloud project only when none of the person's has this folder's name, or when asked for one (fresh): a folder
  // that lost its binding, or a copy of a cloud project, would otherwise make a second one of the same name (empty if
  // its save fails). A list the Hub cannot give makes none.
  if (!room && !had && !o.fresh) {
    const same = (await cloudProjects('all')).projects.filter((p) => p.name === nameOf(dir));
    if (same.length)
      throw new Error(
        `a cloud project named "${nameOf(dir)}" already exists (${same.map((p) => p.id).join(', ')}): open it (cloud_open), or join it from this folder (live_sync room=<its id>, which makes this folder that project), or pass fresh: true to make another cloud project`,
      );
  }
  // Explicitly joining a different project replaces this folder's documents. Never publish this project's
  // private branch sources in that room, or discard them as part of the switch.
  if (room && roomOf(dir) !== room && (fs.existsSync(checkedPath(dir, '.branches')) || fs.existsSync(checkedPath(dir, 'history', 'branches'))))
    throw new Error('This project has branches or saved feedback sources of its own. Use cloud_open to open the other project in its own folder.');
  if (joining) moveLink(dir, from, 'joining');
  let name: string;
  try {
    name = room ?? had ?? (await cloudSave(dir, nameOf(dir), o)).project;
  } catch (e) {
    if (joining) {
      // a cloud project this turn-on made and could not fill goes again (later, when offline): a failed join leaves
      // nothing in the cloud, and the folder is local, bound to nothing
      const made = !room && !had ? bindingOf(dir)?.project : undefined;
      if (made) {
        unbind(dir, made);
        markUnmade(made, true);
        await deleteUnmade();
      }
      moveLink(dir, 'joining', 'local');
    }
    throw e;
  }
  if (joining) moveLink(dir, 'joining', 'live');
  if (roomOf(dir) !== name) {
    // joining another room: what this copy agreed with its old room says nothing about the new one
    const was = roomOf(dir);
    if (was) owner.forgetAgreed(was);
    r[id] = name;
    saveRooms(r);
  }
  if (!host.on) return { room: name, state: 'on' };
  const live = running.get(dir);
  return (live?.sync.room === name ? live.sync : begin(dir, name)).status();
}

/** Forgets a room whose cloud project was deleted (cloud_delete): no copy here joins it again, and what this computer
 * agreed with it goes. A copy open in the host stops within a tick (keepLive), its folder left as it is. */
export function forgetRoom(room: string) {
  const r = rooms();
  const left = Object.entries(r).filter(([, v]) => v !== room);
  if (left.length !== Object.keys(r).length) saveRooms(Object.fromEntries(left));
  owner.forgetAgreed(room);
}

/** The room a project syncs with: the one it joined, else its own cloud project's, else the one the public link it was
 * opened from shows; null for a project never in the cloud. */
export function roomOf(dir: string): string | null {
  const r = rooms()[idOf(dir)];
  return (r || bindingOf(dir)?.project || viewOf(dir)?.project) ?? null;
}
// a project with a room names its new files as its other copies cannot, in any process (an agent's moga too)
withCopies((dir) => !!roomOf(dir));

/** How a project's live sync is doing; off when it is not synced (deleted: when its cloud project was deleted, as its
 * room said, until the person saw it: live_sync_seen). */
/** The link stopped asking the room after LINK_GIVE_UP_MS offline: it stays offline, paused, until the person reconnects. */
function pause(dir: string) {
  const r = running.get(dir);
  if (!r || r.paused) return;
  r.paused = true;
  queueMicrotask(() => r.sync.stop());
}
/** 重新连接: a link that stopped asking (paused) starts again, with a fresh LINK_GIVE_UP_MS; one its room turned away
 * asks it again at once (LiveSync.rejoin: a member added back to the organization). */
export function reconnectLiveSync(dir: string) {
  const r = running.get(path.resolve(dir)) ?? running.get(dir);
  if (r?.paused && !r.switched) {
    r.paused = false;
    r.resumed = Date.now();
    r.sync.start();
  } else if (r && !r.switched) r.sync.rejoin();
  return liveSyncStatus(dir);
}

export function liveSyncStatus(dir: string): SyncStatus | { state: 'off'; deleted?: string } | (SyncStatus & { here: false; note: string }) {
  const room = roomOf(dir);
  const r = running.get(dir);
  const live = r?.sync.status();
  if (live && r?.switched) return { ...live, read: OTHER_ACCOUNT };
  if (live) return r?.paused ? { ...live, paused: true } : live;
  const k = keptLink(dir);
  if (!room || k?.state === 'left') return { state: 'off', ...(k?.state === 'left' ? { deleted: k.at } : {}) };
  if (host.on && owner.blockedCopies.has(room)) return { room, state: 'error', rev: 0, error: owner.blockedCopies.get(room) };
  // its first save still on its way (新建工程 in the cloud, a turn-on): the room is joined once it lands (cloud_save,
  // setLiveSync), so it is getting there, not offline
  const status: SyncStatus = firstSaveRunning(dir)
    ? { room, state: 'connecting', rev: 0, joining: true }
    : { room, state: 'offline', rev: owner.readAgreed(owner.agreedFile(room))?.rev ?? 0 };
  // a CLI command or an agent's MCP server only edits the files (sync.md, "On a computer"): it cannot see the room, so
  // it says who can instead of reading as a project that lost its connection
  return host.on
    ? status
    : {
        ...status,
        here: false,
        note: 'this process does not sync: the MOGA app or `moga serve` syncs the project while it has it open, and sends every edit made to its files; its own live_sync_status (POST /api/ops/live_sync_status) says how it is doing',
      };
}

/** Puts back the values overwritten on reconnect (sync.md#offline): the other device's that this copy's offline edits
 * overwrote, or this device's that another copy's overwrote, or the one kept value named by id (any device may). The
 * room keeps them (hub/room-kept.ts), so this works after a restart and on any copy. Written here as an edit, so they
 * sync like one. */
export function restoreOverwritten(dir: string, id?: string | string[]): { files: string[] } {
  const r = running.get(dir);
  return r ? restoreInto(dir, r.sync, id) : { files: [] };
}

/** restoreOverwritten on one copy's sync; id: one kept value, or several (the ones a notice told, status over.ids). */
export function restoreInto(dir: string, sync: LiveSync, id?: string | string[]): { files: string[] } {
  const list = sync.keptBack(id);
  // with no id, what this copy was told and the room did not keep (over its budget, a room from before) is put back
  // from this copy's memory
  const back = id === undefined ? sync.overBack(new Set(list.map((k) => JSON.stringify([k.file, k.path])))) : [];
  const files: Files = {};
  for (const f of new Set([...list.map((k) => k.file), ...back.map((c) => c.file)])) {
    // only JSON and TSX are read: a kept value never goes into media or text (putBackKept, restorable)
    if (!/\.(json|tsx)$/.test(f)) continue;
    try {
      files[f] = parseFile(f, fs.readFileSync(path.join(dir, f), 'utf8'));
    } catch {}
  }
  const put = putBackKept(files, list);
  const fits = back.filter((c) => restorable({ id: '', rev: 0, at: 0, file: c.file, path: c.path, value: 'value' in c ? c.value : undefined }, files[c.file]));
  applyAll(files, fits);
  sync.putBack(list, put.over);
  const changed = new Set([...put.files, ...fits.map((c) => c.file)]);
  for (const f of changed) {
    const abs = path.join(dir, f);
    writeFileAtomic(abs, formatFile(f, files[f]));
    sync.noteWrite(abs);
  }
  return { files: [...changed] };
}

/** Whether a copy of this project is joined with its room here now, editing (not a view, whose moga.json stays its own;
 * not paused or signed in as another account): its moga.json is the room's. */
export function joinedHere(dir: string): boolean {
  const r = running.get(dir) ?? running.get(path.resolve(dir));
  return !!r && !r.paused && !r.switched && !viewOf(dir) && r.sync.status().state === 'live';
}

/** Whether a project is live-synced: every cloud project is (auto sync leaves it alone). */
export const isLive = (dir: string) => !!roomOf(dir);

/** Starts live sync for a project that has it on, as it opens, in the host. */
export function resumeLiveSync(dir: string) {
  // a project whose cloud project was deleted joins no room again (a public link's viewer keeps naming it)
  if (!host.on || linkState(dir) === 'left' || linkState(dir) === 'leaving') return;
  const room = roomOf(dir);
  const r = running.get(dir);
  // turned away for the plan's device limit: asked again now and then, a device may have closed it since
  if (r?.switched) return;
  const again = !!r && isDevicesFull(r.sync.status().error) && Date.now() - r.at > AGAIN_MS;
  // a viewer needs no account: its link is its key
  if (room && (r?.sync.room !== room || again) && (token() || viewOf(dir))) {
    try {
      begin(dir, room);
    } catch (e) {
      if (e instanceof owner.DamagedCopy) owner.blockedCopies.set(room, e.message);
      else if (!(e instanceof owner.SyncBusy)) throw e; // keepLive retries after the owner exits
    }
  }
}

/** Deletes the cloud projects failed turn-ons made (ops/project-link.ts unmade); one the Hub cannot reach now stays
 * listed for the next try. */
export async function deleteUnmade() {
  for (const id of unmade()) {
    try {
      await deleteCloudProject(id);
      markUnmade(id, false);
    } catch (e) {
      // gone already, as the Hub itself answers: nothing left to delete. Only its status says so; an offline error
      // names the Hub's address, whose port may hold 404 (#1917)
      if (hubStatus(e) === 404) markUnmade(id, false);
    }
  }
}

/** Keeps the host's projects in sync as they come and go (a project saved to the cloud from the CLI, signing in): every
 * few seconds, each open cloud project runs, and one that left the cloud stops; a cloud project a failed turn-on made
 * is deleted once the Hub answers. */
export function keepLive(dirs: () => string[]): () => void {
  host.on = true;
  let tried = 0;
  const tick = () => {
    if (token() && unmade().length && Date.now() - tried > 60_000) {
      tried = Date.now();
      void deleteUnmade();
    }
    for (const d of dirs()) {
      if (roomOf(d)) resumeLiveSync(d);
      else end(d);
    }
  };
  const timer = setInterval(tick, 3000);
  (timer as { unref?: () => void }).unref?.();
  tick();
  return () => clearInterval(timer);
}
