// Lossless WebKit intermediates. A cache hit feeds FFmpeg the exact RGBA bytes a capture supplied.
// Chromium has its own PNG cache. Neither renderer reads the other's pictures or decodes an MP4.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { BAKE_FRAME_BUDGET } from './disk-budget.ts';
import { encodeFrame, framePresent, readFrame } from './preview-rgba.ts';

const MiB = 2 ** 20;
const FRAME_LIMIT = 4096;
const BATCH_BYTES = 32 * MiB;
const SUFFIX = '.rgba.z';
let seq = 0;

/** Which kept frames the frame preview still needs: a frame of the revision being baked has a rank, its distance from
 * the playhead (ahead counts once, behind twice, as the preview plays forward); a frame of no current revision has none.
 * No frame nearer than `limit` (the second being baked) is ever dropped for space. */
export type FrameOrder = { rank: (name: string) => number | undefined; limit: number };
/** Added to the rank of a frame of a second that plays live in time: past any frame's distance from the playhead. */
const LIVE_RANK = 2 ** 30;

/** A frame's rank in `FrameOrder`: its distance from the playhead frame `at`, ahead once and behind twice. A second in
 * `live` plays live in time (studio/features/live-pace.ts) and needs no frames on disk: its frames rank past all others. */
export const frameRank = (at: number, fps: number, live: ReadonlySet<number>) => (n: number) =>
  (live.has(Math.floor(n / fps)) ? LIVE_RANK : 0) + (n >= at ? n - at : 2 * (at - n));

// Past its budget the folder drops a fifth at once, as After Effects' disk cache does, so a long bake does not drop
// a frame for every frame it writes.
const LOW_WATER = 0.8;

/** Drop the intermediates no current revision names first, least recently used first, then the current revision's
 * farthest from the playhead (`order`). `full`: still past the budget, only frames nearer than the second being baked
 * left; the frame preview then stops baking (the rest plays live) rather than dropping what it baked to bake more.
 * A partial capture and a published MP4 can never be mistaken for a frame. */
export function pruneBakeFrames(dir: string, budget: number, primary = false, order?: FrameOrder) {
  if (!fs.existsSync(dir)) return { bytes: 0, removed: false, full: false };
  const names = fs.readdirSync(dir);
  // A killed process may leave an unpublished intermediate. Never unlink a live writer's partial.
  for (const name of names) {
    const pid = /^[0-9a-f]{64}\.rgba\.z\.(\d+)\.\d+\.part$/.exec(name)?.[1];
    if (!pid) continue;
    try {
      process.kill(Number(pid), 0);
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ESRCH') fs.rmSync(path.join(dir, name), { force: true });
    }
  }
  const files = names
    .filter((f) => f.endsWith(SUFFIX))
    .flatMap((name) => {
      const file = path.join(dir, name);
      const stat = fs.statSync(file, { throwIfNoEntry: false });
      return stat ? [{ file, size: stat.size, time: stat.mtimeMs, rank: order?.rank(name) }] : [];
    });
  const cap = primary ? budget : Math.min(budget, BAKE_FRAME_BUDGET);
  let bytes = files.reduce((sum, f) => sum + f.size, 0);
  let count = files.length;
  const within = (limit: number) => bytes <= limit && (primary || count <= FRAME_LIMIT);
  if (within(cap)) return { bytes, removed: false, full: false };
  const stale = files.filter((f) => f.rank === undefined).sort((a, b) => a.time - b.time);
  const far = files.filter((f) => f.rank !== undefined && f.rank > order!.limit).sort((a, b) => b.rank! - a.rank!);
  let removed = false;
  for (const f of [...stale, ...far]) {
    if (within(cap * LOW_WATER)) break;
    fs.rmSync(f.file, { force: true });
    bytes -= f.size;
    count--;
    removed = true;
  }
  return { bytes, removed, full: !within(cap) };
}

/** Limit growth during a long bake without scanning the directory after every frame or second. */
export function frameWriterBudget(dir: string, budget: number, primary = false) {
  let bytes = 0,
    files = 0;
  return (added: number) => {
    bytes += added;
    if (++files >= 128 || bytes >= BATCH_BYTES) {
      const pruned = pruneBakeFrames(dir, budget, primary).removed;
      bytes = files = 0;
      return pruned;
    }
  };
}

export function bakeFrameFile(backend: string, key: string) {
  return (
    crypto
      .createHash('sha256')
      .update(backend + ':' + key)
      .digest('hex') + SUFFIX
  );
}

// Stands for a kept frame's pixels where the caller asked not to read them.
const KEPT = Buffer.alloc(0);

export type BakeCounts = { drawn: number; reused: number; encodes: number };
type CaptureFrames = (frames: number[], got: (n: number, px: Buffer) => Promise<void>) => Promise<void>;

/** Read at most a batch of hits into memory. Native misses arrive in request order, with backpressure.
 * Independent workers publish complete intermediates by rename. A concurrent eviction simply becomes a miss. */
export async function feedBakeFrames(o: {
  dir: string;
  backend: string;
  keys: string[];
  from: number;
  size: number;
  previewWidth?: number;
  fresh: boolean;
  /** false: the caller needs to know which frames are kept, not their pixels (the frame preview's own files). */
  pixels?: boolean;
  stored: (bytes: number) => void;
  signal?: AbortSignal;
  counts: BakeCounts;
  capture: CaptureFrames;
  write: (px: Buffer) => Promise<void>;
  told: (done: number) => void;
}) {
  const batch = Math.max(1, Math.min(32, Math.floor(BATCH_BYTES / o.size)));
  const cacheable = o.size <= BATCH_BYTES;
  if (cacheable) fs.mkdirSync(o.dir, { recursive: true });
  for (let start = 0; start < o.keys.length; start += batch) {
    o.signal?.throwIfAborted();
    const files = o.keys.slice(start, start + batch).map((key) => path.join(o.dir, bakeFrameFile(o.backend, key)));
    const hits = await Promise.all(
      files.map(async (file) => {
        if (!cacheable || o.fresh) return undefined;
        if (o.pixels !== false) return readFrame(file, o.size, true);
        return (await framePresent(file, o.size)) ? KEPT : undefined;
      }),
    );
    const missing = hits.flatMap((px, i) => (px ? [] : [o.from + start + i]));
    let i = 0;
    const send = async (px: Buffer) => {
      o.signal?.throwIfAborted();
      await o.write(px);
      o.told(start + ++i);
    };
    const sendHits = async () => {
      while (hits[i]) {
        await send(hits[i]!);
        o.counts.reused++;
      }
    };
    await sendHits();
    if (missing.length)
      await o.capture(missing, async (n, px) => {
        o.counts.drawn++;
        o.signal?.throwIfAborted();
        if (n !== o.from + start + i || px.length !== o.size) throw new Error('capture returned unexpected frame or dimensions');
        if (cacheable) {
          const file = files[i]!;
          const tmp = file + '.' + process.pid + '.' + ++seq + '.part';
          const packed = await encodeFrame(file, px, o.previewWidth);
          o.signal?.throwIfAborted();
          try {
            await fs.promises.writeFile(tmp, packed);
            o.signal?.throwIfAborted();
            fs.renameSync(tmp, file);
            o.stored(packed.length);
          } finally {
            fs.rmSync(tmp, { force: true });
          }
        }
        await send(px);
        await sendHits();
      });
    if (i !== files.length) throw new Error('capture ended before all requested frames arrived');
  }
}
