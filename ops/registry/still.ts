// A single frame export path for the Studio's cards and the Agent's full-size frames.
import { componentCards, covers } from '../covers.ts';
import { rpcOperation } from '../operation.ts';
import { componentStills } from './component-frames.ts';
import { EXPORT_FRAME } from './export-frame.ts';
import { fpsOf, needTarget, OWN_THEME, stillsDir, rel, target, toFrame } from './inputs.ts';
import { stillView } from '../colour-views.ts';

export const STILL = rpcOperation('still', {
  fr: 'FR4',
  description:
    'Render PNG frames of a composition or component (use the import path returned by search kind component) at the given times (headless). Times snap to whole frames; t: [2.5, "80f", "4b"]. A composition is drawn through the project\'s delivery view (set_delivery_view), as covers are; view asks for another, or none.',
  positional: ['composition', 't'],
  image: true,
  run: async (ctx, i) => {
    if (i.width && !i.cover) throw new Error('width is for a cover: ask with cover: true');
    if (i.component !== undefined) {
      if (i.composition || i.lang) throw new Error('give component alone');
      const frames = await componentStills(ctx, i.component, { t: i.t, theme: i.theme, cover: i.cover, attrs: i.attrs, dur: i.dur });
      const files = i.width ? await componentCards(ctx.project, ctx.outDir, frames, i.width) : frames;
      return files.map((f) => ({ frame: f.frame, t: +f.t.toFixed(3), file: rel(ctx, f.file) }));
    }
    needTarget(i);
    if (i.theme) throw new Error(OWN_THEME);
    const frames = i.t.map((t: number | string) => toFrame(ctx, i, t));
    // a reference picture: through the project's delivery view unless another is asked for, never the monitor's
    const view = await stillView(ctx.project, i.view);
    const draw = (outDir: string, requested = frames, width?: number) =>
      ctx.renderer.stills(target(i), requested, { outDir, width, ...(view ? { view } : {}) });
    const files = i.cover
      ? await covers(ctx.project, ctx.outDir, target(i), frames, fpsOf(ctx, i), draw, i.width, view?.fingerprint)
      : await draw(stillsDir(ctx, i));
    // a character no face has is drawn as a box: said with its frame, so it is seen before a video is made
    return files.map(({ frame, t, file, noGlyph, unsupportedGlyphs, missing }) => ({
      frame,
      t: +t.toFixed(3),
      file: rel(ctx, file),
      ...(noGlyph ? { noGlyph } : {}),
      ...(unsupportedGlyphs ? { unsupportedGlyphs } : {}),
      ...(missing ? { missing } : {}),
    }));
  },
});

/** A frame as a picture: the Agent's and cards' PNG stills, and the person's exported PNG, JPEG or WebP. */
export const PICTURES = [STILL, EXPORT_FRAME];
