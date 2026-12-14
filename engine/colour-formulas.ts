// The colour standards' own formulas, written again here rather than taken from the engine, so the engine's checks
// (colour-check.ts, footage-check.ts) measure it against something it did not compute: sRGB, PQ (ST 2084), HLG
// (BT.2100), RGB primaries to BT.709 and BT.2390's EETF.
import { spawnSync } from 'node:child_process';

export function run(cmd: string, args: string[]): Buffer {
  const r = spawnSync(cmd, args, { maxBuffer: 2 ** 31 });
  if (r.status) throw new Error(`${cmd} ${args.join(' ')}\n${r.stderr.toString().trim()}`);
  if (r.error) throw r.error;
  return r.stdout;
}

/**
 * RGB of a PNG, or of a video's frame `frame` read with `matrix` (limited range), 0 to 1, from 16-bit values. `size`
 * scales the frame first (bicubic), for frames compared at another size.
 */
export function rgb(file: string, matrix?: string, frame = 0, size?: string): Float64Array {
  const vf = [
    ...(matrix ? [`select=eq(n\\,${frame})`, `scale=in_color_matrix=${matrix}:in_range=tv:flags=bicubic+accurate_rnd+full_chroma_int`] : []),
    ...(size ? [`scale=${size}:flags=bicubic+accurate_rnd+full_chroma_int`] : []),
  ];
  const raw = run('ffmpeg', [
    '-v',
    'error',
    '-i',
    file,
    ...(vf.length ? ['-vf', vf.join(',')] : []),
    '-frames:v',
    '1',
    '-f',
    'rawvideo',
    '-pix_fmt',
    'rgb48le',
    '-',
  ]);
  const v = new Float64Array(raw.length / 2);
  for (let i = 0; i < v.length; i++) v[i] = raw.readUInt16LE(i * 2) / 65535;
  return v;
}
export const psnr = (a: Float64Array, b: Float64Array) => {
  if (a.length !== b.length) throw new Error(`frames of ${a.length} and ${b.length} values`);
  let se = 0;
  for (let i = 0; i < a.length; i++) se += (a[i]! - b[i]!) ** 2;
  return 10 * Math.log10(1 / (se / a.length));
};

export const srgbDec = (v: number) => Math.sign(v) * (Math.abs(v) <= 0.04045 ? Math.abs(v) / 12.92 : ((Math.abs(v) + 0.055) / 1.055) ** 2.4);
export const srgbEnc = (l: number) => (l <= 0.0031308 ? l * 12.92 : 1.055 * l ** (1 / 2.4) - 0.055);
const [m1, m2, c1, c2, c3] = [2610 / 16384, (2523 / 4096) * 128, 3424 / 4096, (2413 / 4096) * 32, (2392 / 4096) * 32];
/** PQ signal to cd/m². */
export const pqEotf = (v: number) => {
  const p = Math.max(v, 0) ** (1 / m2);
  return 10000 * (Math.max(p - c1, 0) / (c2 - c3 * p)) ** (1 / m1);
};
/** cd/m² to PQ signal. */
export const pqInv = (n: number) => {
  const y = Math.min(Math.max(n / 10000, 0), 1) ** m1;
  return ((c1 + c2 * y) / (1 + c3 * y)) ** m2;
};
const [A, B] = [0.17883277, 1 - 4 * 0.17883277];
const C = 0.5 - A * Math.log(4 * A);
/** HLG signal to scene light, 0 to 1. */
export const hlgInv = (v: number) => (v <= 0.5 ? (v * v) / 3 : (Math.exp((v - C) / A) + B) / 12);
/** Reference white, cd/m²: the working space's 1.0. */
export const WHITE = 203;

