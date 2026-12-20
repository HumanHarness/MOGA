// What every MOGA process on this device holds of the one memory budget (#2102, docs/decisions/resources.md#device).
// The budget is the device's (ops/memory.ts), but each process kept a pool of all of it (ops/memory-lease.ts): the
// Studio's server, each agent's MCP server and the command line each counted on the whole budget, so a render in one
// and a bake in another could take it twice. Now each process says what it holds in the MOGA home, one file a
// process, and a process's pool is the budget less what the others say they hold.
// - `<home>/memory/<pid>.json`: `{ "pid": 123, "mib": 1946, "what": "node", "at": 1797600000000 }`, written whole
//   (writeFileAtomic) whenever what the process holds changes, and removed as it exits. Any process may write one: the
//   Studio's native process writes its preview's (the engine's ledger, engine/src/memory/device.rs) as `"window"`,
//   with `later`, what it holds for later and gives back. A pool counts the window only past the UI_GIB it keeps for
//   it, and nobody's `later` (countedMiB).
// - A file whose process is gone is removed by whoever reads it next; one not written for STALE_MS counts for nothing
//   (a process whose pid was reused, or that hung).
// - Read at most once a second: a lease asks for it, a page draws for seconds.
import fs from 'node:fs';
import path from 'node:path';
import { UI_GIB } from './memory.ts';
import { home } from './projects.ts';
import { writeFileAtomic } from './write-atomic.ts';

/** A holding older than this is not counted: every live process rewrites its file when it takes or gives back. */
export const STALE_MS = 6 * 60 * 60_000;
const READ_MS = 1000;

/** `later`: MiB of `mib` held for later work, given back when asked (the engine's ledger writes it). `cores`: the
 * threads its heavy work runs on now (ops/cores.ts). */
export type Holding = { pid: number; mib: number; later?: number; cores?: number; what: string; at: number };
/** What the Studio's native process, the window the preview plays in, writes as its `what`. */
export const WINDOW = 'window';

const dir = () => path.join(home(), 'memory');
const own = () => path.join(dir(), `${process.pid}.json`);

const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    // EPERM: alive, another user's
    return (e as NodeJS.ErrnoException).code === 'EPERM';
  }
};

/** What the other live processes on this device hold, each as it last wrote it. */
export function others(now = Date.now()): Holding[] {
  let names: string[];
  try {
    names = fs.readdirSync(dir());
  } catch {
    return [];
  }
  const out: Holding[] = [];
  for (const name of names) {
    const pid = Number(/^(\d+)\.json$/.exec(name)?.[1]);
    if (!pid || pid === process.pid) continue;
    const file = path.join(dir(), name);
    if (!alive(pid)) {
      fs.rmSync(file, { force: true });
      continue;
    }
    try {
      const h = JSON.parse(fs.readFileSync(file, 'utf8')) as Holding;
      if ((h.mib > 0 || (h.cores ?? 0) > 0) && now - h.at < STALE_MS) out.push({ ...h, pid });
    } catch {
      // being written by its process: counted next time
    }
  }
  return out;
}

/** What `holdings` take from this process's pool, in MiB: what each holds less what it holds for later (it gives that
 * back when asked: a pool past it shrinks that process's budget, engine/src/memory/device.rs), and of the Studio's
 * window only what it holds past the UI_GIB every pool keeps for it already. */
export function countedMiB(holdings: readonly Holding[]): number {
  let window = 0;
  let rest = 0;
  for (const h of holdings) {
    const firm = Math.max(0, h.mib - (h.later ?? 0));
    if (h.what === WINDOW) window += firm;
    else rest += firm;
  }
  return rest + Math.max(0, window - UI_GIB * 1024);
}

let seen = { at: 0, mib: 0, cores: 0 };
const read = (now: number) => {
  if (now - seen.at < READ_MS) return seen;
  const all = others(now);
  seen = { at: now, mib: countedMiB(all), cores: all.reduce((n, h) => n + (h.cores ?? 0), 0) };
  return seen;
};
/** MiB the other processes hold that this one's pool counts (countedMiB), read at most once a second. */
export const othersMiB = (now = Date.now()): number => read(now).mib;
/** Threads the other processes' heavy work runs on, read at most once a second. */
export const othersCores = (now = Date.now()): number => read(now).cores;

// Reservations for work that must proceed even when no permits remain. Keep estimates
// separate from pool permits so a later release cannot return permits it never took.
let reserved = 0;
export const reservedMiB = () => reserved;
export function reserveChild(mib: number): () => void {
  reserved += mib;
  say();
  let live = true;
  return () => {
    if (!live) return;
    live = false;
    reserved -= mib;
    say();
  };
}

const mine = { mib: 0, cores: 0, what: 'node' };
let written = '';
let exiting = false;
function say(): void {
  const mib = mine.mib + reserved;
  const text = mib > 0 || mine.cores > 0 ? JSON.stringify({ ...mine, mib, cores: mine.cores || undefined }) : '';
  if (text === written || exiting) return;
  written = text;
  try {
    if (text) {
      fs.mkdirSync(dir(), { recursive: true });
      const h: Holding = { pid: process.pid, mib, ...(mine.cores ? { cores: mine.cores } : {}), what: mine.what, at: Date.now() };
      writeFileAtomic(own(), JSON.stringify(h) + '\n');
    } else fs.rmSync(own(), { force: true });
  } catch {
    // the MOGA home is not writable: this process holds as before, unseen by the others
  }
}
/** Says what this process holds now (MiB); nothing is written when it holds what it last said. */
export function holdingNow(mib: number, what = 'node'): void {
  mine.mib = mib;
  mine.what = what;
  say();
}
/** Says how many threads this process's heavy work runs on now (ops/cores.ts). */
export function coresNow(cores: number): void {
  mine.cores = cores;
  say();
}

process.once('exit', () => {
  exiting = true;
  try {
    fs.rmSync(own(), { force: true });
  } catch {}
});

/** Forgets the last read (tests). */
export const forgetOthers = () => (seen = { at: 0, mib: 0, cores: 0 });
