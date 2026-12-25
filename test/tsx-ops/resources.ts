// What the operation monkey (test/tsx-ops-monkey.test.ts) measures of this process (issue 1805): each step's time, CPU
// time, RSS and heap, and what the process holds between walks, so that a walk that keeps something (a cache entry, a
// timer, a listener, a renderer's queue, a frame still being kept, memory) fails the check. All of it is this Node
// process's own: the operations run in it (ops/registry.ts), and nothing a step does runs elsewhere, but for the
// engine processes a still starts, which end with the renderer each walk closes (counted as handles until then).
import { execFileSync } from 'node:child_process';
import { promisify } from 'node:util';
import path from 'node:path';
import v8 from 'node:v8';
import vm from 'node:vm';
import { memoEntries } from '../../ops/memo.ts';
import { proxyQueues } from '../../ops/proxy.ts';
import { keptJobs } from '../../ops/registry/background.ts';
import { keptEngines } from '../../ops/engine-session.ts';
import { poolState } from '../../ops/memory-lease.ts';

const MB = 2 ** 20;
const REPO_DIR = path.resolve(import.meta.dirname, '..', '..') + path.sep;

/** One step as measured: wall time, CPU time (user + system), and the process's memory after it. */
export type StepCost = { ms: number; cpuMs: number; rssMB: number; heapMB: number };
/** The worst steps of some walks, each with what it was (seed, step number, kind, input). */
export type Worst = { ms: StepCost & { what: string }; cpu: StepCost & { what: string }; rssMB: number; heapMB: number; steps: number };
export const noWorst = (): Worst => ({
  ms: { ms: 0, cpuMs: 0, rssMB: 0, heapMB: 0, what: '' },
  cpu: { ms: 0, cpuMs: 0, rssMB: 0, heapMB: 0, what: '' },
  rssMB: 0,
  heapMB: 0,
  steps: 0,
});

/** Measures one step. */
export async function measure<T>(f: () => Promise<T>): Promise<{ cost: StepCost; value?: T; error?: unknown }> {
  const cpu = process.cpuUsage();
  const began = performance.now();
  let value: T | undefined;
  let error: unknown;
  try {
    value = await f();
  } catch (e) {
    error = e;
  }
  const ms = performance.now() - began;
  const used = process.cpuUsage(cpu);
  const mem = process.memoryUsage();
  return { cost: { ms, cpuMs: (used.user + used.system) / 1000, rssMB: mem.rss / MB, heapMB: mem.heapUsed / MB }, value, error };
}
export function worse(w: Worst, c: StepCost, what: string): Worst {
  return {
    ms: c.ms > w.ms.ms ? { ...c, what } : w.ms,
    cpu: c.cpuMs > w.cpu.cpuMs ? { ...c, what } : w.cpu,
    rssMB: Math.max(w.rssMB, c.rssMB),
    heapMB: Math.max(w.heapMB, c.heapMB),
    steps: w.steps + 1,
  };
}
export const merge = (a: Worst, b: Worst): Worst => ({
  ms: b.ms.ms > a.ms.ms ? b.ms : a.ms,
  cpu: b.cpu.cpuMs > a.cpu.cpuMs ? b.cpu : a.cpu,
  rssMB: Math.max(a.rssMB, b.rssMB),
  heapMB: Math.max(a.heapMB, b.heapMB),
  steps: a.steps + b.steps,
});
export const describe = (w: Worst) =>
  `${w.steps} steps; slowest ${w.ms.ms.toFixed(0)} ms (${w.ms.cpuMs.toFixed(0)} ms CPU): ${w.ms.what}; most CPU ${w.cpu.cpuMs.toFixed(0)} ms (${w.cpu.ms.toFixed(0)} ms): ${w.cpu.what}; peak RSS ${w.rssMB.toFixed(0)} MB, heap ${w.heapMB.toFixed(0)} MB`;

