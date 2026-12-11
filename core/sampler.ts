// A value's keyframes compiled once, then read at any moment by binary search (test/sampler.test.ts). Reading a value
// along its keyframes with keyedAt builds its segments, sorts them and parses every ease on each call, which is right
// for one read and far too slow for a plot that reads a value at every pixel of a dense run (a camera path baked to a
// keyframe every 0.05 s). A sampler keeps the stops in time order, each ease parsed (easeSpec over the segments
// edit_elements writes, core/params.ts segmentsOf), so a read finds its stretch in O(log N) and moves along it with the
// engine's own easeAt and mixValue: what it gives is what keyedAt gives, value for value.
import { easeAt, easeSpec, keyedAt, mixValue, resolve } from './core.ts';
import { segmentsOf, type Stop } from './params.ts';
import type { CompiledSegment, EaseSpec, Tokens, Value } from './types.ts';

export type Sampler = {
  /** The stops, in time order. */
  readonly stops: readonly Stop[];
  /** Their moments (seconds from the element's start), in time order. */
  readonly ts: Float64Array;
  /** The last stop at or before t; -1 before the first. */
  before(t: number): number;
  /** The first stop at or after t; the number of stops after the last. */
  after(t: number): number;
  /** The stop nearest t (of two as near, the earlier); -1 with none. */
  nearest(t: number): number;
  /** The ease into stop i, parsed as the engine parses it (null: it jumps, or the first stop). */
  spec(i: number): EaseSpec | null;
  /** How far the move into stop i has gone at t: 0 at the stop before, 1 once it lands, past 1 where it swings past. */
  progress(i: number, t: number): number;
  /** The value at t, as keyedAt gives it (tokens resolved). */
  at(t: number): Value;
  /** The value at t as a number (0 where it is none). */
  numberAt(t: number): number;
  /** The value as a number at n + 1 moments evenly from `from` to `to`, in one walk along the stops. */
  sample(from: number, to: number, n: number): Float64Array;
  /** The least and greatest of the stops' values (as numbers) from `from` to `to`, both included; null with none there. */
  extent(from: number, to: number): [number, number] | null;
};

/** The sampler of a value's stops (seconds from the element's start, the ease into each; as element_params gives
 * them), read in `theme`'s colours. */
