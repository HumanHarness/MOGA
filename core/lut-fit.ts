// A 3D LUT redrawn with what an SVG filter can do, for the browsers that cannot grade in WebGL (WebKit: the Mac's
// preview, Safari; runtime/adjust.ts filterPass). A filter has no 3D look-up, but it has per-channel tables
// (feComponentTransfer, piecewise linear) and a colour matrix (feColorMatrix), so the LUT is fitted as
//   table₁ per channel → 3 × 3 matrix + offset → table₂ per channel
// each step clamped to 0–1 as a filter clamps it. Least squares (Levenberg–Marquardt) over a grid of the LUT's own
// colours. Looks that are mostly tone and a cast fit almost exactly (ΔE under 1); looks that move each hue its own way
// (teal and orange) only come closer. `fitError` says how close, in CIELAB ΔE76.
import type { Cube } from './grade.ts';

/** Knots per table (feComponentTransfer tableValues: evenly spaced, linear between). */
export const FIT_KNOTS = 17;

export type LutFit = {
  /** table₁, one per channel: FIT_KNOTS values. */
  t1: [number[], number[], number[]];
  /** The matrix, row by row, with the offset as each row's fourth value (feColorMatrix's 3 × 4 part). */
  m: number[];
  /** table₂, one per channel. */
  t2: [number[], number[], number[]];
};

const K = FIT_KNOTS;
const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const table = (t: ArrayLike<number>, x: number) => {
  const s = clamp01(x) * (K - 1),
    i = Math.min(Math.floor(s), K - 2),
    f = s - i;
  return clamp01(t[i]! + (t[i + 1]! - t[i]!) * f);
};

/** One colour through a fit, as the filter draws it. Parameters flat: t1 (3K), m (12), t2 (3K). */
function apply(p: Float64Array, r: number, g: number, b: number, out: Float64Array, o = 0) {
  const a0 = table(p.subarray(0, K), r),
    a1 = table(p.subarray(K, 2 * K), g),
    a2 = table(p.subarray(2 * K, 3 * K), b);
  const m = 3 * K;
  for (let c = 0; c < 3; c++) {
    const v = clamp01(p[m + c * 4]! * a0 + p[m + c * 4 + 1]! * a1 + p[m + c * 4 + 2]! * a2 + p[m + c * 4 + 3]!);
    out[o + c] = table(p.subarray(m + 12 + c * K, m + 12 + (c + 1) * K), v);
  }
}

/** The LUT's colour at a grid point (red fastest, as .cube files list them). */
const lutAt = (cube: Cube, r: number, g: number, b: number, c: number) => cube.data[((b * cube.size + g) * cube.size + r) * 3 + c]!;

function samples(cube: Cube, step: number) {
  const n = cube.size,
    idx: number[] = [];
  for (let i = 0; i < n; i += step) idx.push(i);
  if (idx[idx.length - 1] !== n - 1) idx.push(n - 1);
  const pts: number[] = [],
    want: number[] = [];
  for (const b of idx)
    for (const g of idx)
      for (const r of idx) {
        pts.push(r / (n - 1), g / (n - 1), b / (n - 1));
        for (let c = 0; c < 3; c++) want.push(clamp01(lutAt(cube, r, g, b, c)));
      }
  return { pts: Float64Array.from(pts), want: Float64Array.from(want) };
}

/** Solves A x = y for a symmetric positive definite A (n × n, row-major) in place; false when it is not. */
function cholSolve(A: Float64Array, y: Float64Array, n: number): boolean {
  for (let j = 0; j < n; j++) {
    let s = A[j * n + j]!;
    for (let k = 0; k < j; k++) s -= A[j * n + k]! ** 2;
    if (!(s > 0)) return false;
    const d = Math.sqrt(s);
    A[j * n + j] = d;
    for (let i = j + 1; i < n; i++) {
      let t = A[i * n + j]!;
      for (let k = 0; k < j; k++) t -= A[i * n + k]! * A[j * n + k]!;
      A[i * n + j] = t / d;
    }
  }
  for (let i = 0; i < n; i++) {
    let t = y[i]!;
    for (let k = 0; k < i; k++) t -= A[i * n + k]! * y[k]!;
    y[i] = t / A[i * n + i]!;
  }
  for (let i = n - 1; i >= 0; i--) {
    let t = y[i]!;
    for (let k = i + 1; k < n; k++) t -= A[k * n + i]! * y[k]!;
    y[i] = t / A[i * n + i]!;
  }
  return true;
}

