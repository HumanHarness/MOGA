// How much of a painted frame differs from its golden (scene CI, ops/verify.ts ci), in a way that does not depend on the
// machine that painted it. pixelmatch finds the pixels whose colour differs (its threshold, anti-aliased edges left
// out); a pixel among them still matches when each frame has the other's colour within RADIUS pixels of it. Text is where
// machines differ: Chromium on macOS and on Linux hint and anti-alias a glyph's edges differently and round its advance
// differently, so a line of text drifts by a pixel or two along its length. Counted pixel by pixel that was up to 0.31%
// of a frame (tobs teaser-slash frame 179, macOS goldens painted again in a Linux sandbox), over the 0.3% limit, and
// scene CI failed on a clean main; counted this way it is under 0.1%. A real change (something moved further, another
// colour, another word, an element missing or added) has no match that near and still counts.
import pixelmatch from 'pixelmatch';

/** pixelmatch's colour threshold (0–1) for scene CI */
export const THRESHOLD = 0.1;
/** how far (px) the same colour may sit in the other frame for a pixel to still match: text laid out on another machine
 * drifts along a line by up to 2 px (tobs teaser-slash@en frame 279, macOS goldens against Linux) */
export const RADIUS = 2;
/** the share of a frame that may differ before scene CI fails it */
export const MAX_DIFF = 0.003;
// 35215 is the largest YIQ distance (as in pixelmatch)
const MAX_DELTA = 35215 * THRESHOLD * THRESHOLD;

const y = (r: number, g: number, b: number) => r * 0.29889531 + g * 0.58662247 + b * 0.11448223;
const i = (r: number, g: number, b: number) => r * 0.59597799 - g * 0.2741761 - b * 0.32180189;
const q = (r: number, g: number, b: number) => r * 0.21147017 - g * 0.52261711 + b * 0.31114694;
const blend = (c: number, a: number) => 255 + (c - 255) * a;

/** pixelmatch's YIQ colour distance between pixel k of a and pixel m of b (both RGBA), semi-transparent ones over white */
function delta(a: Uint8Array, k: number, b: Uint8Array, m: number): number {
  let r1 = a[k],
    g1 = a[k + 1],
    b1 = a[k + 2],
    r2 = b[m],
    g2 = b[m + 1],
    b2 = b[m + 2];
  const a1 = a[k + 3],
    a2 = b[m + 3];
  if (a1 === a2 && r1 === r2 && g1 === g2 && b1 === b2) return 0;
  if (a1 < 255) [r1, g1, b1] = [blend(r1, a1 / 255), blend(g1, a1 / 255), blend(b1, a1 / 255)];
  if (a2 < 255) [r2, g2, b2] = [blend(r2, a2 / 255), blend(g2, a2 / 255), blend(b2, a2 / 255)];
  const dy = y(r1, g1, b1) - y(r2, g2, b2);
  const di = i(r1, g1, b1) - i(r2, g2, b2);
  const dq = q(r1, g1, b1) - q(r2, g2, b2);
  return 0.5053 * dy * dy + 0.299 * di * di + 0.1957 * dq * dq;
}

/** Whether pixel (x, y) of `from` has its colour in `to` within RADIUS pixels. */
function near(from: Uint8Array, to: Uint8Array, w: number, h: number, x: number, y0: number): boolean {
  const k = (y0 * w + x) * 4;
  for (let dy = -RADIUS; dy <= RADIUS; dy++) {
    const yy = y0 + dy;
    if (yy < 0 || yy >= h) continue;
    for (let dx = -RADIUS; dx <= RADIUS; dx++) {
      const xx = x + dx;
      if (xx < 0 || xx >= w) continue;
      if (delta(from, k, to, (yy * w + xx) * 4) <= MAX_DELTA) return true;
    }
  }
  return false;
}

/**
 * The share (0–1) of the frame's pixels that differ between `golden` and `frame` (RGBA, `w` × `h`), a pixel whose
 * colour each frame has within RADIUS pixels of it counted as matching. `out`, when given (RGBA, the same size), gets
 * pixelmatch's picture of the difference with the pixels that still differ in red and those let through in orange.
 */
export function frameDiff(golden: Uint8Array, frame: Uint8Array, w: number, h: number, out?: Uint8Array): number {
  const mask = new Uint8Array(w * h * 4);
  // diffMask: only the pixels that differ are drawn (anti-aliased ones are not), so alpha marks them
  const n = pixelmatch(golden, frame, mask, w, h, { threshold: THRESHOLD, diffMask: true });
  if (out) pixelmatch(golden, frame, out, w, h, { threshold: THRESHOLD });
  if (n === 0) return 0;
  let differ = 0;
  for (let p = 0; p < w * h; p++) {
    if (mask[p * 4 + 3] === 0) continue;
    const x = p % w,
      yy = (p - x) / w;
    const real = !near(golden, frame, w, h, x, yy) || !near(frame, golden, w, h, x, yy);
    if (real) differ++;
    else if (out) out.set([255, 160, 0, 255], p * 4);
  }
  return differ / (w * h);
}
