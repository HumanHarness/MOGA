// look: what an agent sees of a composition, asset, reference, picture, video or component as one image: one frame,
// the frames at a list of times, or a grid over a stretch, each tile with its time under it.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { ffmpeg } from '../ffmpeg.ts';
import { operation, type In } from '../operation.ts';
import type { Context } from '../context.ts';
import { MG } from '../project.ts';
import { filePath } from '../media-ids.ts';
import { Library } from '../library.ts';
import { lookSheet, type Still } from '../render.ts';
import { mediaKind, probeReference, referenceFile, referenceFrame } from '../references.ts';
import { langSuffix, needTarget, range, rel, target, toFrame } from './inputs.ts';

/** A grid's columns x rows: up to five across and four down. */
export const GRID = {
  type: 'string',
  pattern: '^[1-5]x[1-4]$',
  default: '2x2',
  description: 'Columns x rows, up to 5x4, over a stretch (a list of times lays itself out)',
};
/** The grid that holds n frames at chosen times: at most four across, as few rows as fit. */
const gridFor = (n: number): [number, number] => {
  const cols = n <= 1 ? 1 : n <= 4 ? 2 : n <= 9 ? 3 : 4;
  return [cols, Math.ceil(n / cols)];
};
/** n frames spread over from..to (both ends in), or its middle for one. */
const spread = (from: number, to: number, n: number) =>
  n === 1 ? [Math.round((from + to) / 2)] : [...new Set(Array.from({ length: n }, (_, k) => Math.round(from + ((to - from) * k) / (n - 1))))];
type Region = { x: number; y: number; w: number; h: number };
type TabStill = (file: string, out: string, o?: { t?: number; region?: Region; crop?: boolean }) => Promise<string>;
/** The tab decodes pictures and video frames itself (web/src/render.ts mediaStill); the desktop asks ffmpeg. */
const tabStill = (ctx: Context): TabStill | undefined => (ctx.renderer as { mediaStill?: TabStill }).mediaStill?.bind(ctx.renderer);
/** A reference video's frame at t (seconds) written to out, its region boxed or (crop) cut out, on either target. */
export async function referenceStill(ctx: Context, ref: string, t: number, out: string, o: { region?: Region; crop?: boolean } = {}): Promise<string> {
  const tab = tabStill(ctx);
  return tab ? tab(referenceFile(ctx.project.dir, ref), out, { t, ...o }) : referenceFrame(ctx.project.dir, ref, t, out, o);
}

