// Baking the preview (docs/decisions/studio.md#baked-frames): seconds of a composition rendered ahead, frame-exact, and
// kept on this computer as videos the stage plays instead of painting (runtime/baked.ts). Each second is one video
// segment named by the keys of its frames (core/bake-key.ts), so an edit re-bakes only the seconds it touched; they live
// in out/baked/, the project's cache, never in what it shares. out/baked/index.json lists the segments there are.
// On a Mac the encoder is VideoToolbox (the media engine, not the CPU); elsewhere x264. Part of the operation registry.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { EventEmitter } from 'node:events';
import type { Operation } from '../operation.ts';
import type { Context } from '../context.ts';
import type { Compiled } from '../../core/types.ts';
import { capture, previewCaptureIdentity, stopCapture } from '../capture-mac.ts';
import { bakeFrameFile, feedBakeFrames, frameWriterBudget, pruneBakeFrames, type BakeCounts, type FrameOrder } from '../bake-frames.ts';
import { frameKeys } from '../frame-keys.ts';
import { bakeSeconds, projectBakeKeys, opaqueBake } from '../../core/bake-key.ts';
import { BAKE_SCALES, PREVIEW_SCALES, bakeScaleOf, bakeSize, previewScaleOf } from '../../core/bake-scale.ts';
import type { PreviewFrames } from '../../core/preview-frames.ts';
import type { In } from '../operation.ts';
import { S } from './inputs.ts';
import { pagesFor } from '../memory.ts';
import { stageQuery, type StagePreview } from '../stage-query.ts';
import { writeFileAtomic } from '../write-atomic.ts';

type BakeTarget = { composition: string; lang?: string };
type BakeLook = StagePreview & { scale: number };
let nextPartial = 0;

let hevc: boolean | null = null;
/** The encoder's arguments for frames of `pixels`: HEVC from VideoToolbox on a Mac (every Mac that runs the app decodes
 * it in hardware; at a given size it keeps more detail than H.264, bench/bake-mac/rate.ts) at 12 Mb/s for 1080p, its
 * bitrate following the pixel count (MOGA_BAKE_RATE sets it for measuring), else x264 at CRF 12, which every desktop
 * decodes. */
function encodeArgs(pixels: number): string[] {
  if (hevc === null) {
    const list = spawnSync('ffmpeg', ['-hide_banner', '-encoders'], { encoding: 'utf8' }).stdout ?? '';
    hevc = process.platform === 'darwin' && list.includes('hevc_videotoolbox');
  }
  const rate = process.env.MOGA_BAKE_RATE ?? `${Math.max(1000, Math.round((12000 * pixels) / (1920 * 1080)))}k`;
  return hevc ? ['-c:v', 'hevc_videotoolbox', '-b:v', rate, '-tag:v', 'hvc1'] : ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '12'];
}

/** Encodes a second's frames, of `pixels` each, into one video at `out`, without holding up the server meanwhile:
 * `input` says how they come (ffmpeg's input arguments), `feed` writes them, waiting while ffmpeg is behind; `signal`
 * ends ffmpeg. */
