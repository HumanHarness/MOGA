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
import { bakeSeconds, bakeSegmentKeyer } from '../../core/bake-key.ts';
import { S } from './inputs.ts';

let encoder: string[] | null = null;
/** The encoder's arguments: HEVC from VideoToolbox on a Mac (every Mac that runs the app decodes it in hardware; at a
 * given size it keeps more detail than H.264, bench/bake-mac/rate.ts; MOGA_BAKE_RATE sets its bitrate for measuring),
 * else x264 at CRF 12, which every desktop decodes. */
function encodeArgs(): string[] {
  if (!encoder) {
    const list = spawnSync('ffmpeg', ['-hide_banner', '-encoders'], { encoding: 'utf8' }).stdout ?? '';
    encoder =
      process.platform === 'darwin' && list.includes('hevc_videotoolbox')
        ? ['-c:v', 'hevc_videotoolbox', '-b:v', process.env.MOGA_BAKE_RATE ?? '12M', '-tag:v', 'hvc1']
        : ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '12'];
  }
  return encoder;
}

/** Encodes a second's frames (PNG files, in order) into one video at `out`, without holding up the server meanwhile;
 * `signal` ends ffmpeg. */
function encode(files: string[], fps: number, out: string, signal?: AbortSignal): Promise<void> {
  const args = ['-v', 'error', '-y', '-f', 'image2pipe', '-framerate', String(fps), '-i', '-', ...encodeArgs()];
  args.push('-pix_fmt', 'yuv420p', '-g', String(fps), '-an', '-movflags', '+faststart', '-f', 'mp4', out);
  return new Promise((resolve, reject) => {
    const ff = spawn('ffmpeg', args, { stdio: ['pipe', 'ignore', 'pipe'], signal });
    let err = '';
    ff.stderr.on('data', (d) => (err += d));
    ff.on('error', reject);
    ff.on('close', (code) => (code === 0 ? resolve() : reject(new Error(err.trim().split('\n').at(-1) || `exit ${code}`))));
    // EPIPE when ffmpeg ends early: its exit says why
    ff.stdin.on('error', () => {});
    void (async () => {
      for (const f of files) {
        if (!ff.stdin.write(await fs.promises.readFile(f))) await new Promise((r) => ff.stdin.once('drain', r));
      }
      ff.stdin.end();
    })().catch(reject);
  });
}

/** How much out/baked/ may hold: about half an hour of 1080p60 film at the encoder's rate. Past it the segments
 * least recently baked or asked for go first (an edit leaves the seconds it changed behind). */
const BUDGET = 1 << 30;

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
        seconds: { type: 'array', items: { type: 'integer', minimum: 0 }, description: 'Which seconds (0 is the first)' },
      },
    },
    positional: ['composition'],
    run: async (ctx, i) => {
      const t0 = Date.now();
      const c = ctx.project.compiled({ composition: i.composition });
      const theme = i.theme ?? c.meta.theme ?? 'light';
      const fps = Math.round(c.meta.fps);
      const segment = bakeSegmentKeyer(c, theme);
      const all = bakeSeconds(c);
      const seconds: number[] = (i.seconds ?? Array.from({ length: all }, (_, s) => s)).filter((s: number) => s < all);
      const dir = path.join(ctx.outDir, 'baked');
      fs.mkdirSync(dir, { recursive: true });
      const touched = new Set<string>();
      let baked = 0,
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
          // lossless frames (PNG) from the render's own pipeline and frame cache, then one encode
          const r = await ctx.renderer.run(
            ctx.renderer.renderToCache(
              { composition: i.composition },
              {
                range: { fromFrame: from, toFrame: to, from: from / fps, to: to / fps, frames: to - from },
                theme: i.theme,
                scale: 1,
                quality: 97,
                workers: os.cpus().length >= 8 ? 4 : 2,
                alpha: true,
              },
            ),
            ctx.signal,
          );
          const tmp = `${file}.${process.pid}.part`;
          try {
            await encode(r.files, fps, tmp, ctx.signal);
          } catch (e) {
            fs.rmSync(tmp, { force: true });
            if (ctx.signal?.aborted) throw e;
            throw new Error(`bake: ffmpeg could not encode second ${s}: ${(e as Error).message}`);
          }
          fs.renameSync(tmp, file);
          touched.add(path.basename(file));
          baked++;
        }
      } finally {
        // what was baked before a stop counts too
        prune(dir, touched);
        writeIndex(dir);
      }
      return { composition: i.composition, theme, seconds: seconds.length, baked, kept, ms: Date.now() - t0 };
    },
  },
];