export function sampler(stops: readonly Stop[], tokens: Tokens, theme = 'light'): Sampler {
  const s = stops.every((x, i) => i === 0 || stops[i - 1]!.t <= x.t) ? stops : [...stops].sort((a, b) => a.t - b.t);
  const n = s.length;
  const ts = Float64Array.from(s, (x) => x.t);
  const nums = Float64Array.from(s, (x) => Number(resolve(x.v, tokens, theme)));
  // the ease into stop i parsed as keyedAt parses the segment from stop i - 1 (its time rounded as segmentsOf writes it)
  const segs = n > 1 ? segmentsOf('v', s as Stop[]) : [];
  const specs: (EaseSpec | null)[] = [null, ...segs.map((g) => easeSpec(g, tokens))];

  const before = (t: number) => {
    let lo = 0,
      hi = n;
    while (lo < hi) {
      const m = (lo + hi) >> 1;
      if (ts[m]! <= t) lo = m + 1;
      else hi = m;
    }
    return lo - 1;
  };
  const after = (t: number) => {
    let lo = 0,
      hi = n;
    while (lo < hi) {
      const m = (lo + hi) >> 1;
      if (ts[m]! < t) lo = m + 1;
      else hi = m;
    }
    return lo;
  };
  const nearest = (t: number) => {
    if (!n) return -1;
    const i = after(t);
    if (i >= n) return n - 1;
    if (i === 0) return 0;
    return t - ts[i - 1]! <= ts[i]! - t ? i - 1 : i;
  };
  const progress = (i: number, t: number) => easeAt(specs[i] ?? null, t - ts[i - 1]!);
  // keyedAt takes the last segment that has begun by t: the one from stop k, k the last stop at or before t (the last
  // segment past the end); before the first stop, the first stop's value
  const at = (t: number): Value => {
    if (!n) return undefined;
    const k = before(t);
    if (n === 1 || k < 0) return resolve(s[0]!.v as Value, tokens, theme);
    const g = Math.min(k, n - 2);
    return mixValue(s[g]!.v as Value, s[g + 1]!.v as Value, easeAt(specs[g + 1] ?? null, t - ts[g]!), tokens, theme);
  };
  const numberAt = (t: number) => Number(at(t)) || 0;
  const numeric = nums.every((v) => Number.isFinite(v));
  const sample = (from: number, to: number, count: number) => {
    const out = new Float64Array(count + 1);
    if (!n) return out;
    let k = before(from);
    for (let j = 0; j <= count; j++) {
      const t = count ? from + ((to - from) * j) / count : from;
      while (k + 1 < n && ts[k + 1]! <= t) k++;
      if (!numeric) {
        out[j] = numberAt(t);
        continue;
      }
      if (n === 1 || k < 0) {
        out[j] = nums[0]!;
        continue;
      }
      const g = Math.min(k, n - 2);
      out[j] = nums[g]! + (nums[g + 1]! - nums[g]!) * easeAt(specs[g + 1] ?? null, t - ts[g]!);
    }
    return out;
  };
  // a sparse table of the stops' least and greatest values: any run of stops in two looks
  let lows: Float64Array[] | null = null,
    highs: Float64Array[] | null = null;
  const table = () => {
    if (lows && highs) return [lows, highs] as const;
    lows = [nums.map((v) => (Number.isFinite(v) ? v : Infinity))];
    highs = [nums.map((v) => (Number.isFinite(v) ? v : -Infinity))];
    for (let w = 1; 2 * w <= n; w *= 2) {
      const lo = lows.at(-1)!,
        hi = highs.at(-1)!;
      const nl = new Float64Array(n - 2 * w + 1),
        nh = new Float64Array(n - 2 * w + 1);
      for (let i = 0; i < nl.length; i++) {
        nl[i] = Math.min(lo[i]!, lo[i + w]!);
        nh[i] = Math.max(hi[i]!, hi[i + w]!);
      }
      lows.push(nl);
      highs.push(nh);
    }
    return [lows, highs] as const;
  };
  const extent = (from: number, to: number): [number, number] | null => {
    const i = after(from),
      j = before(to);
    if (i > j) return null;
    const [lo, hi] = table();
    const k = Math.floor(Math.log2(j - i + 1));
    const a = Math.min(lo[k]![i]!, lo[k]![j - 2 ** k + 1]!),
      b = Math.max(hi[k]![i]!, hi[k]![j - 2 ** k + 1]!);
    return a <= b ? [a, b] : null;
  };
  return { stops: s, ts, before, after, nearest, spec: (i) => specs[i] ?? null, progress, at, numberAt, sample, extent };
}

/** Repeated reads of one compiled track (for fitting). Sort and parse once. Explicit segments can jump straight
 * to the last one begun; if a segment inherits its from-value, preserve keyedAt's evaluation of the earlier ones. */
export function keyedReader(segs: CompiledSegment[], base: Value, tokens: Tokens, theme: string): (lt: number) => Value {
  const sorted = [...segs].sort((a, b) => a.at - b.at);
  if (!sorted.length) return () => resolve(base, tokens, theme);
  if (sorted.some((s) => s.from === undefined)) return (lt) => keyedAt(sorted, base, lt, tokens, theme);
  const specs = sorted.map((s) => easeSpec(s, tokens));
  return (lt) => {
    let lo = 0;
    let hi = sorted.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (sorted[mid]!.at <= lt) lo = mid + 1;
      else hi = mid;
    }
    if (lo === 0) return resolve(sorted[0]!.from, tokens, theme);
    const seg = sorted[lo - 1]!;
    return mixValue(seg.from, seg.to, easeAt(specs[lo - 1]!, lt - seg.at), tokens, theme);
  };
}
