// A run of a number's keyframes fitted with fewer: the keyframes kept are some of the run's own (its first and last
// always), each holding its value, and the curve into each is a speed curve [x1, y1, x2, y2] fitted by least squares to
// the motion it replaces, read once a frame. Which keyframes stay is greedy: the stretch the fit misses most is cut at
// the keyframe nearest where it misses, until `count` stay (or the fit is within `tolerance`), then each one kept is
// moved along to the keyframe that fits best on either side of it. With `smooth`, the speed is the same on both sides
// of each keyframe kept inside the run (no kink there, no jolt), the speed the two free fits agree on; with a tolerance,
// a stretch that matching the speeds would take past it keeps its own.
//
// A speed curve is cubic-bezier(x1, y1, x2, y2) over the stretch's own time and move: at s along it the time is
// x(s) = 3(1-s)²s·x1 + 3(1-s)s²·x2 + s³ and the move y(s) the same with y1, y2. For given x1, x2 each read's s is found
// from its time, and y is linear in y1, y2: so x1, x2 are searched on a grid and y1, y2 solved for each.
import type { Stop } from './params.ts';

export type Bez = [number, number, number, number];

export type FitOptions = {
  /** How many keyframes the run keeps, its first and last included (at least 2). */
  count?: number;
  /** Instead of count: keep as few as fit the motion within this much (the value's own unit). */
  tolerance?: number;
  /** The same speed on both sides of each keyframe kept inside the run. Default true. */
  smooth?: boolean;
};

export type FitResult = {
  /** All the value's keyframes, the run replaced by the ones kept. */
  stops: Stop[];
  /** The indices (in the stops given) of the run's keyframes kept. */
  kept: number[];
  /** The most the fitted motion misses the old one by, on any frame of the run (the value's unit). */
  error: number;
  /** That as a share of how far the value travels over the run (0 when it does not move). */
  relative: number;
};

/** The handles' range: time stays inside the stretch, the move may swing past either end, but not wildly. */
const Y_MIN = -3;
const Y_MAX = 4;
/** Reads a fit is searched on at most; the error is then measured on every frame. */
const MAX_READS = 64;

const r3 = (n: number) => Math.round(n * 1000) / 1000;
const clampY = (y: number) => Math.min(Y_MAX, Math.max(Y_MIN, y));

/** s along a speed curve where its time is u: Newton's steps kept inside a bracket that bisects when they leave it
 * (its time only grows with s, for x1, x2 in 0–1). */
function sAt(u: number, x1: number, x2: number): number {
  let lo = 0,
    hi = 1,
    s = u;
  for (let k = 0; k < 12; k++) {
    const x = 3 * (1 - s) * (1 - s) * s * x1 + 3 * (1 - s) * s * s * x2 + s * s * s - u;
    if (Math.abs(x) < 1e-7) return s;
    if (x < 0) lo = s;
    else hi = s;
    const dx = 3 * (1 - s) * (1 - s) * x1 + 6 * (1 - s) * s * (x2 - x1) + 3 * s * s * (1 - x2);
    const n = dx > 1e-9 ? s - x / dx : -1;
    s = n > lo && n < hi ? n : (lo + hi) / 2;
  }
  return s;
}

/** The move along a speed curve at its time u (0–1). */
export function bezY([x1, y1, x2, y2]: Bez, u: number): number {
  const s = sAt(u, x1, x2);
  return 3 * (1 - s) * (1 - s) * s * y1 + 3 * (1 - s) * s * s * y2 + s * s * s;
}

type Read = { u: number; v: number };
type Seg = {
  ease: Bez;
  max: number;
  at: number;
  sse: number;
  slope0: number;
  slope1: number;
};

/**
 * The speed curve from (t0, v0) to (t1, v1) nearest `reads` (each a time u from 0 to 1 over the stretch and a value),
 * least squares on the value. slope0 / slope1 (value per second) pin the speed it leaves or lands with; null leaves it free.
 */
