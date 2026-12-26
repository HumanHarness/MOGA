// An M3 Expressive motion poster from a picture: the picture rebuilt as a mosaic of M3E shapes (m3e-shape, and a few
// m3e-loading-indicator motes), each a component element of its own, that breathe, morph and sway in a seamless loop:
// gathered from a swirl and folded back into it (intro "assemble"), or always whole (intro "none"), optionally opening
// once a loop onto the picture itself underneath (underlay.reveal).
//   node scripts/m3e-poster.ts <project dir> [poster.json]
// The project needs the M3E packages (node scripts/m3e-packages.ts <project dir>). poster.json (in the project) says:
//   image        the picture (a path from the project)
//   composition  the composition to write (default "poster"); width, height, fps, duration (default 1080×1350, 30, 12)
//   colors       palette size (default 12): written as tokens poster.c01…, which every shape's colour names, so the
//                poster is recoloured by changing the tokens
//   density      1 = default; higher cuts the picture finer (more, smaller shapes)
//   intensity    1 = default; scales every idle movement (breathing, morphing, sway, drift)
//   regions      [{ role, rect: [x, y, w, h] | poly: [[x, y]…], minCell?, purity?, shapes? }], first match wins:
//                where the picture needs finer cells (a face) and how each part moves (role below)
//   features     hand-placed shapes drawn over the mosaic (eyes, mouth, a highlight): { id, shape, x, y, w, h,
//                rotate?, color (#hex or palette index), role? }
//   sparkles     { count, rects: [[x, y, w, h]…], color }: twinkling stars where the light is
//   motes        [{ x, y, size, color }]: loading-indicator shapes that turn slowly in the light
//   origin       [x, y]: the light, where the assembly and the reveal start
//   intro        "assemble" (default): the loop opens on a swirl that gathers into the picture and folds back into it;
//                "none": every frame is the poster, the idle runs round the loop and through its seam
//   underlay     { opacity?, reveal?: true | { at?, hold? } }: the picture under the shapes (media/underlay.jpg); with
//                reveal (intro "none"), the shapes close onto it in a wave from the light at `at` s, and open `hold` later
//   space        "image": every place and size in the picture's own pixels; background, style: see Config
// Roles: curtain (sways, the sway travelling down), leaves (drift), hair (sways a little; pills follow its strands),
// face (holds still: no morph), foreground (parallax: drifts against the scene), anything else breathes and morphs.
// Density and intensity can also be project tokens poster.density and poster.intensity, which win over poster.json.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { createContext } from '../ops/context.ts';
import { registry } from '../ops/registry.ts';
import { coverMap, decode, hex, imageSize, labels, palette, quadtree, rng } from './m3e-poster-image.ts';

type Box = [number, number, number, number];
type Region = {
  role: string;
  rect?: Box;
  poly?: [number, number][];
  minCell?: number;
  maxCell?: number;
  purity?: number;
  shapes?: string[];
  strokes?: boolean;
};
type Feature = { id: string; shape: string; to?: string; x: number; y: number; w: number; h: number; rotate?: number; color: string | number; role?: string };
type Config = {
  image: string;
  /** "image": every place and size below is in the image's own pixels (default: the poster's) */
  space?: 'image' | 'poster';
  composition?: string;
  width?: number;
  height?: number;
  fps?: number;
  duration?: number;
  colors?: number;
  density?: number;
  intensity?: number;
  seed?: number;
  regions?: Region[];
  features?: Feature[];
  sparkles?: { count: number; rects: Box[]; color?: string | number };
  motes?: { x: number; y: number; size: number; color?: string | number }[];
  origin?: [number, number];
  /** the ground between the shapes: a palette index or a colour (default the lightest) */
  background?: string | number;
  /** mosaic (default): one shape per finest cell, inset so the ground shows between them; layered: every cell, coarse to fine */
  style?: 'mosaic' | 'layered';
  /** assemble (default): the loop opens on a swirl that gathers into the picture and folds back into it at the end;
   * none: every frame is the poster, idle all the way round, the seam a moment of rest */
  intro?: 'assemble' | 'none';
  /** the picture itself under the shapes (media/underlay.jpg, cropped as the mosaic is): opacity at rest (default 0),
   * and reveal (intro none only): once a loop the shapes open in a wave from the light onto it, hold, and close again */
  underlay?: { opacity?: number; reveal?: boolean | { at?: number; hold?: number } };
};
type Seg = { prop: string; from?: number; to: number; at: number; dur?: number; ease: string };

