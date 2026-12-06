// Baking the preview (docs/decisions/studio.md#baked-frames): seconds of a composition rendered ahead, frame-exact, and
// kept on this computer as videos the stage plays instead of painting (runtime/baked.ts). Each second is one H.264
// segment named by the keys of its frames (core/bake-key.ts), so an edit re-bakes only the seconds it touched; they live
// in out/baked/, the project's cache, never in what it shares. out/baked/index.json lists the segments there are.
// On a Mac the encoder is VideoToolbox (the media engine, not the CPU); elsewhere x264. Part of the operation registry.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import type { Operation } from '../operation.ts';
import { bakeSeconds, bakeSegmentKeyer } from '../../core/bake-key.ts';
import { S } from './inputs.ts';

let encoder: string[] | null = null;
/** The encoder's arguments: VideoToolbox where this ffmpeg has it (20 Mbit/s: 45 dB at the worst frame of the sample's
 * heaviest stretch on an M3), else x264 at CRF 12. */
function encodeArgs(): string[] {
  if (!encoder) {
    const list = spawnSync('ffmpeg', ['-hide_banner', '-encoders'], { encoding: 'utf8' }).stdout ?? '';
    encoder =
      process.platform === 'darwin' && list.includes('h264_videotoolbox')
        ? ['-c:v', 'h264_videotoolbox', '-b:v', '20M']
        : ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '12'];
  }
  return encoder;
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
      let baked = 0,
        kept = 0;
      for (const s of seconds) {
        const file = path.join(dir, `${segment(s)}.mp4`);
        if (fs.existsSync(file)) {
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
        );
        const tmp = `${file}.${process.pid}.part`;
        const e = spawnSync(
          'ffmpeg',
          [
            '-v',
            'error',
            '-y',
            '-f',
            'image2pipe',
            '-framerate',
            String(fps),
            '-i',
            '-',
            ...encodeArgs(),
            '-pix_fmt',
            'yuv420p',
            '-g',
            String(fps),
            '-an',
            '-movflags',
            '+faststart',
            '-f',
            'mp4',
            tmp,
          ],
          { input: Buffer.concat(r.files.map((f) => fs.readFileSync(f))), maxBuffer: 1 << 26 },
        );
        if (e.status !== 0) {
          fs.rmSync(tmp, { force: true });
          throw new Error(`bake: ffmpeg could not encode second ${s}: ${String(e.stderr).trim().split('\n').at(-1)}`);
        }
        fs.renameSync(tmp, file);
        baked++;
      }
      writeIndex(dir);
      return { composition: i.composition, theme, seconds: seconds.length, baked, kept, ms: Date.now() - t0 };
    },
  },
];
