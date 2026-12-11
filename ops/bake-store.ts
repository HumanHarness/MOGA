// out/baked/: the preview's baked seconds on disk, one video a second named by its key (core/bake-key.ts), the index
// the stage reads (runtime/baked.ts) and the lossless frames beside them (ops/bake-frames.ts). Every write to a
// folder goes through its store, an Effect program behind a plain async API (only this layer uses Effect):
// - a second is written to a temporary file that is removed if its bake fails or is stopped (acquireRelease), and
//   only a whole file is published under its key;
// - publishing, pruning and writing the index take the folder's one permit, so two bakes (several capture views, a
//   Studio and an agent) never prune a second the other is publishing, or write the index from a listing taken mid-prune;
// - its disk cap is decided with every other cache's (ops/disk-budget.ts); a temporary file a killed bake left goes
//   at the next prune.
import fs from 'node:fs';
import path from 'node:path';
import { Effect } from 'effect';
import { pruneBakeFrames, type FrameOrder } from './bake-frames.ts';
import { permitOf, publish } from './cache-store.ts';
import { BAKE_BUDGET as BUDGET, bakeBudget, leftBehind, TAB_BUDGET } from './disk-budget.ts';
import { writeFileAtomic } from './write-atomic.ts';

export { bakeBudget, BUDGET, TAB_BUDGET };

/** Removes the segments least recently baked or asked for until out/baked/ is within its budget, never one of `keep`. */
export function prune(dir: string, keep: Set<string>, budget = BUDGET, withFrames = false, primary = false, order?: FrameOrder) {
  const names = fs.readdirSync(dir);
  for (const f of names)
    if (f.endsWith('.part') && leftBehind(f, fs.statSync(path.join(dir, f), { throwIfNoEntry: false })?.mtimeMs ?? Date.now()))
      fs.rmSync(path.join(dir, f), { force: true });
  const all = names
    .filter((f) => f.endsWith('.mp4'))
    .flatMap((f) => {
      const stat = fs.statSync(path.join(dir, f), { throwIfNoEntry: false });
      return stat ? [{ f, size: stat.size, mtimeMs: stat.mtimeMs }] : [];
    })
    .sort((a, b) => a.mtimeMs - b.mtimeMs);
  let total = all.reduce((n, x) => n + x.size, 0);
  let removed = false;
  for (const x of all) {
    if (total <= budget) break;
    if (keep.has(x.f)) continue;
    fs.rmSync(path.join(dir, x.f), { force: true });
    removed = true;
    total -= x.size;
  }
  // Retain playable seconds ahead of optional lossless inputs when they compete for space.
  if (withFrames && pruneBakeFrames(path.join(dir, 'frames'), Math.max(0, budget - total), primary, order).removed) removed = true;
  return removed;
}

/** The published files on disk. A capture still writing has a .part suffix. */
function segmentsIn(dir: string) {
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.mp4'))
    .map((f) => f.slice(0, -4))
    .sort();
}

/** The stage reads this index. A server stopped between publishing a video and updating the index leaves it behind. */
function writeIndex(dir: string, segments = segmentsIn(dir)) {
  const file = path.join(dir, 'index.json');
  const index = JSON.stringify({ version: 3, segments }) + '\n';
  if (!fs.existsSync(file) || fs.readFileSync(file, 'utf8') !== index) writeFileAtomic(file, index);
}

export type BakeStore = ReturnType<typeof bakeStore>;

/** The store of one out/baked/ folder; every store of the same folder shares its permit. */
export function bakeStore(dir: string) {
  const at = path.resolve(dir);
  const permit = permitOf(at);
  const locked = permit.withPermit.bind(permit);
  const file = (key: string) => path.join(at, `${key}.mp4`);
  return {
    dir: at,
    /** Whether the second named `key` is published, asked for again (so the last to go when the folder is full). */
    keep: (key: string) =>
      Effect.runPromise(
        Effect.sync(() => {
          if (!fs.existsSync(file(key))) return false;
          const now = new Date();
          fs.utimesSync(file(key), now, now);
          return true;
        }),
      ),
    /** Writes the second named `key`: `write` fills a temporary file, published under the key once it answers true; a
     * failure or a stop removes the temporary file. Answers false, publishing nothing, when `write` does. */
    write: (key: string, write: (tmp: string) => Promise<boolean>) => Effect.runPromise(publish(file(key), async (tmp) => !!(await write(tmp)))),
    /** Prunes past `budget`, never a second of `touched`, then writes the index; answers whether anything went. */
    settle: (touched: Set<string>, budget: number, withFrames = false, primary = false, order?: FrameOrder) =>
      Effect.runPromise(
        locked(
          Effect.sync(() => {
            if (!fs.existsSync(at)) return false;
            const pruned = prune(at, touched, budget, withFrames, primary, order);
            writeIndex(at);
            return pruned;
          }),
        ),
      ),
    /** The published seconds, with the index brought up to date with them (one left behind by a stopped server). */
    published: () =>
      Effect.runPromise(
        locked(
          Effect.sync(() => {
            const segments = fs.existsSync(at) ? segmentsIn(at) : [];
            if (segments.length || fs.existsSync(path.join(at, 'index.json'))) writeIndex(at, segments);
            return new Set(segments);
          }),
        ),
      ),
  };
}
