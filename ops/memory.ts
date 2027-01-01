// How much memory MOGA may take on this device. The budget is for all of MOGA: the cap a person set (Settings, kept in the
// MOGA home's settings.json `memory`, in GiB), else half of this machine's memory (in a browser, what it says it has:
// navigator.deviceMemory, at most 8). The Studio's own window keeps UI_GIB of it, so editing never waits on a bake; the
// rest is lent to the engines and to the work beside them. Within one MOGA process that work borrows from one pool
// (ops/memory-pool.ts); across the device's MOGA processes, each pool is the budget less what the others hold
// (ops/memory-ledger.ts). Nothing is lent while the device itself runs short (deviceShort).
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { home } from './home.ts';
import { writeFileAtomic } from './write-atomic.ts';

/** GiB a person may give MOGA (Settings' choices); 0 is automatic. */
export const MEMORY_CAPS: readonly number[] = [0, 2, 4, 8, 16];
/** GiB the Studio's window keeps out of the budget, so the interface stays quick while drawing runs. */
export const UI_GIB = 1.5;
export const MIB_PER_GIB = 1024;
/** What `now` borrowings may take past the pool, in GiB: enough for a panel or two to open under a person's hand. */
export const NOW_RESERVE_GIB = 0.25;
const file = () => path.join(home(), 'settings.json');
/** What a person set for the whole device, in the MOGA home. */
export const readSettings = (): { memory?: number; videoMemory?: number } => {
  try {
    return JSON.parse(fs.readFileSync(file(), 'utf8'));
  } catch {
    return {};
  }
};

/** The cap a person set, in GiB; 0 when MOGA decides. */
export const memoryCap = (): number => {
  const m = Number(readSettings().memory);
  return m > 0 ? m : 0;
};

/** Writes one of those settings and keeps the others; undefined takes it out. */
export function writeSetting(name: 'memory' | 'videoMemory', value: number | undefined): void {
  fs.mkdirSync(home(), { recursive: true });
  writeFileAtomic(file(), JSON.stringify({ ...readSettings(), [name]: value }, null, 2) + '\n');
}

/** Sets the cap (GiB; 0: MOGA decides). */
export function setMemoryCap(gib: number): number {
  const m = gib > 0 ? gib : 0;
  writeSetting('memory', m || undefined);
  return m;
}

/** This machine's memory, in GiB. */
export const machineGiB = (): number => {
  try {
    const b = os.totalmem();
    if (b > 0) return b / 2 ** 30;
  } catch {}
  return 8;
};

/** The GiB MOGA's drawing may take: the person's cap, else half of the machine's. */
export const memoryBudget = (): number => memoryCap() || machineGiB() / 2;

/** GiB this device has free right now (memory the system can hand out without swapping), or undefined where it can't
 * say. macOS counts what it would free under pressure (kern.memorystatus_level, a percent), not just free pages. */
let seen = { at: 0, gib: undefined as number | undefined };
export function availableGiB(): number | undefined {
  if (Date.now() - seen.at < 1000) return seen.gib;
  let gib: number | undefined;
  try {
    if (process.platform === 'linux') {
      const kb = /MemAvailable:\s+(\d+)/.exec(fs.readFileSync('/proc/meminfo', 'utf8'))?.[1];
      gib = kb ? Number(kb) / 2 ** 20 : undefined;
    } else if (process.platform === 'darwin') {
      const pct = Number(execFileSync('sysctl', ['-n', 'kern.memorystatus_level'], { encoding: 'utf8', timeout: 500 }).trim());
      gib = pct > 0 ? (machineGiB() * pct) / 100 : undefined;
    } else if (process.platform === 'win32') gib = os.freemem() / 2 ** 30;
  } catch {}
  seen = { at: Date.now(), gib };
  return gib;
}

/** GiB of free memory a device keeps before anything more is lent: the Studio's share, or a tenth of the machine. */
export const reserveGiB = (): number => Math.max(UI_GIB, machineGiB() / 10);

/** Whether lending `gib` more would leave the device less than it keeps free. Nothing MOGA gives back need change that:
 * other programs may hold the rest. */
export function deviceShort(gib: number): boolean {
  const free = availableGiB();
  return free !== undefined && free < reserveGiB() + gib;
}

/** What the budget is and what the device has free, for Settings and the CLI. */
export const memoryState = () => {
  const budget = memoryBudget();
  return {
    cap: memoryCap(),
    machine: Math.round(machineGiB()),
    budget: Math.round(budget * 10) / 10,
    available: availableGiB() === undefined ? undefined : Math.round(availableGiB()! * 10) / 10,
    reserve: Math.round(reserveGiB() * 10) / 10,
  };
};
