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
// - A file whose process is gone is removed by whoever reads it next; a stale live report still constrains admission.
// - Only display and core counts use the one-second cache. Admission also counts provisional claims.
import fs from 'node:fs';
import path from 'node:path';
import { UI_GIB } from './memory.ts';
import { home } from './home.ts';
import { writeFileAtomic } from './write-atomic.ts';

/** Display omits holdings older than this: every live process rewrites its file when it takes or gives back. */
export const STALE_MS = 6 * 60 * 60_000;
const READ_MS = 1000;

/** `later`: MiB of `mib` held for later work, given back when asked (the engine's ledger writes it). `cores`: the
 * threads its heavy work runs on now (ops/cores.ts). */
export type Holding = { covered?: string[]; uncovered?: number; pid: number; mib: number; later?: number; cores?: number; what: string; at: number };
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
    return (e as NodeJS.ErrnoException).code !== 'ESRCH';
  }
};

// A claim stays visible from before validation until release. Its immutable name carries the amount so
// even a writer stopped immediately after creation is counted. A delayed cleanup cannot unlink a new claim.
const claimName = /^(\d+)\.(\d+)\.([a-f0-9-]+)\.claim$/;
const active = new Set<string>();
const started = Date.now() - (process.uptime?.() ?? 0) * 1000;
function publish(amount: number, prefix = '') {
  fs.mkdirSync(dir(), { recursive: true });
  const file = path.join(dir(), `${process.pid}.${amount}.${prefix}${crypto.randomUUID()}.claim`);
  fs.writeFileSync(file, '', { flag: 'wx' });
  active.add(file);
  return file;
}
function withdraw(file: string) {
  try {
    fs.rmSync(file, { force: true });
    active.delete(file);
  } catch {
    // Keep counting it conservatively. Exit retries, then another process can reclaim it.
  }
}

/** Publish before taking a fresh snapshot. Two competing claims can both withdraw, never both
 * spend the same balance: the last to publish sees every earlier claim still in use. */
export function claimMiB(amount: number, room: number): (() => void) | undefined {
  if (!Number.isSafeInteger(amount) || amount <= 0 || !(amount <= room)) return;
  let file: string | undefined;
  try {
    const name = publish(amount);
    file = name;
    if (amount + countedMiB(scan(Date.now(), true)) <= room) return () => withdraw(name);
  } catch {
    // Cannot establish a claim or see the other claims. Refuse this borrowing.
  }
  if (file) withdraw(file);
}

/** Reports remain compatible with engine and older Node readers. Only admission needs pending claims. */
export function others(now = Date.now()): Holding[] {
  return scan(now, false);
}