/** look: what is asked for as one image (lookSheet), and the frames in it. */
export async function look(ctx: Context, i: In): Promise<{ file: string; frames: { t: number; frame: number }[] }> {
  // a list of times: those frames, in one sheet laid out to fit them
  const times: (number | string)[] | undefined = Array.isArray(i.t) ? i.t : undefined;
  if (times && (i.from !== undefined || i.to !== undefined)) throw new Error('t is a list of times and from/to a stretch: give one of the two');
  const [cols, rows] = times
    ? gridFor(times.length)
    : String(i.grid ?? '2x2')
        .split('x')
        .map(Number);
  const n = cols * rows;
  const one = i.t !== undefined && !times;
  const e = i.example ? new Library(ctx.project).example(i.example) : undefined;
  // a file under media/: a video is looked at as a reference is, a picture as it is
  const media = i.media === undefined ? undefined : filePath(ctx.project.dir, String(i.media));
  if (media && !fs.existsSync(path.join(ctx.project.dir, media))) throw new Error(`no media file "${media}" (search kind media)`);
  const ref: string | undefined =
    (i.reference && filePath(ctx.project.dir, String(i.reference))) ?? (media && mediaKind(media) === 'video' ? media : undefined) ?? e?.reference;
  const tab = tabStill(ctx);
  let files: Still[];
  let name: string;
  if (media && !ref) {
    if (mediaKind(media) !== 'image') throw new Error(`look shows pictures and videos; "${media}" is ${mediaKind(media) ?? 'neither'}`);
    name = path.basename(media);
    const file = path.join(ctx.outDir, 'tmp', 'look', `${name}.png`);
    if (tab) files = [{ frame: 0, t: 0, file: await tab(path.join(ctx.project.dir, media), file) }];
    else {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      const r = spawnSync(ffmpeg(), ['-y', '-v', 'error', '-i', path.join(ctx.project.dir, media), '-frames:v', '1', file]);
      if (r.status) throw new Error(r.stderr.toString());
      files = [{ frame: 0, t: 0, file }];
    }
  } else if (ref) {
    // a reference: its own seconds (or frames), at t, across from/to, or across all of it
    const r = probeReference(ctx.project.dir, ref);
    const sec = (v: number | string) => MG.toFrames(v, r.fps) / r.fps;
    const region = e?.region;
    const at = times
      ? times.map((t) => Math.min(sec(t), r.duration - 1 / r.fps))
      : one
        ? [sec(i.t)]
        : i.from !== undefined || i.to !== undefined || e?.from !== undefined || e?.t !== undefined
          ? (() => {
              const a = i.from !== undefined ? sec(i.from) : (e?.from ?? e?.t ?? 0);
              const b = i.to !== undefined ? sec(i.to) : (e?.to ?? e?.t ?? r.duration);
              return a === b ? [a] : spread(a * r.fps, Math.min(b, r.duration) * r.fps - 1, n).map((f) => f / r.fps);
            })()
          : spread(0, r.duration * r.fps - 1, n).map((f) => f / r.fps);
    name = path.basename(ref);
    files = await Promise.all(
      at.map(async (t) => {
        const file = path.join(ctx.outDir, 'tmp', 'look', `${name}-${t.toFixed(3)}.png`);
        return { frame: Math.round(t * r.fps), t, file: await referenceStill(ctx, ref, t, file, { region }) };
      }),
    );
  } else if (i.component) {
    if (times) throw new Error('a component is looked at over its own stretch: give grid, not a list of times');
    const p = (await operation('preview_component').run(ctx, { tag: i.component, frames: one ? 1 : n, theme: i.theme ?? 'light' })) as {
      frames: { frame: number; t: number; file: string }[];
    };
    name = i.component;
    files = p.frames.map((f) => ({ ...f, file: path.resolve(ctx.project.dir, f.file) }));
  } else {
    // a composition or an asset, or the one an example judged
    const tg: In = { ...i, composition: i.composition ?? e?.composition, asset: i.asset ?? e?.asset };
    if (e && !one && !times && i.from === undefined && i.to === undefined) {
      if (e.t !== undefined) tg.t = e.t;
      else if (e.from !== undefined) Object.assign(tg, { from: e.from, to: e.to ?? e.from });
    }
    needTarget(tg);
    const frames = times
      ? [...new Set(times.map((t) => toFrame(ctx, tg, t)))]
      : tg.t !== undefined
        ? [toFrame(ctx, tg, tg.t)]
        : (({ fromFrame, toFrame: end }) => spread(fromFrame, end - 1, n))(range(ctx, tg));
    name = (tg.asset || tg.composition) + langSuffix(i);
    files = await ctx.renderer.stills(target(tg), frames, { theme: i.theme, outDir: path.join(ctx.outDir, 'tmp', 'look', name) });
  }
  const span =
    files.length === 1
      ? `f${files[0].frame}`
      : times
        ? `at-${crypto
            .createHash('sha1')
            .update(files.map((f) => f.frame).join(','))
            .digest('hex')
            .slice(0, 8)}`
        : `f${files[0].frame}-${files.at(-1)!.frame}-${cols}x${rows}`;
  const out = path.join(ctx.outDir, 'tmp', 'look', `${name}-${span}${i.theme ? '-' + i.theme : ''}.jpg`);
  const file = await lookSheet(files, out, { cols, rows, maxEdge: i.max_edge ?? 1280 });
  return { file: rel(ctx, file), frames: files.map((f) => ({ t: +f.t.toFixed(3), frame: f.frame })) };
}