function fitSeg(reads: Read[], v0: number, v1: number, T: number, slope0: number | null, slope1: number | null): Seg {
  const d = v1 - v0;
  const flat = Math.abs(d) < 1e-9;
  const sample = reads.length > MAX_READS ? reads.filter((_, i) => i % Math.ceil(reads.length / MAX_READS) === 0) : reads;
  const errOf = (b: Bez, list: Read[]) => {
    let sse = 0,
      max = 0,
      at = 0;
    for (const r of list) {
      const e = v0 + d * bezY(b, r.u) - r.v;
      sse += e * e;
      if (Math.abs(e) > max) {
        max = Math.abs(e);
        at = r.u;
      }
    }
    return { sse, max, at };
  };
  if (flat) {
    const b: Bez = [0.25, 0.25, 0.75, 0.75];
    const e = errOf(b, reads);
    return { ease: b, ...e, slope0: 0, slope1: 0 };
  }
  // y1, y2 for given x1, x2: pinned by a slope, else least squares (a 1×1 or 2×2 system)
  const solve = (x1: number, x2: number): Bez => {
    const p1 = slope0 !== null ? clampY((slope0 * T * x1) / d) : null;
    const p2 = slope1 !== null ? clampY(1 - (slope1 * T * (1 - x2)) / d) : null;
    if (p1 !== null && p2 !== null) return [x1, p1, x2, p2];
    let a11 = 0,
      a12 = 0,
      a22 = 0,
      b1 = 0,
      b2 = 0;
    for (const r of sample) {
      const s = sAt(r.u, x1, x2);
      const c1 = 3 * (1 - s) * (1 - s) * s,
        c2 = 3 * (1 - s) * s * s;
      // what the free handle(s) must make up: the target move less what is fixed
      const rest = (r.v - v0) / d - s * s * s - (p1 ?? 0) * c1 - (p2 ?? 0) * c2;
      a11 += c1 * c1;
      a12 += c1 * c2;
      a22 += c2 * c2;
      b1 += c1 * rest;
      b2 += c2 * rest;
    }
    const eps = 1e-9;
    if (p1 !== null) return [x1, p1, x2, clampY(a22 > eps ? b2 / a22 : 1)];
    if (p2 !== null) return [x1, clampY(a11 > eps ? b1 / a11 : 0), x2, p2];
    const det = a11 * a22 - a12 * a12;
    if (Math.abs(det) < eps) return [x1, x1, x2, x2];
    return [x1, clampY((b1 * a22 - b2 * a12) / det), x2, clampY((a11 * b2 - a12 * b1) / det)];
  };
  let best: Bez = [0.25, 0.25, 0.75, 0.75];
  let bestSse = Infinity;
  const tryAt = (x1: number, x2: number) => {
    if (x1 < 0.005 || x1 > 1 || x2 < 0 || x2 > 0.995) return;
    const b = solve(x1, x2);
    const { sse } = errOf(b, sample);
    if (sse < bestSse) {
      bestSse = sse;
      best = b;
    }
  };
  for (let i = 1; i <= 12; i++) for (let j = 0; j < 12; j++) tryAt(i / 12, j / 12);
  for (const step of [0.025, 0.008, 0.002]) {
    const [cx, , cy] = best;
    for (let i = -3; i <= 3; i++) for (let j = -3; j <= 3; j++) tryAt(cx + i * step, cy + j * step);
  }
  const ease = best.map(r3) as Bez;
  const e = errOf(ease, reads);
  // the speeds it leaves and lands with (value per second): y'(0)/x'(0) and y'(1)/x'(1), scaled to the stretch
  const s0 = ease[0] > 1e-6 ? ease[1] / ease[0] : 0;
  const s1 = 1 - ease[2] > 1e-6 ? (1 - ease[3]) / (1 - ease[2]) : 0;
  return { ease, ...e, slope0: (s0 * d) / T, slope1: (s1 * d) / T };
}

/**
 * Fits the run of `stops` from index i0 to i1 (numbers, at least three keyframes) with fewer keyframes. `at` gives the
 * value the old keyframes draw at any moment (seconds from the element's start); `fps` the composition's frame rate.
 */
