// How much memory MOGA may take on this device, and how many drawing pages that leaves room for. The budget is for all
// of MOGA: the cap a person set (Settings, kept in the MOGA home's settings.json `memory`, in GiB), else half of this
// machine's memory (in a browser, what it says it has: navigator.deviceMemory, at most 8). The Studio's own window
// keeps UI_GIB of it, so editing never waits on a bake; the rest goes to drawing pages, at what each kind costs:
// - a page of a render or a desktop bake (headless Chromium): the engine and browser about 0.7 GB, each page 0.1-0.15
//   GB more at 1080p (measured in the cloud: 3 pages 1.1 GB, 1 page 0.85 GB, on four example projects);
// - a stage of the web version's bake (a canvas and a video encoder each): 1-1.5 GB (measured in Chrome on a Mac mini:
//   2, 3 and 4 stages 5.7, 7-8 and 8-9 GB; on a MacBook Air with 8 GB a third stage made it slower);
// - a view of the Mac's capture (native/moga-capture, a WKWebView painting the stage): about 1.25 GB each (measured on
//   a Mac with frame preview on: 2-10 GB for 2-8 views).
// Within one MOGA process every page and view draws from one pool of this budget (ops/memory-lease.ts), so a render, a
// bake and the capture running at once share it instead of each counting on all of it.
// What a page takes moves with the pictures, videos and size of a film, so while a job runs, every page past its first
// also waits whenever the device itself runs short (roomFor), and the job goes on with one page until memory is back.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { home } from './projects.ts';
import { writeFileAtomic } from './write-atomic.ts';

/** GiB a person may give MOGA (Settings' choices); 0 is automatic. */
export const MEMORY_CAPS: readonly number[] = [0, 2, 4, 8, 16];
/** GiB the Studio's window keeps out of the budget, so the interface stays quick while drawing runs. */
export const UI_GIB = 1.5;
/** What drawing takes, in GiB: once for the engine and browser, then for each page (a little over what was measured). */
export const COST = { page: { base: 0.75, each: 0.2 }, stage: { base: 0, each: 1.25 }, view: { base: 0, each: 1.25 } } as const;
export type PageKind = keyof typeof COST;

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

/** The bytes the stage may hold of decoded preview frames (runtime/preview-frames.ts, the RAM ring of the frame
 * preview): as WeftCut's frame cache, an eighth of the budget, at least 128 MiB and at most 512 MiB. Part of the Studio's
 * own share (UI_GIB), so a smaller cap in Settings shrinks it with everything else. The stage asks its server
 * (ops/stage-server.ts /memory) and halves it again after its page was ended while playing (runtime/frame-budget.ts). */
export const stageFrameBytes = (budget = memoryBudget()): number => Math.round(Math.min(512, Math.max(128, (budget * 1024) / 8)) * 2 ** 20);

/** How many drawing pages of a kind may run at once, up to `want`: as many as the budget holds past the Studio's share
 * and the engine's, at least one. */
export const pagesFor = (want: number, kind: PageKind = 'page', budget = memoryBudget()): number =>
  Math.max(1, Math.min(want, Math.floor((budget - UI_GIB - COST[kind].base) / COST[kind].each)));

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

/** GiB of free memory a device keeps before a job's extra pages pause: the Studio's share, or a tenth of the machine. */
export const reserveGiB = (): number => Math.max(UI_GIB, machineGiB() / 10);

/** Waits while the device is short of memory, for any page but a job's first (`page` 0 always goes on), at most
 * `most` ms: a page that has taken a frame hands it on late rather than never. */
export async function roomFor(page: number, most = 20_000): Promise<void> {
  for (const until = Date.now() + most; page > 0 && Date.now() < until;) {
    const gib = availableGiB();
    if (gib === undefined || gib >= reserveGiB()) return;
    await new Promise((r) => setTimeout(r, 500));
  }
}

/** What the budget is and what it allows, for Settings and the CLI. */
export const memoryState = () => {
  const budget = memoryBudget();
  return {
    cap: memoryCap(),
    machine: Math.round(machineGiB()),
    budget: Math.round(budget * 10) / 10,
    render_workers: pagesFor(3, 'page', budget),
    bake_pages: pagesFor(4, 'page', budget),
    web_bake_stages: pagesFor(2, 'stage', budget),
    available: availableGiB() === undefined ? undefined : Math.round(availableGiB()! * 10) / 10,
    reserve: Math.round(reserveGiB() * 10) / 10,
  };
};
