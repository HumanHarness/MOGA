// What an agent cutting a talking-head video uses on a track composition written in TSX (issue 1865), beside reading and
// editing the file: where a clip's sound is quiet (find_silence), which the file cannot say, and many stretches of its
// source taken out in one step (cut). core/tsx-cut.ts and core/quiet.ts do the work. Part of the operation registry (DP6).
import fs from 'node:fs';
import path from 'node:path';
import { levelAt, quietLevel, quietRanges } from '../../core/quiet.ts';
import { cutSource, sourceOf, type SourceRange } from '../../core/tsx-cut.ts';
import { findElement } from '../../core/tsx-attr.ts';
import { clipOf, fpsOf, isTrackTree } from '../../core/tsx-tracks.ts';
import type { TsxTree } from '../../core/tsx-tree.ts';
import type { Context } from '../context.ts';
import { levelsFrom } from '../peaks.ts';
import { ensurePeaks } from '../waveform.ts';
import type { Operation } from '../operation.ts';
import { readTsx, writeTsxTree } from '../tsx-nodes.ts';
import { tsxOf } from './tsx-read.ts';
import { checked } from './tsx-ops.ts';
import { refused } from '../../core/error-code.ts';

const COMPOSITION = { type: 'string', description: 'The track composition (compositions/<name>.tsx), by name' };
const CLIP = { type: 'string', description: 'The clip, by id (<track>/<id> when two tracks hold that id)' };
/** The level is taken over windows of this many seconds: two of the finest bins of a file's peaks (ops/waveform.ts). */
const WINDOW = 0.02;

/** The composition's file and tree, refused unless it is a track composition written in TSX. */
function trackFile(ctx: Context, i: { composition: string }, op: string): { rel: string; tree: TsxTree } {
  const rel = tsxOf(ctx, i);
  if (!rel) throw new Error(`${op} is for track compositions written in TSX: no compositions/${i.composition}.tsx`);
  const tree = readTsx(ctx.project.dir, rel).tree;
  if (!isTrackTree(tree)) throw new Error(`${op} is for track compositions (timeline="tracks"): ${i.composition} is a layer composition`);
  return { rel, tree };
}

/** A clip's file, the seconds of it it plays, and the file on disk. */
function played(ctx: Context, tree: TsxTree, name: string) {
  const { clip } = clipOf(tree, name);
  const f = findElement(tree, `${tree.root[0]!.id}/${clip.track}/${clip.id}`);
  if ('why' in f) throw refused(f);
  const src = sourceOf(f.el);
  if ('why' in src) throw refused(src);
  const file = path.join(ctx.project.dir, src.file);
  if (!fs.existsSync(file)) throw new Error(`${src.file}, which \`${clip.id}\` plays, is not in the project`);
  const seconds = ((clip.to - clip.from) / fpsOf(tree)) * src.speed;
  return { clip, src, file, seconds };
}

export const TRACK_CUT_OPERATIONS: Operation[] = [
  {
    name: 'cut',
    fr: 'FR1',
    description:
      "Take many stretches of a clip's source out of a track composition in one step, one undo. ranges are seconds of the file the clip plays (as find_silence and a transcript's word times give them; the file gives each clip's offset and speed); they may touch, overlap or run past the clip: each is cut to what the clip plays, and one wholly outside it is skipped. Each stretch goes from the clip's own track and every track that syncs (its sound separated onto a track of its own goes with it), and the gap closes (ripple); ripple false only cuts the clip and leaves the gaps. Refused on a locked track, or where the ripple would change one. Answers the clip's parts left, what was removed, how many clips moved earlier, and the seconds taken out.",
    mutates: true,
    input: {
      type: 'object',
      required: ['composition', 'clip', 'ranges'],
      properties: {
        composition: COMPOSITION,
        clip: CLIP,
        ranges: {
          type: 'array',
          minItems: 1,
          description: 'What to take out, in seconds of the source file',
          items: {
            type: 'object',
            required: ['from', 'to'],
            properties: { from: { type: 'number' }, to: { type: 'number' } },
          },
        },
        ripple: { type: 'boolean', description: 'Close the gaps (default true)' },
      },
    },
    run(ctx, input) {
      const i = input as { composition: string; clip: string; ranges: SourceRange[]; ripple?: boolean };
      const { rel, tree } = trackFile(ctx, i, 'cut');
      return checked(ctx, rel, () => {
        const fps = fpsOf(tree);
        const c = cutSource(tree, i.clip, i.ranges, i.ripple !== false);
        writeTsxTree(ctx.project.dir, rel, c.tree);
        const s = (f: number) => +(f / fps).toFixed(3);
        return {
          parts: c.parts,
          removed: c.removed,
          ...(c.changed.length ? { changed: c.changed } : {}),
          moved: c.moved,
          cut: c.spans.map(([a, b]) => [s(a), s(b)]),
          seconds: s(c.spans.reduce((n, [a, b]) => n + b - a, 0)),
          ...(c.skipped.length ? { skipped: c.skipped.map((k) => `range ${k + 1} is outside what ${i.clip} plays`) } : {}),
        };
      });
    },
  },
  {
    name: 'find_silence',
    fr: 'FR1',
    description:
      "Where a clip's sound is quiet, in seconds of its source file, ready for cut's ranges: the stretches below level (dB) for at least min seconds (default 0.5), with pad seconds of quiet left at each side (default 0.1). Without level, it is worked out from the clip: half way between its noise floor and its speech level (the 10th and 90th percentile of its loudness). Answers the level used, the noise floor and speech level, to set level when a pause is missed (raise it) or a soft word is taken (lower it). Read-only.",
    input: {
      type: 'object',
      required: ['composition', 'clip'],
      properties: {
        composition: COMPOSITION,
        clip: CLIP,
        level: {
          type: 'number',
          description: 'Quieter than this is silence, in dB below full scale (default: from the clip, between its noise floor and speech)',
        },
        min: { type: 'number', description: 'The shortest silence, in seconds (default 0.5)' },
        pad: { type: 'number', description: 'Seconds of silence kept at each side (default 0.1)' },
      },
    },
    async run(ctx, input) {
      const i = input as { composition: string; clip: string; level?: number; min?: number; pad?: number };
      const { tree } = trackFile(ctx, i, 'find_silence');
      const p = played(ctx, tree, i.clip);
      const [min, pad] = [i.min ?? 0.5, i.pad ?? 0.1];
      if (!(min >= 0) || !(pad >= 0)) throw new Error('min and pad are seconds, 0 or more');
      // the file's peaks, kept for the timeline's waveform too (ops/waveform.ts)
      const peaks = await ensurePeaks(ctx.project.dir, p.file, 'asked');
      const levels = peaks ? levelsFrom(peaks, p.src.offset, p.seconds, WINDOW) : new Float32Array(0);
      if (!levels.length) throw new Error(`${p.src.file} has no sound where \`${p.clip.id}\` plays it`);
      const [noise, speech] = [levelAt(levels, 0.1), levelAt(levels, 0.9)];
      const o = { window: WINDOW, level: i.level ?? quietLevel(noise, speech), min, pad };
      const quiet = quietRanges(levels, o).map((r) => ({ from: +(p.src.offset + r.from).toFixed(3), to: +(p.src.offset + r.to).toFixed(3) }));
      return {
        clip: p.clip.id,
        file: p.src.file,
        played: [+p.src.offset.toFixed(3), +(p.src.offset + p.seconds).toFixed(3)],
        level: o.level,
        noise,
        speech,
        quiet,
        seconds: +quiet.reduce((n, r) => n + r.to - r.from, 0).toFixed(3),
      };
    },
  },
];
