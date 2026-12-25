// What operations share about their input: schema pieces (an element or a group, the common properties in S, a list of
// motion presets) and the small helpers that read an input (the composition or asset it names, a stretch of time or
// history). Part of the operation registry (DP6).
import { timeFields } from '../../core/timeline-rpc.ts';
import { renderFields } from '../../core/render-rpc.ts';
import { formatFields } from '../../core/composition-rpc.ts';
import { MOTION_LIST, UNIT, oneOrMany } from '../../core/edit-rpc.ts';
export { MOTION_LIST, UNIT, oneOrMany };
import { type In } from '../operation.ts';
import { MG, type Target } from '../project.ts';
import type { Context } from '../context.ts';
import * as history from '../history.ts';
import type { UIMessageChunk } from 'ai';
import { relPath } from '../rel.ts';
import fs from 'node:fs';
import path from 'node:path';
import type { Range } from '../../core/types.ts';
import { formatOf } from '../../core/tsx-tree.ts';
import { valueOf } from '../../core/tsx-values.ts';
import { tsxWorld } from '../../core/tsx-world.ts';
import { parseTsx } from '../tsx-parse.ts';
import { tsxTarget } from '../tsx-target.ts';
import { coded } from '../../core/error-code.ts';

/** An element id, or a list of ids that move as one (a card and its label). */
export type Unit = string | string[];
/** One object, or a list of them. */
export const S = {
  ...timeFields,
  side: formatFields.side,
  format: formatFields.format,
  orientation: formatFields.orientation,
  fps: formatFields.fps,
  name: formatFields.name,
  theme: renderFields.theme,
  element: renderFields.element,
  lang: renderFields.lang,
  background: renderFields.background,
};
// The command line waits for every render: its process ends with the command.
export const background = (ctx: Context, i: In) => !!i.background && ctx.surface !== undefined && ctx.surface !== 'cli';
/** An operation result the HTTP surface sends as an AI SDK UI message stream instead of JSON. */
export class UIStream {
  readonly stream: ReadableStream<UIMessageChunk>;
  constructor(stream: ReadableStream<UIMessageChunk>) {
    this.stream = stream;
  }
}
export const target = (i: In): Target => ({ ...(i.asset ? { asset: i.asset } : { composition: i.composition }), ...(i.lang ? { lang: i.lang } : {}) });
export const langSuffix = (i: In) => (i.lang ? '-' + i.lang : '');
export const needTarget = (i: In) => {
  if (!i.asset === !i.composition) throw new Error('give exactly one of composition or asset');
};
export const rel = (ctx: Context, f: string) => relPath(ctx.project.dir, f);
/** A stretch of the history: from..to, or one commit (from its parent to it). */
export const stretch = (ctx: Context, i: In): { from: string; to: string } => {
  if (i.commit && !i.from) {
    const c = history.get(ctx.project, i.commit);
    if (!c.parent) throw new Error(`commit ${c.id} is where the history starts: nothing before it to compare`);
    return { from: c.parent, to: c.id };
  }
  if (!i.from) throw new Error('give from (and to), or commit');
  return { from: i.from, to: i.to ?? 'now' };
};
/** A TSX composition's clock (its fps and length in frames) and its file read as trees, when the input names one. */
function tsxClock(ctx: Context, i: In) {
  const rel = tsxTarget(ctx.project.dir, target(i));
  if (!rel) return null;
  const read = (r: string) => {
    try {
      return parseTsx(fs.readFileSync(path.join(ctx.project.dir, r), 'utf8'));
    } catch {
      return undefined;
    }
  };
  const tree = read(rel);
  const f = tree && formatOf(tree);
  if (!f) throw new Error(`${rel} does not read as a composition`);
  const fps = f.fps || 30;
  return { rel, read, fps, frames: Math.max(1, Math.round(f.duration * fps)) };
}
export const range = (ctx: Context, i: In): Range => {
  const tsx = tsxClock(ctx, i);
  if (!tsx) return MG.frameRange(ctx.project.compiled(target(i)), { element: i.element, from: i.from, to: i.to });
  const { fps, frames } = tsx;
  let a = 0,
    b = frames;
  if (i.element) {
    const el = tsxWorld(tsx.read, tsx.rel)?.element(i.element);
    if (!el) throw coded('element/missing', { id: i.element }, `element "${i.element}" not found`);
    a = Math.round(el.start * fps);
    b = Math.round(el.end * fps);
  }
  if (i.from !== undefined) a = Math.round(MG.toFrames(i.from, fps));
  if (i.to !== undefined) b = Math.round(MG.toFrames(i.to, fps));
  a = Math.max(0, Math.min(a, frames));
  b = Math.max(a + 1, Math.min(b, frames));
  return { fromFrame: a, toFrame: b, from: a / fps, to: b / fps, frames: b - a };
};
/** The frame rate a composition or asset counts its frames at. */
export const fpsOf = (ctx: Context, i: In) => tsxClock(ctx, i)?.fps ?? ctx.project.compiled(target(i)).meta.fps;
/** The size a composition or asset is drawn at. */
export function frameSize(ctx: Context, i: In): { width: number; height: number } {
  const tsx = tsxClock(ctx, i);
  return tsx ? formatOf(tsx.read(tsx.rel)!)! : ctx.project.compiled(target(i)).meta;
}
/** The colour scheme a composition draws its tokens in, as it names it. */
export function schemeOf(ctx: Context, i: In): { seed?: string; variant?: string; theme?: string } | undefined {
  const tsx = tsxClock(ctx, i);
  if (!tsx) return ctx.project.stageDoc(i.composition).meta;
  const attrs = tsx.read(tsx.rel)!.root[0]!.attrs;
  const word = (k: string) => {
    const v = attrs[k] === undefined ? undefined : valueOf(attrs[k]);
    return v?.kind === 'text' ? v.text : undefined;
  };
  return { seed: word('seed'), variant: word('variant'), theme: word('theme') };
}
export const toFrame = (ctx: Context, i: In, t: number | string) => {
  const tsx = tsxClock(ctx, i);
  if (tsx) return Math.min(tsx.frames - 1, Math.round(MG.toFrames(t, tsx.fps)));
  const c = ctx.project.compiled(target(i));
  return Math.min(c.frames - 1, Math.round(MG.toFrames(t, c.meta.fps, c.meta.bpm)));
};

/** Where plain stills of a target go. */
export const stillsDir = (ctx: { outDir: string }, i: { asset?: string; composition?: string; lang?: string }) =>
  path.join(ctx.outDir, 'stills', (i.asset || i.composition) + langSuffix(i));
