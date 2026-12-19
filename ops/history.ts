// Version history (FR1): every change to what a video is made of (compositions, assets, templates, the taste,
// translations, moga.json) is a commit, so a person or an agent can see what changed, compare versions and go back.
// Kept in history/:
//   objects/<sha256>   each version of a file, stored once by its content
//   commits.jsonl      one commit per line, oldest first: who, which operation, what changed, and the whole tree
// Going back (restore) writes the old files and is itself a commit, so nothing is ever lost. Moving to SQLite keeps
// these operations and turns the two files into tables.
import { thisDevice, type Device } from './device.ts';
import { AsyncLocalStorage } from 'node:async_hooks';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Author, Change, Commit } from '../core/history.ts';
export type { Author, Change, Commit } from '../core/history.ts';
import type { Project } from './project.ts';
import { fileMemo, kept } from './memo.ts';
import { guarded } from './disk-guard.ts';
import { applyPlan, hasPending, recoverPlan, type Write } from './history-recovery.ts';
import { migrate } from '../core/migrate.ts';
import {
  applyAll,
  diff as changesBetween,
  formatFile,
  independentCurves,
  mergedCurve,
  parseFile,
  same,
  valueAt,
  type Change as Patch,
} from '../core/sync-patch.ts';
import { isTree, isTsxPath } from '../core/tsx-tree.ts';
import { signalWrite } from './write-signal.ts';
import { beforeReplace, writeFileAtomic } from './write-atomic.ts';
import { flushFiles, syncFolder, writeDurable } from './history-flush.ts';
import { ATOMIC_TEMP } from './sync-kinds.ts';

/** A file's JSON as it is read today: a composition written before version 2 (scenes) as elements and compositions. */
export const current = (file: string, v: unknown): unknown => (/^compositions\/.+\.json$/.test(file) && v && typeof v === 'object' ? migrate(v) : v);

const dirOf = (p: Pick<Project, 'dir'>) => path.join(p.dir, 'history');
const logFile = (p: Pick<Project, 'dir'>) => path.join(dirOf(p), 'commits.jsonl');
/** The commits after the one with this id, oldest first (all of them when it is not found). */
export const commitsAfter = (p: Pick<Project, 'dir'>, id: string | null): Commit[] => {
  const list = log(p).list;
  const i = id ? list.findIndex((c) => c.id === id) : -1;
  return list.slice(i + 1);
};
const objFile = (p: Pick<Project, 'dir'>, h: string) => path.join(dirOf(p), 'objects', h);
// The actual writes of one step in live sync's terms, before any later step in the same send.
export function commitPatches(dir: string, change: Change): Patch[] {
  const read = (hash: string | null) => (hash ? parseFile(change.path, fs.readFileSync(objFile({ dir }, hash), 'utf8')) : undefined);
  return changesBetween(change.path, read(change.before), read(change.after));
}

/** Puts a file's body in the store under its hash, whole or not at all: written beside it, flushed to the disk, then
 * renamed in, so a reader in another process (a diff, which takes no lock) never opens one half written, and a power
 * cut after the commit names it never leaves it empty. One already there is the same body, unless its size says it was
 * cut short (an older MOGA did not flush): then it is written again. */
function putObject(p: Pick<Project, 'dir'>, h: string, b: Buffer): boolean {
  const f = objFile(p, h);
  if (fs.statSync(f, { throwIfNoEntry: false })?.size === b.length) return false;
  const tmp = `${f}.${process.pid}-${crypto.randomBytes(3).toString('hex')}.tmp`;
  try {
    writeDurable(tmp, b);
    fs.renameSync(tmp, f);
    return true;
  } catch (e) {
    // a full disk part way through: no half body is left in the store
    fs.rmSync(tmp, { force: true });
    throw e;
  }
}

/** The files history keeps, relative to the project. */
export function tracked(p: Project): string[] {
  const inDir = (d: string, ext: string) => {
    const abs = path.join(p.dir, d);
    return fs.existsSync(abs)
      ? fs
          .readdirSync(abs)
          .filter((f) => f.endsWith(ext))
          .map((f) => `${d}/${f}`)
      : [];
  };
  const one = (f: string) => (fs.existsSync(path.join(p.dir, f)) ? [f] : []);
  return [
    ...one('moga.json'),
    ...one('TASTE.md'),
    // the project's own tokens (moga.json "tokens"), when they are a file inside the project
    ...ownTokens(p),
    ...inDir('compositions', '.json'),
    // compositions written in TSX, in folders too, and where the graph view draws their nodes (graph.json beside each)
    ...tsxFiles(p),
    ...(fs.lstatSync(path.join(p.dir, 'pages'), { throwIfNoEntry: false })?.isDirectory() ? inDir('pages', '.html').filter((file) => pagePath(p, file)) : []),
    ...inDir('assets', '.json'),
    ...inDir('library/templates', '.json'),
    ...one('library/composition-note-addresses.json'),
    ...inDir('locales', '.json'),
    // the project's own rules written as code, and its own skills: files an agent edits with its own tools
    ...inDir('lint', '.ts'),
    ...one('lint/rules.json'),
    ...(fs.existsSync(path.join(p.dir, 'skills'))
      ? fs
          .readdirSync(path.join(p.dir, 'skills'))
          .filter((n) => fs.existsSync(path.join(p.dir, 'skills', n, 'SKILL.md')))
          .map((n) => `skills/${n}/SKILL.md`)
      : []),
    // the project's own components (components.ts): their source, the files it imports, and their props
    ...(fs.existsSync(path.join(p.dir, 'components'))
      ? (fs.readdirSync(path.join(p.dir, 'components'), { recursive: true }) as string[])
          .map((f) => `components/${f.split(path.sep).join('/')}`)
          .filter((f) => !/\/(node_modules|\.[^/]*)(\/|$)/.test(f) && !ATOMIC_TEMP.test(f) && fs.statSync(path.join(p.dir, f)).isFile())
      : []),
  ].sort();
}

