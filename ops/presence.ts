// Who is working on a project on this computer, and in what state (docs/decisions/studio.md#presence): each Studio
// window, each chat's agent, each outside agent connected through `moga mcp` (Claude Code, Codex), each `moga` command.
// A participant's state moves only through one table (PRESENCE, on core/machine.ts), as live sync's link and a held value
// do; the timeouts are the server's, which hears every heartbeat. None of it is ever written to the project: it is the
// serving process's memory, fed by its own Studio windows (presence_set) and by agents in other processes, which write a
// small file each under out/presence/ (outside history and live sync, as out/show.json is). Model: formal/presence.
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import { machine } from '../core/machine.ts';

export type PresenceState = 'here' | 'looking' | 'editing' | 'away';

/** Where each state may go. A participant not in the list is absent; leaving it (gone) is allowed from any state. */
export const PRESENCE: Record<PresenceState, PresenceState[]> = {
  // picked or looked at something; started writing; went quiet
  here: ['here', 'looking', 'editing', 'away'],
  // looked elsewhere; idle a while; started writing; went quiet
  looking: ['looking', 'here', 'editing', 'away'],
  // wrote more; let go or the call answered; went quiet mid-write (a crash)
  editing: ['editing', 'looking', 'away'],
  // back, in whatever state it says
  away: ['away', 'here', 'looking', 'editing'],
};

/** Where a participant is: the composition, the elements picked or touched (several for a multi-select or one call that
 * changed several), the playhead. */
export type Where = { composition?: string; elements?: string[]; t?: number };

/** What a participant says about itself (a window's presence_set, an agent's file). */
export type Report = {
  id: string;
  kind: 'person' | 'agent';
  name: string;
  /** an outside agent's program (claude-code, codex), as its MCP handshake names it */
  client?: string;
  /** a chat's own agent: the chat */
  chat?: string;
  /** absent: a heartbeat, the state stays */
  state?: 'here' | 'looking' | 'editing';
  where?: Where;
  /** it is leaving (a window closed, an agent's connection ended) */
  gone?: true;
};

export type Participant = Omit<Report, 'state' | 'gone'> & {
  state: PresenceState;
  /** on another device of a live-synced project: its name (its id then starts with that copy's, `copy:`) */
  device?: string;
  /** the last report of any kind (ms) */
  seen: number;
  /** the last report that said a state (ms) */
  at: number;
};

/** Looking at nothing new this long: back to here. */
export const IDLE_MS = 30_000;
/** Not heard from this long (no heartbeat): away. */
export const SILENT_MS = 30_000;
/** Away this long more: absent. */
export const GONE_MS = 60_000;
/** How often a participant says it is still there. */
export const BEAT_MS = 15_000;

/** One project's participants. log hears a move the table does not allow, which is a bug, before it throws. */
export class Presence {
  private table = new Map<string, Participant>();
  private moves: ReturnType<typeof machine<PresenceState>>;
  constructor(log?: (msg: string) => void) {
    this.moves = machine('presence', PRESENCE, log);
  }

  private go(p: Participant, to: PresenceState) {
    this.moves.move(p.state, to, p.id);
    p.state = to;
  }

  /** Takes a report heard at time now, its state said at stateAt (an agent's file says it again with each heartbeat:
   * only a state said since the last one counts); answers whether what is shown changed. */
  report(r: Report, now: number, stateAt = now): boolean {
    const p = this.table.get(r.id);
    if (r.gone) return this.table.delete(r.id);
    const where = r.where ?? p?.where;
    const said = {
      id: r.id,
      kind: r.kind,
      name: r.name,
      ...(r.client ? { client: r.client } : {}),
      ...(r.chat ? { chat: r.chat } : {}),
      ...(where ? { where } : {}),
    };
    if (!p) {
      this.table.set(r.id, { ...said, state: r.state ?? 'here', seen: now, at: stateAt });
      return true;
    }
    const before = shown(p);
    Object.assign(p, said);
    // a file read again unchanged (another one changed) is no news: only a later report brings one back from away
    const newer = now > p.seen;
    p.seen = Math.max(p.seen, now);
    const fresh = !!r.state && stateAt > p.at;
    if (fresh) p.at = stateAt;
    // heard again after going quiet: here, unless it says more
    this.go(p, fresh ? r.state! : p.state === 'away' && newer ? 'here' : p.state);
    return shown(p) !== before;
  }

