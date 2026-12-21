import fs from 'node:fs';

// sched: upkeep via disk
export const MIB = 2 ** 20;
export const GIB = 2 ** 30;

/** A cache file asked for this recently is in use (a render reading it, the stage playing it): never swept. */
export const IN_USE_MS = 5 * 60_000;

/** What out/baked/engine/ holds. */
// sched: ahead via disk
export const BAKE_BUDGET = 2 * GIB;
/** out/baked/ in a browser tab. */
// sched: ahead via disk
export const TAB_BUDGET = GIB;
/** The frames `<Html>` pages gave, kept in out/baked/pages/ by the engine (engine/src/outside/cache.rs); the frames
 * used longest ago go first. */
// sched: ahead via disk
export const PAGE_FRAME_BUDGET = GIB;
/** The bytes out/baked/engine/ may hold: BAKE_BUDGET, in a tab at most TAB_BUDGET. */
export const bakeBudget = (inTab = false) => (inTab ? Math.min(BAKE_BUDGET, TAB_BUDGET) : BAKE_BUDGET);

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

/** The bytes out/strips/ may take on the disk holding `dir`: 1 % of it, 256 MiB–2 GiB. */
export const stripBudget = (dir: string) => diskShare(dir, 0.01, 256 * MIB, 2 * GIB, 'MOGA_STRIP_CACHE_MB');

/** The bytes all of a project's caches may take together on the disk holding `dir`: 15 % of it, 8–80 GiB. */
export const cacheTotal = (dir: string) => diskShare(dir, 0.15, 8 * GIB, 80 * GIB, 'MOGA_CACHE_TOTAL_MB');

/** A project's caches, by the folder under out/ each keeps. */
export type CacheKind = 'footage' | 'baked' | 'pages' | 'frames' | 'covers' | 'strips';
/** Which cache keeps its room first when the total runs short, and so which lets go first (the last): the footage's
 * stills and proxies take a decoder and minutes to make again and playback reads them (class `ahead`), then the
 * preview's baked frames and pages' frames (`ahead`), then the frames renders painted, the covers and the timeline's
 * stills (`later`), the cheapest to make again: a still is mostly one key frame decoded alone. */
export const KEEP_ORDER: readonly CacheKind[] = ['footage', 'baked', 'pages', 'frames', 'covers', 'strips'];
