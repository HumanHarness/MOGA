// A recording can put two stops at a cut. The first ends the incoming move and the last starts
// the outgoing one. Keep their order, times (including fractions of a frame) and precision intact.
import { recordingSource } from './performance-keys.ts';
import { valueOf, type Stop } from './tsx-values.ts';
import { isTsxPath } from './tsx-tree.ts';

type Key = Stop & { value: number };
type Segment = { prop: string; at: number; dur: number; from: number; to: number };
type Track = (Key | Segment)[];
type Span = { lo: number; hi: number };

type Unit = 'frames' | 'seconds';

/** The unit a list's times are compared and written back in: undefined for one with every key at 0 (either), null for
 * one in both, which cannot be put in order with no fps. A time in frames is half as long at twice the rate. */
function unitOf(stops: Stop[], twice: Stop[]): Unit | undefined | null {
  const units = new Set(stops.flatMap((k, i): Unit[] => (k.at === 0 ? [] : [k.at === twice[i]!.at ? 'seconds' : 'frames'])));
  if (units.has('frames') && !stops.every((k, i) => k.at === 2 * twice[i]!.at)) return null;
  return [...units][0];
}

function keys(src: unknown): { track: Key[]; unit?: Unit } | undefined {
  if (typeof src !== 'string' || !src.startsWith('{') || !src.endsWith('}')) return;
  const v = valueOf(src, 1),
    twice = valueOf(src, 2);
  if (v.kind === 'number' && Number.isFinite(v.n)) return { track: [{ at: 0, value: v.n }] };
  if (v.kind !== 'keys' || twice.kind !== 'keys' || !v.numeric) return;
  const unit = unitOf(v.stops, twice.stops);
  if (unit === null) return;
  const stops = v.stops;
  if (stops[0].at === stops[1]?.at) return;
  if (
    stops.every(
      (k, i) =>
        Number.isFinite(k.at) &&
        Number.isFinite(k.value) &&
        (!i || k.at >= stops[i - 1]!.at) &&
        (k.ease === undefined || k.ease === 'hold' || k.ease === 'linear'),
    )
  )
    return { track: stops as Key[], unit };
}

function segments(v: unknown, prop: string): Segment[] | undefined {
  if (!Array.isArray(v) || !v.length) return;
  if (
    v.every(
      (k, i) =>
        k &&
        k.prop === prop &&
        Number.isFinite(k.at) &&
        Number.isFinite(k.dur) &&
        k.dur > 0 &&
        Number.isFinite(k.from) &&
        Number.isFinite(k.to) &&
        Number.isFinite(k.at + k.dur) &&
        (!i || k.at >= v[i - 1].at + v[i - 1].dur) &&
        Object.keys(k).every((x) => ['prop', 'at', 'dur', 'from', 'to', 'ease'].includes(x)),
    )
  )
    return v;
}

// The value immediately before or after t. A cut inside a linear move pins the old value
// at either edge, so two distant recordings inside even the same move can be independent.
function edge(keys: Key[], t: number, left: boolean) {
  const i = keys.findIndex((k) => (left ? k.at >= t : k.at > t));
  if (i < 0) return keys.at(-1)!.value;
  if (!i) return keys[0].value;
  const a = keys[i - 1],
    b = keys[i];
  if (b.ease === 'hold' || a.at === t) return a.value;
  if (b.at === t) return b.value;
  return a.value + ((t - a.at) / (b.at - a.at)) * (b.value - a.value);
}

// The same linear pin can be evaluated from a shorter interval after another cut.
// Allow roundoff in this comparison only. Keep the recorded numbers themselves intact.
function sameEdge(a: number, b: number) {
  return Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) <= 4 * Number.EPSILON * Math.max(Math.abs(a), Math.abs(b));
}

type Step = { a?: number; b?: number };

