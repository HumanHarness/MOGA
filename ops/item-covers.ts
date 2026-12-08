// Covers for what a bundle holds, one per item, so the Hub's market shows each component and colour look on its own
// card with a picture of it (hub/items.ts keeps them beside the package, outside its hash). A component's is its
// cover as a package's would be (coverOf: the frame of preview_component that shows the most of it, cut to what it
// draws as the library's card is, light and dark); a
// colour look's is a painted scene, the left half as it is and the right half through the look. Skills, rules and
// tokens have no picture: the market draws a token's colour itself and shows the others by their kind's icon.
import fs from 'node:fs';
import path from 'node:path';
import { PNG } from 'pngjs';
import { gradePixel, NEUTRAL, parseCube, type Cube } from '../core/grade.ts';
import type { Context } from './context.ts';
import { inkOf, trimStills } from './ink.ts';
import { runOperation } from './operation.ts';
import { MG } from './project.ts';

export type ItemCover = { kind: string; name: string; theme: 'light' | 'dark'; png: Uint8Array };

/** A component's light and dark covers: the frame of preview_component that shows the most of it (an entrance has
 * landed, an exit has not begun), so the card shows the component whole, cut to what it draws (trimStills: a 16:9 box with
 * a margin), so a small one fills the card as it does the library's. A failure is a warning: it goes without one.
 * So is a component with no x-moga-preview, which the Hub shows over the whole frame with its defaults. */
export async function coverOf(ctx: Context, tag: string, warnings: string[]): Promise<Record<string, Uint8Array> | undefined> {
  try {
    const pv = (await runOperation('preview_component', { tag, theme: 'both', frames: 6 }, ctx)) as {
      frames: { file: string; theme: string }[];
      errors: string[];
    };
    if (pv.errors.length) throw new Error(`it threw while drawing: ${pv.errors[0]}`);
    // the moment is picked on the whole frames, then every frame of a theme is cut to one box (trimStills, as the
    // library's card is cut), so the cut never changes which moment shows
    const best = new Map<string, { path: string; ink: number }>();
    for (const f of pv.frames) {
      const at = path.resolve(ctx.project.dir, f.file);
      const { ink } = inkOf(new Uint8Array(fs.readFileSync(at)));
      // ties go to the later frame, where its animation has settled
      if (ink >= (best.get(f.theme)?.ink ?? -1)) best.set(f.theme, { path: at, ink });
    }
    for (const theme of best.keys())
      trimStills(
        pv.frames.filter((f) => f.theme === theme).map((f) => path.resolve(ctx.project.dir, f.file)),
        16 / 9,
      );
    return Object.fromEntries([...best].map(([theme, b]) => [`${theme}.png`, new Uint8Array(fs.readFileSync(b.path))]));
  } catch (e) {
    warnings.push(`packed without a preview: ${(e as Error).message}`);
    return undefined;
  }
}

/** A project's light and dark covers: of four frames across its cover composition (a quarter in, half, three
 * quarters, near the end), the one that shows the most in both themes together, so a card shows the same moment in
 * light and dark. A failure is a warning: it goes without one. */
export async function compositionCover(ctx: Context, composition: string, warnings: string[]): Promise<Record<string, Uint8Array> | undefined> {
  try {
    const dur = MG.duration(ctx.project.compiled({ composition }));
    const t = [0.25, 0.5, 0.75, 0.95].map((f) => +(dur * f).toFixed(3));
    const shots = {} as Record<'light' | 'dark', Uint8Array[]>;
    for (const theme of ['light', 'dark'] as const) {
      const stills = (await runOperation('still', { composition, t, theme }, ctx)) as { file: string }[];
      shots[theme] = stills.map((s) => new Uint8Array(fs.readFileSync(path.resolve(ctx.project.dir, s.file))));
    }
    const ink = t.map((_, i) => inkOf(shots.light[i]).ink + inkOf(shots.dark[i]).ink);
    const best = ink.indexOf(Math.max(...ink));
    return { 'light.png': shots.light[best], 'dark.png': shots.dark[best] };
  } catch (e) {
    warnings.push(`packed without a cover: ${(e as Error).message}`);
    return undefined;
  }
}

const W = 960,
  H = 540;
const mix = (a: number[], b: number[], t: number) => a.map((v, i) => v + (b[i]! - v) * Math.min(1, Math.max(0, t)));

/** The scene a look is shown on, as display values (0–1): a sky going warm at the horizon, a low sun, far hills in
 * haze, water that mirrors the sky, and a green foreground. Skin-free, but every range a look moves: deep blues, warm
 * highlights, greens, shadows. */