// ------------------------------------------------------------------ timers, counted even when unref'd
// process.getActiveResourcesInfo() lists only what keeps the event loop alive, so an unref'd interval left running
// would not show: every timer made through the globals is counted here from when it is made until it is cleared or
// (a timeout) has fired.
const live = new Map<unknown, { id: number; where: string }>();
let made = 0;
/** Where a timer was made: the first frames of its stack outside this file and Node's own. */
const whereMade = () =>
  (new Error().stack ?? '')
    .split('\n')
    .slice(1)
    .filter((l) => !l.includes('resources.ts') && !l.includes('node:'))
    .slice(0, 3)
    .map((l) => l.trim().replace(/^at /, '').replace(REPO_DIR, ''))
    .join(' < ');
let counting = false;
/** Counts the timers made from now on (setTimeout, setInterval, setImmediate) until each is cleared or done. */
export function countTimers() {
  if (counting) return;
  counting = true;
  const g = globalThis as unknown as Record<string, (...a: unknown[]) => unknown>;
  const wrap = (make: string, clear: string, once: boolean) => {
    const make_ = g[make]!;
    const cleared = g[clear]!;
    g[make] = function (this: unknown, f: unknown, ...rest: unknown[]) {
      let t: unknown;
      const fn =
        typeof f === 'function' && once
          ? function (this: unknown, ...a: unknown[]) {
              live.delete(t);
              return (f as (...x: unknown[]) => unknown).apply(this, a);
            }
          : f;
      t = make_.call(this, fn, ...rest);
      live.set(t, { id: ++made, where: whereMade() });
      return t;
    } as never;
    // timers/promises' promisified forms stay the originals
    const custom = (make_ as unknown as Record<symbol, unknown>)[promisify.custom];
    if (custom) Object.defineProperty(g[make]!, promisify.custom, { value: custom });
    g[clear] = function (this: unknown, t: unknown) {
      live.delete(t);
      return cleared.call(this, t);
    } as never;
  };
  wrap('setTimeout', 'clearTimeout', true);
  wrap('setInterval', 'clearInterval', false);
  wrap('setImmediate', 'clearImmediate', true);
}

/** What the process holds: memory after a full collection, its handles by kind, timers, listeners on process, and the
 * entries MOGA's own module-level stores hold (values kept from files, renderers' proxy queues, frames being kept, the
 * drawing memory pool). */
export type Held = {
  heapMB: number;
  /** Memory in use outside the heap's own count: see `inUse`. */
  nativeMB: number;
  externalMB: number;
  handles: Record<string, number>;
  timers: number;
  /** each live timer: when it was made (in order) and where */
  timerList: { id: number; where: string }[];
  listeners: Record<string, number>;
  entries: { memo: number; proxyQueues: number; keptJobs: number; keptEngines: number; poolHeldGiB: number };
};

/** A full collection, twice (a weak reference's target goes on the second). */
export function collect() {
  v8.setFlagsFromString('--expose-gc');
  const gc = vm.runInNewContext('gc') as () => void;
  gc();
  gc();
}

const SIZES: Record<string, number> = { '': 1 / MB, K: 1 / 1024, M: 1, G: 1024 };
const size = (s: string) => Number.parseFloat(s) * SIZES[/[KMG]?$/.exec(s)![0]]!;
/** What this process uses, in MB. On a Mac, the bytes malloc has handed out and the pages V8 and Wasm wrote to (region
 * tag 16), as vmmap counts them, whether they are in RAM or were compressed. RSS there also counts what malloc keeps
 * after a free and leaves out what was compressed, so it moves by hundreds of MB with nothing kept. On Linux, RSS once
 * glibc has given back the pages it kept after frees (up to 300 MB of them after 20 walks, #2888). Elsewhere, RSS. */