export function encode(
  input: string[],
  pixels: number,
  fps: number,
  out: string,
  signal: AbortSignal | undefined,
  feed: (write: (b: Buffer) => Promise<void>, signal: AbortSignal) => Promise<void>,
): Promise<void> {
  const args = ['-v', 'error', '-y', ...input, ...encodeArgs(pixels)];
  args.push('-pix_fmt', 'yuv420p', '-g', String(fps), '-an', '-movflags', '+faststart', '-f', 'mp4', out);
  return new Promise((resolve, reject) => {
    const ff = spawn('ffmpeg', args, {
      stdio: ['pipe', 'ignore', 'pipe'],
      // A cancelled bake discards its partial segment. FFmpeg can stay blocked reading stdin after SIGTERM.
      killSignal: 'SIGKILL',
      signal,
    });
    const stopped = new AbortController();
    const feedSignal = signal ? AbortSignal.any([signal, stopped.signal]) : stopped.signal;
    let err = '';
    let failed: Error | undefined;
    ff.stderr.on('data', (d) => (err += d));
    // On Windows the output file stays locked until ffmpeg exits, including when cancellation kills it.
    ff.on('error', (e) => (failed = e));
    ff.on('close', async (code) => {
      stopped.abort();
      await feeding;
      if (failed) reject(failed);
      else if (code !== 0) reject(new Error(err.trim().split('\n').at(-1) || `exit ${code}`));
      else resolve();
    });
    // EPIPE when ffmpeg ends early: its exit says why
    ff.stdin.on('error', () => {});
    // a write waits while ffmpeg is behind, and fails once ffmpeg is gone (stopped by `signal`, or ended early): waiting
    // for a drain that never comes held moga-capture's reading, and every bake after it, for good
    const write = (b: Buffer) =>
      new Promise<void>((resolve, reject) => {
        const gone = () => reject(new Error('ffmpeg ended'));
        if (feedSignal.aborted || ff.stdin.destroyed) return gone();
        if (ff.stdin.write(b)) return resolve();
        const settle = (ok: boolean) => {
          ff.stdin.off('drain', drained);
          ff.stdin.off('close', closed);
          if (ok) resolve();
          else gone();
        };
        const drained = () => settle(true);
        const closed = () => settle(false);
        ff.stdin.once('drain', drained);
        ff.stdin.once('close', closed);
      });
    const feeding = feed(write, feedSignal).then(
      () => ff.stdin.end(),
      (e) => {
        failed ??= e;
        ff.kill('SIGKILL');
      },
    );
  });
}

// The Studio may ask for one second per operation. A stable pin URL lets its capture views stay loaded.
// Keep one recent revision per project, plus any older pins still being read by an overlapping bake.
type PreviewPin = { source: Compiled; composition: string; readers: number };
const latestPin = new WeakMap<Context['project'], PreviewPin>();
function holdPin(project: Context['project'], target: BakeTarget, source: Compiled) {
  let pin = latestPin.get(project);
  if (pin?.source !== source) {
    if (!project.isPinned(target.composition) && project.compiled(target) !== source) throw new Error('composition changed before capture');
    const composition = project.pin(target.composition, target.lang);
    if (pin && !pin.readers) project.unpin(pin.composition);
    pin = { source, composition, readers: 0 };
    latestPin.set(project, pin);
  }
  pin.readers++;
  return {
    composition: pin.composition,
    release() {
      if (!--pin.readers && latestPin.get(project) !== pin) project.unpin(pin.composition);
    },
  };
}

// Two project contexts served at the same base URL can both have a pin called film@1.
const versions = new WeakMap<Compiled, number>();
let version = 0;

/** Where moga-capture paints a composition's stage, and at what size. */
async function stagePage(ctx: Context, c: Compiled, target: BakeTarget, theme: string, how: BakeLook) {
  // at half resolution the page lays the stage out at its size, scaled down whole (never zoomed: WebKit would keep
  // small text at its smallest size); sizes even, as 4:2:0 needs
  const { width: W, height: H } = bakeSize(c.meta.width, c.meta.height, how.scale);
  if (!versions.has(c)) versions.set(c, ++version);
  const q = stageQuery(target, theme, how);
  q.set('v', String(versions.get(c)));
  return { url: `${await ctx.renderer.stage()}/runtime/stage.html?${q}`, W, H };
}

type DesktopSecond = BakeLook & {
  from: number;
  to: number;
  out: string;
  theme: 'light' | 'dark';
  views?: number;
  told: (done: number) => void;
  counts: BakeCounts;
};
type NativeCache = { fresh: boolean; key: (n: number) => string; stored: (bytes: number) => void };

