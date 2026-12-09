// How much memory MOGA's drawing may take on this device: the pages that paint frames (a render's workers, a bake's
// pages, the web version's bake stages) cost about 1 GiB each at 1080p (measured in Chrome on a Mac mini: 2, 3 and 4
// stages 5.7, 7.1-8.3 and 8.1-8.8 GB), and more of them past two made a bake no faster there, while on a MacBook Air
// with 8 GB a third stage made it slower (out of memory). So how many run at once follows a budget: the cap a person set
// (Settings, kept in the MOGA home's settings.json `memory`, in GiB), else half of this machine's memory (in a browser,
// what it says it has: navigator.deviceMemory, at most 8).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { home } from './projects.ts';
import { writeFileAtomic } from './write-atomic.ts';

/** GiB a person may give MOGA (Settings' choices); 0 is automatic. */
export const MEMORY_CAPS: readonly number[] = [0, 2, 4, 8, 16];
/** GiB one drawing page takes, about: a 1080p stage with its fonts, pictures and paint. */
const PAGE_GIB = 1;
/** GiB kept for the rest of MOGA (the Studio, the engine) before any page is counted. */
const BASE_GIB = 1;

const file = () => path.join(home(), 'settings.json');
const read = (): { memory?: number } => {
  try {
    return JSON.parse(fs.readFileSync(file(), 'utf8'));
  } catch {
    return {};
  }
};

/** The cap a person set, in GiB; 0 when MOGA decides. */
export const memoryCap = (): number => {
  const m = Number(read().memory);
  return m > 0 ? m : 0;
};

/** Sets the cap (GiB; 0: MOGA decides). */
export function setMemoryCap(gib: number): number {
  const m = gib > 0 ? gib : 0;
  fs.mkdirSync(home(), { recursive: true });
  const { memory: _, ...rest } = read() as Record<string, unknown>;
  writeFileAtomic(file(), JSON.stringify(m ? { ...rest, memory: m } : rest, null, 2) + '\n');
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

/** How many drawing pages may run at once, up to `want`: one for each GiB of the budget past MOGA's own, at least one. */
export const pagesFor = (want: number, budget = memoryBudget()): number => Math.max(1, Math.min(want, Math.floor((budget - BASE_GIB) / PAGE_GIB)));

/** What the budget is and what it allows, for Settings and the CLI. */
export const memoryState = () => {
  const budget = memoryBudget();
  return {
    cap: memoryCap(),
    machine: Math.round(machineGiB()),
    budget: Math.round(budget * 10) / 10,
    render_workers: pagesFor(3, budget),
    bake_pages: pagesFor(4, budget),
    web_bake_stages: pagesFor(2, budget),
  };
};
