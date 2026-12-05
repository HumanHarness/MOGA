// Baking the preview's frames ahead (FR7, docs/decisions/studio.md#baked-frames): the Studio asks for the frames around
// the playhead while a person is not touching the preview, and for a stretch they pick; the CLI can bake one too. Part
// of the operation registry (DP6); the frames are made by ops/bake.ts.
import type { Operation } from '../operation.ts';
import { MG } from '../project.ts';
import { bakerOf } from '../bake.ts';
import { S, range, target } from './inputs.ts';

export const BAKE_OPERATIONS: Operation[] = [
  {
    name: 'bake',
    writes: true,
    idempotent: true,
    fr: 'FR7',
    description:
      "Bake a stretch of a composition's frames for the preview: each frame painted ahead in a page laid out as the preview lays out its stage (width in CSS pixels and device pixel ratio), kept compressed in the project's cache (out/cache/bake), so the preview shows it at once instead of painting it, the same pixels. An edit makes the frames it changes unbaked; the rest stay baked. Frames where a video clip shows, and films with no ground of their own, are painted live and never baked. Bakes at most max frames a call, nearest near first. Answers baked (made now), already (baked before), never (painted live), ms.",
    input: {
      type: 'object',
      required: ['composition', 'width'],
      properties: {
        composition: S.composition,
        element: S.element,
        from: S.time,
        to: S.time,
        near: { ...S.time, description: 'Bake the frames nearest this time first (the playhead); default from' },
        width: { type: 'integer', minimum: 16, maximum: 8192, description: "The preview stage's width in CSS pixels" },
        dpr: { type: 'number', exclusiveMinimum: 0, maximum: 8, default: 1, description: "The preview's device pixel ratio" },
        browser: {
          type: 'string',
          maxLength: 400,
          description:
            "The preview's browser, its brands and full versions as the stage reports them; default MOGA's own Chromium. Frames are baked only in that very build",
        },
        max: { type: 'integer', minimum: 1, maximum: 100000, default: 30, description: 'Frames to bake at most in this call' },
        theme: S.theme,
        lang: S.lang,
      },
    },
    positional: ['composition'],
    run: async (ctx, i) => {
      const tg = target(i);
      const r = range(ctx, i);
      const c = ctx.project.compiled(tg);
      const near = i.near === undefined ? r.fromFrame : Math.round(MG.toFrames(i.near, c.meta.fps, c.meta.bpm));
      return bakerOf(ctx.project, ctx.renderer).bake(tg, {
        from: r.fromFrame,
        to: r.toFrame,
        near,
        theme: i.theme,
        view: { width: i.width, dpr: i.dpr ?? 1, ...(i.browser ? { browser: i.browser } : {}) },
        max: i.max ?? 30,
        signal: ctx.signal,
      });
    },
  },
];