/** Bakes a pinned second with moga-capture, or returns false to restart the whole encode with Chromium. */
async function bakeCaptured(ctx: Context, c: Compiled, target: BakeTarget, how: DesktopSecond, cache: NativeCache): Promise<boolean> {
  const { from, to, out, theme, counts, told } = how;
  const cap = capture();
  if (!cap) return false;
  const { url, W, H } = await stagePage(ctx, c, target, theme, how);
  const fps = Math.round(c.meta.fps);
  const frames = Array.from({ length: to - from }, (_, k) => from + k);
  const input = ['-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${W}x${H}`, '-framerate', String(fps), '-i', '-'];
  try {
    const renderKeys = frameKeys(c, frames, { theme, scale: how.scale, quality: 97, alpha: true, dir: ctx.project.dir, preview: how });
    counts.encodes++;
    await encode(input, W * H, fps, out, ctx.signal, (write, signal) =>
      feedBakeFrames({
        dir: path.join(path.dirname(out), 'frames'),
        backend: cap.identity,
        keys: frames.map((n, i) => renderKeys[i] + cache.key(n)),
        from,
        size: W * H * 4,
        fresh: cache.fresh,
        stored: cache.stored,
        signal,
        counts,
        write,
        told,
        capture: (missing, got) =>
          cap.frames(
            url,
            W,
            H,
            how.scale !== 1,
            missing,
            how.views,
            (n, w, h, px) => {
              if (w !== W || h !== H) throw new Error(`frame ${n} came back ${w}×${h}, not ${W}×${H}`);
              return got(n, px);
            },
            signal,
          ),
      }),
    );
    return true;
  } catch (e) {
    if (ctx.signal?.aborted) throw e;
    // the render's pages bake from here on
    stopCapture();
    return false;
  }
}

/** Whether frames from..to draw an adjustment element. WebKit cannot grade them exactly (runtime/adjust.ts: no HTML in a
 * canvas, so the LUT is only fitted), so such a second bakes with the export's own Chromium and plays as it renders. An
 * adjustment element anywhere in a nested composition counts for every second. */
function grades(c: Compiled, from: number, to: number): boolean {
  const any = (k: Compiled, inside: (l: Compiled['groups'][number]['layers'][number]) => boolean) =>
    k.groups.some((g) => g.layers.some((l) => l.type === 'adjustment' && inside(l)));
  return any(c, (l) => l.startFrame < to && l.endFrame > from) || Object.values(c.nested ?? {}).some((k) => any(k, () => true));
}

async function bakeRendered(ctx: Context, c: Compiled, target: BakeTarget, how: DesktopSecond) {
  const { from, to, out, theme, counts, told, scale } = how;
  const fps = Math.round(c.meta.fps);
  // lossless frames (PNG) from the render's own pipeline and frame cache, then one encode
  const r = await ctx.renderer.run(
    ctx.renderer.renderToCache(target, {
      range: {
        fromFrame: from,
        toFrame: to,
        from: from / fps,
        to: to / fps,
        frames: to - from,
      },
      theme,
      scale,
      preview: how,
      quality: 97,
      workers: pagesFor(os.cpus().length >= 8 ? 4 : 2),
      alpha: true,
      // drawing the frames is most of the time: it is told as nine tenths of the second, the encode the rest
      onFrame: (done) => told(Math.floor(done * 0.9)),
    }),
    ctx.signal,
  );
  counts.drawn += r.rendered;
  counts.reused += r.cached;
  // Chromium rounds fractional pixel dimensions to a pixel; match the even dimensions of the other encoders.
  const { width, height } = bakeSize(c.meta.width, c.meta.height, scale);
  const input = ['-f', 'image2pipe', '-framerate', String(fps), '-i', '-', '-vf', `scale=${width}:${height},setsar=1`];
  counts.encodes++;
  await encode(input, width * height, fps, out, ctx.signal, async (write) => {
    let k = 0;
    const n = r.files.length,
      drawn = Math.floor(n * 0.9);
    for (const f of r.files) {
      await write(await fs.promises.readFile(f));
      told(drawn + Math.floor((++k * (n - drawn)) / n));
    }
  });
}

/** The web version's renderer bakes a second itself (web/src/render.ts). */
type BakeSecond = (
  target: BakeTarget,
  o: BakeLook & {
    theme: string;
    expectedKey: string;
    fresh?: boolean;
    fromFrame: number;
    toFrame: number;
    out: string;
    signal?: AbortSignal;
    onFrame?: (done: number) => void;
  },
) => Promise<boolean>;

/** How far the second baking now got, for the Studio (`/api/events` `bake`): its project, composition and second, and
 * the share of its frames done, a few times a second. */
export type BakeProgress = { project: string; composition: string; second: number; share: number; request?: string; framePart?: PreviewFrames };
export const bakeEvents = new EventEmitter();
/** A committed lossless picture is immediately playable. Video encode progress is sampled until the segment is published. */
const PROGRESS_MS = 100;
function progressOf(ctx: Context, composition: string, second: number, frames: number, request?: string, framePart?: PreviewFrames) {
  let last = 0;
  return (done: number) => {
    const now = Date.now();
    if (!framePart && done < frames && now - last < PROGRESS_MS) return;
    last = now;
    const e: BakeProgress = {
      project: path.resolve(ctx.project.dir),
      composition,
      second,
      share: Math.min(1, done / Math.max(1, frames)),
      request,
      ...(framePart ? { framePart } : {}),
    };
    bakeEvents.emit('bake', e);
  };
}

/** How much out/baked/ may hold unless told (the Studio's Settings): about an hour of 1080p60 film at the encoder's
 * rate. Past it the segments least recently baked or asked for go first (an edit leaves the seconds it changed behind). */
const BUDGET = 2 * 2 ** 30;
/** The web version keeps its baked seconds in browser storage, read a range at a time as the preview plays them (web/src/
 * store.ts keepCold), not in the tab's memory; its storage is the device's own, shared with every project's media
 * (web/src/budget.ts), so the cache stays within 1 GiB, whatever the Settings ask. */
const TAB_BUDGET = 2 ** 30;

/** Removes the segments least recently baked or asked for until out/baked/ is within its budget, never one of `keep`. */
export function prune(dir: string, keep: Set<string>, budget = BUDGET, withFrames = false, primary = false, order?: FrameOrder) {
  const all = fs
    .readdirSync(dir)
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

function bakeSpan(c: Compiled, group?: string) {
  if (!group) return { from: 0, to: bakeSeconds(c) };
  const g = c.groups.find((g) => g.id === group);
  if (!g) throw new Error(`Unknown inline composition: ${group}`);
  return { from: g.start, to: g.end };
}

const previewSettings = {
  framePreview: { type: 'boolean', description: 'Request independent lossless frames on a supported macOS engine. False selects video segments.' },
  composition: S.composition,
  keys: {
    type: 'boolean',
    description:
      "Include the segment keys of completed seconds, for matching decoder reports, and every second's key as `segments`, which the stage plays baked seconds by.",
  },
  theme: S.theme,
  lang: S.lang,
  group: { type: 'string', description: 'An inline composition open in its own Studio tab, in its local view.' },
  motion: {
    type: 'string',
    enum: ['full', 'fast', 'off'],
    description: 'Motion blur as the preview draws it (full by default; fast leaves whole-frame layers unstreaked; off draws none).',
  },
  scale: {
    type: 'number',
    enum: [...BAKE_SCALES],
    description: "The size to bake at, a share of the composition's: 1, or smaller for a preview shown smaller or drawn at a lower preview resolution.",
  },
  previewScale: {
    type: 'number',
    enum: Object.values(PREVIEW_SCALES),
    description: "The preview resolution used by a code layer's drawing buffers (1 by default).",
  },
};

// Experimental desktop store. The media-stamped capture key names the bytes, and the
// segment fingerprint lets the stage reject manifests for a different document or preview setting.
function framePreviewBackend(ctx: Context, enabled?: boolean) {
  return typeof process !== 'undefined' && (enabled ?? process.env.MOGA_FRAME_PREVIEW === '1') && !('bakeSecond' in ctx.renderer)
    ? previewCaptureIdentity()
    : null;
}
async function framePreview(ctx: Context, i: In, backend: string, write: boolean) {
  const target = { composition: i.composition, lang: i.lang };
  const c = ctx.project.compiled(target);
  const theme = i.theme ?? c.meta.theme ?? 'light';
  const scale = bakeScaleOf(i.scale);
  const how = { scale, motion: i.motion ?? 'full', previewScale: previewScaleOf(i.previewScale), group: i.group };
  const { width, height } = bakeSize(c.meta.width, c.meta.height, scale);
  const size = width * height * 4;
  const fps = Math.round(c.meta.fps);
  const span = bakeSpan(c, i.group);
  const start = Math.floor(span.from),
    end = Math.ceil(span.to);
  const selected = write ? i.frame : undefined;
  if (selected !== undefined && (selected < Math.floor(span.from * fps) || selected >= Math.min(c.frames, Math.ceil(span.to * fps))))
    throw new Error('Preview frame outside composition');
  const seconds: number[] =
    selected !== undefined
      ? [Math.floor(selected / fps)]
      : write && i.seconds
        ? [...new Set<number>(i.seconds)].filter((s) => s >= start && s < end)
        : Array.from({ length: end - start }, (_, j) => start + j);
  const parts: PreviewFrames[] = [];
  const keys: Record<number, string> = {};
  const counts = { drawn: 0, reused: 0, encodes: 0 };
  const done: number[] = [];
  let kept = 0,
    skipped = 0,
    pruned = false;
  const dir = path.join(ctx.outDir, 'baked'),
    framesDir = path.join(dir, 'frames');
  const budget = (i.keep ?? 2) * 2 ** 30;
  const variant = projectBakeKeys(c, theme, how.motion, scale, how.previewScale, how.group);
  const ns = seconds.flatMap((s) => Array.from({ length: Math.min(fps, c.frames - s * fps) }, (_, j) => s * fps + j));
  const pixelKeys = frameKeys(c, ns, { theme, scale, quality: 97, alpha: true, dir: ctx.project.dir, preview: how });
  const files = write ? undefined : new Set(fs.existsSync(framesDir) ? fs.readdirSync(framesDir) : []);
  // Past the budget, frames no current revision names go first, then this revision's farthest from the playhead; when
  // only frames nearer than the second being baked are left, baking stops and the rest plays live (pruneBakeFrames).
  let order: FrameOrder | undefined;
  let used = 0,
    full = false;
  const stop = new AbortController();
  const signal = ctx.signal ? AbortSignal.any([ctx.signal, stop.signal]) : stop.signal;
  const room = () => {
    const r = pruneBakeFrames(framesDir, budget, true, order);
    used = r.bytes;
    if (r.removed) pruned = true;
    return !r.full;
  };
  const stored = (added: number) => {
    used += added;
    if (used > budget && !room()) stop.abort();
  };
  if (write) {
    const all = Array.from({ length: Math.min(c.frames, end * fps) - start * fps }, (_, j) => start * fps + j);
    const at = Math.round((i.playhead ?? (selected !== undefined ? selected / fps : (seconds[0] ?? 0))) * fps);
    const rank = (n: number) => (n >= at ? n - at : 2 * (at - n));
    const frameOf = new Map(
      frameKeys(c, all, { theme, scale, quality: 97, alpha: true, dir: ctx.project.dir, preview: how }).map((p, j) => [
        bakeFrameFile(backend, p + variant.frame(all[j]!)),
        all[j]!,
      ]),
    );
    const limit = Math.max(0, ...(selected !== undefined ? [selected] : ns).map(rank));
    order = { rank: (name) => (frameOf.has(name) ? rank(frameOf.get(name)!) : undefined), limit };
    if (fs.existsSync(framesDir)) full = !room();
  }
  let pin: ReturnType<typeof holdPin> | undefined;
  let offset = 0;
  try {
    for (const second of seconds) {
      ctx.signal?.throwIfAborted();
      if (full) break;
      const from = second * fps,
        length = Math.min(fps, c.frames - from);
      const ids = pixelKeys.slice(offset, offset + length).map((p, j) => p + variant.frame(from + j));
      offset += length;
      const names = ids.map((id) => bakeFrameFile(backend, id));
      const part: PreviewFrames = {
        second,
        segment: variant.segment(second),
        fps,
        width,
        height,
        files: names.map((name) => ((files ? files.has(name) : fs.existsSync(path.join(framesDir, name))) ? name.slice(0, 64) : null)),
      };
      part.missing = Object.fromEntries(names.flatMap((name, j) => (part.files[j] ? [] : [[j, name.slice(0, 64)]])));
      parts.push(part);
      if ((i.expectedSegment && i.expectedSegment !== part.segment) || size > 32 * 2 ** 20 || !opaqueBake(c, i.group)) {
        part.files.fill(null);
        skipped++;
        continue;
      }
      if (write) {
        pin ??= holdPin(ctx.project, target, c);
        const before = counts.drawn;
        const progress = progressOf(ctx, i.composition, second, length, i.request, part);
        const index = selected === undefined ? 0 : selected - from;
        try {
          await feedBakeFrames({
            dir: framesDir,
            backend,
            keys: selected === undefined ? ids : [ids[index]!],
            from: from + index,
            size,
            previewWidth: width,
            stored,
            counts,
            fresh: !!i.fresh,
            pixels: false,
            signal,
            write: async () => {},
            told: (n) => {
              part.files[index + n - 1] = names[index + n - 1]!.slice(0, 64);
              delete part.missing![index + n - 1];
              if (selected === undefined) progress(n);
            },
            capture: async (missing, got) => {
              const cap = capture();
              if (!cap || cap.identity !== backend) throw new Error('Preview capture unavailable');
              const page = await stagePage(ctx, c, pin!, theme, how);
              await cap.frames(
                page.url,
                width,
                height,
                scale !== 1,
                missing,
                i.views,
                (n, w, h, px) => {
                  if (w !== width || h !== height) throw new Error('Unexpected preview dimensions');
                  return got(n, px);
                },
                signal,
              );
            },
          });
        } catch (e) {
          if (!stop.signal.aborted || ctx.signal?.aborted) throw e;
          full = true;
        }
        if (part.files.every(Boolean) && before === counts.drawn) kept++;
      }
      if (part.files.every(Boolean)) {
        done.push(second);
        keys[second] = part.segment;
      }
    }
  } finally {
    pin?.release();
    if (write && fs.existsSync(dir)) pruned = prune(dir, new Set(), budget, true, true, order) || pruned;
  }
  if (!write) return { seconds: end, baked: done, keys, frameParts: parts, ...(i.group ? { span } : {}) };
  return {
    composition: i.composition,
    seconds: seconds.length,
    baked: done.length - kept,
    kept,
    skipped,
    keys,
    frameParts: parts,
    pruned,
    ...(full ? { full } : {}),
    ...counts,
  };
}

export const BAKE_OPERATIONS: Operation[] = [
  {
    name: 'bake_status',
    writes: true,
    idempotent: true,
    fr: 'FR4',
    description: 'List completed preview seconds for this composition and its preview settings, restoring the playback index if a bake was interrupted.',
    input: {
      type: 'object',
      required: ['composition'],
      properties: previewSettings,
    },
    positional: ['composition'],
    run: (ctx, i) => {
      const backend = framePreviewBackend(ctx, i.framePreview);
      if (backend) return framePreview(ctx, i, backend, false);
      const c = ctx.project.compiled({ composition: i.composition, lang: i.lang });
      const span = bakeSpan(c, i.group);
      const seconds = Math.ceil(span.to);
      const dir = path.join(ctx.outDir, 'baked');
      const segments = fs.existsSync(dir) ? segmentsIn(dir) : [];
      if (segments.length || fs.existsSync(path.join(dir, 'index.json'))) writeIndex(dir, segments);
      const files = new Set(segments);
      const baked: number[] = [];
      const keys: Record<number, string> = {};
      // with keys, every second's: the stage plays a second baked only by the key worked out here (runtime/baked.ts)
      const all: Record<number, string> = {};
      if ((files.size || i.keys) && opaqueBake(c, i.group)) {
        const { segment } = projectBakeKeys(c, i.theme ?? c.meta.theme ?? 'light', i.motion, bakeScaleOf(i.scale), previewScaleOf(i.previewScale), i.group);
        for (let s = Math.floor(span.from); s < seconds; s++) {
          const key = segment(s);
          if (i.keys) all[s] = key;
          if (files.has(key)) {
            baked.push(s);
            if (i.keys) keys[s] = key;
          }
        }
      }
      return { seconds, baked, ...(i.group ? { span } : {}), ...(i.keys ? { keys, segments: all } : {}) };
    },
  },
  {
    name: 'bake',
    writes: true,
    idempotent: true,
    fr: 'FR4',
    description:
      'Bake seconds of a composition for the preview: each second rendered frame-exact and kept as a video in out/baked/ that the preview plays instead of painting. Seconds already baked as the composition is now are kept. Without seconds, the whole film.',
    input: {
      type: 'object',
      required: ['composition'],
      properties: {
        ...previewSettings,
        frame: { type: 'integer', minimum: 0, description: 'Capture only this frame of an experimental lossless desktop preview.' },
        expectedSegment: { type: 'string', description: 'Only capture while this part of the preview still matches this key.' },
        playhead: {
          type: 'number',
          minimum: 0,
          description:
            "Where the preview's playhead is, in seconds, for an experimental lossless desktop preview: past the disk budget, frames farthest from it go first, and none nearer than the second being baked.",
        },
        seconds: {
          type: 'array',
          items: { type: 'integer', minimum: 0 },
          description: 'Which seconds (0 is the first)',
        },
        views: {
          type: 'integer',
          minimum: 1,
          description:
            "Paint with at most this many of the Mac's WebKit capture views (one per performance core by default): fewer while the preview plays, so playing keeps the cores it needs.",
        },
        fresh: {
          type: 'boolean',
          description: 'Bake again even the seconds already baked as the composition is now (for measuring how long baking takes).',
        },
        keep: {
          type: 'number',
          minimum: 0.25,
          maximum: 1024,
          description: 'GiB of disk out/baked/ may hold (2 by default); past it the segments used least recently are removed.',
        },
        request: { type: 'string', maxLength: 128, description: 'An optional identifier echoed in progress events for this call.' },
      },
    },
    positional: ['composition'],
    run: async (ctx, i) => {
      const backend = framePreviewBackend(ctx, i.framePreview);
      if (backend) return framePreview(ctx, i, backend, true);
      if (i.frame !== undefined || i.expectedSegment !== undefined) throw new Error('This server does not support individual preview frames');
      const t0 = Date.now();
      const target: BakeTarget = { composition: i.composition, lang: i.lang };
      const c = ctx.project.compiled(target);
      const theme = i.theme ?? c.meta.theme ?? 'light';
      const fps = Math.round(c.meta.fps);
      const motion: string = i.motion ?? 'full';
      const scale = bakeScaleOf(i.scale);
      const previewScale = previewScaleOf(i.previewScale);
      const look = { motion, previewScale, ...(i.group ? { group: i.group } : {}) };
      const { segment, frame } = projectBakeKeys(c, theme, motion, scale, previewScale, i.group);
      const span = bakeSpan(c, i.group);
      const start = Math.floor(span.from),
        end = Math.ceil(span.to);
      const seconds: number[] = (i.seconds ?? Array.from({ length: end - start }, (_, n) => start + n)).filter((s: number) => s >= start && s < end);
      const dir = path.join(ctx.outDir, 'baked');
      fs.mkdirSync(dir, { recursive: true });
      const touched = new Set<string>();
      const keys: Record<number, string> = {};
      const opaque = opaqueBake(c, i.group);
      const inTab = (ctx.renderer as { bakeSecond?: BakeSecond }).bakeSecond?.bind(ctx.renderer);
      const counts = { drawn: 0, reused: 0, encodes: 0 };
      const budget = i.keep ? i.keep * 2 ** 30 : BUDGET;
      const framesDir = path.join(dir, 'frames');
      const cache: NativeCache = {
        fresh: !!i.fresh,
        stored: frameWriterBudget(framesDir, budget),
        key: frame,
      };
      let pinned: ReturnType<typeof holdPin> | undefined;
      let pruned = false;
      let skipped = 0,
        baked = 0,
        kept = 0;
      try {
        for (const s of seconds) {
          ctx.signal?.throwIfAborted();
          if (!opaque) {
            skipped++;
            continue;
          }
          const key = segment(s);
          const file = path.join(dir, `${key}.mp4`);
          if (!i.fresh && fs.existsSync(file)) {
            // asked for again: the newest, so the last to go when out/baked/ is full
            const now = new Date();
            fs.utimesSync(file, now, now);
            touched.add(path.basename(file));
            if (i.keys) keys[s] = key;
            kept++;
            continue;
          }
          const from = s * fps,
            to = Math.min(c.frames, from + fps);
          const tmp = `${file}.${process.pid}.${++nextPartial}.part`;
          const told = progressOf(ctx, i.composition, s, to - from, i.request);
          try {
            if (inTab) {
              if (
                !(await inTab(target, {
                  theme,
                  ...look,
                  scale,
                  expectedKey: key,
                  fresh: i.fresh,
                  fromFrame: from,
                  toFrame: to,
                  out: tmp,
                  signal: ctx.signal,
                  onFrame: told,
                }))
              ) {
                skipped++;
                continue;
              }
            } else {
              // Every stage in this bake reads the same revision, even if the project changes while an encoder waits.
              pinned ??= holdPin(ctx.project, target, c);
              const how = { ...look, scale, theme, views: i.views, from, to, out: tmp, counts, told };
              if (grades(c, from, to) || !(await bakeCaptured(ctx, c, pinned, how, cache))) await bakeRendered(ctx, c, pinned, how);
            }
            ctx.signal?.throwIfAborted();
            fs.renameSync(tmp, file);
          } catch (e) {
            fs.rmSync(tmp, { force: true });
            if (ctx.signal?.aborted) throw e;
            throw new Error(`bake: could not bake second ${s}: ${(e as Error).message}`);
          }
          touched.add(path.basename(file));
          if (i.keys) keys[s] = key;
          baked++;
        }
      } finally {
        // what was baked before a stop counts too
        pinned?.release();
        pruned = prune(dir, touched, inTab ? Math.min(budget, TAB_BUDGET) : budget, !inTab);
        writeIndex(dir);
      }
      return {
        composition: i.composition,
        theme,
        motion,
        scale,
        previewScale,
        seconds: seconds.length,
        baked,
        kept,
        skipped,
        ...(!inTab ? counts : {}),
        ...(i.keys ? { keys } : {}),
        ...(pruned ? { pruned } : {}),
        ms: Date.now() - t0,
      };
    },
  },
];