const dir = path.resolve(process.argv[2] ?? '.');
const cfg = JSON.parse(fs.readFileSync(path.join(dir, process.argv[3] ?? 'poster.json'), 'utf8')) as Config;
const W = cfg.width ?? 1080,
  H = cfg.height ?? 1350,
  FPS = cfg.fps ?? 30,
  T = cfg.duration ?? 12;
if (cfg.space === 'image') {
  // author against the picture itself: move every place and size onto the poster, as decode crops it
  const m = coverMap(imageSize(path.resolve(dir, cfg.image)), W, H);
  const pt = ([x, y]: [number, number]): [number, number] => [m.x(x), m.y(y)];
  for (const r of cfg.regions ?? []) {
    if (r.rect) r.rect = [m.x(r.rect[0]), m.y(r.rect[1]), r.rect[2] * m.k, r.rect[3] * m.k];
    if (r.poly) r.poly = r.poly.map(pt);
  }
  for (const f of cfg.features ?? []) [f.x, f.y, f.w, f.h] = [m.x(f.x), m.y(f.y), f.w * m.k, f.h * m.k];
  if (cfg.sparkles) cfg.sparkles.rects = cfg.sparkles.rects.map((b) => [m.x(b[0]), m.y(b[1]), b[2] * m.k, b[3] * m.k]);
  for (const o of cfg.motes ?? []) [o.x, o.y, o.size] = [m.x(o.x), m.y(o.y), o.size * m.k];
  if (cfg.origin) cfg.origin = pt(cfg.origin);
}
const K = cfg.colors ?? 12,
  SEED = cfg.seed ?? 7;
const tokens = fs.existsSync(path.join(dir, 'tokens.json'))
  ? (JSON.parse(fs.readFileSync(path.join(dir, 'tokens.json'), 'utf8')) as Record<string, Record<string, { $value: unknown }>>)
  : {};
const tokenNumber = (name: string) => {
  const v = tokens.poster?.[name]?.$value;
  return typeof v === 'number' ? v : undefined;
};
const DENSITY = tokenNumber('density') ?? cfg.density ?? 1;
const I = tokenNumber('intensity') ?? cfg.intensity ?? 1;

// the picture at half the poster's size: plenty for cells down to 8 px
const S = 2;
const pic = decode(path.resolve(dir, cfg.image), W / S, H / S);
const centres = palette(pic, K, SEED);
const lab = labels(pic, centres);
const tok = (i: number) => `{poster.c${String(i + 1).padStart(2, '0')}}`;
const colour = (c: string | number | undefined, fallback: number) => (c === undefined ? tok(fallback) : typeof c === 'number' ? tok(c) : c);

