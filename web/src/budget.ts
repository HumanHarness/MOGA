// The web version's storage budget. Browser storage is the device's own (OPFS), and a browser clears a whole site when
// the disk runs short unless it was asked to keep it (boot.ts asks, navigator.storage.persist). So the tab keeps its
// projects under a share of what the browser gives this origin, and when they grow past it, lets go of frames first (they
// can be made again: site-frames.ts), then of the media files it has read least lately, the largest saving first among
// equals. The frames of all projects together also keep within a limit of their own. A file goes only when the cloud has its very bytes
// (live sync's evict, MediaQuota.tla BEvicts): it is then left in the cloud as another device's file is, listed in the
// library as 在云端, and brought again when played. A file read in the last minutes is never let go (a video playing).
import fs from 'node:fs';
import { lastRead } from './node/handles.ts';
import { GIB } from '../../ops/disk-budget.ts';
import { liveDirs, liveEvict } from '../../ops/live-sync.ts';

/** The share of the origin's quota the projects may take. */
export const SHARE = 0.6;
/** The share of the quota, and the most, that the frames of all projects may take: what a project's caches may take of
 * the disk on a computer (ops/disk-budget.ts cacheTotal), under a figure for a whole site. */
const FRAME_SHARE = 0.15;
const FRAME_MOST = 8 * GIB;
/** Files smaller than this stay: letting them go saves little, and each play would fetch them again. */
const SMALLEST = 1 << 20;
/** A file read this recently is in use (a video playing, a render reading it). */
const RECENT_MS = 5 * 60_000;

type Estimate = { usage?: number; quota?: number };
/** Keeps every project's frames within `most` bytes, freeing `over` at least while there are any; the bytes freed. */
export type LetGoFrames = (most: number, over: number, recentMs?: number) => Promise<number>;
type Candidate = { dir: string; rel: string; size: number; at: number };

/** The media files of the projects kept in sync here, each with its size and when it was last read. */
function candidates(): Candidate[] {
  const out: Candidate[] = [];
  for (const dir of liveDirs()) {
    const walk = (rel: string) => {
      let names: string[];
      try {
        names = fs.readdirSync(`${dir}/${rel}`) as string[];
      } catch {
        return;
      }
      for (const n of names) {
        const r = `${rel}/${n}`;
        const abs = `${dir}/${r}`;
        let st: fs.Stats;
        try {
          st = fs.statSync(abs);
        } catch {
          continue;
        }
        if (st.isDirectory()) walk(r);
        else if (st.size >= SMALLEST) out.push({ dir, rel: r, size: st.size, at: lastRead(abs) ?? st.mtimeMs });
      }
    };
    walk('media');
  }
  return out;
}

let busy = false;

/** Lets go of frames, then media files, until the projects fit the budget again; the media let go. For checks:
 * `estimate` stands for the browser's (navigator.storage.estimate), `recentMs` for how lately a file read stays. */
export async function keepWithinBudget(o: { frames: LetGoFrames; estimate?: () => Promise<Estimate>; recentMs?: number }): Promise<string[]> {
  const estimate = o.estimate ?? (() => navigator.storage.estimate());
  const recent = o.recentMs ?? RECENT_MS;
  if (busy) return [];
  busy = true;
  try {
    const { usage = 0, quota = 0 } = await estimate();
    let over = usage - quota * SHARE;
    if (!quota) return [];
    // what storage holds in all is within the frames' own limit: so are they, without a look at each
    const most = Math.min(FRAME_MOST, quota * FRAME_SHARE);
    if (usage > most) over -= await o.frames(most, over, recent);
    if (over <= 0) return [];
    const now = Date.now();
    const gone: string[] = [];
    const order = candidates()
      .filter((c) => now - c.at >= recent)
      .sort((a, b) => a.at - b.at || b.size - a.size);
    for (const c of order) {
      if (over <= 0) break;
      if (await liveEvict(c.dir, c.rel)) {
        over -= c.size;
        gone.push(`${c.dir}/${c.rel}`);
      }
    }
    return gone;
  } catch {
    return [];
  } finally {
    busy = false;
  }
}

let timer: ReturnType<typeof setTimeout> | undefined;
/** Checks the budget a little after storage grew (a mirror wrote a large file or a frame), once for all that is written
 * until then: a long bake is checked as it goes. */
export function budgetSoon(frames: LetGoFrames, ms = 10_000) {
  if (typeof navigator === 'undefined' || !navigator.storage?.estimate) return;
  timer ??= setTimeout(() => {
    timer = undefined;
    void keepWithinBudget({ frames });
  }, ms);
}