// add_code writes pages/<id>.html beside the composition. Neither the folder nor the page may lead elsewhere,
// including when a link has taken its place since the version we are restoring.
function pagePath(p: Project, file: string) {
  if (!/^pages\/[^./\\][^/\\]*\.html$/.test(file)) return false;
  const dir = fs.lstatSync(path.join(p.dir, 'pages'), { throwIfNoEntry: false });
  if (!dir) return true;
  if (!dir.isDirectory()) return false;
  const page = fs.lstatSync(path.join(p.dir, file), { throwIfNoEntry: false });
  return !page || page.isFile();
}

/** The project's compositions written in TSX (any .tsx under compositions/, as core/tsx-tree.ts isTsxPath names them) and
 * each one's graph.json. */
function tsxFiles(p: Project): string[] {
  const root = path.join(p.dir, 'compositions');
  if (!fs.existsSync(root)) return [];
  return (fs.readdirSync(root, { recursive: true }) as string[])
    .map((f) => `compositions/${f.split(path.sep).join('/')}`)
    .filter((f) => (isTsxPath(f) || (f.endsWith('.graph.json') && f.includes('/', 'compositions/'.length))) && fs.statSync(path.join(p.dir, f)).isFile());
}

/** The project's own tokens file (moga.json "tokens"), when it lies inside the project. */
function ownTokens(p: Project, there = true): string[] {
  if (!p.config.tokens) return [];
  const rel = path.relative(p.dir, path.resolve(p.dir, p.config.tokens));
  return rel.startsWith('..') || path.isAbsolute(rel) || (there && !fs.existsSync(path.join(p.dir, rel))) ? [] : [rel.split(path.sep).join('/')];
}

const hash = (b: Buffer) => crypto.createHash('sha256').update(b).digest('hex');
function treeNow(p: Project) {
  const tree: Record<string, string> = {};
  const bodies = new Map<string, Buffer>();
  for (const f of tracked(p)) {
    const b = fs.readFileSync(path.join(p.dir, f));
    const h = hash(b);
    tree[f] = h;
    bodies.set(h, b);
  }
  return { tree, bodies };
}

// The log, read once per change of commits.jsonl, with its commits by id.
const memo = fileMemo<{ list: Commit[]; byId: Map<string, Commit> }>();
function log(p: Pick<Project, 'dir'>): { list: Commit[]; byId: Map<string, Commit> } {
  const f = logFile(p);
  return memo(f, [f], () => {
    // each commit is one line ending in a newline; another process may be half way through appending the last, which
    // is not a commit yet (the next change of the file reads it again)
    const lines = fs.existsSync(f) ? fs.readFileSync(f, 'utf8').split('\n').slice(0, -1) : [];
    // a line that is not a commit (an append cut short by a full disk, a crash or a tab ended mid-write, which an older
    // MOGA then appended after) is skipped: one bad line must never make the whole history unreadable
    const list: Commit[] = [];
    for (const l of lines) {
      if (!l) continue;
      try {
        const c = JSON.parse(l);
        if (c && typeof c.id === 'string' && c.tree) list.push(c);
      } catch {
        // not a whole commit
      }
    }
    return { list, byId: new Map(list.map((c) => [c.id, c])) };
  });
}
/** Every commit, oldest first (a new array; the commits in it are shared, never change one). */
export const commits = (p: Project): Commit[] => log(p).list.slice();
export const head = (p: Pick<Project, 'dir'>): Commit | null => log(p).list.at(-1) ?? null;
export function get(p: Project, id: string): Commit {
  const { list, byId } = log(p);
  const c = byId.get(id) ?? list.find((x) => x.id.startsWith(id));
  if (!c) throw new Error(`commit "${id}" not found (history lists them)`);
  return c;
}

const diffTrees = (a: Record<string, string>, b: Record<string, string>): Change[] =>
  [...new Set([...Object.keys(a), ...Object.keys(b)])]
    .sort()
    .filter((f) => a[f] !== b[f])
    .map((f) => ({ path: f, before: a[f] ?? null, after: b[f] ?? null }));

/**
 * Records what changed since the last commit. The first record also records where the project started (op "start"),
 * from `base` when given (the tree before the operation ran). Returns null when nothing changed.
 */