function scan(now: number, admission: boolean): Holding[] {
  const claims = new Map<string, Holding & { files: Map<string, number> }>();
  let names: string[];
  try {
    names = fs.readdirSync(dir());
  } catch (error) {
    if (admission) throw error;
    return [];
  }
  const out: Holding[] = [];
  for (const name of names) {
    const claim = claimName.exec(name);
    if (claim) {
      const pid = Number(claim[1]);
      const file = path.join(dir(), name);
      if (active.has(file)) continue;
      if (pid === process.pid) {
        // Another isolate in this process can own a claim too. Only reap one older than the process.
        try {
          if (fs.statSync(file).mtimeMs + 2000 < started) {
            withdraw(file);
            continue;
          }
        } catch {
          // Count it if unsure.
        }
      } else if (!alive(pid)) {
        withdraw(file);
        continue;
      }
      if (admission) {
        // Native claims start with a single hex digit and a dash. Node writes UUIDs.
        const what = claim[3].startsWith('a-') ? WINDOW : claim[3].startsWith('e-') ? 'engine' : 'node';
        const key = pid + ':' + what;
        const total = claims.get(key) ?? { pid, what, mib: 0, at: now, files: new Map<string, number>() };
        total.files.set(name, Number(claim[2]));
        total.mib += Number(claim[2]);
        claims.set(key, total);
      }
      continue;
    }
    const pid = Number(/^(\d+)\.json$/.exec(name)?.[1]);
    if (!pid || pid === process.pid) continue;
    const file = path.join(dir(), name);
    if (!alive(pid)) {
      withdraw(file);
      continue;
    }
    try {
      const h = JSON.parse(fs.readFileSync(file, 'utf8')) as Holding;
      if (admission && (!Number.isSafeInteger(h.mib) || h.mib < 0 || !Number.isFinite(h.at))) throw Error('invalid holding');
      if ((h.mib > 0 || (h.cores ?? 0) > 0) && (admission || now - h.at < STALE_MS)) out.push({ ...h, pid });
    } catch {
      if (admission) throw Error('incomplete memory report');
    }
  }
  // Refuse a torn directory traversal. Nonces are never reused, even on release and immediate re-borrow.
  if (admission) {
    if ([...active].some((file) => !names.includes(path.basename(file)))) throw Error('memory claim missing');
    const relevant = (list: string[]) =>
      list
        .filter((n) => n.endsWith('.claim') || n.endsWith('.json'))
        .sort()
        .join('\n');
    if (relevant(names) !== relevant(fs.readdirSync(dir()))) throw Error('memory claims changed');
  }
  // A report overlaps only the exact claims it names. A pending claim by the same PID is additional.
  for (const claim of claims.values()) {
    const report = out.find((h) => h.pid === claim.pid && h.what === claim.what);
    if (report) {
      let covered = 0;
      for (const name of new Set(report.covered ?? [])) covered += claim.files.get(name) ?? 0;
      const firm = Math.max(0, report.mib - (report.later ?? 0));
      report.mib = claim.mib + Math.max(firm - covered, report.uncovered ?? 0);
      report.later = 0;
    } else out.push(claim);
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
  let file: string | undefined;
  try {
    if (mib > 0) file = publish(mib);
  } catch {
    /* forced work still appears in the compatibility report */
  }
  return reservation(mib, file);
}

// Emergency pages share one place across processes and isolates. Publish the full
// cost before checking contenders. Crashes leave an ordinary reclaimable claim.
export function reserveFirstPage(mib: number): (() => void) | undefined {
  let file: string | undefined;
  try {
    file = publish(mib, 'f-');
    const contenders = () => fs.readdirSync(dir()).filter((n) => claimName.exec(n)?.[3].startsWith('f-'));
    const alone = () => {
      const names = contenders();
      return names.length === 1 && names[0] === path.basename(file!);
    };
    if (alone() && alone()) return reservation(mib, file);
  } catch {
    // No writable account, no permission to grow.
  }
  if (file) withdraw(file);
}

function reservation(mib: number, file?: string) {
  reserved += mib;
  say();
  let live = true;
  return () => {
    if (!live) return;
    live = false;
    if (file) withdraw(file);
    reserved -= mib;
    say();
  };
}

const mine = { mib: 0, cores: 0, what: 'node' };
let written = '';
let exiting = false;
function say(): void {
  const mib = mine.mib + reserved;
  const covered = [...active].map((f) => path.basename(f));
  const text = mib > 0 || mine.cores > 0 ? JSON.stringify({ ...mine, mib, covered, cores: mine.cores || undefined }) : '';
  if (text === written || exiting) return;
  written = text;
  try {
    if (text) {
      fs.mkdirSync(dir(), { recursive: true });
      const h: Holding = { pid: process.pid, covered, mib, ...(mine.cores ? { cores: mine.cores } : {}), what: mine.what, at: Date.now() };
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
  for (const file of active) withdraw(file);
  try {
    fs.rmSync(own(), { force: true });
  } catch {}
});

/** Forgets the last read (tests). */
export const forgetOthers = () => (seen = { at: 0, mib: 0, cores: 0 });