// Line two tracks up stop by stop. A stop left alone is the same object, at the same time, in both, so each group
// of equal times is matched by itself (a longest common run) and the groups follow each other in time.
function align(a: Track, b: Track): Step[] {
  const out: Step[] = [];
  const id = (x: Key | Segment) => JSON.stringify(x);
  let i = 0,
    j = 0;
  while (i < a.length || j < b.length) {
    const t = Math.min(a[i]?.at ?? Infinity, b[j]?.at ?? Infinity);
    let ie = i,
      je = j;
    while (ie < a.length && a[ie].at === t) ie++;
    while (je < b.length && b[je].at === t) je++;
    const x = a.slice(i, ie).map(id),
      y = b.slice(j, je).map(id);
    const n = x.length,
      m = y.length;
    const l = Array.from({ length: n + 1 }, () => Array.from({ length: m + 1 }, () => 0));
    for (let p = n - 1; p >= 0; p--) for (let q = m - 1; q >= 0; q--) l[p][q] = x[p] === y[q] ? l[p + 1][q + 1] + 1 : Math.max(l[p + 1][q], l[p][q + 1]);
    let p = 0,
      q = 0;
    while (p < n || q < m) {
      if (p < n && q < m && x[p] === y[q]) out.push({ a: i + p++, b: j + q++ });
      else if (q >= m || (p < n && l[p + 1][q] >= l[p][q + 1])) out.push({ a: i + p++ });
      else out.push({ b: j + q++ });
    }
    i = ie;
    j = je;
  }
  return out;
}

/** The stretches of time where b differs from a: each run of stops not left alone, widened where an ordinary key edit
 * changes the interpolation up to the next stop on that side. Overlapping or touching stretches are joined. undefined:
 * the tracks are the same, or a segment track changed the timing of a stretch's outer edges. */
function windows(a: Track, b: Track): Span[] | undefined {
  const steps = align(a, b);
  const out: Span[] = [];
  for (let s = 0; s < steps.length;) {
    if (steps[s].a !== undefined && steps[s].b !== undefined) {
      s++;
      continue;
    }
    const run: Step[] = [];
    while (s < steps.length && (steps[s].a === undefined || steps[s].b === undefined)) run.push(steps[s++]);
    const olds = run.flatMap((r) => (r.a === undefined ? [] : [a[r.a]])),
      news = run.flatMap((r) => (r.b === undefined ? [] : [b[r.b]]));
    const all = [...olds, ...news];
    const add = (lo: number, hi: number) => {
      const last = out.at(-1);
      if (last && lo <= last.hi) last.hi = Math.max(last.hi, hi);
      else out.push({ lo, hi });
    };
    if ('dur' in all[0]) {
      // Preserve the timing of both outer endpoints. The values inside can change,
      // including by splitting a segment with an additional stop or joining two.
      const x = olds as Segment[],
        y = news as Segment[];
      if (!x.length || !y.length || x[0].at !== y[0].at || x.at(-1)!.at + x.at(-1)!.dur !== y.at(-1)!.at + y.at(-1)!.dur) return;
      add(x[0].at, x.at(-1)!.at + x.at(-1)!.dur);
      continue;
    }
    const old = a as Key[],
      next = b as Key[];
    // Two recordings with no stop left alone between them are still apart where each pins the old value at its
    // edges: in the gap between them neither track has a stop, so both move between the same two values.
    const times = [...new Set(all.map((k) => k.at))].sort((x, y) => x - y);
    let from = times[0];
    for (let k = 0; k < times.length; k++) {
      const u = times[k],
        v = times[k + 1];
      if (v !== undefined && !(sameEdge(edge(old, u, false), edge(next, u, false)) && sameEdge(edge(old, v, true), edge(next, v, true)))) continue;
      let lo = from,
        hi = u;
      // An ordinary key edit (unlike a recording) can change the interpolation on either side.
      if (!sameEdge(edge(old, lo, true), edge(next, lo, true))) lo = old.findLast((k) => k.at < lo)?.at ?? -Infinity;
      if (!sameEdge(edge(old, hi, false), edge(next, hi, false))) hi = old.find((k) => k.at > hi)?.at ?? Infinity;
      add(lo, hi);
      from = v;
    }
  }
  return out.length ? out : undefined;
}

/** No stretch of one meets a stretch of the other, not even at one time: touching stretches stay apart. */
const apart = (x: Span[], y: Span[]) => x.every((u) => y.every((v) => u.hi < v.lo || v.hi < u.lo));

/** Every value as a track, times all in one unit. undefined: one is no track, or one is in frames and another in
 * seconds, whose times say nothing of each other without the composition's fps. */