export async function inUse(): Promise<number> {
  if (process.platform === 'linux') await giveBackFreed();
  if (process.platform !== 'darwin') return process.memoryUsage().rss / MB;
  const said = execFileSync('/usr/bin/vmmap', ['-summary', String(process.pid)], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 1 << 26 });
  // REGION TYPE  VIRTUAL RESIDENT DIRTY SWAPPED …   and   MALLOC ZONE  VIRTUAL RESIDENT DIRTY SWAPPED COUNT ALLOCATED …
  const v8 = /^App-Specific Tag 16 +\S+ +\S+ +(\S+) +(\S+)/m.exec(said);
  const zones = said.slice(said.lastIndexOf('\nMALLOC ZONE '));
  const malloc = /^TOTAL +\S+ +\S+ +\S+ +\S+ +\S+ +(\S+)/m.exec(zones) ?? /^\S+_0x\S+ +\S+ +\S+ +\S+ +\S+ +\S+ +(\S+)/m.exec(zones);
  const used = v8 && malloc ? size(v8[1]!) + size(v8[2]!) + size(malloc[1]!) : Number.NaN;
  if (!(used > 0)) throw new Error('vmmap says it in another way than this reads: see inUse in test/tsx-ops/resources.ts');
  return used;
}

/** glibc's malloc_trim: every whole page that is free, in any thread's arena, goes back to the system. */
async function giveBackFreed() {
  if (!process.execArgv.includes('--experimental-ffi'))
    throw new Error('this measures memory with node:ffi: run it with node scripts/tests.ts fast <file>, or give node --experimental-ffi');
  const { dlopen } = await import('node:ffi');
  const { lib, functions } = dlopen('libc.so.6', { malloc_trim: { arguments: ['u64'], return: 'i32' } });
  functions.malloc_trim(0n);
  lib.close();
}

export async function held(): Promise<Held> {
  // let what closed (a child's pipes, a socket) finish closing first
  await new Promise((r) => setImmediate(r));
  await new Promise((r) => setTimeout(r, 50));
  collect();
  const mem = process.memoryUsage();
  const handles: Record<string, number> = {};
  for (const h of process.getActiveResourcesInfo()) handles[h] = (handles[h] ?? 0) + 1;
  const listeners: Record<string, number> = {};
  for (const e of process.eventNames()) listeners[String(e)] = process.listenerCount(e);
  return {
    heapMB: mem.heapUsed / MB,
    nativeMB: await inUse(),
    externalMB: (mem.external + mem.arrayBuffers) / MB,
    handles,
    timers: live.size,
    timerList: [...live.values()],
    listeners,
    entries: { memo: memoEntries(), proxyQueues: proxyQueues(), keptJobs: keptJobs(), keptEngines: keptEngines(), poolHeldGiB: poolState().held },
  };
}

/** How much more a set of walks may hold after they end than before them. The memory caps are fixed numbers: see
 * test/tsx-ops-monkey.test.ts for how they were measured. Counts must come back to where they were. */
export type Limits = { heapMB: number; nativeMB: number; externalMB: number };

/** What `after` holds beyond `before` past the limits, one line each; none when nothing is kept. */
export function kept(before: Held, after: Held, limits: Limits): string[] {
  const out: string[] = [];
  const grew = (name: string, a: number, b: number, cap: number) => {
    if (b - a > cap) out.push(`${name} grew ${(b - a).toFixed(1)} MB (cap ${cap} MB): ${a.toFixed(1)} → ${b.toFixed(1)}`);
  };
  grew('heap', before.heapMB, after.heapMB, limits.heapMB);
  grew('memory in use', before.nativeMB, after.nativeMB, limits.nativeMB);
  grew('external and array buffers', before.externalMB, after.externalMB, limits.externalMB);
  const more = (name: string, a: Record<string, number>, b: Record<string, number>) => {
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) if ((b[k] ?? 0) > (a[k] ?? 0)) out.push(`${name} ${k}: ${a[k] ?? 0} → ${b[k]}`);
  };
  more('handles', before.handles, after.handles);
  more('process listeners', before.listeners, after.listeners);
  if (after.timers > before.timers) {
    const old = new Set(before.timerList.map((t) => t.id));
    out.push(
      `timers: ${before.timers} → ${after.timers} (new: ${after.timerList
        .filter((t) => !old.has(t.id))
        .map((t) => t.where)
        .join(' | ')})`,
    );
  }
  more('held', before.entries, after.entries);
  return out;
}