/** Fits a LUT (Levenberg–Marquardt with the model's own derivatives) on every `step`-th point of its grid along each
 * axis: at most one knot apart, so every knot is pinned by colours either side of it. */
export function fitLut(cube: Cube, { step = Math.max(1, Math.floor((cube.size - 1) / (K - 1))), iterations = 30 } = {}): LutFit {
  const { pts, want } = samples(cube, step);
  const N = pts.length / 3,
    M0 = 3 * K, // the matrix's first value
    T2 = 3 * K + 12, // table₂'s first knot
    P = 6 * K + 12;
  const p = new Float64Array(P);
  for (let c = 0; c < 3; c++)
    for (let i = 0; i < K; i++) {
      p[c * K + i] = i / (K - 1);
      p[T2 + c * K + i] = i / (K - 1);
    }
  for (let c = 0; c < 3; c++) p[M0 + c * 5] = 1;

  // each table kept smooth (its second differences, lightly weighted), so a knot few colours reach stays in line
  const SMOOTH = 0.01 * Math.sqrt(N / K);
  const knots = [0, K, 2 * K, T2, T2 + K, T2 + 2 * K];
  const cost = (q: Float64Array) => {
    const out = new Float64Array(3);
    let s = 0;
    for (let i = 0; i < N; i++) {
      apply(q, pts[i * 3]!, pts[i * 3 + 1]!, pts[i * 3 + 2]!, out);
      for (let c = 0; c < 3; c++) s += (out[c]! - want[i * 3 + c]!) ** 2;
    }
    for (const o of knots) for (let i = 1; i < K - 1; i++) s += (SMOOTH * (q[o + i - 1]! - 2 * q[o + i]! + q[o + i + 1]!)) ** 2;
    return s;
  };

  // JᵀJ and Jᵀr, each residual touching a handful of parameters
  const JtJ = new Float64Array(P * P),
    Jtr = new Float64Array(P);
  const idx = new Int32Array(16),
    val = new Float64Array(16);
  const add = (n: number, e: number) => {
    for (let a = 0; a < n; a++) {
      const ia = idx[a]!,
        va = val[a]!;
      Jtr[ia]! += va * e;
      for (let b = 0; b < n; b++) JtJ[ia * P + idx[b]!]! += va * val[b]!;
    }
  };
  const normal = (q: Float64Array) => {
    JtJ.fill(0);
    Jtr.fill(0);
    const a = [0, 0, 0],
      ai = [0, 0, 0],
      af = [0, 0, 0],
      aLive = [false, false, false];
    for (let i = 0; i < N; i++) {
      for (let k = 0; k < 3; k++) {
        const s = clamp01(pts[i * 3 + k]!) * (K - 1),
          j = Math.min(Math.floor(s), K - 2),
          f = s - j;
        const raw = q[k * K + j]! + (q[k * K + j + 1]! - q[k * K + j]!) * f;
        ai[k] = j;
        af[k] = f;
        a[k] = clamp01(raw);
        aLive[k] = raw > 0 && raw < 1;
      }
      for (let c = 0; c < 3; c++) {
        const m = M0 + c * 4;
        const v = q[m]! * a[0]! + q[m + 1]! * a[1]! + q[m + 2]! * a[2]! + q[m + 3]!;
        const u = clamp01(v),
          s = u * (K - 1),
          j = Math.min(Math.floor(s), K - 2),
          g = s - j,
          t = T2 + c * K;
        const raw = q[t + j]! + (q[t + j + 1]! - q[t + j]!) * g;
        const out = clamp01(raw),
          e = out - want[i * 3 + c]!;
        if (!(raw > 0 && raw < 1)) continue; // clamped: no parameter moves it
        let n = 0;
        idx[n] = t + j;
        val[n++] = 1 - g;
        idx[n] = t + j + 1;
        val[n++] = g;
        if (v > 0 && v < 1) {
          const slope = (q[t + j + 1]! - q[t + j]!) * (K - 1);
          for (let k = 0; k < 3; k++) {
            idx[n] = m + k;
            val[n++] = slope * a[k]!;
          }
          idx[n] = m + 3;
          val[n++] = slope;
          for (let k = 0; k < 3; k++)
            if (aLive[k]) {
              const w = slope * q[m + k]!;
              idx[n] = k * K + ai[k]!;
              val[n++] = w * (1 - af[k]!);
              idx[n] = k * K + ai[k]! + 1;
              val[n++] = w * af[k]!;
            }
        }
        add(n, e);
      }
    }
    for (const o of knots)
      for (let i = 1; i < K - 1; i++) {
        idx[0] = o + i - 1;
        idx[1] = o + i;
        idx[2] = o + i + 1;
        val[0] = SMOOTH;
        val[1] = -2 * SMOOTH;
        val[2] = SMOOTH;
        add(3, SMOOTH * (q[o + i - 1]! - 2 * q[o + i]! + q[o + i + 1]!));
      }
  };

  let now = cost(p),
    lambda = 1e-3;
  for (let it = 0; it < iterations; it++) {
    normal(p);
    let stepped = false;
    for (let tries = 0; tries < 10 && !stepped; tries++) {
      const A = JtJ.slice(),
        y = Jtr.slice();
      for (let a = 0; a < P; a++) A[a * P + a]! += lambda * (JtJ[a * P + a]! + 1e-3);
      if (cholSolve(A, y, P)) {
        const q = p.slice();
        for (let a = 0; a < P; a++) q[a]! -= y[a]!;
        const c = cost(q);
        if (c < now) {
          stepped = true;
          const gain = now - c;
          p.set(q);
          now = c;
          lambda = Math.max(lambda / 3, 1e-9);
          if (gain < 1e-7 * now) it = iterations;
          continue;
        }
      }
      lambda *= 4;
    }
    if (!stepped) break;
  }
  const tableOf = (o: number) => [0, 1, 2].map((c) => Array.from(p.subarray(o + c * K, o + (c + 1) * K))) as LutFit['t1'];
  return { t1: tableOf(0), m: Array.from(p.subarray(M0, M0 + 12)), t2: tableOf(T2) };
}