function tracks<const T extends unknown[]>(file: string, path: string[], values: T): { tracks: { [K in keyof T]: Track }; unit?: Unit } | undefined {
  const parent = path.at(-2),
    item = path.at(-1);
  const out: Track[] = [];
  let unit: Unit | undefined;
  for (const value of values) {
    if (parent === 'attrs' && isTsxPath(file)) {
      const k = keys(value);
      if (!k || (unit && k.unit && k.unit !== unit)) return;
      unit ??= k.unit;
      out.push(k.track);
    } else if (parent === 'anim' && item?.startsWith('@') && /^compositions\/.+\.json$/.test(file)) {
      const s = segments(value, item.slice(1));
      if (!s) return;
      out.push(s);
    } else return;
  }
  return { tracks: out as { [K in keyof T]: Track }, unit };
}

export function curveSpan(file: string, path: string[], from: unknown, to: unknown) {
  if (typeof from === 'string' && typeof to === 'string' && !from.includes('[') && !to.includes('[')) return;
  const read = tracks(file, path, [from, to]);
  return read && windows(...read.tracks);
}

// Split a track around a stretch: the stops before it, in it (its edges included), and after it.
function split(keys: Track, { lo, hi }: Span) {
  const i = keys.findLastIndex((k) => k.at < lo) + 1;
  const j = keys.findLastIndex((k) => k.at <= hi) + 1;
  return { left: keys.slice(0, i), middle: keys.slice(i, j), right: keys.slice(j) };
}

/** Two edits of one curve change stretches that never meet (each against the curve it was made on). */
export function separate(file: string, path: string[], from: unknown, to: unknown, peerFrom: unknown, peerTo: unknown) {
  const read = tracks(file, path, [from, to, peerFrom, peerTo]);
  if (!read) return false;
  const [a, b, c, d] = read.tracks;
  const first = windows(a, b),
    second = windows(c, d);
  return !!(first && second && apart(first, second));
}

// Only the room's current data and the ordinary replacement value supply output. The old
// value is a comparison witness, never a source of content, ids, paths or birth stamps:
// outside every changed stretch both sides hold the same stops as it, so they are taken from them.
// mine: where stretches of both sides meet, take this side's (putting a kept version back), else nothing is merged.
function combine(file: string, path: string[], from: unknown, to: unknown, current: unknown, mine: boolean) {
  const read = tracks(file, path, [from, to, current]);
  if (!read) return;
  const [base, ours, theirs] = read.tracks;
  // An offline copy may have batched several recordings into a single write: each is a stretch of its own, and
  // the two sides' stretches may interleave (#2044) as long as none meets one of the other's.
  const a = windows(base, ours) ?? [],
    b = windows(base, theirs) ?? [];
  if (!a.length) return;
  // Stretches that meet, of either side, are one part; a part takes one side's stops whole.
  const all = [...a.map((w) => ({ ...w, ours: true })), ...b.map((w) => ({ ...w, ours: false }))].sort((x, y) => x.lo - y.lo);
  const parts: { lo: number; hi: number; ours: boolean; theirs: boolean }[] = [];
  for (const w of all) {
    const last = parts.at(-1);
    if (last && w.lo <= last.hi) {
      last.hi = Math.max(last.hi, w.hi);
      if (w.ours) last.ours = true;
      else last.theirs = true;
    } else parts.push({ lo: w.lo, hi: w.hi, ours: w.ours, theirs: !w.ours });
  }
  if (!mine && parts.some((p) => p.ours && p.theirs)) return;
  const merged: Track = [];
  let rest: Track = theirs;
  for (const p of parts) {
    const here = split(rest, p);
    merged.push(...here.left, ...split(p.ours ? ours : theirs, p).middle);
    rest = here.right;
  }
  merged.push(...rest);
  if (!merged.length || merged[0].at === merged[1]?.at) return;
  // one side whole: its value as it was written
  if (JSON.stringify(merged) === JSON.stringify(ours)) return to;
  if (JSON.stringify(merged) === JSON.stringify(theirs)) return current;
  return 'dur' in base[0] ? merged : recordingSource(merged as Key[], read.unit === 'frames' ? 1 : undefined).value;
}

export function mergeCurve(file: string, path: string[], from: unknown, to: unknown, current: unknown) {
  return combine(file, path, from, to, current, false);
}

/** A kept curve (to, replaced whole by a change made on from) put back over the curve now: its stretches come back,
 * over the other side's only where the two meet, and the other side's stretches elsewhere stay. undefined: not curves. */
export function restoreCurve(file: string, path: string[], from: unknown, to: unknown, current: unknown) {
  return combine(file, path, from, to, current, true);
}