type M = number[][];
export const BT709 = [
  [0.64, 0.33],
  [0.3, 0.6],
  [0.15, 0.06],
];
export const P3 = [
  [0.68, 0.32],
  [0.265, 0.69],
  [0.15, 0.06],
];
export const BT2020 = [
  [0.708, 0.292],
  [0.17, 0.797],
  [0.131, 0.046],
];
function toXyz(p: number[][]): M {
  const col = ([x, y]: number[]) => [x! / y!, 1, (1 - x! - y!) / y!];
  const [r, g, b] = p.map(col) as [number[], number[], number[]];
  const m = [0, 1, 2].map((i) => [r[i]!, g[i]!, b[i]!]);
  const s = mulv(inv(m), col([0.3127, 0.329]));
  return m.map((row) => row.map((v, j) => v * s[j]!));
}
function inv(m: M): M {
  type Row = [number, number, number];
  const [[a, b, c], [d, e, f], [g, h, i]] = m as [Row, Row, Row];
  const det = a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g);
  return [
    [(e * i - f * h) / det, (c * h - b * i) / det, (b * f - c * e) / det],
    [(f * g - d * i) / det, (a * i - c * g) / det, (c * d - a * f) / det],
    [(d * h - e * g) / det, (b * g - a * h) / det, (a * e - b * d) / det],
  ];
}
const mul = (a: M, b: M): M => a.map((r) => [0, 1, 2].map((j) => r[0]! * b[0]![j]! + r[1]! * b[1]![j]! + r[2]! * b[2]![j]!));
export const mulv = (m: M, v: number[]) => m.map((r) => r[0]! * v[0]! + r[1]! * v[1]! + r[2]! * v[2]!);
/** BT.2087 / EG 432-1's matrices to BT.709, derived from the primaries. */
export const to709 = (p: number[][]) => mul(inv(toXyz(BT709)), toXyz(p));

/** HLG signal (BT.2020) to display light in cd/m², by BT.2100's OOTF for a 1000 cd/m² display (γ 1.2). */
export function hlgDisplay(px: number[]): number[] {
  const e = px.map(hlgInv);
  const y = 0.2627 * e[0]! + 0.678 * e[1]! + 0.0593 * e[2]!;
  return e.map((v) => v * 1000 * Math.max(y, 0) ** 0.2);
}

/** An encoded pixel of `space` back to sRGB-encoded, 0 to 1, clipped (no tone mapping). */
export function back(space: string, px: number[]): number[] {
  let lin: number[];
  if (space === 'srgb') return px;
  if (space === 'p3') lin = mulv(to709(P3), px.map(srgbDec));
  else if (space === 'pq')
    lin = mulv(
      to709(BT2020),
      px.map((v) => pqEotf(v) / WHITE),
    );
  else
    lin = mulv(
      to709(BT2020),
      hlgDisplay(px).map((v) => v / WHITE),
    );
  return lin.map((l) => srgbEnc(Math.min(Math.max(l, 0), 1)));
}

/**
 * BT.2390's EETF on a pixel's brightest component, from a source peaking at `peak` cd/m² to reference white: the
 * factor to scale the pixel's light by (1 below the knee).
 */
export function eetf(peak: number): (top: number) => number {
  const top = pqInv(peak),
    maxLum = pqInv(WHITE) / top,
    ks = 1.5 * maxLum - 0.5;
  return (m: number) => {
    if (m <= 0) return 1;
    const e1 = pqInv(Math.min(m, peak)) / top;
    if (e1 <= ks) return 1;
    const t = (e1 - ks) / (1 - ks);
    const e2 = (2 * t ** 3 - 3 * t ** 2 + 1) * ks + (t ** 3 - 2 * t ** 2 + t) * (1 - ks) + (-2 * t ** 3 + 3 * t ** 2) * maxLum;
    return pqEotf(e2 * top) / m;
  };
}

/** An HDR frame (PQ or HLG, BT.2020, 0 to 1 values) tone mapped from `peak` into sRGB-encoded BT.709, 0 to 1. */
export function toneMapped(space: 'pq' | 'hlg', frame: Float64Array, peak: number): Float64Array {
  const k = eetf(Math.max(peak, WHITE));
  const m = to709(BT2020);
  const out = new Float64Array(frame.length);
  for (let i = 0; i < frame.length; i += 3) {
    const px = [frame[i]!, frame[i + 1]!, frame[i + 2]!];
    const n = space === 'pq' ? px.map(pqEotf) : hlgDisplay(px);
    const s = k(Math.max(...n));
    const l = mulv(
      m,
      n.map((x) => (x * s) / WHITE),
    );
    for (let c = 0; c < 3; c++) out[i + c] = srgbEnc(Math.min(Math.max(l[c]!, 0), 1));
  }
  return out;
}
