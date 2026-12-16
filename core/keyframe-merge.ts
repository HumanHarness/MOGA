// A recording can put two stops at a cut. The first ends the incoming move and the last starts
// the outgoing one. Keep their order, times (including fractions of a frame) and precision intact.
import { recordingSource } from './performance-keys.ts';
import { valueOf, type Stop } from './tsx-values.ts';
import { isTsxPath } from './tsx-tree.ts';

type Key = Stop & { value: number };
type Segment = { prop: string; at: number; dur: number; from: number; to: number };
type Track = (Key | Segment)[];
type Span = { lo: number; hi: number };

function keys(src: unknown): Key[] | undefined {
  if (typeof src !== 'string' || !src.startsWith('{') || !src.endsWith('}')) return;
  const v = valueOf(src);
  if (v.kind === 'number' && Number.isFinite(v.n)) return [{ at: 0, value: v.n }];
  if (v.kind !== 'keys' || !v.numeric) return;
  const stops = v.stops;
  if (stops[0].at === stops[1]?.at) return;
  if (
    stops.every(
      (k, i) =>
        Number.isFinite(k.at) &&
        Number.isFinite(k.value) &&
        k.at >= (stops[i - 1]?.at ?? 0) &&
        (k.ease === undefined || k.ease === 'hold' || k.ease === 'linear'),
    )
  )
    return stops as Key[];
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
        k.at >= 0 &&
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

function span(a: Track, b: Track): Span | undefined {
  let begin = 0,
    end = a.length,
    resume = b.length;
  const same = (i: number, j: number) => JSON.stringify(a[i]) === JSON.stringify(b[j]);
  while (begin < end && begin < resume && same(begin, begin)) begin++;
  if (begin === end && begin === resume) return;
  while (end > begin && resume > begin && same(end - 1, resume - 1)) {
    end--;
    resume--;
  }
  const lo = Math.min(a[begin]?.at ?? Infinity, b[begin]?.at ?? Infinity);
  // Do not split a group of equal times, even if one incoming stop is unchanged.
  while (begin && a[begin - 1].at === lo) begin--;
  if ('dur' in a[0]) {
    // Preserve the timing of both outer endpoints. The values inside can change,
    // including by splitting a segment with an additional stop or joining two.
    const old = a as Segment[],
      next = b as Segment[];
    if (begin >= end || begin >= resume || old[begin].at !== next[begin].at) return;
    const x = old[end - 1],
      y = next[resume - 1];
    const hi = x.at + x.dur;
    if (hi !== y.at + y.dur) return;
    return { lo, hi };
  }
  const old = a as Key[],
    next = b as Key[];
  let hi = Math.max(end > begin ? old[end - 1].at : -Infinity, resume > begin ? next[resume - 1].at : -Infinity);
  while (end < old.length && old[end].at === hi) end++;
  // An ordinary key edit (unlike a recording) can change the interpolation on either side.
  const start = sameEdge(edge(old, lo, true), edge(next, lo, true)) ? lo : (old[begin - 1]?.at ?? -Infinity);
  if (!sameEdge(edge(old, hi, false), edge(next, hi, false))) hi = old[end]?.at ?? Infinity;
  return { lo: start, hi };
}

function track(file: string, path: string[], value: unknown) {
  const parent = path.at(-2);
  if (parent === 'attrs' && isTsxPath(file)) return keys(value);
  const item = path.at(-1);
  if (parent === 'anim' && item?.startsWith('@') && /^compositions\/.+\.json$/.test(file)) return segments(value, item.slice(1));
}

export function curveSpan(file: string, path: string[], from: unknown, to: unknown) {
  if (typeof from === 'string' && typeof to === 'string' && !from.includes('[') && !to.includes('[')) return;
  const a = track(file, path, from);
  const b = a && track(file, path, to);
  return a && b && span(a, b);
}

// Compare each side of the incoming edit separately. Two people may already have
// recorded on either side of it, including inside the same original linear move.
function split(keys: Track, { lo, hi }: Span) {
  const i = keys.findLastIndex((k) => k.at < lo) + 1;
  const j = keys.findLastIndex((k) => k.at <= hi) + 1;
  return { left: keys.slice(0, i), middle: keys.slice(i, j), right: keys.slice(j) };
}

function outside(window: Span, base: Track, peer: Track) {
  const a = split(base, window);
  const b = split(peer, window);
  if (JSON.stringify(a.middle) !== JSON.stringify(b.middle)) return;
  if (JSON.stringify(a.left) !== JSON.stringify(b.left)) {
    const changed = [...b.left, ...a.middle, ...a.right];
    const left = changed.length && span(base, changed);
    if (!left || left.hi >= window.lo) return;
  }
  if (JSON.stringify(a.right) !== JSON.stringify(b.right)) {
    const changed = [...a.left, ...a.middle, ...b.right];
    const right = changed.length && span(base, changed);
    if (!right || right.lo <= window.hi) return;
  }
  return b;
}

export function separate(file: string, path: string[], from: unknown, to: unknown, peerFrom: unknown, peerTo: unknown) {
  const a = track(file, path, from),
    b = track(file, path, to);
  const c = track(file, path, peerFrom),
    d = track(file, path, peerTo);
  if (!a || !b || !c || !d) return false;
  const first = span(a, b),
    second = span(c, d);
  return !!(first && second && (outside(first, c, d) || outside(second, a, b)));
}

function insert(base: Track, inner: Track, outer: Track) {
  const window = span(base, inner);
  const peer = window && outside(window, base, outer);
  if (window && peer) return [...peer.left, ...split(inner, window).middle, ...peer.right];
}

// Only the room's current data and the ordinary replacement value supply output. The old
// value is a comparison witness, never a source of content, ids, paths or birth stamps.
export function mergeCurve(file: string, path: string[], from: unknown, to: unknown, current: unknown) {
  const base = track(file, path, from);
  const mine = base && track(file, path, to);
  const theirs = base && track(file, path, current);
  if (!base || !mine || !theirs) return;
  // An offline copy may have batched the outside recordings into a single write.
  const merged = insert(base, mine, theirs) ?? insert(base, theirs, mine);
  if (!merged?.length || merged[0].at === merged[1]?.at) return;
  return 'dur' in base[0] ? merged : recordingSource(merged as Key[]).value;
}
