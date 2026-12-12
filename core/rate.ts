// Frame rates as fractions (docs/decisions/media.md#ticks). A composition's fps is any number from 1 to 120, but a
// decimal near a standard rate means that rate: 29.97 is 30000/1001, 23.976 is 24000/1001, 59.94 is 60000/1001, as
// broadcast and cameras define them. compile() turns meta.fps into the exact value, so frame / fps is the frame's true
// time everywhere; ffmpeg is handed the fraction (rateArg), never the decimal. The engine's twin is engine/src/time.rs.

export type Rate = { num: number; den: number };

/** The rates film, television and phones use. */
const STANDARD: Rate[] = [
  { num: 24000, den: 1001 },
  { num: 24, den: 1 },
  { num: 25, den: 1 },
  { num: 30000, den: 1001 },
  { num: 30, den: 1 },
  { num: 48, den: 1 },
  { num: 50, den: 1 },
  { num: 60000, den: 1001 },
  { num: 60, den: 1 },
  { num: 120000, den: 1001 },
  { num: 120, den: 1 },
];

const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);

/** The rate a number means: a standard rate within `tolerance` of it (0.005 for one a person typed), else the number to
 * a thousandth, as a reduced fraction. */
export function rateOf(fps: number, tolerance = 0.005): Rate {
  let best: Rate | undefined;
  for (const r of STANDARD) {
    const off = Math.abs(r.num / r.den - fps);
    if (off <= tolerance && (!best || off < Math.abs(best.num / best.den - fps))) best = r;
  }
  if (best) return best;
  const num = Math.max(1, Math.round(fps * 1000)),
    g = gcd(num, 1000);
  return { num: num / g, den: 1000 / g };
}

/** The exact frames per second a composition's fps means (29.97 → 30000/1001 = 29.97002997…). */
export const exactFps = (fps: number): number => {
  const r = rateOf(fps);
  return r.num / r.den;
};

/** The rate as ffmpeg takes it: `30000/1001`, `30`. */
export const rateArg = (fps: number): string => {
  const r = rateOf(fps);
  return r.den === 1 ? String(r.num) : `${r.num}/${r.den}`;
};

/** The rate as a person reads it: 29.97, 23.976, 30. */
export const fpsLabel = (fps: number): string => String(+fps.toFixed(3));

/** The frame nearest a time stated by a container (`units` of a `num/den` second time base) on a grid of `fps`, halves
 * away from zero: how ffmpeg's fps filter places a source frame, computed exactly (no float lands a hair under a half). */
export function nearestFrame(units: number, timeBase: Rate, fps: number): number {
  const r = rateOf(fps);
  const n = BigInt(Math.round(units)) * BigInt(timeBase.num) * BigInt(r.num),
    d = BigInt(timeBase.den) * BigInt(r.den);
  const a = n < 0n ? -n : n;
  const f = (2n * a + d) / (2n * d);
  return Number(n < 0n ? -f : f);
}
