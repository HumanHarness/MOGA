// Baking the preview (docs/decisions/studio.md#baked-frames): seconds of a composition rendered ahead, frame-exact, and
// kept on this computer as videos the stage plays instead of painting (runtime/baked.ts). Each second is one video
// segment named by the keys of its frames (core/bake-key.ts), so an edit re-bakes only the seconds it touched; they live
// in out/baked/, the project's cache, never in what it shares. out/baked/index.json lists the segments there are.
// On a Mac the encoder is VideoToolbox (the media engine, not the CPU); elsewhere x264. Part of the operation registry.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import type { Operation } from '../operation.ts';
import type { Context } from '../context.ts';
import type { Compiled } from '../../core/types.ts';
import { capture, stopCapture } from '../capture-mac.ts';
import { bakeSeconds, bakeSegmentKeyer } from '../../core/bake-key.ts';
import { S } from './inputs.ts';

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
  feed: (write: (b: Buffer) => Promise<void>) => Promise<void>,
): Promise<void> {
  const args = ['-v', 'error', '-y', ...input, ...encodeArgs(pixels)];
  args.push('-pix_fmt', 'yuv420p', '-g', String(fps), '-an', '-movflags', '+faststart', '-f', 'mp4', out);
  return new Promise((resolve, reject) => {
    const ff = spawn('ffmpeg', args, {
      stdio: ['pipe', 'ignore', 'pipe'],
      signal,
    });
    let err = '';
    ff.stderr.on('data', (d) => (err += d));
    ff.on('error', reject);
    ff.on('close', (code) => (code === 0 ? resolve() : reject(new Error(err.trim().split('\n').at(-1) || `exit ${code}`))));
    // EPIPE when ffmpeg ends early: its exit says why
    ff.stdin.on('error', () => {});
    // a write waits while ffmpeg is behind, and fails once ffmpeg is gone (stopped by `signal`, or ended early): waiting
    // for a drain that never comes held moga-capture's reading, and every bake after it, for good
    const write = (b: Buffer) =>
      new Promise<void>((resolve, reject) => {
        const gone = () => reject(new Error('ffmpeg ended'));
        if (signal?.aborted || ff.stdin.destroyed) return gone();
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
    feed(write).then(
      () => ff.stdin.end(),
      (e) => {
        ff.kill();
        reject(e);
      },
    );
  });
}

/** The stage's pages, one version of a composition each: moga-capture loads its views again for a new one. */
const versions = new WeakMap<object, number>();
let version = 0;

/** Where moga-capture paints a composition's stage, and at what size. */
async function stagePage(ctx: Context, c: Compiled, composition: string, theme: string, how: { motion: string; scale: number }) {
  // at half resolution the page lays the stage out at its size, scaled down whole (never zoomed: WebKit would keep
  // small text at its smallest size); sizes even, as 4:2:0 needs
  const even = (n: number) => Math.max(2, Math.round((n * how.scale) / 2) * 2);
  if (!versions.has(c)) versions.set(c, ++version);
  const q = new URLSearchParams({ composition, theme, motion: how.motion, v: String(versions.get(c)) });
  return { url: `${await ctx.renderer.stage()}/runtime/stage.html?${q}`, W: even(c.meta.width), H: even(c.meta.height) };
}

/** How long one frame from the middle of each of `seconds` takes moga-capture to paint and hand over (ms), one after
 * another; null where it cannot run. The page is loaded first, so its loading is not counted. */
async function probeCaptured(ctx: Context, c: Compiled, composition: string, theme: string, how: { motion: string; scale: number }, seconds: number[]) {
  const cap = capture();
  if (!cap) return null;
  const { url, W, H } = await stagePage(ctx, c, composition, theme, how);
  const fps = Math.round(c.meta.fps);
  const at = (s: number) => Math.min(c.frames - 1, s * fps + Math.floor(fps / 2));
  await cap.frames(url, W, H, how.scale !== 1, [at(seconds[0] ?? 0)], () => {});
  const ms: Record<number, number> = {};
  for (const s of seconds) {
    ctx.signal?.throwIfAborted();
    const t0 = performance.now();
    await cap.frames(url, W, H, how.scale !== 1, [at(s)], () => {});
    ms[s] = Math.round(performance.now() - t0);
  }
  return ms;
}

/** Bakes frames [from, to) of the stage with moga-capture (ops/capture-mac.ts) into `out`; false where it cannot run. */
async function bakeCaptured(
  ctx: Context,
  c: Compiled,
  composition: string,
  theme: string,
  how: { motion: string; scale: number },
  from: number,
  to: number,
  out: string,
): Promise<boolean> {
  const cap = capture();
  if (!cap) return false;
  const { url, W, H } = await stagePage(ctx, c, composition, theme, how);
  const fps = Math.round(c.meta.fps);
  const frames = Array.from({ length: to - from }, (_, k) => from + k);
  const input = ['-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${W}x${H}`, '-framerate', String(fps), '-i', '-'];
  try {
    await encode(input, W * H, fps, out, ctx.signal, (write) =>
      cap.frames(url, W, H, how.scale !== 1, frames, (n, w, h, px) => {
        if (w !== W || h !== H) throw new Error(`frame ${n} came back ${w}×${h}, not ${W}×${H}`);
        return write(px);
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

/** How much out/baked/ may hold unless told (the Studio's Settings): about an hour of 1080p60 film at the encoder's
 * rate. Past it the segments least recently baked or asked for go first (an edit leaves the seconds it changed behind). */
const BUDGET = 2 * 2 ** 30;

/** Removes the segments least recently baked or asked for until out/baked/ is within its budget, never one of `keep`. */
export function prune(dir: string, keep: Set<string>, budget = BUDGET) {
  const all = fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.mp4'))
    .map((f) => ({ f, ...fs.statSync(path.join(dir, f)) }))
    .sort((a, b) => a.mtimeMs - b.mtimeMs);
  let total = all.reduce((n, x) => n + x.size, 0);
  for (const x of all) {
    if (total <= budget) break;
    if (keep.has(x.f)) continue;
    fs.rmSync(path.join(dir, x.f), { force: true });
    total -= x.size;
  }
}

/** Writes out/baked/index.json: the segments there are. */
function writeIndex(dir: string) {
  const segments = fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.mp4'))
    .map((f) => f.slice(0, -4))
    .sort();
  fs.writeFileSync(path.join(dir, 'index.json'), JSON.stringify({ version: 3, segments }) + '\n');
}

export const BAKE_OPERATIONS: Operation[] = [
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
        composition: S.composition,
        theme: S.theme,
        seconds: {
          type: 'array',
          items: { type: 'integer', minimum: 0 },
          description: 'Which seconds (0 is the first)',
        },
        motion: {
          type: 'string',
          enum: ['full', 'fast', 'off'],
          description:
            "Motion blur as the preview draws it (full by default; fast leaves whole-frame layers unstreaked; off draws none). Only full bakes without the Mac's WebKit capture.",
        },
        scale: {
          type: 'number',
          enum: [1, 0.5],
          description: "The size to bake at: 1 (the composition's), or 0.5 for the preview's half resolution. Only 1 bakes without the Mac's WebKit capture.",
        },
        probe: {
          type: 'boolean',
          description:
            "Bake nothing: time how long one frame from the middle of each second takes the Mac's WebKit capture to paint (ms per second, null without it), so the preview knows which seconds are too heavy to play live before they play.",
        },
        keep: {
          type: 'number',
          minimum: 0.25,
          maximum: 1024,
          description: 'GiB of disk out/baked/ may hold (2 by default); past it the segments used least recently are removed.',
        },
      },
    },
    positional: ['composition'],
    run: async (ctx, i) => {
      const t0 = Date.now();
      const c = ctx.project.compiled({ composition: i.composition });
      const theme = i.theme ?? c.meta.theme ?? 'light';
      const fps = Math.round(c.meta.fps);
      const motion: string = i.motion ?? 'full';
      const scale: number = i.scale === 0.5 ? 0.5 : 1;
      const segment = bakeSegmentKeyer(c, theme, motion, scale);
      const all = bakeSeconds(c);
      const seconds: number[] = (i.seconds ?? Array.from({ length: all }, (_, s) => s)).filter((s: number) => s < all);
      if (i.probe) return { composition: i.composition, probe: await probeCaptured(ctx, c, i.composition, theme, { motion, scale }, seconds) };
      const dir = path.join(ctx.outDir, 'baked');
      fs.mkdirSync(dir, { recursive: true });
      const touched = new Set<string>();
      let skipped = 0,
        baked = 0,
        kept = 0;
      try {
        for (const s of seconds) {
          ctx.signal?.throwIfAborted();
          const file = path.join(dir, `${segment(s)}.mp4`);
          if (fs.existsSync(file)) {
            // asked for again: the newest, so the last to go when out/baked/ is full
            const now = new Date();
            fs.utimesSync(file, now, now);
            touched.add(path.basename(file));
            kept++;
            continue;
          }
          const from = s * fps,
            to = Math.min(c.frames, from + fps);
          const tmp = `${file}.${process.pid}.part`;
          try {
            if (!(await bakeCaptured(ctx, c, i.composition, theme, { motion, scale }, from, to, tmp))) {
              // the render's pages draw motion blur in full and at full size only: a preview that draws less plays such
              // seconds live
              if (motion !== 'full' || scale !== 1) {
                skipped++;
                continue;
              }
              // lossless frames (PNG) from the render's own pipeline and frame cache, then one encode
              const r = await ctx.renderer.run(
                ctx.renderer.renderToCache(
                  { composition: i.composition },
                  {
                    range: {
                      fromFrame: from,
                      toFrame: to,
                      from: from / fps,
                      to: to / fps,
                      frames: to - from,
                    },
                    theme: i.theme,
                    scale: 1,
                    quality: 97,
                    workers: os.cpus().length >= 8 ? 4 : 2,
                    alpha: true,
                  },
                ),
                ctx.signal,
              );
              await encode(['-f', 'image2pipe', '-framerate', String(fps), '-i', '-'], c.meta.width * c.meta.height, fps, tmp, ctx.signal, async (write) => {
                for (const f of r.files) await write(await fs.promises.readFile(f));
              });
            }
          } catch (e) {
            fs.rmSync(tmp, { force: true });
            if (ctx.signal?.aborted) throw e;
            throw new Error(`bake: could not bake second ${s}: ${(e as Error).message}`);
          }
          fs.renameSync(tmp, file);
          touched.add(path.basename(file));
          baked++;
        }
      } finally {
        // what was baked before a stop counts too
        prune(dir, touched, i.keep ? i.keep * 2 ** 30 : BUDGET);
        writeIndex(dir);
      }
      return {
        composition: i.composition,
        theme,
        motion,
        scale,
        seconds: seconds.length,
        baked,
        kept,
        skipped,
        ms: Date.now() - t0,
      };
    },
  },
];