export function fitStops(stops: readonly Stop[], i0: number, i1: number, at: (t: number) => number, fps: number, opts: FitOptions = {}): FitResult {
  if (!(i0 >= 0 && i1 < stops.length && i1 - i0 >= 2)) throw new Error('fit takes a run of at least three keyframes');
  for (let i = i0; i <= i1; i++) if (typeof stops[i]!.v !== 'number') throw new Error("only a number's keyframes can be fitted");
  const smooth = opts.smooth !== false;
  const run = i1 - i0 + 1;
  const count = opts.tolerance === undefined ? Math.max(2, Math.min(run, Math.round(opts.count ?? 3))) : run;
  const tol = opts.tolerance ?? -1;
  // the old motion, once a frame (its keyframes on their frames, so each one is read exactly)
  const f0 = Math.round(stops[i0]!.t * fps),
    f1 = Math.round(stops[i1]!.t * fps);
  const frames: { t: number; v: number }[] = [];
  for (let f = f0; f <= f1; f++) frames.push({ t: f / fps, v: at(f / fps) });
  const tOf = (i: number) => stops[i]!.t;
  const vOf = (i: number) => stops[i]!.v as number;
  const readsOf = (a: number, b: number): Read[] => {
    const ta = tOf(a),
      tb = tOf(b);
    const T = tb - ta;
    const fa = Math.round(ta * fps) - f0,
      fb = Math.round(tb * fps) - f0;
    return frames.slice(fa, fb + 1).map((r) => ({ u: Math.min(1, Math.max(0, (r.t - ta) / T)), v: r.v }));
  };
  const memo = new Map<string, Seg>();
  const seg = (a: number, b: number, s0: number | null = null, s1: number | null = null): Seg => {
    const k = `${a}:${b}:${s0}:${s1}`;
    let s = memo.get(k);
    if (!s) memo.set(k, (s = fitSeg(readsOf(a, b), vOf(a), vOf(b), tOf(b) - tOf(a), s0, s1)));
    return s;
  };
  // greedy: cut the stretch missed most where it misses
  const kept = [i0, i1];
  for (;;) {
    if (opts.tolerance === undefined && kept.length >= count) break;
    let worst = -1,
      worstMax = -1;
    for (let k = 0; k + 1 < kept.length; k++) {
      if (kept[k + 1]! - kept[k]! < 2) continue;
      const m = seg(kept[k]!, kept[k + 1]!).max;
      if (m > worstMax) {
        worstMax = m;
        worst = k;
      }
    }
    if (worst < 0 || (opts.tolerance !== undefined && worstMax <= tol)) break;
    const a = kept[worst]!,
      b = kept[worst + 1]!;
    const tm = tOf(a) + seg(a, b).at * (tOf(b) - tOf(a));
    let cut = a + 1,
      gap = Infinity;
    for (let i = a + 1; i < b; i++) {
      const g = Math.abs(tOf(i) - tm);
      if (g < gap) {
        gap = g;
        cut = i;
      }
    }
    kept.splice(worst + 1, 0, cut);
  }
  // then each one kept inside moves to the keyframe between its neighbours that fits both sides best
  for (let pass = 0; pass < 2; pass++)
    for (let k = 1; k + 1 < kept.length; k++) {
      const a = kept[k - 1]!,
        b = kept[k + 1]!;
      const span = b - a - 1;
      const stride = Math.max(1, Math.floor(span / 12));
      let bestI = kept[k]!,
        best = seg(a, bestI).sse + seg(bestI, b).sse;
      for (let i = a + 1; i < b; i += stride) {
        const c = seg(a, i).sse + seg(i, b).sse;
        if (c < best) {
          best = c;
          bestI = i;
        }
      }
      kept[k] = bestI;
    }
  // the speed at each keyframe kept inside: where the free fits either side agree
  const free = kept.slice(1).map((b, k) => seg(kept[k]!, b));
  const slopes = kept.map((i, k) => {
    if (k === 0 || k === kept.length - 1 || !smooth) return null;
    const v = vOf(i);
    // A flat span can only leave or arrive at rest. Match that rest on the neighbouring span too.
    if (Math.abs(v - vOf(kept[k - 1]!)) < 1e-9 || Math.abs(vOf(kept[k + 1]!) - v) < 1e-9) return 0;
    return (free[k - 1]!.slope1 + free[k]!.slope0) / 2;
  });
  const fitted = kept.slice(1).map((b, k) => {
    const a = kept[k]!;
    const flat = Math.abs(vOf(b) - vOf(a)) < 1e-9;
    if (flat) return seg(a, b);
    const s = seg(a, b, slopes[k]!, slopes[k + 1]!);
    // with a tolerance, a stretch the matched speeds take past it keeps its free fit
    return opts.tolerance !== undefined && s.max > tol && seg(a, b).max <= tol ? seg(a, b) : s;
  });
  const error = Math.max(0, ...fitted.map((s) => s.max));
  const vs = frames.map((r) => r.v);
  const travel = Math.max(...vs) - Math.min(...vs);
  const out: Stop[] = [
    ...stops.slice(0, i0 + 1),
    ...kept.slice(1).map((i, k): Stop => ({ t: tOf(i), v: vOf(i), ease: fitted[k]!.ease })),
    ...stops.slice(i1 + 1),
  ];
  return {
    stops: out,
    kept,
    error,
    relative: travel > 1e-9 ? error / travel : 0,
  };
}
