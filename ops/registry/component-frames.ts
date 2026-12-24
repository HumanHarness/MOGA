// The same standalone placement for Agent pictures, library cards and package covers.
// Generated placements and any converted dependencies live under out/ only.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { PNG } from 'pngjs';
import { COMPONENT_ERRORS, lintDoc } from '../../core/lint.ts';
import { componentSource } from './component-source.ts';
import { previewDoc, previewHint } from '../component-build.ts';
import { readProjectComponents } from '../components.ts';
import type { Context } from '../context.ts';
import { trimRect, trimStills } from '../ink.ts';
import { convertProject } from './convert-project.ts';
import { initProject } from '../projects.ts';
import { parseTsx } from '../tsx-parse.ts';
import { printTree, type TsxEl, type TsxTree } from '../../core/tsx-tree.ts';
import { MG, Project } from '../project.ts';
import type { Still, Theme } from '../render.ts';
import { tsxDefinition } from '../tsx-components.ts';

type Time = number | string;
type Request = {
  t?: Time | Time[];
  from?: Time;
  to?: Time;
  count?: number;
  theme?: Theme;
  cover?: boolean;
  dur?: number;
  attrs?: Record<string, unknown>;
  animate?: boolean;
};

export const componentKey = (name: string) => 'component-' + crypto.createHash('sha256').update(name).digest('hex').slice(0, 24);

function samples(o: Request, dur: number, fps = 30) {
  const end = Math.max(1, Math.round(dur * fps));
  const frame = (t: Time) => Math.max(0, Math.min(end - 1, Math.round(MG.toFrames(t, fps))));
  if (o.t !== undefined) return (Array.isArray(o.t) ? o.t : [o.t]).map(frame);
  const a = frame(o.from ?? 0);
  const b = Math.max(a, Math.min(end, Math.round(MG.toFrames(o.to ?? dur, fps))) - 1);
  const n = o.count ?? 6;
  return n === 1 ? [Math.round((a + b) / 2)] : [...new Set(Array.from({ length: n }, (_, k) => Math.round(a + ((b - a) * k) / (n - 1))))];
}

function ordered(files: Still[], frames: number[]) {
  const byFrame = new Map(files.map((f) => [f.frame, f]));
  return frames.map((f) => {
    const file = byFrame.get(f);
    if (!file) throw new Error(`missing component frame ${f}`);
    return file;
  });
}

