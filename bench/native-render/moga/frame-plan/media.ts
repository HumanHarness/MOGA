import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { footageIndex } from '../../../../ops/references.ts';
import type { Compiled } from '../../../../core/types.ts';
import type { Sources } from './plan.ts';

export const digest = (bytes: Buffer | string) => createHash('sha256').update(bytes).digest('hex');
export const compositionRevision = (c: Compiled, sources: Sources) => digest(JSON.stringify([c, sources]));

export function prepare(dir: string, c: Compiled) {
  const sources: Sources = {};
  for (const l of c.groups.flatMap((g) => g.layers)) {
    if (l.type !== 'video') continue;
    const src = String(l.props.src).replace(/^\/media\//, 'media/');
    if (sources[src]) continue;
    const index = footageIndex(dir, src, c.meta.fps);
    if (!index) throw new Error('no stage sample index for ' + src);
    const file = path.join(dir, src);
    // Preserve original integer stream ticks. The WebCodecs index uses seconds relative to stream start.
    const probe = JSON.parse(
      execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=time_base:frame=pts', '-of', 'json', file], {
        encoding: 'utf8',
      }),
    );
    const pts = probe.frames.map((f: { pts: number }) => f.pts) as number[];
    if (pts.length !== index.samples.length || !pts.every((n, i) => Number.isSafeInteger(n) && (!i || n > pts[i - 1]!)))
      throw new Error('ambiguous presentation timestamps for ' + src);
    sources[src] = { timeBase: probe.streams[0].time_base, pts, frames: index.frames, sha256: digest(fs.readFileSync(file)) };
  }
  return { sources, revision: compositionRevision(c, sources) };
}