  /** The timeouts, at time now: answers whether anything changed. */
  tick(now: number): boolean {
    let changed = false;
    for (const p of this.table.values()) {
      if (p.state === 'away') {
        if (now - p.seen >= SILENT_MS + GONE_MS) changed = this.table.delete(p.id) || changed;
      } else if (now - p.seen >= SILENT_MS) {
        this.go(p, 'away');
        changed = true;
      } else if (p.state === 'looking' && now - p.at >= IDLE_MS) {
        this.go(p, 'here');
        changed = true;
      }
    }
    return changed;
  }

  list(): Participant[] {
    return [...this.table.values()].sort((a, b) => (a.kind === b.kind ? a.name.localeCompare(b.name) : a.kind === 'person' ? -1 : 1));
  }

  /** Forgets those not in `ids` that came from files (another process's file removed: it ended). */
  keepOnly(ids: Set<string>, fromFiles: Set<string>): boolean {
    let changed = false;
    for (const id of fromFiles) if (!ids.has(id)) changed = this.table.delete(id) || changed;
    return changed;
  }
}

/** What a participant shows: a change to it is told. */
const shown = (p: Participant) => JSON.stringify([p.state, p.where, p.name, p.kind, p.client, p.chat]);

/** Heard on every change to a project's participants: its folder and the list. */
export const presenceEvents = new EventEmitter();
presenceEvents.setMaxListeners(0);

type Remote = { list: Participant[]; heard: number };
const projects = new Map<string, { presence: Presence; files: Set<string>; remote: Map<string, Remote>; timer: ReturnType<typeof setInterval> }>();
/** Another device's list not heard again this long (it says it every BEAT_MS while live): dropped. */
export const REMOTE_MS = 3 * BEAT_MS;
const DIR = path.join('out', 'presence');

function of(dir: string) {
  const key = path.resolve(dir);
  let x = projects.get(key);
  if (!x) {
    const presence = new Presence((msg) => console.error(msg));
    const remote = new Map<string, Remote>();
    const timer = setInterval(() => (presence.tick(Date.now()) || expire(remote, Date.now())) && tell(key), 5_000);
    (timer as { unref?: () => void }).unref?.();
    x = { presence, files: new Set(), remote, timer };
    projects.set(key, x);
    readFiles(key);
  }
  return x;
}
function tell(dir: string) {
  presenceEvents.emit('presence', dir, merged(projects.get(dir)!));
}
/** This computer's participants, then the other devices'. */
const merged = (x: { presence: Presence; remote: Map<string, Remote> }) => [...x.presence.list(), ...[...x.remote.values()].flatMap((r) => r.list)];
function expire(remote: Map<string, Remote>, now: number) {
  let changed = false;
  for (const [by, r] of remote) if (now - r.heard >= REMOTE_MS) changed = remote.delete(by) || changed;
  return changed;
}

let last = 0;
/** When a state is said: the clock, but always later than the one before, so two states said in the same millisecond
 * keep their order (a call that starts and ends at once still ends looking). */
export function stamp(): number {
  last = Math.max(Date.now(), last + 1);
  return last;
}

/** A report made in this process (a Studio window, or an agent's call when this process serves): taken now. */
export function reportHere(dir: string, r: Report, stateAt = stamp()): Participant[] {
  const x = of(dir);
  if (x.presence.report(r, Date.now(), stateAt)) tell(path.resolve(dir));
  return x.presence.list();
}