export function record(
  p: Project,
  c: {
    author: Author;
    op: string;
    message: string;
    snapshot?: string;
    undoes?: string;
    redoes?: string;
    reverts?: string;
    feedback?: string[];
    basis?: string[];
    device?: Device;
    synced?: boolean;
    superseded?: Commit['superseded'];
  },
  base?: Record<string, string>,
): Commit | null {
  let last = head(p);
  if (!last && base)
    last = write(p, {
      id: newId(),
      parent: null,
      at: new Date().toISOString(),
      author: { kind: 'person' },
      op: 'start',
      message: '开始记录',
      changes: [],
      tree: base,
    });
  const { tree, bodies } = treeNow(p);
  const changes = diffTrees(last?.tree ?? {}, tree);
  if (!changes.length && !c.snapshot && !c.superseded?.length) return null;
  // a project copied without its history (an example) starts one here
  fs.mkdirSync(path.join(dirOf(p), 'objects'), { recursive: true });
  for (const [h, b] of bodies) putObject(p, h, b);
  // the files and the bodies this commit names are on the disk before it is (the bodies may have been stored before
  // the operation replaced its files, around: their folder is flushed here, once)
  flushFiles(
    p.dir,
    changes.map((ch) => ch.path),
    [path.join(dirOf(p), 'objects')],
  );
  return write(p, { id: newId(), parent: last?.id ?? null, at: new Date().toISOString(), ...c, changes, tree });
}
const newId = () => Date.now().toString(36) + crypto.randomBytes(3).toString('hex');
function write(p: Project, c: Commit): Commit {
  c.device ??= thisDevice();
  fs.mkdirSync(path.join(dirOf(p), 'objects'), { recursive: true });
  dropTornTail(logFile(p));
  const size = fs.statSync(logFile(p), { throwIfNoEntry: false })?.size;
  try {
    // appended by name (the web version mirrors to browser storage what is written through the named calls, web/src/node/fs.ts)
    fs.appendFileSync(logFile(p), JSON.stringify(c) + '\n');
    // and on the disk before the change is answered as done
    const fd = fs.openSync(logFile(p), 'r+');
    try {
      fs.fdatasyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    if (size === undefined) syncFolder(dirOf(p));
  } catch (e) {
    // a commit answered as failed is not in the log: a part of it, or the whole line the disk could not flush, is cut
    // off again, so the operation that answers this error leaves nothing (around puts its files back)
    try {
      if (size === undefined) fs.rmSync(logFile(p), { force: true });
      else fs.truncateSync(logFile(p), size);
    } catch {
      // the next commit cuts a torn line itself (dropTornTail); a whole line left names bodies that were stored, and
      // the files put back read as a change made outside MOGA
    }
    throw e;
  }
  return c;
}
/** A commit is written under the project's lock, so a last line with no newline is not another process still appending
 * but one that ended mid-write (a crash, a full disk, a tab killed): cut it off, or this commit would be glued to it and
 * both lost. */
function dropTornTail(file: string) {
  const size = fs.statSync(file, { throwIfNoEntry: false })?.size ?? 0;
  if (!size) return;
  const fd = fs.openSync(file, 'r+');
  try {
    const last = Buffer.alloc(1);
    fs.readSync(fd, last, 0, 1, size - 1);
    if (last[0] === 0x0a) return;
    // look back for the last newline, a block at a time
    let end = size;
    const block = Buffer.alloc(64 * 1024);
    for (;;) {
      const from = Math.max(0, end - block.length);
      const n = fs.readSync(fd, block, 0, end - from, from);
      const at = block.subarray(0, n).lastIndexOf(0x0a);
      if (at >= 0) return fs.ftruncateSync(fd, from + at + 1);
      if (!from) return fs.ftruncateSync(fd, 0);
      end = from;
    }
  } finally {
    fs.closeSync(fd);
  }
}

// ---- one change at a time: conversations run their operations in processes of their own (each its MCP server), and
// a change reads the files, edits them and records the commit; two at once would each write over the other's
const holding = new AsyncLocalStorage<string>();
/** How often a held lock says it is still held, and how long without that before a waiter takes it as left behind (its
 * process ended). A change may take longer than the second (a site opened, a package fetched): only a lock that stopped
 * beating is broken, never one whose change is still going; and one whose process is still running only after hardMs. */
export const lockTiming = { beatMs: 5_000, staleMs: 30_000, hardMs: 10 * 60_000 };
/** Runs fn while no other process (or call) changes this project: a lock directory beside the history, taken by
 * mkdir (atomic), waited for, and broken when left behind (no beat for lockTiming.staleMs). A call inside one already holding it
 * runs. */
export function exclusive<T>(p: Project, fn: () => T | Promise<T>): Promise<T> {
  return exclusiveDir(p.dir, fn);
}
/** The first operation after a crash can be a read or save that otherwise takes no lock. */
export async function recoverIfPending(dir: string) {
  if (hasPending(dir)) await exclusiveDir(dir, () => undefined);
}

/** `exclusiveDir` for work that only follows changes (live sync): a timer or a callback set while a change ran carries
 * that change's hold on the lock, and would run inside it, seeing its files half written. This waits for the change to
 * end instead, and what it writes is not kept as that change's (around's beforeReplace). */
export function exclusiveAfter<T>(projectDir: string, fn: () => T | Promise<T>): Promise<T> {
  return holding.exit(() => beforeReplace.exit(() => exclusiveDir(projectDir, fn)));
}
/** `exclusive` by the project's folder, for a write that has no Project at hand (an agent's own file tools). */
export async function exclusiveDir<T>(projectDir: string, fn: () => T | Promise<T>): Promise<T> {
  if (holding.getStore() === projectDir) return fn();
  const dir = path.join(projectDir, 'history');
  const lock = path.join(dir, 'lock');
  fs.mkdirSync(dir, { recursive: true });
  const me: Owner = { pid: process.pid, token: crypto.randomBytes(6).toString('hex'), host: hostName(), machine: machineId() };
  for (let k = 0; ; k++) {
    try {
      fs.mkdirSync(lock);
      fs.writeFileSync(path.join(lock, 'owner'), JSON.stringify(me));
      break;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e;
      breakIfLeft(lock);
      await new Promise((ok) => setTimeout(ok, Math.min(5 + k * 5, 50)));
    }
  }
  const beat = setInterval(() => {
    try {
      if (ownerOf(lock)?.token !== me.token) return;
      const now = new Date();
      fs.utimesSync(lock, now, now);
    } catch {
      // released meanwhile
    }
  }, lockTiming.beatMs);
  // the tab's timers are numbers, with no unref
  beat.unref?.();
  try {
    recoverPlan(projectDir, () => head({ dir: projectDir }));
    sweepTemps(projectDir);
    return await holding.run(projectDir, () => guarded(projectDir, fn));
  } finally {
    clearInterval(beat);
    // only our own: a lock taken as left behind while this change ran (its process stalled past staleMs) is the next
    // holder's now, and removing it would let a third change in beside that one
    if (ownerOf(lock)?.token === me.token) fs.rmSync(lock, { recursive: true, force: true });
    // every change ends here, whichever process made it: live sync looks at the files now (ops/write-signal.ts)
    signalWrite(projectDir);
  }
}
/** The projects this process has swept already. */
const swept = new Set<string>();
/** Removes, once per process and project, the bodies killed writes left beside the project's files and in history's
 * store (ATOMIC_TEMP), a minute old or more: a write in progress renames its own within milliseconds. Under the lock,
 * and not where only this computer's tools live. */
function sweepTemps(projectDir: string) {
  if (swept.has(projectDir)) return;
  swept.add(projectDir);
  const old = Date.now() - 60_000;
  const walk = (d: string) => {
    let list: fs.Dirent[];
    try {
      list = fs.readdirSync(d, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of list) {
      const abs = path.join(d, e.name);
      if (e.isDirectory()) {
        if (e.name !== 'node_modules' && e.name !== '.git' && !(d === projectDir && e.name === 'out')) walk(abs);
      } else if (e.isFile() && ATOMIC_TEMP.test(e.name))
        try {
          if (fs.statSync(abs).mtimeMs < old) fs.rmSync(abs, { force: true });
        } catch {
          // gone meanwhile
        }
    }
  };
  walk(projectDir);
}
/** Who holds a lock: its process, the computer it runs on (a project in a shared folder is locked from several), and a
 * token of that one hold. The computer is its MOGA home's lasting random id (ops/device.ts): a host name is shared by
 * WSL and the Windows it runs in, by cloned machines and by two Macs both called "MacBook-Pro" on one shared folder,
 * whose pids mean nothing to each other. Its name is kept for an older MOGA, which wrote a host and no machine, or
 * neither. */
type Owner = { pid: number; token: string; host?: string; machine?: string };
/** This MOGA home's id; empty where there is none. */
function machineId(): string {
  try {
    return thisDevice().id;
  } catch {
    return '';
  }
}
/** This computer's name; empty where there is none (the browser). */
function hostName(): string {
  try {
    return os.hostname();
  } catch {
    return '';
  }
}
function ownerOf(lock: string): Owner | null {
  try {
    return JSON.parse(fs.readFileSync(path.join(lock, 'owner'), 'utf8')) as Owner;
  } catch {
    // none yet (made a moment ago, or by an older MOGA), or released
    return null;
  }
}
/** Whether a process on this computer is still running; unknown (the browser has no processes) counts as running. */
function running(pid: number): boolean {
  if (typeof process.kill !== 'function' || !pid) return true;
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === 'EPERM';
  }
}
/** Breaks a lock left behind: at once when its process, on this computer, is not running; with no beat for staleMs
 * when it named no computer and its process is gone; or with no beat for hardMs whatever (a process that stopped
 * answering, or one of another computer's syncing the folder, whose pid means nothing here). A process that is still
 * running but whose beat stalled (a long synchronous step, a long GC pause) keeps its lock until hardMs. The lock is renamed aside before it
 * is removed, so of two waiters that both found it left only one breaks it, and one that lost the race finds a new
 * holder's lock and puts it back. */
function breakIfLeft(lock: string) {
  try {
    const idle = Date.now() - fs.statSync(lock).mtimeMs;
    const owner = ownerOf(lock);
    // a process of this computer that is no longer running holds nothing: its lock is taken once it has missed two
    // beats, not after staleMs (#2046). Another computer's (a shared folder), or one that named no computer, is judged
    // by its beat alone. The missed beats guard a machine copied with its MOGA home (a cloned VM), whose id is this
    // one's: a lock still beating is never taken on its pid.
    const here = owner?.machine ? owner.machine === machineId() : !!owner?.host && owner.host === hostName();
    const gone = here && idle > 2 * lockTiming.beatMs && owner!.pid !== process.pid && !running(owner!.pid);
    if (!gone && idle <= lockTiming.staleMs) return;
    const elsewhere = owner?.machine ? !here : !!owner?.host && owner.host !== hostName();
    if (!gone && idle <= lockTiming.hardMs && owner && (elsewhere || (owner.pid !== process.pid && running(owner.pid)))) return;
    const aside = `${lock}.left-${crypto.randomBytes(4).toString('hex')}`;
    fs.renameSync(lock, aside);
    if (ownerOf(aside)?.token !== owner?.token) {
      // taken anew between the look and the rename: give it back
      try {
        fs.renameSync(aside, lock);
        return;
      } catch {
        // a third has taken the place; that one's holder lost nothing it can still use
      }
    }
    fs.rmSync(aside, { recursive: true, force: true });
  } catch {
    // released meanwhile, or another waiter broke it first
  }
}

/**
 * Wraps one operation that changes the project: an edit made outside MOGA since the last commit is recorded first (as
 * the person), then the operation's own change is recorded under its author.
 */
export async function around<T>(
  p: Project,
  c: { author: Author; op: string; message: string; feedback?: string[]; basis?: string[] },
  run: () => T | Promise<T>,
): Promise<T> {
  const base = treeNow(p);
  // the very first change in a project: what was there before is where history starts
  if (!head(p)) {
    fs.mkdirSync(path.join(dirOf(p), 'objects'), { recursive: true });
    for (const [h, b] of base.bodies) putObject(p, h, b);
  } else record(p, outsideOf(c.author));
  // a body the operation writes beside a file goes to the store before it replaces the file: a full disk there stops
  // the operation with the file as it was (ops/write-atomic.ts beforeReplace). Each file it writes so is noted with
  // what the disk held before and the body it wrote, so a failure puts back this operation's writes and nothing else.
  let unkept = false;
  const wrote = new Map<string, { before: Buffer | null; after: string }>();
  const stored = new Set<string>();
  const keep = (file: string, data: string | Buffer) => {
    const rel = path.relative(p.dir, file).split(path.sep).join('/');
    if (rel.startsWith('../') || path.isAbsolute(rel) || !keeps(p, rel)) return;
    const b = typeof data === 'string' ? Buffer.from(data) : data;
    const h = hash(b);
    // the same body written again in this operation is in the store already
    if (!stored.has(h))
      try {
        fs.mkdirSync(path.join(dirOf(p), 'objects'), { recursive: true });
        putObject(p, h, b);
        stored.add(h);
      } catch (e) {
        unkept = true;
        throw e;
      }
    const w = wrote.get(rel);
    if (w) w.after = h;
    else wrote.set(rel, { before: readOrNull(file), after: h });
  };
  // under the lock nothing of MOGA's wrote beside it, and what changed outside MOGA was recorded first: every change
  // since base is this operation's. An operation that runs without the lock (a conversation's whole turn) shares the
  // project with every other one meanwhile.
  const locked = holding.getStore() === p.dir;
  const undo = (e: unknown) => putBack(p, locked ? base : null, wrote, e);
  let out: T;
  try {
    out = await beforeReplace.run(keep, run);
  } catch (e) {
    // a body the store could not take: what the operation replaced before it goes back
    if (unkept) undo(e);
    throw e;
  }
  try {
    record(p, c, base.tree);
  } catch (e) {
    // the files are in place but their commit is not: an operation that answers an error leaves nothing changed
    undo(e);
    throw e;
  }
  return out;
}
const readOrNull = (file: string): Buffer | null => {
  try {
    return fs.readFileSync(file);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw e;
  }
};

/** Puts back the files an operation changed whose change could not be recorded (#2046). Under the project's lock
 * (base given) that is every change since base, from the bodies in memory and in history's store. Without it, only
 * the files this operation wrote through writeFileAtomic, as they were just before its first write, and only those
 * the disk still holds this operation's body of: another operation's commit, a live sync apply or a person's edit
 * meanwhile is never undone. A file still holding this operation's body that another wrote over in between cannot be
 * told apart and goes back too. When the disk refuses, the error the operation answers says so: those files stay
 * changed, and the next change records them as made outside MOGA (undo takes them back). */
function putBack(
  p: Project,
  base: { tree: Record<string, string>; bodies: Map<string, Buffer> } | null,
  wrote: Map<string, { before: Buffer | null; after: string }>,
  cause: unknown,
) {
  const mine = (f: string) => {
    const w = wrote.get(f);
    if (!w) return true;
    const now = readOrNull(path.join(p.dir, f));
    return !!now && hash(now) === w.after;
  };
  const files = base
    ? diffTrees(base.tree, treeNow(p).tree)
        .map((ch) => ch.path)
        .filter(mine)
    : [...wrote.keys()].filter(mine);
  try {
    for (const f of files) {
      const abs = path.join(p.dir, f);
      const body = base ? (base.tree[f] ? (base.bodies.get(base.tree[f]) ?? fs.readFileSync(objFile(p, base.tree[f]))) : null) : wrote.get(f)!.before;
      if (body) writeFileAtomic(abs, body);
      else fs.rmSync(abs, { force: true });
    }
    flushFiles(p.dir, files);
  } catch (e) {
    if (cause instanceof Error)
      cause.message += ` (and ${files.join(', ')} could not be put back as they were: ${(e as Error).message}; undo takes the change back)`;
  }
}

/** Whether history keeps a file at this path (relative): tracked() lists the files there are, this says of one about
 * to be written whether its body belongs in the store. Only when a body is stored depends on it, never what a commit
 * records. */
function keeps(p: Project, f: string): boolean {
  const parts = f.split('/');
  const [top] = parts;
  const one = parts.length === 2;
  if (f === 'moga.json' || f === 'TASTE.md' || ownTokens(p, false).includes(f)) return true;
  if (top === 'compositions') return (one && f.endsWith('.json')) || isTsxPath(f) || (f.endsWith('.graph.json') && f.includes('/', 'compositions/'.length));
  if (top === 'assets' || top === 'locales') return one && f.endsWith('.json');
  if (top === 'pages') return one && f.endsWith('.html') && pagePath(p, f);
  if (top === 'library') return f === 'library/composition-note-addresses.json' || (parts.length === 3 && parts[1] === 'templates' && f.endsWith('.json'));
  if (top === 'lint') return one && (f.endsWith('.ts') || f === 'lint/rules.json');
  if (top === 'skills') return parts.length === 3 && parts[2] === 'SKILL.md';
  if (top === 'components') return !/\/(node_modules|\.[^/]*)(\/|$)/.test(f) && !ATOMIC_TEMP.test(f);
  return false;
}

/**
 * Files changed since the last commit, without an operation: by a person (in an editor), or by an agent with its own
 * tools (Edit, Write, bash): one in a MOGA conversation, whose turn's change it is, or one connected from outside over
 * MCP, which edits a composition as its file (issue #1905) and is its session's change. Either is attributed and
 * undone like one of its operations.
 */
function outsideOf(a?: Author): { author: Author; op: string; message: string } {
  return a?.kind === 'agent' && (a.by || a.session)
    ? { author: a, op: 'files', message: '用自己的工具改了文件' }
    : { author: { kind: 'person' }, op: 'outside', message: '在 MOGA 之外改的' };
}
/** What an agent's turn changed in the project's files with its own tools since its last operation, as its commit.
 * Outside an operation, call it as `settleLocked`. */
export function settle(p: Project, author: Author): Commit | null {
  return head(p) ? record(p, outsideOf(author)) : null;
}

/** What undo would take back and redo put back now. Files changed since the last commit without an operation (by
 * hand, or an agent's own tools) are recorded first by either (checkpoint), so undo takes that change back and there
 * is nothing to redo. */
export function undoState(p: Project) {
  const last = head(p);
  if (last && diffTrees(last.tree, treeNow(p).tree).length)
    return { undo: { id: null, message: '在 MOGA 之外改的', op: 'outside', author: 'person' }, redo: null };
  const { done, undone, remote } = replay(p);
  const brief = (c?: Commit) => (c ? { id: c.id, message: c.message, op: c.op, author: c.author.kind } : null);
  return { undo: brief(next(p, done, remote)?.original), redo: brief(next(p, undone, remote)?.original) };
}

/** The version the project is at now, recorded first if it changed outside MOGA: where a conversation turn starts.
 * Outside an operation, call it as `checkpointLocked`. */
export function checkpoint(p: Project): string {
  const c = record(
    p,
    head(p) ? { author: { kind: 'person' }, op: 'outside', message: '在 MOGA 之外改的' } : { author: { kind: 'person' }, op: 'start', message: '开始记录' },
  );
  return (c ?? head(p))!.id;
}

/** A file as it was in a commit: parsed JSON, or text for TASTE.md. */
export function show(p: Project, id: string, file: string): unknown {
  const h = get(p, id).tree[file];
  if (!h) throw new Error(`"${file}" is not in commit ${id}`);
  return object(p, h, file);
}
// Objects are named by their content's hash, so one read never goes stale: parsed once, then shared (never change one).
const objects = new Map<string, unknown>();
function object(p: Project, h: string, file: string): unknown {
  // the same bytes read as a composition are migrated, as anything else not
  const key = `${objFile(p, h)}:${file.endsWith('.json') ? (file.startsWith('compositions/') ? 'composition' : 'json') : 'text'}`;
  if (objects.has(key)) return objects.get(key);
  const text = fs.readFileSync(objFile(p, h), 'utf8');
  const v = kept(file.endsWith('.json') ? current(file, JSON.parse(text)) : text);
  if (objects.size > 4000) objects.clear();
  objects.set(key, v);
  return v;
}

/** Makes the files match a commit (all tracked files, or only `paths`). The caller records it as a commit. */
export function restore(p: Project, id: string, o: { before?: boolean; paths?: string[] } = {}) {
  const c = get(p, id);
  const to = o.before ? (c.parent ? get(p, c.parent).tree : {}) : c.tree;
  const now = treeNow(p).tree;
  const files = o.paths ?? [...new Set([...Object.keys(now), ...Object.keys(to)])];
  const done: string[] = [];
  for (const f of files) if (f.startsWith('pages/') && !pagePath(p, f)) throw new Error(`cannot restore page: ${f}`);
  for (const f of files) {
    if (now[f] === to[f]) continue;
    const abs = path.join(p.dir, f);
    if (to[f]) {
      fs.mkdirSync(path.dirname(abs), { recursive: true });
      // comments outlive versions: a composition goes back, its notes (threads, reviews, what is kept) stay as they are
      if (f.startsWith('compositions/') && f.endsWith('.json') && now[f]) {
        const doc = JSON.parse(fs.readFileSync(objFile(p, to[f]), 'utf8'));
        const { notes } = JSON.parse(fs.readFileSync(abs, 'utf8'));
        fs.writeFileSync(abs, JSON.stringify({ ...doc, ...(notes ? { notes } : {}) }, null, 2) + '\n');
      } else fs.copyFileSync(objFile(p, to[f]), abs);
    } else fs.rmSync(abs, { force: true });
    done.push(f);
  }
  return { to: o.before ? c.parent : c.id, files: done };
}

// The original change names the step. Each time it crosses the stacks, only what actually changed crosses with it.
type RemoteChange = Change | { path: string; field: NonNullable<Commit['superseded']>[number] };
type Step = { original: Commit; latest: Commit; since: number };

/** MOGA's own migrations of a project's files (JSON to TSX, inline compositions to files): a floor for undo, as the
 * project's start is. Undoing one put the old format back, which the Studio migrated again, and a few quick undos took
 * the project back to JSON (#1804). */
const MIGRATIONS = new Set(['convert_project', 'separate_compositions']);

function replay(p: Project) {
  const device = thisDevice().id;
  const done: Step[] = [];
  const undone: Step[] = [];
  const remote: RemoteChange[] = [];
  for (const c of commits(p)) {
    if (c.synced || (c.device && c.device.id !== device)) {
      remote.push(...c.changes);
      for (const field of c.superseded ?? []) remote.push({ path: field.file, field });
      continue;
    }
    const since = remote.length;
    if (c.undoes || c.redoes) {
      const [from, to] = c.undoes ? [done, undone] : [undone, done];
      const i = from.findLastIndex((s) => s.original.id === (c.undoes ?? c.redoes));
      if (i < 0) continue;
      to.push({ original: from[i].original, latest: c, since });
      // Entries passed over on the way to this one had nothing left to take back.
      from.length = i;
    } else if (MIGRATIONS.has(c.op)) {
      // the project's files are a new format from here on: nothing before can come back, nor the migration itself
      done.length = 0;
      undone.length = 0;
    } else if (c.op !== 'start' && c.changes.length) {
      done.push({ original: c, latest: c, since });
      undone.length = 0;
    }
  }
  return { done, undone, remote };
}

export function stacks(p: Project): { done: Commit[]; undone: Commit[] } {
  const { done, undone, remote } = replay(p);
  const available = (steps: Step[]) => {
    const top = next(p, steps, remote);
    return top ? steps.slice(0, top.index + 1).map((s) => s.original) : [];
  };
  return { done: available(done), undone: available(undone) };
}

// An order is independent of the elements' attributes. Replacing a parent, or changing a child of something
// we would replace whole, does conflict. Check every intervening remote edit, even one back to an earlier value.
function overlaps(a: Patch, b: Patch | NonNullable<Commit['superseded']>[number]) {
  const [short, long] = a.path.length <= b.path.length ? [a, b] : [b, a];
  if (!short.path.every((k, i) => long.path[i] === k)) return false;
  if ('curve' in b && independentCurves(a, b)) return false;
  return !('order' in short) || short.path.length === long.path.length;
}

function inverse(p: Project, ch: Change, later: RemoteChange[]): string | Buffer | null | undefined {
  const file = ch.path;
  const now = head(p)!.tree[file] ?? null;
  if (!later.length && now === ch.after) return ch.before ? fs.readFileSync(objFile(p, ch.before)) : null;
  // A file added, removed, replaced, or no longer readable as a document cannot go back whole over another edit.
  if (!now || !ch.before || !ch.after || !(file.endsWith('.json') || isTsxPath(file))) return;
  const read = (h: string, migrateOld = false) => {
    const v = parseFile(file, fs.readFileSync(objFile(p, h), 'utf8'));
    if (isTsxPath(file) ? !isTree(v) : typeof v === 'string') return undefined;
    return migrateOld ? current(file, v) : v;
  };
  const here = read(now);
  // A first edit may also have upgraded the composition. Compare its old properties in the current file's format.
  const upgraded = !!here && typeof here === 'object' && 'elements' in here;
  const before = read(ch.before, upgraded);
  const after = read(ch.after, upgraded);
  if (here === undefined || before === undefined || after === undefined) return;
  const order = (v: unknown) => Array.isArray(v) && v.map((x) => x?.id ?? '@' + x?.prop);
  let patches = changesBetween(file, after, before).filter((c) => {
    const actual = valueAt(here, c.path);
    const expected = valueAt(after, c.path);
    return 'order' in c ? same(order(actual), order(expected)) : same(actual, expected) || mergedCurve(c, actual) !== undefined;
  });
  for (const other of later) {
    if ('field' in other) {
      patches = patches.filter((c) => !overlaps(c, other.field));
      continue;
    }
    if (!other.before || !other.after || !patches.length) return;
    const a = read(other.before, upgraded);
    const b = read(other.after, upgraded);
    if (a === undefined || b === undefined) return;
    const touched = changesBetween(file, a, b);
    patches = patches.filter((c) => !touched.some((d) => overlaps(c, d)));
  }
  const files = { [file]: structuredClone(here) };
  applyAll(files, patches);
  if (same(files[file], here)) return;
  const text = formatFile(file, files[file]);
  if (same(parseFile(file, text), files[file])) return text;
}

/** Work out every file before writing any. The preview and the operation skip the same superseded steps. */
function next(p: Project, stack: Step[], remote: RemoteChange[]) {
  for (let i = stack.length - 1; i >= 0; i--) {
    const { original, latest, since } = stack[i];
    const plan: Write[] = [];
    for (const ch of latest.changes) {
      const later = remote.slice(since).filter((c) => c.path === ch.path);
      const text = inverse(p, ch, later);
      if (text !== undefined && ch.path.startsWith('pages/') && !pagePath(p, ch.path)) throw new Error(`cannot restore page: ${ch.path}`);
      if (text !== undefined) plan.push({ file: ch.path, text });
    }
    if (plan.length) return { original, plan, index: i };
  }
}

function take(p: Project, author: Author, op: 'undo' | 'redo') {
  checkpoint(p);
  const { done, undone, remote } = replay(p);
  const step = next(p, op === 'undo' ? done : undone, remote);
  if (!step) throw new Error(`nothing to ${op}`);
  const { original, plan } = step;
  const action = op === 'undo' ? { message: `撤回：${original.message}`, undoes: original.id } : { message: `重做：${original.message}`, redoes: original.id };
  return applyPlan(
    p.dir,
    () => head(p),
    plan,
    () => {
      const result = record(p, { author, op, ...action });
      if (!result) throw new Error(`nothing to ${op}`);
      return result;
    },
  );
}

export const undo = (p: Project, author: Author): Commit => take(p, author, 'undo');
export const redo = (p: Project, author: Author): Commit => take(p, author, 'redo');

export type FieldChange = { path: string; before?: unknown; after?: unknown };
/** What changed inside a JSON document, field by field (arrays of items with ids are matched by id). */
export function fieldDiff(a: unknown, b: unknown, at = ''): FieldChange[] {
  if (JSON.stringify(a) === JSON.stringify(b)) return [];
  const obj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x);
  const byId = (x: unknown): x is { id: string }[] => Array.isArray(x) && x.every((y) => obj(y) && typeof y.id === 'string');
  if (byId(a) && byId(b)) {
    const ids = [...new Set([...a.map((x) => x.id), ...b.map((x) => x.id)])];
    return ids.flatMap((id) =>
      fieldDiff(
        a.find((x) => x.id === id),
        b.find((x) => x.id === id),
        `${at}/${id}`,
      ),
    );
  }
  if (obj(a) && obj(b)) return [...new Set([...Object.keys(a), ...Object.keys(b)])].flatMap((k) => fieldDiff(a[k], b[k], `${at}/${k}`));
  return [{ path: at || '/', ...(a === undefined ? {} : { before: a }), ...(b === undefined ? {} : { after: b }) }];
}

