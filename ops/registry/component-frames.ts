// The same standalone placement for Agent pictures, library cards and package covers.
// Only the temporary composition goes under out/. Its imports resolve in the original project.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { PNG } from 'pngjs';
import { COMPONENT_ERRORS, lintDoc } from '../../core/lint.ts';
import { PREVIEW_FRAME, previewDoc, previewHint } from '../component-build.ts';
import { readProjectComponents } from '../components.ts';
import type { Context } from '../context.ts';
import { trimRect, trimStills } from '../ink.ts';
import { MG } from '../project.ts';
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

const FPS = 30;
export const componentKey = (name: string) => 'component-' + crypto.createHash('sha256').update(name).digest('hex').slice(0, 24);

function samples(o: Request, dur: number) {
  const end = Math.max(1, Math.round(dur * FPS));
  const frame = (t: Time) => Math.max(0, Math.min(end - 1, Math.round(MG.toFrames(t, FPS))));
  if (o.t !== undefined) return (Array.isArray(o.t) ? o.t : [o.t]).map(frame);
  const a = frame(o.from ?? 0);
  const b = Math.max(a, Math.min(end, Math.round(MG.toFrames(o.to ?? dur, FPS))) - 1);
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

export async function componentFrames(ctx: Context, name: string, o: Request): Promise<{ files: Still[]; errors: string[] }> {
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
  if (def) {
    const dur = o.dur ?? 2;
    const frames = samples(o, dur);
    const folder = path.join(ctx.outDir, 'tmp', 'compositions');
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
    const { width, height } = PREVIEW_FRAME;
    // Definitions draw around their placement. Keep the origin on the wrapper so x and y can be parameters.
    const source = `import Sample from "${from}";\nexport default (<Composition id="preview" width={${width}} height={${height}} duration={${dur}} fps={${FPS}} theme="${theme}" background="{md.sys.color.surface}">
  <Group id="centre" x={${width / 2}} y={${height / 2}}>
    <Sample id="item"${attrs} />
  </Group>
</Composition>);\n`;
    fs.mkdirSync(folder, { recursive: true });
    fs.writeFileSync(file, source);
    try {
      const composition = path.relative(ctx.project.dir, file).split(path.sep).join('/');
      const files = await ctx.renderer.stills({ composition }, [...new Set(frames)], { theme, outDir });
      if (o.cover)
        trimStills(
          files.map((f) => f.file),
          16 / 9,
        );
      return { files: ordered(files, frames), errors: [] };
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
  const stage = ctx.project.withStageComponents(doc);
  const unique = [...new Set(frames)];
  const r = await ctx.renderer.docStills(stage, unique, { theme, outDir });
  if (o.cover) await cutSharp(r.files, (opts) => ctx.renderer.docStills(stage, unique, { theme, ...opts }), outDir + '-sharp');
  return { files: ordered(r.files, frames), errors: r.errors };
}

export async function componentStills(ctx: Context, name: string, o: Request) {
  const { files, errors } = await componentFrames(ctx, name, o);
  if (errors.length) throw new Error(`it threw while drawing: ${errors[0]}`);
  return files;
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
