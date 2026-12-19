// The waveform the timeline draws along a clip (docs/decisions/timeline.md#clips): a sound's or a video's pyramid of
// peaks (ops/waveform.ts), its shape and then a level's tiles. Part of the operation registry (DP6).
import fs from 'node:fs';
import path from 'node:path';
import type { Context } from '../context.ts';
import { rpcOperation, type Operation } from '../operation.ts';
import { videoPath } from '../media-ids.ts';
import { mediaTypeOf } from '../media-meta.ts';
import { TILE, tileOf } from '../peaks.ts';
import { ensurePeaks, keptPyramid, silentPeaks } from '../waveform.ts';

/** The file a clip's src names: a sound or video in the project, or a linked reference. */
export function soundFile(ctx: Context, src: string): string {
  const { dir, config } = ctx.project;
  const rel = videoPath(dir, src);
  const f = path.resolve(dir, rel.replace(/^\/(media\/)/, '$1'));
  const inside = !path.relative(dir, f).startsWith('..') && !path.isAbsolute(path.relative(dir, f));
  const linked = (config.references ?? []).some((l) => path.resolve(dir, l) === f);
  if (!inside && !linked) throw new Error(`${src} is not a file of this project or a linked reference`);
  const type = mediaTypeOf(f);
  if (type !== 'audio' && type !== 'video') throw new Error(`${src} is not a sound or a video`);
  if (!fs.existsSync(f)) throw new Error(`${src} is not in the project`);
  return f;
}

export const WAVEFORM_OPERATIONS: Operation[] = [
  rpcOperation('waveform', {
    fr: 'FR1',
    writes: true,
    idempotent: true,
    positional: ['src'],
    description:
      "A sound's or a video's waveform as the timeline draws it, from peaks kept per file at several resolutions (worked out once, in the background). Without level: the levels' sizes, finest first (bin: seconds a finest bin spans; factor: bins of a level in one of the level above), or state working (asked for now: ask again) or none (no sound). With level and tile: that tile's lowest and highest samples, interleaved signed bytes in base64.",
    run: (ctx, i) => {
      const f = soundFile(ctx, i.src);
      const dir = ctx.project.dir;
      const p = keptPyramid(dir, f);
      if (!p) {
        if (silentPeaks(dir, f)) return { state: 'none' };
        // a clip on screen without one: worked out as `asked` (one queued `later` on import moves up); asked again
        ensurePeaks(dir, f, 'asked').catch(() => {});
        return { state: 'working' };
      }
      return {
        state: 'ready',
        bin: p.bin,
        factor: p.factor,
        levels: p.levels.map((l) => l.min.length),
        tile: TILE,
        duration: +p.duration.toFixed(3),
        ...(i.level !== undefined && i.tile !== undefined ? { peaks: tileOf(p, i.level, i.tile) } : {}),
      };
    },
  }),
];