/** What changed between two commits (`to` defaults to now), file by file, and field by field for JSON. */
export function diff(p: Project, from: string, to?: string, file?: string) {
  const a = get(p, from).tree;
  const b = to ? get(p, to).tree : treeNow(p).tree;
  const read = (h: string | undefined, f: string) => {
    if (!h) return undefined;
    const text = fs.existsSync(objFile(p, h)) ? fs.readFileSync(objFile(p, h), 'utf8') : fs.readFileSync(path.join(p.dir, f), 'utf8');
    return f.endsWith('.json') ? current(f, JSON.parse(text)) : isTsxPath(f) ? parseFile(f, text) : text;
  };
  // a TSX composition that parses on both sides changes element by element (children by id, attributes by name)
  const fields = (path: string, before?: string | null, after?: string | null) => {
    if (path.endsWith('.json')) return fieldDiff(read(before ?? undefined, path), read(after ?? undefined, path));
    if (!isTsxPath(path)) return [];
    const x = read(before ?? undefined, path);
    const y = read(after ?? undefined, path);
    return (x === undefined || isTree(x)) && (y === undefined || isTree(y)) ? fieldDiff(x, y) : [];
  };
  return {
    from,
    to: to ?? 'now',
    files: diffTrees(a, b)
      .filter((c) => !file || c.path === file)
      .map((c) => ({
        path: c.path,
        status: !c.before ? 'added' : !c.after ? 'removed' : 'changed',
        changes: fields(c.path, c.before, c.after),
      })),
  };
}

/**
 * `checkpoint` and `settle` for a conversation turn, which runs outside any operation: under the project's lock. Both
 * record whatever changed since the last commit, so run unlocked they could take another process's change half way
 * (its files written, its commit not yet: an assignment's MCP server editing beside this one) as made outside MOGA or
 * as this agent's own, and that change's own commit would then find nothing left to record.
 */
export const checkpointLocked = (p: Project): Promise<string> => exclusive(p, () => checkpoint(p));
export const settleLocked = (p: Project, author: Author): Promise<Commit | null> => exclusive(p, () => settle(p, author));