const inside = (r: Region, x: number, y: number) => {
  if (r.rect) return x >= r.rect[0] && x < r.rect[0] + r.rect[2] && y >= r.rect[1] && y < r.rect[1] + r.rect[3];
  if (!r.poly) return false;
  let hit = false;
  for (let i = 0, j = r.poly.length - 1; i < r.poly.length; j = i++) {
    const [xi, yi] = r.poly[i]!,
      [xj, yj] = r.poly[j]!;
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
};
const regionAt = (x: number, y: number): Region => cfg.regions?.find((r) => inside(r, x, y)) ?? { role: 'scene' };

const ROOT = 135; // poster px: an 8 × 10 grid of root cells on 1080 × 1350
const cells = quadtree(pic, lab, K, ROOT / S, (x, y) => {
  const r = regionAt(x * S, y * S);
  return {
    minSize: (r.minCell ?? 34) / DENSITY / S,
    maxSize: (r.maxCell ?? ROOT) / DENSITY / S,
    purity: Math.min(0.97, (r.purity ?? 0.8) + (DENSITY - 1) * 0.08),
  };
});

// shapes by size: big blocks are near-square so the ground is covered, small ones are the lively M3E shapes
const TIERS: [number, string[]][] = [
  [120, ['square', 'square', 'cookie-4', 'puffy', 'square', 'cookie-6']],
  [60, ['cookie-6', 'cookie-9', 'clover-4', 'soft-burst', 'puffy', 'pentagon', 'gem', 'cookie-4', 'square']],
  [28, ['circle', 'cookie-9', 'flower', 'clover-4', 'gem', 'sunny', 'cookie-12', 'soft-burst', 'cookie-6']],
  [0, ['circle', 'cookie-6', 'flower', 'sunny', 'clover-8', 'circle']],
];
const tier = (size: number) => TIERS.find(([min]) => size >= min)![1];

type Shape = {
  id: string;
  level: number;
  role: string;
  x: number;
  y: number;
  w: number;
  h: number;
  rotate: number;
  from: string;
  to: string;
  color: string;
  stretch?: 'ends';
};
const rand = rng(SEED);
const pick = <T>(xs: T[]) => xs[Math.floor(rand() * xs.length)]!;
const shapes: Shape[] = [];
const roleCount: Record<string, number> = {};

const MOSAIC = (cfg.style ?? 'mosaic') === 'mosaic';
for (const c of cells) {
  if (MOSAIC && !c.leaf) continue;
  const size = c.size * S;
  const cx = (c.x + c.size / 2) * S,
    cy = (c.y + c.size / 2) * S;
  const reg = regionAt(cx, cy);
  const role = reg.role;
  const id = `${role}-${String((roleCount[role] = (roleCount[role] ?? 0) + 1)).padStart(3, '0')}`;
  const options = reg.shapes ?? tier(size);
  const final = pick(options);
  let partner = pick(tier(size));
  if (partner === final) partner = pick(TIERS[2]![1]);
  const base = { id, level: c.level, role, color: tok(MOSAIC ? c.mean : c.label), from: partner, to: final };
  if (MOSAIC) {
    const gap = Math.max(2, size * 0.06);
    const strand = (reg.strokes ?? (role === 'hair' || role === 'curtain')) && size <= 70 && c.coherence > 0.3;
    // a little jitter in place and size, so the quadtree's grid reads as laid by hand
    const jx = cx + (rand() - 0.5) * size * 0.08,
      jy = cy + (rand() - 0.5) * size * 0.08,
      js = 1 + (rand() - 0.5) * 0.08;
    if (strand) shapes.push({ ...base, from: 'pill', to: 'pill', stretch: 'ends', x: jx, y: jy, w: size * 1.05 * js, h: size * 0.5, rotate: c.flow });
    else {
      const k = (final === 'square' ? 1 : 1.12) * js;
      shapes.push({
        ...base,
        x: jx,
        y: jy,
        w: size * k - gap,
        h: size * k - gap,
        rotate: final === 'square' || final === 'circle' ? 0 : Math.floor(rand() * 4) * 22.5,
      });
    }
    continue;
  }
  const strokes = (reg.strokes ?? (role === 'hair' || role === 'curtain')) && size <= 70 && c.coherence > 0.35;
  if (strokes) {
    // a strand: a pill along the picture's own flow
    shapes.push({ ...base, from: 'pill', to: 'pill', stretch: 'ends', x: c.cx * S, y: c.cy * S, w: size * 1.7, h: Math.max(6, size * 0.62), rotate: c.flow });
  } else if (c.level === 0) {
    // the ground: rounded squares that tile without holes
    shapes.push({ ...base, to: 'square', from: pick(['cookie-4', 'puffy', 'square']), x: cx, y: cy, w: size * 1.1, h: size * 1.1, rotate: 0 });
  } else if (!c.leaf || c.purity >= 0.8) {
    // a block that covers its cell (an inner cell is covered again by its finer cells)
    const k = final === 'square' ? 1.08 : 1.28;
    shapes.push({ ...base, x: cx, y: cy, w: size * k, h: size * k, rotate: final === 'square' ? 0 : Math.round(rand() * 4) * 22.5 });
  } else {
    // a mixed cell at its smallest: a shape fitted to its main colour
    const w = Math.min(size * 1.45, Math.max(size * 0.5, c.sa * 4 * S)),
      h = Math.min(size * 1.45, Math.max(size * 0.45, c.sb * 4 * S));
    if (w / h > 1.7) shapes.push({ ...base, from: 'pill', to: 'pill', stretch: 'ends', x: c.cx * S, y: c.cy * S, w, h, rotate: c.angle });
    else shapes.push({ ...base, x: c.cx * S, y: c.cy * S, w, h, rotate: c.angle });
  }
}
const deepest = Math.max(...shapes.map((s) => s.level));
for (const f of cfg.features ?? [])
  shapes.push({
    id: f.id,
    level: deepest + 1,
    role: f.role ?? 'face',
    x: f.x,
    y: f.y,
    w: f.w,
    h: f.h,
    rotate: f.rotate ?? 0,
    from: f.to ?? f.shape,
    to: f.shape,
    color: colour(f.color, 0),
  });

// ---- time ----
const snap = (t: number) => Math.round(t * FPS) / FPS;
const ASSEMBLE = (cfg.intro ?? 'assemble') === 'assemble';
const IDLE_FROM = ASSEMBLE ? 4.0 : 0.05,
  OUT_FROM = ASSEMBLE ? T - 2.0 : T;
const rv = cfg.underlay?.reveal;
const REVEAL = rv ? { at: 3.2, hold: 2.8, ...(typeof rv === 'object' ? rv : {}) } : null;
if (REVEAL && ASSEMBLE) throw new Error('underlay.reveal needs intro "none": the assembly already opens the loop');
const origin = cfg.origin ?? [W * 0.6, H * 0.25];
const far = Math.hypot(Math.max(origin[0], W - origin[0]), Math.max(origin[1], H - origin[1]));

// every ease is a token of the project's (tokens.json poster.ease.*), so the feel is tuned in one place
const BASE_EASES = {
  glide: ['outQuart', 1.7, 'A shape gliding into place'],
  grow: ['outCubic', 1.5, 'A shape growing to its size as it lands'],
  turn: ['inOutSine', 1.9, 'A shape turning and morphing into its final form'],
  gather: ['inOutCubic', 1.3, 'A shape going back to the scatter at the end of the loop'],
  breathe: ['inOutSine', 1.4, 'Half a breath (scale): 2.8 s a breath'],
  morph: ['inOutSine', 1.6, 'Half a morph toward the partner shape and back: 3.2 s a cycle'],
  sway: ['inOutSine', 1.6, 'Half a sway of the curtain and the hair: 3.2 s a cycle'],
  drift: ['inOutSine', 1.2, 'Half a drift of a leaf: 2.4 s a cycle'],
  parallax: ['inOutSine', 3, 'Half a parallax drift of the foreground: 6 s a cycle'],
  twinkle: ['inOutSine', 0.7, 'A sparkle lighting up or going out'],
  spark: ['inOutSine', 1.4, 'A sparkle turning while it shines'],
  blink: ['inOutSine', 0.1, 'An eyelid closing or opening'],
  fade: ['inOutSine', 1.2, 'A light mote fading in or out'],
  dissolve: ['inCubic', 0.8, 'A shape closing onto the picture under it as the reveal passes'],
  reform: ['outCubic', 1, 'A shape opening back out of the picture'],
  reveal: ['inOutSine', 0.6, 'The picture under the shapes fading in or out'],
} as const;
type Ease = readonly [curve: string, dur: number, what: string];
const EASES: Record<string, Ease> = { ...BASE_EASES };
// the idle cycles run round the loop with no intro: the seam may cut one in the middle of a half, which is then two
// keyframes, an in-out sine's two halves (eased in to the middle by the seam, out of it after); with no reveal either,
// each cycle is fitted so a whole number of them goes round, every quarter of it a whole number of frames
const LOOPED = ['breathe', 'morph', 'sway', 'drift', 'parallax'] as const;
if (!ASSEMBLE)
  for (const n of LOOPED) {
    const [curve, dur, what] = BASE_EASES[n];
    let half = dur;
    if (!REVEAL) {
      const quarters = Math.round(T * FPS) / 4;
      const fits = Array.from({ length: quarters }, (_, k) => k + 1).filter((k) => quarters % k === 0);
      half = (2 * fits.reduce((b, k) => (Math.abs(4 * k - 2 * dur * FPS) < Math.abs(4 * b - 2 * dur * FPS) ? k : b))) / FPS;
    }
    EASES[n] = [curve, half, what];
    EASES[`${n}In`] = ['inSine', half / 2, `${what}: its first half, up to where the loop meets itself`];
    EASES[`${n}Out`] = ['outSine', half / 2, `${what}: its second half, from where the loop meets itself`];
  }
type EaseName = keyof typeof BASE_EASES | `${(typeof LOOPED)[number]}${'In' | 'Out'}`;
const E = (n: EaseName) => `{poster.ease.${n}}`;
const D = (n: EaseName) => EASES[n]![1];

type El = Record<string, unknown>;
const elements: El[] = [];

/** Cycles on the loop's circle, for no intro: rest → peak → rest, rest at T − seam·half/2 + k cycles (seam 0–3: where
 * the cycle is when the loop meets itself), every half within [u0, u1] of unwrapped time (u past T is u − T). With no
 * reveal, u0 is NaN: once round the whole loop. */
function loopCycles(segs: Seg[], prop: string, rest: number, peak: number, ease: (typeof LOOPED)[number], u0: number, u1: number, seam: number) {
  const h = D(ease),
    P = 2 * h;
  let t = T - (seam * h) / 2;
  if (Number.isNaN(u0)) {
    t = ((t % P) + P) % P;
    u1 = t + T;
  } else {
    while (t - P >= u0) t -= P;
    while (t < u0) t += P;
  }
  const half = (t0: number, a: number, b: number) => {
    if (t0 + h <= T + 1e-6) segs.push({ prop, to: b, at: snap(t0), ease: E(ease) });
    // past the seam: from where the half starts, since the loop's start knows nothing of its end
    else if (t0 >= T - 1e-6) segs.push({ prop, from: a, to: b, at: snap(t0 - T), ease: E(ease) });
    else {
      // the seam cuts this half in its middle: in to the middle by T, out of it from 0
      const m = (a + b) / 2;
      segs.push({ prop, to: m, at: snap(t0), ease: E(`${ease}In`) }, { prop, from: m, to: b, at: 0, ease: E(`${ease}Out`) });
    }
  };
  for (; t + P <= u1 + 1e-6; t += P) {
    half(t, rest, peak);
    half(t + h, peak, rest);
  }
}

/** Whole cycles rest → peak → rest, each half one ease long, from `start`, ending at rest before `end`. */
function idleCycles(segs: Seg[], prop: string, rest: number, peak: number, ease: EaseName, start: number, end: number) {
  const half = D(ease);
  for (let t = start; t + 2 * half <= end; t += 2 * half)
    segs.push({ prop, to: peak, at: snap(t), ease: E(ease) }, { prop, to: rest, at: snap(t + half), ease: E(ease) });
}

// the reveal: each shape closes as the wave from the light reaches it, and opens again `hold` later
const SPREAD = 1.2;
const revealEnd = REVEAL ? REVEAL.at + SPREAD + 0.15 + REVEAL.hold + D('reform') : 0;
const blinkFree = (t: number) => !REVEAL || t < REVEAL.at - 0.3 || t > revealEnd + 0.2;
const BLINKS = (ASSEMBLE ? [4.5, 6.7, 8.9] : [1.6, T / 2, T - 1.0]).filter(blinkFree);
/** How far a box (centre, size) keeps from the frame's nearest edge; a rotated pill is counted by its length. */
const edge = (x: number, y: number, w: number, h: number) => Math.min(x, y, W - x, H - y) - Math.max(w, h) / 2;
for (const s of shapes) {
  const r = rand;
  const dist = Math.hypot(s.x - origin[0], s.y - origin[1]) / far;
  const morphs = s.from !== s.to;
  const segs: Seg[] = [];
  // scattered: pushed out from the origin along a swirl, small, turned, as the partner shape
  const ang = Math.atan2(s.y - origin[1], s.x - origin[0]) + 0.9 + (r() - 0.5) * 0.8;
  const push = (40 + r() * 150) * (0.4 + dist);
  const sx = s.x + Math.cos(ang) * push,
    sy = s.y + Math.sin(ang) * push;
  const s0 = 0.45 + r() * 0.25,
    spin0 = (r() < 0.5 ? -1 : 1) * (90 + r() * 90);
  if (ASSEMBLE) {
    // in: the ground first, details last, in a wave from the light; a calm glide, no bounce
    const inAt = snap((s.level / (deepest + 1)) * 0.7 + dist * 0.9 + r() * 0.3);
    segs.push(
      { prop: 'x', from: sx, to: s.x, at: inAt, ease: E('glide') },
      { prop: 'y', from: sy, to: s.y, at: inAt, ease: E('glide') },
      { prop: 'scale', from: s0, to: 1, at: inAt, ease: E('grow') },
      { prop: 'attr:rotation', from: spin0, to: 0, at: inAt, ease: E('turn') },
    );
    if (morphs) segs.push({ prop: 'attr:morph', from: 0, to: 1, at: inAt, ease: E('turn') });
  }

  // idle, in each stretch where the shape is whole: every phase starts later along a slow wave from the origin
  const idle = (a: number, b: number) => {
    // with no intro the cycles go round the loop: a and b are unwrapped times, NaN for once round all of it
    const cycle = (prop: string, rest: number, peak: number, ease: (typeof LOOPED)[number], start: number, end: number) =>
      ASSEMBLE ? idleCycles(segs, prop, rest, peak, ease, start, end) : loopCycles(segs, prop, rest, peak, ease, a, b, Math.floor(r() * 4));
    const wave = a + dist * 0.9 + r() * 0.3;
    const down = a - (ASSEMBLE ? 0.2 : 0) + (s.y / H) * 0.8; // a sway travels down the curtain and the hair
    const breathe = 0.035 * I * (s.level <= 1 ? 0.5 : 1);
    // the face only breathes a little, so it keeps reading
    if (s.role !== 'lid' && s.role !== 'eye') cycle('scale', 1, 1 + breathe * (s.role === 'face' ? 0.4 : 1), 'breathe', wave, b);
    if (morphs && s.role !== 'face' && r() < 0.55) cycle('attr:morph', 1, 1 - Math.min(0.6, 0.35 * I), 'morph', wave + 0.4, b);
    if (s.role === 'curtain') {
      cycle('x', s.x, s.x + 14 * I * (0.5 + s.y / H), 'sway', down, b);
      cycle('rotate', s.rotate, s.rotate + 3 * I, 'sway', down, b);
    } else if (s.role === 'leaves') {
      cycle('x', s.x, s.x + (r() - 0.5) * 18 * I, 'drift', wave, b);
      cycle('y', s.y, s.y + 8 * I, 'drift', wave + 0.3, b);
      cycle('rotate', s.rotate, s.rotate + (r() - 0.5) * 30 * I, 'drift', wave + 0.6, b);
    } else if (s.role === 'hair') {
      cycle('x', s.x, s.x + 4 * I, 'sway', down, b);
      cycle('rotate', s.rotate, s.rotate + 2.5 * I, 'sway', down, b);
    } else if (s.role === 'foreground') {
      cycle('x', s.x, s.x + (s.x < W / 2 ? -10 : 10) * I, 'parallax', a, b);
    }
  };
  if (ASSEMBLE) idle(IDLE_FROM, OUT_FROM - 0.1);
  else if (!REVEAL) idle(NaN, NaN);
  else {
    // the reveal: closes onto the picture as the wave from the light reaches it, opens again hold later
    const closeAt = snap(REVEAL.at + dist * SPREAD + r() * 0.15),
      openAt = snap(closeAt + REVEAL.hold),
      spin = (r() < 0.5 ? -1 : 1) * (45 + r() * 45);
    segs.push(
      { prop: 'scale', to: 0, at: closeAt, ease: E('dissolve') },
      { prop: 'attr:rotation', to: spin, at: closeAt, ease: E('dissolve') },
      { prop: 'scale', to: 1, at: openAt, ease: E('reform') },
      { prop: 'attr:rotation', to: 0, at: openAt, ease: E('reform') },
    );
    if (morphs) segs.push({ prop: 'attr:morph', to: 0, at: closeAt, ease: E('dissolve') }, { prop: 'attr:morph', to: 1, at: openAt, ease: E('reform') });
    // whole from when it opens until it closes again, round the seam
    idle(openAt + D('reform') + 0.05, T + closeAt - 0.05);
  }
  if (s.role === 'lid')
    // a blink: the lash comes down over the eye and goes back up
    for (const b of BLINKS)
      segs.push({ prop: 'y', to: s.y + s.w * 0.28, at: b, ease: E('blink') }, { prop: 'y', to: s.y, at: snap(b + 0.17), ease: E('blink') });
  else if (s.role === 'eye')
    for (const b of BLINKS) segs.push({ prop: 'opacity', to: 0, at: b, ease: E('blink') }, { prop: 'opacity', to: 1, at: snap(b + 0.17), ease: E('blink') });

  if (ASSEMBLE) {
    // out: back to the scatter, details first, so the last frame is the first
    const outAt = snap(Math.min(T - D('gather'), OUT_FROM + ((deepest + 1 - s.level) / (deepest + 1)) * 0.35 + (1 - dist) * 0.3 + r() * 0.15));
    segs.push(
      { prop: 'x', to: sx, at: outAt, ease: E('gather') },
      { prop: 'y', to: sy, at: outAt, ease: E('gather') },
      { prop: 'scale', to: s0, at: outAt, ease: E('gather') },
      { prop: 'attr:rotation', to: spin0, at: outAt, ease: E('gather') },
    );
    if (morphs) segs.push({ prop: 'attr:morph', to: 0, at: outAt, ease: E('gather') });
  }
  // keyframes of one prop in time order, as written by hand
  segs.sort((x, y) => x.at - y.at);

  const round = (v: number) => Math.round(v * 10) / 10;
  // places to a tenth of a pixel; a scale, a morph or an opacity to a thousandth, so a breath of 1.0175 stays one
  const fine = (prop: string, v: number) => (['x', 'y', 'w', 'h', 'rotate', 'attr:rotation'].includes(prop) ? round(v) : Math.round(v * 1000) / 1000);
  elements.push({
    id: s.id,
    type: 'component',
    props: {
      tag: 'm3e-shape',
      x: round(s.x),
      y: round(s.y),
      w: round(s.w),
      h: round(s.h),
      ...(s.rotate ? { rotate: round(s.rotate) } : {}),
      attrs: { from: s.from, to: s.to, width: round(s.w), height: round(s.h), color: s.color, ...(s.stretch ? { stretch: s.stretch } : {}) },
      'attr:morph': 1,
      // where the turn rests: a keyframe before which nothing says so leaves the shape with no rotation, and no path
      'attr:rotation': 0,
    },
    anim: segs.map((g) => ({ ...g, ...(typeof g.from === 'number' ? { from: fine(g.prop, g.from) } : {}), to: fine(g.prop, g.to) })),
    // the picture runs to the frame's edges: a tile near one, at rest or scattered, may cross it
    ...(Math.min(edge(s.x, s.y, s.w, s.h), ASSEMBLE ? edge(sx, sy, s.w * s0, s.h * s0) : Infinity) < Math.max(W, H) * 0.08 ? { bleed: true } : {}),
    allow: { overlap: 'a mosaic: each shape lies over the coarser ones around it' },
  });
}

// ---- light: sparkles that twinkle, and loading-indicator motes that turn ----
const light: El[] = [];
const sp = cfg.sparkles;
// the light comes and goes while the picture is whole; with no intro it is out at the seam, so the loop meets itself
const LIGHT_FROM = ASSEMBLE ? IDLE_FROM - 0.6 : 0.4,
  LIGHT_TO = ASSEMBLE ? OUT_FROM : T - 0.4;
for (let i = 0; sp && i < sp.count; i++) {
  const box = sp.rects[i % sp.rects.length]!;
  const x = box[0] + rand() * box[2],
    y = box[1] + rand() * box[3],
    size = 10 + rand() ** 2 * 34;
  const segs: Seg[] = [];
  // each twinkles 2–3 times in the idle stretch, at its own moments
  const tw = D('twinkle');
  for (let t = LIGHT_FROM + rand() * 1.4; t + 2 * tw < LIGHT_TO; t += 2 * tw + 0.5 + rand() * 1.6)
    segs.push(
      { prop: 'opacity', from: 0, to: 0.95, at: snap(t), ease: E('twinkle') },
      { prop: 'opacity', to: 0, at: snap(t + tw), ease: E('twinkle') },
      { prop: 'scale', from: 0.3, to: 1, at: snap(t), ease: E('twinkle') },
      { prop: 'scale', to: 0.3, at: snap(t + tw), ease: E('twinkle') },
      { prop: 'attr:rotation', from: 0, to: 90, at: snap(t), ease: E('spark') },
    );
  light.push({
    id: `sparkle-${String(i + 1).padStart(2, '0')}`,
    type: 'component',
    props: {
      tag: 'm3e-shape',
      x: Math.round(x),
      y: Math.round(y),
      w: Math.round(size),
      h: Math.round(size),
      opacity: 0,
      attrs: { from: 'clover-4', to: 'very-sunny', width: Math.round(size), height: Math.round(size), color: colour(sp.color, K - 1) },
      'attr:morph': 0,
    },
    anim: segs,
    allow: { overlap: 'light over the picture' },
  });
}
for (const [i, m] of (cfg.motes ?? []).entries()) {
  light.push({
    id: `mote-${i + 1}`,
    type: 'component',
    props: {
      tag: 'm3e-loading-indicator',
      x: Math.round(m.x),
      y: Math.round(m.y),
      w: Math.round(m.size),
      h: Math.round(m.size),
      opacity: 0,
      attrs: { size: Math.round(m.size), color: colour(m.color, K - 1) },
    },
    anim: [
      // the indicator's own clock: it morphs through its seven shapes while it turns
      { prop: 'attr:phase', from: 0, to: T * 0.5, at: 0, dur: T, ease: 'linear' },
      { prop: 'opacity', from: 0, to: 0.85, at: snap(Math.max(0, LIGHT_FROM - 0.4) + i * 0.3), ease: E('fade') },
      { prop: 'opacity', to: 0, at: snap(LIGHT_TO - D('fade')), ease: E('fade') },
    ],
    allow: { overlap: 'light over the picture' },
  });
}

// ---- write: palette tokens, ease tokens, then the composition: the picture's levels as groups drawn coarse to fine ----
const ctx = createContext(dir);
const counts = Array.from({ length: K }, () => 0);
for (const l of lab) counts[l]!++;
for (const [i, c] of centres.entries())
  await registry.run(
    'put_token',
    {
      ref: `poster.c${String(i + 1).padStart(2, '0')}`,
      type: 'color',
      value: hex(c),
      description: `Poster palette ${i + 1} of ${K} (${((100 * counts[i]!) / lab.length).toFixed(1)}% of the picture)`,
    },
    ctx,
  );
for (const [name, v, d] of [
  ['density', DENSITY, 'How finely the picture is cut into shapes (1 default); run scripts/m3e-poster.ts again after changing it'],
  ['intensity', I, 'How much the shapes move while idle (1 default); run scripts/m3e-poster.ts again after changing it'],
] as const)
  await registry.run('put_token', { ref: `poster.${name}`, type: 'number', value: v, description: d }, ctx);
for (const [n, [curve, dur, d]] of Object.entries(EASES))
  await registry.run('put_token', { ref: `poster.ease.${n}`, type: 'curve', value: { curve, dur }, description: d }, ctx);

// the picture under the shapes, cropped as the mosaic is, at the poster's own size
const under: El[] = [];
if (cfg.underlay) {
  fs.mkdirSync(path.join(dir, 'media'), { recursive: true });
  const crop = `scale=${W}:${H}:force_original_aspect_ratio=increase:flags=lanczos,crop=${W}:${H}`;
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', path.resolve(dir, cfg.image), '-vf', crop, '-q:v', '2', path.join(dir, 'media/underlay.jpg')]);
  const rest = cfg.underlay.opacity ?? 0;
  const anim = REVEAL
    ? [
        // it shows through the gaps just before the wave, and goes once the last shape is whole again
        { prop: 'opacity', from: rest, to: 1, at: snap(REVEAL.at - D('reveal')), ease: E('reveal') },
        { prop: 'opacity', to: rest, at: snap(revealEnd), ease: E('reveal') },
      ]
    : [];
  const picture = {
    id: 'original',
    type: 'image',
    bleed: true,
    props: { src: '/media/underlay.jpg', x: W / 2, y: H / 2, w: W, h: H, fit: 'cover', opacity: rest },
    anim,
  };
  // a group of its own, the first: a layer before the groups on the top level hides them
  under.push({ id: 'underlay', type: 'composition', elements: [picture] });
}

const LEVELS = ['blocks', 'forms', 'details', 'fine', 'finest', 'features'];
const groups: El[] = [];
for (let L = 0; L <= deepest + 1; L++) {
  const members = elements.filter((_, i) => shapes[i]!.level === L);
  if (members.length)
    groups.push({
      id: L === deepest + 1 ? 'features' : LEVELS[Math.min(L, LEVELS.length - 2)] + (L >= LEVELS.length - 1 ? `-${L}` : ''),
      type: 'composition',
      elements: members,
    });
}
const bgIndex = typeof cfg.background === 'number' ? cfg.background : MOSAIC ? K - 1 : counts.indexOf(Math.max(...counts));
const doc = {
  version: 2,
  meta: { title: 'M3E motion poster', width: W, height: H, fps: FPS, duration: T, theme: 'light', background: colour(cfg.background, bgIndex) },
  // the picture under everything; the light on the top level, over every group
  elements: [...under, ...groups, ...light],
};
const name = cfg.composition ?? 'poster';
// (laid out as MOGA 0.3's JSON and converted, as a project from then is when it opens)
fs.mkdirSync(path.join(dir, 'compositions'), { recursive: true });
fs.writeFileSync(path.join(dir, `compositions/${name}.json`), JSON.stringify(doc));
await registry.run('convert_project', { message: 'M3E motion poster from scripts/m3e-poster.ts' }, ctx);
const perLevel = groups.map((g) => `${g.id as string} ${(g.elements as El[]).length}`).join(', ');
console.log(`${name}: ${shapes.length} shapes (${perLevel}, light ${light.length}), palette ${centres.map(hex).join(' ')}`);