const toLinear = (c: number) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
function lab(r: number, g: number, b: number): [number, number, number] {
  const [R, G, B] = [r, g, b].map(toLinear) as [number, number, number];
  const x = (0.4124 * R + 0.3576 * G + 0.1805 * B) / 0.95047,
    y = 0.2126 * R + 0.7152 * G + 0.0722 * B,
    z = (0.0193 * R + 0.1192 * G + 0.9505 * B) / 1.08883;
  const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  return [116 * f(y) - 16, 500 * (f(x) - f(y)), 200 * (f(y) - f(z))];
}

/** How far a fit lands from its LUT over the LUT's whole grid: mean and 95th percentile ΔE76. */
export function fitError(cube: Cube, fit: LutFit): { mean: number; p95: number } {
  const p = Float64Array.from([...fit.t1.flat(), ...fit.m, ...fit.t2.flat()]);
  const n = cube.size,
    out = new Float64Array(3),
    d: number[] = [];
  for (let b = 0; b < n; b++)
    for (let g = 0; g < n; g++)
      for (let r = 0; r < n; r++) {
        apply(p, r / (n - 1), g / (n - 1), b / (n - 1), out);
        const L1 = lab(out[0]!, out[1]!, out[2]!),
          L2 = lab(clamp01(lutAt(cube, r, g, b, 0)), clamp01(lutAt(cube, r, g, b, 1)), clamp01(lutAt(cube, r, g, b, 2)));
        d.push(Math.hypot(L1[0] - L2[0], L1[1] - L2[1], L1[2] - L2[2]));
      }
  d.sort((a, b) => a - b);
  return { mean: d.reduce((a, b) => a + b, 0) / d.length, p95: d[Math.floor(d.length * 0.95)]! };
}

/** What the filter draws for a display-value colour (the fit's steps, for tests and checks). */
export function fitPixel(fit: LutFit, rgb: [number, number, number]): [number, number, number] {
  const p = Float64Array.from([...fit.t1.flat(), ...fit.m, ...fit.t2.flat()]),
    out = new Float64Array(3);
  apply(p, rgb[0], rgb[1], rgb[2], out);
  return [out[0]!, out[1]!, out[2]!];
}
