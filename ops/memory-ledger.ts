// What every MOGA process on this device holds of the one memory budget (#2102, docs/decisions/resources.md#device).
// The budget is the device's (ops/memory.ts), but each process kept a pool of all of it (ops/memory-lease.ts): the
// Studio's server, each agent's MCP server and the command line each counted on the whole budget, so a render in one
// and a bake in another could take it twice. Now each process says what it holds in the MOGA home, one file a
// process, and a process's pool is the budget less what the others say they hold.
// - `<home>/memory/<pid>.json`: `{ "pid": 123, "mib": 1946, "what": "node", "at": 1797600000000 }`, written whole
//   (writeFileAtomic) whenever what the process holds changes, and removed as it exits. Any process may write one: the
//   Studio's native process for its preview (the engine's ledger, #2091) speaks the same format.
// - A file whose process is gone is removed by whoever reads it next; one not written for STALE_MS counts for nothing
//   (a process whose pid was reused, or that hung).
// - Read at most once a second: a lease asks for it, a page draws for seconds.
import fs from 'node:fs';
import path from 'node:path';
import { home } from './projects.ts';
import { writeFileAtomic } from './write-atomic.ts';

/** A holding older than this is not counted: every live process rewrites its file when it takes or gives back. */
export const STALE_MS = 6 * 60 * 60_000;
const READ_MS = 1000;

/** `cores`: the threads its heavy work runs on now (ops/cores.ts). */
export type Holding = { pid: number; mib: number; cores?: number; what: string; at: number };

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

let seen = { at: 0, mib: 0, cores: 0 };
const read = (now: number) => {
  if (now - seen.at < READ_MS) return seen;
  const all = others(now);
  seen = { at: now, mib: all.reduce((n, h) => n + h.mib, 0), cores: all.reduce((n, h) => n + (h.cores ?? 0), 0) };
  return seen;
};
/** MiB the other processes hold, read at most once a second. */
export const othersMiB = (now = Date.now()): number => read(now).mib;
/** Threads the other processes' heavy work runs on, read at most once a second. */
export const othersCores = (now = Date.now()): number => read(now).cores;

const mine = { mib: 0, cores: 0, what: 'node' };
let written = '';
let exiting = false;
function say(): void {
  const text = mine.mib > 0 || mine.cores > 0 ? JSON.stringify({ ...mine, cores: mine.cores || undefined }) : '';
  if (text === written || exiting) return;
  written = text;
  try {
    if (text) {
      fs.mkdirSync(dir(), { recursive: true });
      const h: Holding = { pid: process.pid, mib: mine.mib, ...(mine.cores ? { cores: mine.cores } : {}), what: mine.what, at: Date.now() };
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
