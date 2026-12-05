// An M3 Expressive motion poster from a picture: the picture rebuilt as a mosaic of M3E shapes (m3e-shape, and a few
// m3e-loading-indicator motes), each a component element of its own, that fly in from a scatter, breathe and morph,
// and scatter back so the video loops.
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
//   origin       [x, y]: where the assembly starts (default the brightest region's centre)
// Roles: curtain (sways, the sway travelling down), leaves (drift), hair (sways a little; pills follow its strands),
// face (holds still: no morph), foreground (parallax: drifts against the scene), anything else breathes and morphs.
// Density and intensity can also be project tokens poster.density and poster.intensity, which win over poster.json.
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
const IDLE_FROM = 4.0,
  OUT_FROM = T - 2.0;
const origin = cfg.origin ?? [W * 0.6, H * 0.25];
const far = Math.hypot(Math.max(origin[0], W - origin[0]), Math.max(origin[1], H - origin[1]));

// every ease is a token of the project's (tokens.json poster.ease.*), so the feel is tuned in one place
const EASES = {
  glide: ['outQuart', 1.7, 'A shape gliding into place'],
  grow: ['outCubic', 1.5, 'A shape growing to its size as it lands'],
  turn: ['inOutSine', 1.9, 'A shape turning and morphing into its final form'],
  gather: ['inOutCubic', 1.3, 'A shape going back to the scatter at the end of the loop'],
  breathe: ['inOutSine', 1.4, 'Half a breath (scale): 2.8 s a breath'],
  morph: ['inOutSine', 1.5, 'Half a morph toward the partner shape and back: 3 s a cycle'],
  sway: ['inOutSine', 1.5, 'Half a sway of the curtain and the hair: 3 s a cycle'],
  drift: ['inOutSine', 1.2, 'Half a drift of a leaf: 2.4 s a cycle'],
  parallax: ['inOutSine', 3, 'Half a parallax drift of the foreground: 6 s a cycle'],
  twinkle: ['inOutSine', 0.7, 'A sparkle lighting up or going out'],
  spark: ['inOutSine', 1.4, 'A sparkle turning while it shines'],
  blink: ['inOutSine', 0.1, 'An eyelid closing or opening'],
  fade: ['inOutSine', 1.2, 'A light mote fading in or out'],
} as const;
type EaseName = keyof typeof EASES;
const E = (n: EaseName) => `{poster.ease.${n}}`;
const D = (n: EaseName) => EASES[n][1];

type El = Record<string, unknown>;
const elements: El[] = [];

/** Whole cycles rest → peak → rest, each half one ease long, from `start`, ending at rest before `end`. */
function idleCycles(segs: Seg[], prop: string, rest: number, peak: number, ease: EaseName, start: number, end: number) {
  const half = D(ease);
  for (let t = start; t + 2 * half <= end; t += 2 * half)
    segs.push({ prop, to: peak, at: snap(t), ease: E(ease) }, { prop, to: rest, at: snap(t + half), ease: E(ease) });
}

