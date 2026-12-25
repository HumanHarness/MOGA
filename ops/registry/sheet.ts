// The contact sheet: a few frames of each shot of a composition, on one picture. Part of the operation registry (DP6).
import path from 'node:path';
import type { Context } from '../context.ts';
import type { Operation } from '../operation.ts';
import { contactSheet } from '../render.ts';
import { tsxWhere } from '../tsx-where.ts';
import { keyFrames, through } from '../verify.ts';
import { langSuffix, rel, S, target } from './inputs.ts';

/** The frames of a film in TSX: through each group and composition placed right in it, and through the film itself when
 * it has other elements of its own; null for one in JSON. */
function filmFrames(ctx: Context, composition: string, per: number): number[] | null {
  const film = tsxWhere(ctx.project, composition);
  if (!film) return null;
  const top = film.elements.filter((e) => e.path.length === 2);
  const nested = top.filter((e) => e.tag === 'Group' || e.src?.startsWith('compositions/'));
  const shots = nested.length && nested.length === top.length ? nested : [{ start: 0, end: film.duration }, ...nested];
  const frame = (t: number) => Math.round(Math.min(t, film.duration) * film.fps);
  return through(
    shots.map((s) => ({ startFrame: frame(s.start), endFrame: frame(s.end) })),
    per,
  );
}

export const SHEET: Operation = {
  name: 'sheet',
  fr: 'FR4',
  description:
    'Contact sheet (PNG grid) of a composition: several frames per shot (each composition nested in it, or the whole when it nests none), labelled with their time. For exact times use still; to see motion, preview.',
  input: {
    type: 'object',
    required: ['composition'],
    properties: {
      composition: S.composition,
      theme: S.theme,
      lang: S.lang,
      per: { type: 'integer', minimum: 1, maximum: 6, default: 3, description: 'Frames per shot' },
    },
  },
  positional: ['composition'],
  image: true,
  run: async (ctx, i) => {
    const per = i.per || i.perScene || 3;
    const frames = filmFrames(ctx, i.composition, per) ?? keyFrames(ctx.project.compiled(target(i)), per);
    const name = `${i.composition}${langSuffix(i)}`;
    const files = await ctx.renderer.stills(target(i), frames, { theme: i.theme, outDir: path.join(ctx.outDir, 'tmp', name) });
    const out = await contactSheet(files, path.join(ctx.outDir, `${name}-sheet${i.theme ? '-' + i.theme : ''}.png`), 4, ctx.signal);
    return { file: rel(ctx, out) };
  },
};