function scene(x: number, y: number): number[] {
  const horizon = H * 0.56;
  const sky = (yy: number) => mix([0.16, 0.33, 0.66], [0.99, 0.78, 0.58], Math.pow(yy / horizon, 1.6));
  const sun = (c: number[], yy: number) => {
    const d = Math.hypot(x - W * 0.5, yy - H * 0.4);
    return d < 34 ? [1, 0.95, 0.8] : mix(c, [1, 0.86, 0.62], Math.exp(-(d - 34) / 90) * 0.55);
  };
  const far = horizon - 34 - 22 * Math.sin(x / 130) - 12 * Math.sin(x / 47 + 1);
  const near = H * 0.76 + 26 * Math.sin(x / 170 + 2) + 10 * Math.sin(x / 39);
  if (y >= near) return mix([0.33, 0.45, 0.2], [0.12, 0.17, 0.08], (y - near) / (H - near));
  if (y >= horizon) {
    // the water: the hills, sky and sun mirrored, darker and bluer further out, in faint ripples
    const m = Math.max(0, horizon - (y - horizon) * 2.2);
    const c = m > far ? [0.3, 0.42, 0.46] : sun(sky(m), m);
    return mix(
      c.map((v) => v * (0.8 + 0.025 * Math.sin(y * 0.9))),
      [0.1, 0.2, 0.3],
      (y - horizon) / (H - horizon),
    );
  }
  if (y >= far) return mix([0.3, 0.44, 0.46], sky(horizon), 0.35 - (y - far) / 400);
  return sun(sky(y), y);
}

/** A colour look's cover: the scene, its right half through the look, a thin line between. */
export function lookCover(cube: Cube): Uint8Array {
  const png = new PNG({ width: W, height: H });
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      let c = scene(x, y) as [number, number, number];
      if (x > W / 2 + 1) c = gradePixel(c, NEUTRAL, 1, cube);
      else if (x >= W / 2 - 1) c = [1, 1, 1];
      const i = (y * W + x) * 4;
      for (let k = 0; k < 3; k++) png.data[i + k] = Math.round(Math.min(1, Math.max(0, c[k]!)) * 255);
      png.data[i + 3] = 255;
    }
  return new Uint8Array(PNG.sync.write(png));
}

/** The Hub keeps a cover of at most 2 MB: a noisy frame (film grain, halftone) is halved, each pixel the mean of four,
 * until it fits. */
export function fit(png: Uint8Array, max = 2 * 1024 * 1024): Uint8Array {
  let out = png;
  while (out.length > max) {
    const p = PNG.sync.read(Buffer.from(out));
    const w = p.width >> 1,
      h = p.height >> 1;
    if (!w || !h) break;
    const half = new PNG({ width: w, height: h });
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++)
        for (let k = 0; k < 4; k++) {
          const at = (dx: number, dy: number) => p.data[((2 * y + dy) * p.width + 2 * x + dx) * 4 + k]!;
          half.data[(y * w + x) * 4 + k] = (at(0, 0) + at(1, 0) + at(0, 1) + at(1, 1) + 2) >> 2;
        }
    out = new Uint8Array(PNG.sync.write(half));
  }
  return out;
}

/** The covers of what a bundle in this project holds: each component's and composition's (light and dark) and each
 * colour look's (one picture, for both themes). One that cannot be made is a warning, not a failure. */
export async function itemCovers(ctx: Context, items: { kind: string; name: string }[], warnings: string[]): Promise<ItemCover[]> {
  const out: ItemCover[] = [];
  for (const it of items) {
    if (it.kind === 'component') {
      const why: string[] = [];
      const c = await coverOf(ctx, it.name, why);
      if (!c) warnings.push(`${it.name} has no cover of its own on the Hub: ${why.join('; ').replace(/^packed without a preview: /, '') || 'it did not draw'}`);
      for (const [file, png] of Object.entries(c ?? {})) out.push({ ...it, theme: file.replace('.png', '') as 'light' | 'dark', png: fit(png) });
    } else if (it.kind === 'composition') {
      const why: string[] = [];
      const c = await compositionCover(ctx, it.name, why);
      if (!c) warnings.push(`${it.name} has no cover of its own on the Hub: ${why.join('; ') || 'it did not draw'}`);
      for (const [file, png] of Object.entries(c ?? {})) out.push({ ...it, theme: file.replace('.png', '') as 'light' | 'dark', png: fit(png) });
    } else if (it.kind === 'lut') {
      try {
        const cube = parseCube(fs.readFileSync(path.join(ctx.project.dir, 'media', 'luts', `${it.name}.cube`), 'utf8'));
        out.push({ ...it, theme: 'light', png: lookCover(cube) });
      } catch (e) {
        warnings.push(`${it.name} has no cover of its own on the Hub: ${(e as Error).message}`);
      }
    }
  }
  return out;
}
