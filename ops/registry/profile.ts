// profile: what drawing a composition costs, element by element, measured in the stage headless, and how much of it the
// frame cache paints once. An agent reads it to know which element makes a stretch slow (a heavy code layer, a
// component redrawn every frame though nothing on it moves) and which seconds to bake for a smooth preview.
import fs from 'node:fs';
import path from 'node:path';
import type { CompiledLayer, Compiled } from '../../core/types.ts';
import type { ElementCost } from '../../runtime/protocol.ts';
import { frameKeys } from '../frame-keys.ts';
import type { Operation } from '../operation.ts';
import { S, needTarget, range, target } from './inputs.ts';

/** Frames painted by default; a stretch this short or shorter is painted whole, frame after frame. */
const FRAMES = 48;
/** Elements listed, costliest first. */
const LISTED = 15;
/** The JPEG quality a render captures at (ops/render.ts videoE), so the keys are the ones a render looks up. */
const RENDER_QUALITY = 95;

/** Every element of a composition and the compositions nested in it, by id, with its type. */
export function typesOf(c: Compiled, out = new Map<string, string>(), seen = new Set<Compiled>()): Map<string, string> {
  // a nested composition carries the same `nested` as the one it is in: each is walked once
  if (seen.has(c)) return out;
  seen.add(c);
  const add = (ls: CompiledLayer[]) => ls.forEach((l) => out.has(l.id) || out.set(l.id, l.type));
  c.groups.forEach((g) => add(g.layers));
  for (const n of Object.values(c.nested ?? {})) typesOf(n, out, seen);
  return out;
}
/** n frames spread over from..to (to left out), every frame when n covers them. */
const pick = (from: number, to: number, n: number) =>
  to - from <= n
    ? Array.from({ length: to - from }, (_, k) => from + k)
    : [...new Set(Array.from({ length: n }, (_, k) => Math.round(from + ((to - 1 - from) * k) / (n - 1))))];
const ms = (v: number) => +v.toFixed(2);

export const PROFILE: Operation = {
  name: 'profile',
  fr: 'FR4',
  description:
    "What drawing a composition costs, measured headless in the stage on this machine. Over a stretch (from/to, an element, or the whole; frames painted in order: the whole stretch when it is short, else spread across it), each frame is painted and captured as a render would. Answers each element's ms per frame (ms: the stage's own work for it, a component's renderAt included; drawMs: the time a code layer's page took to draw), the share of frames its box came out as the frame before (still: a high still with a high ms is work that changed nothing), each frame's ms to the screen and to a captured picture, the frame cache over the whole stretch (frames, distinct pictures: frames that show the same picture are painted once, cached: already in the cache), and the seconds slower than the frame rate allows, which bake { composition, seconds } plays smoothly in the preview. Compare elements with each other, not times across machines.",
  input: {
    type: 'object',
    properties: {
      composition: S.composition,
      asset: S.asset,
      element: S.element,
      from: S.time,
      to: S.time,
      frames: { type: 'integer', minimum: 2, maximum: 240, default: FRAMES, description: 'Frames to paint' },
      theme: S.theme,
      lang: S.lang,
    },
  },
  positional: ['composition'],
  run: async (ctx, i) => {
    needTarget(i);
    const tg = target(i);
    const c = ctx.project.compiled(tg);
    const fps = c.meta.fps;
    const rg = range(ctx, i);
    const frames = pick(rg.fromFrame, rg.toFrame, i.frames ?? FRAMES);
    const page = await ctx.renderer.page(tg, i.theme);
    const timed: { frame: number; screenMs: number; captureMs: number }[] = [];
    let costs: Record<string, ElementCost>;
    try {
      // the first paint loads fonts, pictures and code pages: not counted
      await page.evaluate((f) => window.renderFrameIndex(f), frames[0]!);
      await page.evaluate(() => window.MOGA.costs(true));
      for (const f of frames) {
        // painted and put on screen: the stage's work, the code layers' pages, then style, layout and raster
        const screenMs = await page.evaluate(async (f) => {
          const t0 = performance.now();
          await window.renderFrameIndex(f);
          await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
          return performance.now() - t0;
        }, f);
        const t1 = performance.now();
        await page.screenshot({ type: 'jpeg', quality: RENDER_QUALITY });
        timed.push({ frame: f, screenMs, captureMs: performance.now() - t1 });
      }
      costs = await page.evaluate(() => {
        const c = window.MOGA.costs();
        window.MOGA.costs(false);
        return c;
      });
    } finally {
      await ctx.renderer.release(page);
    }
    const types = typesOf(c);
    const elements = Object.entries(costs)
      .map(([id, x]) => ({
        element: id,
        type: types.get(id),
        frames: x.n,
        ms: ms(x.ms / Math.max(1, x.n)),
        ...(x.waitMs ? { drawMs: ms(x.waitMs / Math.max(1, x.n)) } : {}),
        still: +(x.still / Math.max(1, x.n)).toFixed(2),
      }))
      .sort((a, b) => b.ms + (b.drawMs ?? 0) - (a.ms + (a.drawMs ?? 0)));
    // the frame cache over the whole stretch, as render keys it
    const all = Array.from({ length: rg.toFrame - rg.fromFrame }, (_, k) => rg.fromFrame + k);
    const keys = frameKeys(c, all, { theme: i.theme, scale: 1, quality: RENDER_QUALITY, dir: ctx.project.dir });
    const dir = ctx.renderer.cacheDir();
    const distinct = new Set(keys);
    const cached = keys.filter((k) => fs.existsSync(path.join(dir, k + '.jpg'))).length;
    const budget = 1000 / fps;
    const slow = [...new Set(timed.filter((f) => f.screenMs > budget).map((f) => Math.floor(f.frame / fps)))];
    const sorted = (k: 'screenMs' | 'captureMs') => timed.map((f) => f[k]).sort((a, b) => a - b);
    const p = (v: number[], q: number) => ms(v[Math.min(v.length - 1, Math.floor(v.length * q))] ?? 0);
    const screen = sorted('screenMs'),
      capture = sorted('captureMs');
    return {
      from: +(rg.fromFrame / fps).toFixed(3),
      to: +(rg.toFrame / fps).toFixed(3),
      painted: frames.length,
      frame: {
        budgetMs: ms(budget),
        screenMs: { median: p(screen, 0.5), p95: p(screen, 0.95) },
        captureMs: { median: p(capture, 0.5), p95: p(capture, 0.95) },
      },
      elements: elements.slice(0, LISTED),
      ...(elements.length > LISTED ? { more: elements.length - LISTED } : {}),
      cache: { frames: all.length, distinct: distinct.size, cached },
      ...(slow.length ? { slow: { seconds: slow, ...(i.composition ? { bake: { composition: i.composition, seconds: slow } } : {}) } } : {}),
    };
  },
};
