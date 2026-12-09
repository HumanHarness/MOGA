// preview_component: a component drawn on its own, frames over a stretch in light and dark, as a contact sheet; with
// trim, each frame cut to what it draws (the library's card of a project component). Part of the operation registry
// (DP6): ops/registry.ts lists it in OPERATIONS.
import path from 'node:path';
import { COMPONENT_ERRORS, lintDoc } from '../../core/lint.ts';
import { previewDoc, previewHint } from '../component-build.ts';
import { readProjectComponents } from '../components.ts';
import { trimRect, trimStills } from '../ink.ts';
import { PNG } from 'pngjs';
import fs from 'node:fs';
import type { Operation } from '../operation.ts';
import { MG } from '../project.ts';
import { contactSheet } from '../render.ts';
import { rel } from './inputs.ts';

export const PREVIEW_COMPONENT: Operation = {
  name: 'preview_component',
  fr: 'FR4',
  description:
    'Look at a component on its own before putting it in a composition: frames over `dur` seconds as a contact sheet, in light and dark (or one theme), in a 1920×1080 frame, with props set (attrs) and keyframes on its animatable props (anim: [{ prop: "attr:<prop>", at, dur, from, to, ease? }]). Unset, they come from its schema\'s "x-moga-preview" { w, h, x?, y?, attrs, anim, dur } (how the Hub\'s live preview and its packed cover show it: write one before publishing), else it covers the whole frame and every animatable number of a project component runs from its minimum to its maximum (else 0 to 1). Returns the sheets, each frame and any script error the component threw (fix those first).',
  input: {
    type: 'object',
    required: ['tag'],
    properties: {
      tag: { type: 'string' },
      attrs: { type: 'object', description: 'Props, as an element sets them' },
      anim: { type: 'array', items: { type: 'object' }, description: "Keyframes, as an element's anim[]" },
      dur: { type: 'number', exclusiveMinimum: 0, maximum: 30, description: 'Seconds (default: its x-moga-preview dur, else 2)' },
      frames: { type: 'integer', minimum: 1, maximum: 12, default: 6 },
      w: { type: 'number', minimum: 16, maximum: 1920, description: 'Its box (default: its x-moga-preview w, else the whole frame)' },
      h: { type: 'number', minimum: 16, maximum: 1080, description: 'Its box (default: its x-moga-preview h, else the whole frame)' },
      theme: { enum: ['light', 'dark', 'both'], default: 'both' },
      trim: {
        type: 'boolean',
        description: 'Cut each frame to what it draws (the same 16:9 box for every frame of a theme, with a margin), so a small component fills a card',
      },
    },
  },
  positional: ['tag'],
  image: true,
  run: async (ctx, i) => {
    const schema = ctx.project.components()[i.tag];
    if (!schema) {
      const broken = readProjectComponents(ctx.project.dir).problems.find((p) => p.tag === i.tag);
      throw new Error(broken?.error ?? `unknown component "${i.tag}" (search kind component)`);
    }
    const dur = i.dur ?? previewHint(schema).dur ?? 2;
    const doc = previewDoc(i.tag, schema, { dur, w: i.w, h: i.h, attrs: i.attrs, anim: i.anim, animate: schema['x-moga-source'] === 'project' });
    const lint = lintDoc(MG.compile(doc, ctx.project.tokens()), { components: ctx.project.components() }).filter((x) => COMPONENT_ERRORS.has(x.rule));
    if (lint.length) throw new Error(lint.map((x) => x.message).join('; '));
    const n = i.frames ?? 6;
    const frames = Array.from({ length: n }, (_, k) => Math.round(((dur * 30 - 1) * k) / Math.max(1, n - 1)));
    const themes = i.theme === 'light' || i.theme === 'dark' ? [i.theme] : (['light', 'dark'] as const);
    const out = path.join(ctx.outDir, 'components', i.tag);
    const sheets: Record<string, string> = {};
    const errors = new Set<string>();
    let stills: { frame: number; t: number; file: string; theme: string }[] = [];
    for (const theme of themes) {
      const r = await ctx.renderer.docStills(ctx.project.withStageComponents(doc), frames, { theme, outDir: path.join(out, theme) });
      r.errors.forEach((e) => errors.add(e));
      if (i.trim)
        await cutSharp(r.files, (o) => ctx.renderer.docStills(ctx.project.withStageComponents(doc), frames, { theme, ...o }), path.join(out, `${theme}-sharp`));
      stills = stills.concat(r.files.map((f) => ({ frame: f.frame, t: +f.t.toFixed(3), file: rel(ctx, f.file), theme })));
      // one frame is its own sheet
      sheets[theme] = rel(
        ctx,
        r.files.length > 1 ? await contactSheet(r.files, path.join(out, `${i.tag}-sheet-${theme}.png`), Math.min(n, 3)) : r.files[0].file,
      );
    }
    return { tag: i.tag, sheets, frames: stills, errors: [...errors] };
  },
};

