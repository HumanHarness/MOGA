// How much disk each of MOGA's caches may take, decided in one place. Every cache can be made again from the project,
// so each keeps under its cap by letting go of what was used longest ago:
// - out/baked/engine/: the preview's frames the engine baked (ops/engine-baked.ts), 2 GiB, never past 1 GiB in a
//   browser tab, whose storage is the device's own (web/src/budget.ts); the frames `<Html>`
//   pages gave (out/baked/pages/, kept by the engine itself) 1 GiB beside it;
// - out/footage/: the stills, proxies and decoded sound of video and sound layers (ops/footage-cache.ts), as After
//   Effects' and Premiere's disk cache: 10 % of the disk, 4–64 GiB (MOGA_FOOTAGE_CACHE_MB sets it);
// - out/cache/frames/: the frames renders and previews painted (ops/cache-store.ts), 5 % of the disk, 2–16 GiB
//   (MOGA_FRAME_CACHE_MB sets it);
// - out/covers/: the covers cards show (ops/covers.ts), whole and shrunk, 1 % of the disk, 256 MiB–2 GiB
//   (MOGA_COVER_CACHE_MB sets it);
// - out/strips/: the stills drawn along video clips on the timeline (ops/clip-stills.ts), 1 % of the disk, 256 MiB–2 GiB
//   (MOGA_STRIP_CACHE_MB sets it).
// Native projects in a MOGA home share one total per volume, 15 % of the disk, 8–80 GiB (MOGA_CACHE_TOTAL_MB sets it; #2105,
// docs/decisions/resources.md#disk): each cache's budget is its own share, or less when the caches kept before it
// (KEEP_ORDER: what is dearest to make again, and what playback reads, first) already take the rest of the total, so
// the cheapest to make again gives back first.
// The whole disk, not what is free, so a cache never shrinks from its own growth. Several processes share a project's
// caches (the Studio, each agent's MCP server, the CLI), so a file used in the last IN_USE_MS is in use whoever used it:
// none ever goes, and a temporary file is removed only once the process writing it is gone (leftBehind).
import { volumeShare } from './volume-cache.ts';
import path from 'node:path';
import { cacheTotal, KEEP_ORDER, MIB, type CacheKind } from './disk-limits.ts';
export * from './disk-limits.ts';

/** What a cache keeps however full the others are: one stretch of work, so it never makes again what it just made. */
const FLOOR = 256 * MIB;

/** What each project's caches hold, by its out/ folder, as their last sweep in this process counted it. */
const held = new Map<string, Map<CacheKind, number>>();
const outOf = (dir: string) => path.resolve(dir);

/** A cache of the project whose out/ folder is `out` holds `bytes` now (after a sweep counted it). */
export function noteHeld(out: string, kind: CacheKind, bytes: number): void {
  const at = outOf(out);
  const m = held.get(at) ?? new Map<CacheKind, number>();
  held.set(at, m);
  m.set(kind, Math.max(0, bytes));
}

/** The budget a cache keeps to: `own` (its share of the disk), or what the total leaves once the caches kept before it
 * take theirs, never under FLOOR (or `own` when that is smaller). */
export function within(out: string, kind: CacheKind, own: number, total = cacheTotal(out)): number {
  const m = held.get(outOf(out));
  const before = KEEP_ORDER.slice(0, KEEP_ORDER.indexOf(kind)).reduce((n, k) => n + (m?.get(k) ?? 0), 0);
  return volumeShare(out, kind, Math.max(Math.min(own, FLOOR), Math.min(own, total - before)));
}

/** Forgets what the caches were counted to hold (tests). */
export const forgetHeld = () => held.clear();

/** A temporary file with no process to finish it (a crash, a kill): one whose name carries its writer's pid
 * (`<name>.<pid>.<n>.part`, `.tmp`, `.part-<pid>.mp4`) once that process is gone, one with none once untouched for an hour. */
export function leftBehind(name: string, mtimeMs: number, now = Date.now()): boolean {
  const pid = /\.(\d+)\.\w+\.(?:part|tmp)$/.exec(name)?.[1] ?? /\.(\d+)\.part$/.exec(name)?.[1] ?? /^\.part-(\d+)\./.exec(name)?.[1];
  if (pid) {
    if (Number(pid) === process.pid) return false;
    try {
      process.kill(Number(pid), 0);
      return false;
    } catch (e) {
      return (e as NodeJS.ErrnoException).code === 'ESRCH';
    }
  }
  return /(\.part|\.tmp)$|^\.part-/.test(name) && now - mtimeMs > 60 * 60_000;
}

/** The timeline may read one burst (roughly three compressed 4K frames) per second across
 * all windows. Charge before issuing I/O, including failed and cancelled reads. */
export function frameReadBudget(burst = 8 * MIB, now = () => performance.now()) {
  let left = burst;
  let at = now();
  function available() {
    const time = now();
    left = Math.min(burst, left + ((time - at) * burst) / 1000);
    at = time;
    return Math.floor(left);
  }
  return function begin() {
    let remaining = available();
    return (want: number, minimum: number) => {
      const bytes = Math.min(want, remaining, available());
      if (bytes < minimum) return 0;
      left -= bytes;
      remaining -= bytes;
      return bytes;
    };
  };
}