export async function componentStills(ctx: Context, name: string, o: Request): Promise<Still[]> {
  const def = tsxDefinition(ctx.project.dir, name);
  // The rendered file name depends on the request, never on a caller-supplied path.
  const theme = o.theme ?? 'light';
  const key = componentKey(name);
  const outDir = path.join(
    ctx.outDir,
    'components',
    key,
    theme,
    o.cover ? 'cover' : 'full',
    crypto.createHash('sha256').update(JSON.stringify(o)).digest('hex').slice(0, 16),
  );
  const tmp = path.join(ctx.project.dir, 'out', 'tmp');
  if (def) {
    const { fps } = def.timing;
    const duration = o.dur ?? def.timing.duration;
    const frames = samples(o, duration, fps);
    const folder = path.join(tmp, 'compositions');
    const file = path.join(folder, crypto.randomUUID() + '.tsx');
    const from = path.relative(folder, def.file).split(path.sep).join('/');
    if (/['"\\\r\n]/.test(from)) throw new Error('unsupported component import');
    const attrs = Object.entries(o.attrs ?? {})
      .map(([k, v]) => {
        if (!Object.hasOwn(def.params, k) || !/^[a-zA-Z_]\w*$/.test(k) || k === 'id') throw new Error(`unknown component parameter "${k}"`);
        if (!['string', 'boolean', 'number'].includes(typeof v)) throw new Error(`expected a scalar for "${k}"`);
        return ` ${k}={${JSON.stringify(v)}}`;
      })
      .join('');
    const source = componentSource(from, { duration, fps }, theme, attrs);
    fs.mkdirSync(folder, { recursive: true });
    fs.writeFileSync(file, source);
    try {
      return await renderPlacement(ctx, file, frames, theme, outDir, o.cover);
    } finally {
      fs.unlinkSync(file);
    }
  }

  // A 0.x package already on disk keeps its author's framing and script diagnostics.
  const components = ctx.project.components();
  const schema = Object.hasOwn(components, name) && components[name];
  if (!schema) {
    const broken = readProjectComponents(ctx.project.dir).problems.find((p) => p.tag === name);
    throw new Error(broken?.error ?? `unknown component "${name}" (search kind component)`);
  }
  const dur = o.dur ?? previewHint(schema).dur ?? 2;
  const doc = previewDoc(name, schema, { dur, attrs: o.attrs, animate: o.animate ?? schema['x-moga-source'] === 'project' });
  const lint = lintDoc(MG.compile(doc, ctx.project.tokens()), { components }).filter((x) => COMPONENT_ERRORS.has(x.rule));
  if (lint.length) throw new Error(lint.map((x) => x.message).join('; '));
  const frames = samples(o, dur);
  await ctx.convertReady?.();
  const dir = path.join(tmp, crypto.randomUUID());
  const file = path.join(dir, 'compositions', name + '.tsx');
  try {
    initProject('Preview', dir);
    const converted = await convertProject({ project: new Project(dir) }, { theme }, new Map([[name, doc]]), ctx);
    const page = converted.pages.length ? path.join(dir, 'pages', name, 'index.html') : undefined;
    return await renderPlacement(ctx, file, frames, theme, outDir, o.cover, page);
  } catch (e) {
    // its script threw: the component's name and what it said, not the page made for it here and the stack in it
    const threw = /: frame \d+: moga\.\w+ failed: (?:Error: )?(.+?)(?: \| |$)/.exec((e as Error).message)?.[1];
    throw threw ? new Error(`<${name}>: ${threw}`, { cause: e }) : e;
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

async function renderPlacement(ctx: Context, file: string, frames: number[], theme: Theme, outDir: string, cover?: boolean, page?: string) {
  const relative = (file: string) => path.relative(ctx.project.dir, file).split(path.sep).join('/');
  const unique = [...new Set(frames)];
  const tree = parseTsx(fs.readFileSync(file, 'utf8'));
  const root = tree.root[0]!;
  if (page) {
    const src = JSON.stringify(relative(page));
    const relocate = (el: TsxEl) => {
      if (el.tag === 'Html') el.attrs.src = src;
      el.children.forEach(relocate);
    };
    relocate(root);
  }
  fs.writeFileSync(file, printTree(tree));
  const draw = (film: string, folder: string, scale?: number) => ctx.renderer.stills({ composition: relative(film) }, unique, { theme, outDir: folder, scale });
  const files = await draw(file, outDir);
  if (cover)
    await cutSharp(
      files,
      async ({ outDir, scale, clip }) => {
        const size = { width: '{' + Math.round(clip.w * scale) + '}', height: '{' + Math.round(clip.h * scale) + '}' };
        const place = { x: '{' + -clip.x * scale + '}', y: '{' + -clip.y * scale + '}', scale: '{' + scale + '}' };
        const cover: TsxTree = {
          $tsx: 1,
          form: 'value',
          tops: [{ id: 'import:./' + path.basename(file), src: 'import Whole from ' + JSON.stringify('./' + path.basename(file)) + ';' }],
          root: [{ ...root, id: 'cover', attrs: { ...root.attrs, ...size }, children: [{ id: 'whole', tag: 'Whole', attrs: place, children: [] }] }],
        };
        const at = file.replace(/\.tsx$/, '-cover.tsx');
        fs.writeFileSync(at, printTree(cover));
        try {
          return await draw(at, outDir, scale);
        } finally {
          fs.unlinkSync(at);
        }
      },
      outDir + '-sharp-' + crypto.randomUUID(),
    );
  return ordered(files, frames);
}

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
  draw: (o: { outDir: string; scale: number; clip: { x: number; y: number; w: number; h: number } }) => Promise<Still[]>,
  outDir: string,
) {
  const paths = files.map((f) => f.file);
  const rect = trimRect(paths, 16 / 9);
  const scale = rect ? Math.min(MAX_SCALE, +(SHARP_W / rect.w).toFixed(2)) : 1;
  if (rect && scale >= 1.5) {
    try {
      const sharp = await draw({ outDir, scale, clip: rect });
      const size = sharp[0] && PNG.sync.read(fs.readFileSync(sharp[0].file));
      // drawn as asked: the part alone, at the scale asked
      if (size && sharp.length === paths.length && Math.abs(size.width - rect.w * scale) <= 2) {
        sharp.forEach((f, k) => fs.renameSync(f.file, paths[k]!));
        return;
      }
    } finally {
      fs.rmSync(outDir, { recursive: true, force: true });
    }
  }
  trimStills(paths, 16 / 9);
}