/** How wide a cut frame is drawn at least, when its part of the frame is narrower: a card's cover (the library's, the
 * Hub's at up to 2 MB) stays sharp at twice a card's width. */
const SHARP_W = 1280;
/** At most this many pixels a CSS pixel. */
const MAX_SCALE = 8;

/** Cuts each frame to what any of them draws (trimStills); a small part is drawn again at more pixels a CSS pixel and
 * only that part, so the cut is sharp rather than enlarged. A renderer that draws no more pixels (the web version)
 * keeps the plain cut. */
async function cutSharp(
  files: { file: string }[],
  draw: (o: { outDir: string; scale: number; clip: { x: number; y: number; w: number; h: number } }) => Promise<{ files: { file: string }[] }>,
  outDir: string,
) {
  const paths = files.map((f) => f.file);
  const rect = trimRect(paths, 16 / 9);
  const scale = rect ? Math.min(MAX_SCALE, +(SHARP_W / rect.w).toFixed(2)) : 1;
  if (rect && scale >= 1.5) {
    try {
      const sharp = await draw({ outDir, scale, clip: rect });
      const size = sharp.files[0] && PNG.sync.read(fs.readFileSync(sharp.files[0].file));
      // drawn as asked: the part alone, at the scale asked
      if (size && sharp.files.length === paths.length && Math.abs(size.width - rect.w * scale) <= 2) {
        sharp.files.forEach((f, k) => fs.renameSync(f.file, paths[k]!));
        fs.rmSync(outDir, { recursive: true, force: true });
        return;
      }
    } catch {
      // the plain cut below
    }
    fs.rmSync(outDir, { recursive: true, force: true });
  }
  trimStills(paths, 16 / 9);
}

/** How long the Studio's component tab plays a component that does not say (its x-moga-preview dur). */
export const STAGE_SECONDS = 3;

export const COMPONENT_STAGE: Operation = {
  name: 'component_stage',
  fr: 'FR4',
  description:
    "A project component on a stage of its own, read-only: the stage document that draws it alone (framed as preview_component frames it, its animatable props running from their minimum to their maximum unless its x-moga-preview says otherwise) with its built code, the project's tokens and how long it plays. The Studio's component tab (a double click on a component in the library) plays it; to look at it, use preview_component.",
  input: {
    type: 'object',
    required: ['tag'],
    properties: { tag: { type: 'string' } },
  },
  positional: ['tag'],
  run: (ctx, i) => {
    const schema = ctx.project.components()[i.tag];
    if (!schema) {
      const broken = readProjectComponents(ctx.project.dir).problems.find((p) => p.tag === i.tag);
      throw new Error(broken?.error ?? `unknown component "${i.tag}" (search kind component)`);
    }
    const dur = previewHint(schema).dur ?? STAGE_SECONDS;
    const doc = previewDoc(i.tag, schema, {
      dur,
      animate: schema['x-moga-source'] === 'project',
    });
    return {
      kind: 'component',
      name: i.tag,
      title: schema.title || i.tag,
      doc: ctx.project.withStage(doc),
      tokens: ctx.project.tokens(),
      duration: dur,
    };
  },
};

/** A component looked at on its own: as a contact sheet, and on the Studio's stage. */
export const COMPONENT_LOOKS = [PREVIEW_COMPONENT, COMPONENT_STAGE];
