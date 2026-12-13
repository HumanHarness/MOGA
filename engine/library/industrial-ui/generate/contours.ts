// hud-chrome's ground, as its stage component draws it (examples/industrial-ui/components/hud-chrome): contour lines of
// a seeded smooth field, by marching squares over value noise. Copied from there; keep the two the same.
import { rng } from '../../../../examples/industrial-ui/components/hud-chrome/kit.ts';

export /** Contour lines of a seeded smooth field over w×h, as one SVG path (marching squares over value noise). */
function contours(w: number, h: number, seed: number): string {
  const r = rng(seed);
  const G = 12;
  const lat = Array.from({ length: (G + 1) * (G + 1) }, () => r());
  const ip = (a: number, b: number, k: number) => a + (b - a) * (k * k * k * (k * (k * 6 - 15) + 10));
  const noise = (x: number, y: number) => {
    const xi = Math.floor(x) % G,
      yi = Math.floor(y) % G;
    const xf = x - Math.floor(x),
      yf = y - Math.floor(y);
    const at = (i: number, j: number) => lat[(j % (G + 1)) * (G + 1) + (i % (G + 1))]!;
    return ip(ip(at(xi, yi), at(xi + 1, yi), xf), ip(at(xi, yi + 1), at(xi + 1, yi + 1), xf), yf);
  };
  const field = (x: number, y: number) => noise(x * 3.2, y * 3.2) * 0.62 + noise(x * 6.4 + 3.1, y * 6.4 + 1.7) * 0.28 + noise(x * 12.8 + 7, y * 12.8 + 5) * 0.1;
  const cell = Math.max(w, h) / 110;
  const nx = Math.ceil(w / cell) + 1,
    ny = Math.ceil(h / cell) + 1;
  const v: number[] = [];
  const S = Math.max(w, h);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) v.push(field((i * cell) / S, (j * cell) / S));
  let d = '';
  const LEVELS = 22;
  for (let l = 1; l < LEVELS; l++) {
    const iso = 0.12 + (0.76 * l) / LEVELS;
    for (let j = 0; j < ny - 1; j++)
      for (let i = 0; i < nx - 1; i++) {
        const a = v[j * nx + i]!,
          b = v[j * nx + i + 1]!,
          c = v[(j + 1) * nx + i + 1]!,
          e = v[(j + 1) * nx + i]!;
        const idx = (a > iso ? 8 : 0) | (b > iso ? 4 : 0) | (c > iso ? 2 : 0) | (e > iso ? 1 : 0);
        if (idx === 0 || idx === 15) continue;
        const x0 = i * cell,
          y0 = j * cell;
        const top = [x0 + (cell * (iso - a)) / (b - a), y0];
        const right = [x0 + cell, y0 + (cell * (iso - b)) / (c - b)];
        const bottom = [x0 + (cell * (iso - e)) / (c - e), y0 + cell];
        const left = [x0, y0 + (cell * (iso - a)) / (e - a)];
        const segs: number[][][] = {
          1: [[left, bottom]],
          2: [[bottom, right]],
          3: [[left, right]],
          4: [[top, right]],
          5: [
            [left, top],
            [bottom, right],
          ],
          6: [[top, bottom]],
          7: [[left, top]],
          8: [[left, top]],
          9: [[top, bottom]],
          10: [
            [left, bottom],
            [top, right],
          ],
          11: [[top, right]],
          12: [[left, right]],
          13: [[bottom, right]],
          14: [[left, bottom]],
        }[idx]!;
        for (const [p, q] of segs) d += `M${p![0]!.toFixed(1)} ${p![1]!.toFixed(1)}L${q![0]!.toFixed(1)} ${q![1]!.toFixed(1)}`;
      }
  }
  return d;
}