const BLINKS = [4.5, 6.7, 8.9];
/** How far a box (centre, size) keeps from the frame's nearest edge; a rotated pill is counted by its length. */
const edge = (x: number, y: number, w: number, h: number) => Math.min(x, y, W - x, H - y) - Math.max(w, h) / 2;
for (const s of shapes) {
  const r = rand;
  const dist = Math.hypot(s.x - origin[0], s.y - origin[1]) / far;
  // scattered: pushed out from the origin along a swirl, small, turned, as the partner shape
  const ang = Math.atan2(s.y - origin[1], s.x - origin[0]) + 0.9 + (r() - 0.5) * 0.8;
  const push = (40 + r() * 150) * (0.4 + dist);
  const sx = s.x + Math.cos(ang) * push,
    sy = s.y + Math.sin(ang) * push;
  const s0 = 0.45 + r() * 0.25,
    spin0 = (r() < 0.5 ? -1 : 1) * (90 + r() * 90);
  // in: the ground first, details last, in a wave from the light; a calm glide, no bounce
  const inAt = snap((s.level / (deepest + 1)) * 0.7 + dist * 0.9 + r() * 0.3);
  const segs: Seg[] = [
    { prop: 'x', from: sx, to: s.x, at: inAt, ease: E('glide') },
    { prop: 'y', from: sy, to: s.y, at: inAt, ease: E('glide') },
    { prop: 'scale', from: s0, to: 1, at: inAt, ease: E('grow') },
    { prop: 'attr:rotation', from: spin0, to: 0, at: inAt, ease: E('turn') },
  ];
  const morphs = s.from !== s.to;
  if (morphs) segs.push({ prop: 'attr:morph', from: 0, to: 1, at: inAt, ease: E('turn') });

  // idle: every phase starts later along a slow wave from the origin
  const wave = IDLE_FROM + dist * 0.9 + r() * 0.3;
  const idleEnd = OUT_FROM - 0.1;
  const breathe = 0.035 * I * (s.level <= 1 ? 0.5 : 1);
  // the face only breathes a little, so it keeps reading
  if (s.role !== 'lid' && s.role !== 'eye') idleCycles(segs, 'scale', 1, 1 + breathe * (s.role === 'face' ? 0.4 : 1), 'breathe', wave, idleEnd);
  if (morphs && s.role !== 'face' && r() < 0.55) idleCycles(segs, 'attr:morph', 1, 1 - Math.min(0.6, 0.35 * I), 'morph', wave + 0.4, idleEnd);
  const down = IDLE_FROM - 0.2 + (s.y / H) * 0.8; // a sway travels down the curtain and the hair
  if (s.role === 'curtain') {
    idleCycles(segs, 'x', s.x, s.x + 14 * I * (0.5 + s.y / H), 'sway', down, idleEnd);
    idleCycles(segs, 'rotate', s.rotate, s.rotate + 3 * I, 'sway', down, idleEnd);
  } else if (s.role === 'leaves') {
    idleCycles(segs, 'x', s.x, s.x + (r() - 0.5) * 18 * I, 'drift', wave, idleEnd);
    idleCycles(segs, 'y', s.y, s.y + 8 * I, 'drift', wave + 0.3, idleEnd);
    idleCycles(segs, 'rotate', s.rotate, s.rotate + (r() - 0.5) * 30 * I, 'drift', wave + 0.6, idleEnd);
  } else if (s.role === 'hair') {
    idleCycles(segs, 'x', s.x, s.x + 4 * I, 'sway', down, idleEnd);
    idleCycles(segs, 'rotate', s.rotate, s.rotate + 2.5 * I, 'sway', down, idleEnd);
  } else if (s.role === 'foreground') {
    idleCycles(segs, 'x', s.x, s.x + (s.x < W / 2 ? -12 : 12) * I, 'parallax', IDLE_FROM, idleEnd);
  } else if (s.role === 'lid') {
    // a blink: the lash comes down over the eye and goes back up
    for (const b of BLINKS)
      segs.push({ prop: 'y', to: s.y + s.w * 0.28, at: b, ease: E('blink') }, { prop: 'y', to: s.y, at: snap(b + 0.17), ease: E('blink') });
  } else if (s.role === 'eye') {
    for (const b of BLINKS) segs.push({ prop: 'opacity', to: 0, at: b, ease: E('blink') }, { prop: 'opacity', to: 1, at: snap(b + 0.17), ease: E('blink') });
  }

  // out: back to the scatter, details first, so the last frame is the first
  const outAt = snap(Math.min(T - D('gather'), OUT_FROM + ((deepest + 1 - s.level) / (deepest + 1)) * 0.35 + (1 - dist) * 0.3 + r() * 0.15));
  segs.push(
    { prop: 'x', to: sx, at: outAt, ease: E('gather') },
    { prop: 'y', to: sy, at: outAt, ease: E('gather') },
    { prop: 'scale', to: s0, at: outAt, ease: E('gather') },
    { prop: 'attr:rotation', to: spin0, at: outAt, ease: E('gather') },
  );
  if (morphs) segs.push({ prop: 'attr:morph', to: 0, at: outAt, ease: E('gather') });

  const round = (v: number) => Math.round(v * 10) / 10;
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
    },
    anim: segs.map((g) => ({ ...g, ...(typeof g.from === 'number' ? { from: round(g.from) } : {}), to: round(g.to) })),
    // the picture runs to the frame's edges: a tile near one, at rest or scattered, may cross it
    ...(Math.min(edge(s.x, s.y, s.w, s.h), edge(sx, sy, s.w * s0, s.h * s0)) < Math.max(W, H) * 0.08 ? { bleed: true } : {}),
    allow: { overlap: 'a mosaic: each shape lies over the coarser ones around it' },
  });
}

// ---- light: sparkles that twinkle, and loading-indicator motes that turn ----
const light: El[] = [];
const sp = cfg.sparkles;
for (let i = 0; sp && i < sp.count; i++) {
  const box = sp.rects[i % sp.rects.length]!;
  const x = box[0] + rand() * box[2],
    y = box[1] + rand() * box[3],
    size = 10 + rand() ** 2 * 34;
  const segs: Seg[] = [];
  // each twinkles 2–3 times in the idle stretch, at its own moments
  const tw = D('twinkle');
  for (let t = IDLE_FROM - 0.6 + rand() * 1.4; t + 2 * tw < OUT_FROM; t += 2 * tw + 0.5 + rand() * 1.6)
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
      { prop: 'opacity', from: 0, to: 0.85, at: snap(IDLE_FROM - 1 + i * 0.3), ease: E('fade') },
      { prop: 'opacity', to: 0, at: snap(OUT_FROM - 0.4), ease: E('fade') },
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
// put_token makes no curve tokens, so these are written into tokens.json as MOGA's own (tokens/tokens.json) are
const tokFile = path.join(dir, 'tokens.json');
const all = JSON.parse(fs.readFileSync(tokFile, 'utf8')) as Record<string, Record<string, unknown>>;
all.poster!.ease = Object.fromEntries(Object.entries(EASES).map(([n, [curve, dur, d]]) => [n, { $type: 'curve', $value: { curve, dur }, $description: d }]));
fs.writeFileSync(tokFile, JSON.stringify(all, null, 2) + '\n');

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
  // the light sits on the top level, over every group
  elements: [...groups, ...light],
};
const name = cfg.composition ?? 'poster';
await registry.run('put_composition', { name, composition: doc, message: 'M3E motion poster from scripts/m3e-poster.ts' }, ctx);
const perLevel = groups.map((g) => `${g.id as string} ${(g.elements as El[]).length}`).join(', ');
console.log(`${name}: ${shapes.length} shapes (${perLevel}, light ${light.length}), palette ${centres.map(hex).join(' ')}`);