/** Who is on this project now: on this computer, and on the other devices of its live sync's room. */
export function participants(dir: string): Participant[] {
  const x = of(dir);
  const now = Date.now();
  if (x.presence.tick(now) || expire(x.remote, now)) tell(path.resolve(dir));
  return merged(x);
}

/** Who is on this project on this computer only: what live sync tells the other devices. */
export function localParticipants(dir: string): Participant[] {
  const x = of(dir);
  if (x.presence.tick(Date.now())) tell(path.resolve(dir));
  return x.presence.list();
}

/** Another copy of a live-synced project told who is on its device (ops/live-sync.ts): its list replaces the one it
 * told before (an empty one: it left); each id gets the copy's in front, so two devices' windows never meet. A copy
 * that only views or reads is never shown editing (the room said so already; a list is taken as said). Answers whether
 * the copy was new here (then this one tells its own list back). */
export function heardRemote(dir: string, by: string, list: RemoteParticipant[], device?: string): boolean {
  const key = path.resolve(dir);
  const x = of(key);
  const now = Date.now();
  const known = x.remote.has(by);
  if (!list.length) x.remote.delete(by);
  else
    x.remote.set(by, {
      heard: now,
      list: list.map((p) => ({ ...p, id: `${by}:${p.id}`, ...(device ? { device } : {}), seen: now, at: now })),
    });
  tell(key);
  return !known && list.length > 0;
}

/** This copy left live sync (offline, stopped, left the room): the other devices' participants go with it. */
export function dropRemote(dir: string) {
  const key = path.resolve(dir);
  const x = projects.get(key);
  if (x?.remote.size) {
    x.remote.clear();
    tell(key);
  }
}

/** A participant as another device tells it (core/sync-patch.ts RoomPresence). */
export type RemoteParticipant = Omit<Participant, 'seen' | 'at' | 'device'>;

/** Reads the reports other processes left under out/presence/ (each file one participant, with when it wrote it). */
export function readFiles(dir: string) {
  const key = path.resolve(dir);
  const x = projects.get(key);
  if (!x) return;
  const seen = new Set<string>();
  let changed = false;
  let names: string[] = [];
  try {
    names = fs.readdirSync(path.join(key, DIR)).filter((f) => f.endsWith('.json'));
  } catch {}
  for (const f of names) {
    try {
      const { at, stateAt, ...r } = JSON.parse(fs.readFileSync(path.join(key, DIR, f), 'utf8')) as Report & { at: number; stateAt: number };
      // a process that ended without saying so (killed): its file is cleared once it would have gone anyway
      if (Date.now() - at >= SILENT_MS + GONE_MS) {
        fs.rmSync(path.join(key, DIR, f), { force: true });
        continue;
      }
      seen.add(r.id);
      x.files.add(r.id);
      changed = x.presence.report(r, Math.min(at, Date.now()), stateAt) || changed;
    } catch {
      /* half written: the next change has it */
    }
  }
  changed = x.presence.keepOnly(seen, x.files) || changed;
  for (const id of x.files) if (!seen.has(id)) x.files.delete(id);
  if (changed) tell(key);
}

/** A file under the project that belongs to presence (the servers' watchers pass changes here). */
export const isPresenceFile = (rel: string) => rel.split(path.sep).join('/').startsWith('out/presence/');

const fileOf = (dir: string, id: string) => path.join(dir, DIR, `${id.replace(/[^A-Za-z0-9_-]/g, '_')}.json`);

/** An agent in another process says where it is (written whole, then moved in, so a reader never sees half); stateAt:
 * when it last said its state (a heartbeat writes the same report again, with a later at). */
export function writeReport(dir: string, r: Report, stateAt = stamp()) {
  // A final presence report can follow deletion or a move of this project.
  if (!fs.existsSync(dir)) return;
  const f = fileOf(dir, r.id);
  if (r.gone) {
    fs.rmSync(f, { force: true });
    return;
  }
  fs.mkdirSync(path.dirname(f), { recursive: true });
  const tmp = `${f}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify({ ...r, at: Date.now(), stateAt }));
  fs.renameSync(tmp, f);
}
