// The M3 Expressive loading indicator as data and time, with nothing drawn: the shapes it morphs through and where it
// is at a given moment. The MOGA mark (ui/logo.tsx) draws it on a canvas; the web page's loading tile
// (web/src/boot-tile.ts) draws it on an SVG path before the Studio has loaded. Both read the same clock, so the
// Studio's launch mark takes over from the page's tile on the very shape and angle the tile was showing.
// The shapes are m3e-kit's own (scripts: rendered by m3e-shape), 120 points each from the top, so they morph point to
// point. No imports but the shapes: the page's tile runs this before anything else has loaded.
import shapes from '../art/m3e-shapes.json';

export const SEQUENCE = ['soft-burst', 'cookie-9', 'pentagon', 'pill', 'sunny', 'cookie-4', 'oval'] as const;
export type Shape = (typeof SEQUENCE)[number];
const RAW = shapes as Record<Shape, number[]>;
/** Twice the area inside an outline (shoelace). */
const area2 = (p: number[]) => {
  let a = 0;
  for (let i = 0, n = p.length / 2; i < n; i++) {
    const j = (i + 1) % n;
    a += p[2 * i]! * p[2 * j + 1]! - p[2 * j]! * p[2 * i + 1]!;
  }
  return Math.abs(a);
};
/** Each shape scaled about the middle to the soft-burst's area, as the M3E indicator keeps them one size: drawn as
 * rendered, the cookie-4 and the oval are a third larger than the mark and grow out of the tile on the way. */
export const PTS = Object.fromEntries(
  SEQUENCE.map((k) => {
    const s = Math.sqrt(area2(RAW['soft-burst']) / area2(RAW[k]));
    return [k, RAW[k].map((v) => 0.5 + (v - 0.5) * s)];
  }),
) as Record<Shape, number[]>;
/** One shape's time on screen, the morph to the next included (the M3E indicator's pace). */
export const STEP = 650;
export const MORPH = 450;
/** Degrees a second it turns, and a little more on each morph, as the indicator does. */
export const SPIN = 140;
/** Degrees it turns further over each morph. */
export const KICK = 20;
/** The soft-burst has ten lobes: at rest it sits at a multiple of this. */
export const REST = 36;

/** M3E's spatial spring, as an easing over a fixed time: a quick rise and a small settle past the end. */
export const springy = (t: number) => (t >= 1 ? 1 : 1 - Math.exp(-6 * t) * Math.cos(7 * t));
export const lerp = (a: number[], b: number[], t: number) => a.map((v, i) => v + (b[i]! - v) * t);

/**
 * The indicator `ms` milliseconds into playing: the outline (0..1 points) and its angle in degrees. Each STEP it morphs
 * from one shape to the next (from the soft-burst at 0), turning steadily and a KICK further with each morph. Given the
 * wall clock (Date.now()), every mark on the page shows the same frame.
 */
export function indicatorAt(ms: number): { shape: number[]; angle: number } {
  const k = Math.floor(ms / STEP);
  const e = springy((ms - k * STEP) / MORPH);
  const n = SEQUENCE.length;
  const from = PTS[SEQUENCE[((k % n) + n) % n]!];
  const to = PTS[SEQUENCE[(((k + 1) % n) + n) % n]!];
  return {
    shape: lerp(from, to, e),
    angle: ((((ms * SPIN) / 1000 + KICK * (k + e)) % 360) + 360) % 360,
  };
}

/** The indicator on the wall clock: the frame every mark playing on the clock shows now. */
export const indicatorNow = () => indicatorAt(Date.now());
