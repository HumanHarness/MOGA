// How much disk each of MOGA's caches may take, decided in one place. Every cache can be made again from the project,
// so each keeps under its cap by letting go of what was used longest ago:
// - out/baked/engine/: the preview's frames the engine baked (ops/engine-baked.ts), the Studio's Settings cap or 2 GiB,
//   never past 1 GiB in a browser tab, whose storage is the device's own (web/src/budget.ts); the frames `<Html>`
//   pages gave (out/baked/pages/, kept by the engine itself) 1 GiB beside it;
// - out/footage/: the stills, proxies and decoded sound of video and sound layers (ops/footage-cache.ts), as After
//   Effects' and Premiere's disk cache: 10 % of the disk, 4–64 GiB (MOGA_FOOTAGE_CACHE_MB sets it);
// - out/cache/frames/: the frames renders and previews painted (ops/cache-store.ts), 5 % of the disk, 2–16 GiB
//   (MOGA_FRAME_CACHE_MB sets it);
// - out/covers/: the covers cards show (ops/covers.ts), whole and shrunk, 1 % of the disk, 256 MiB–2 GiB
//   (MOGA_COVER_CACHE_MB sets it).
// The whole disk, not what is free, so a cache never shrinks from its own growth. Several processes share a project's
// caches (the Studio, each agent's MCP server, the CLI), so a file used in the last IN_USE_MS is in use whoever used it:
// none ever goes, and a temporary file is removed only once the process writing it is gone (leftBehind).
import fs from 'node:fs';

export const MIB = 2 ** 20;
export const GIB = 2 ** 30;

/** A cache file asked for this recently is in use (a render reading it, the stage playing it): never swept. */
export const IN_USE_MS = 5 * 60_000;

/** What out/baked/engine/ holds unless the Studio says (Settings). */
export const BAKE_BUDGET = 2 * GIB;
/** out/baked/ in a browser tab, whatever the Settings ask. */
export const TAB_BUDGET = GIB;
/** The frames `<Html>` pages gave, kept in out/baked/pages/ by the engine (engine/src/outside/cache.rs); the frames
 * used longest ago go first. */
export const PAGE_FRAME_BUDGET = GIB;
/** The bytes out/baked/ may hold: `keep` GiB when the Studio sets it, else BAKE_BUDGET; in a tab at most TAB_BUDGET. */
export const bakeBudget = (keep: number | undefined, inTab = false) => {
  const budget = keep ? keep * GIB : BAKE_BUDGET;
  return inTab ? Math.min(budget, TAB_BUDGET) : budget;
};

/** A share of the disk holding `dir`, rounded down to 256 MiB, within [least, most]; `env` (MB) sets it outright. */
function diskShare(dir: string, share: number, least: number, most: number, env: string): number {
  const mb = Number(process.env[env]);
  if (mb > 0) return mb * MIB;
  let total = 0;
  try {
    const s = fs.statfsSync(dir);
    total = s.blocks * s.bsize;
  } catch {}
  if (!total) return least;
  const part = Math.floor((total * share) / (256 * MIB)) * 256 * MIB;
  return Math.min(most, Math.max(least, part));
}

/** The bytes out/footage/ may take on the disk holding `dir`: 10 % of it, 4–64 GiB. */
export const footageBudget = (dir: string) => diskShare(dir, 0.1, 4 * GIB, 64 * GIB, 'MOGA_FOOTAGE_CACHE_MB');

/** The bytes out/cache/frames/ may take on the disk holding `dir`: 5 % of it, 2–16 GiB. */
export const renderFrameBudget = (dir: string) => diskShare(dir, 0.05, 2 * GIB, 16 * GIB, 'MOGA_FRAME_CACHE_MB');

/** The bytes out/covers/ may take on the disk holding `dir`: 1 % of it, 256 MiB–2 GiB. */
export const coverBudget = (dir: string) => diskShare(dir, 0.01, 256 * MIB, 2 * GIB, 'MOGA_COVER_CACHE_MB');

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
