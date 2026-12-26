// Studio records on a monotonic clock. apply_take accepts milliseconds from each element's own start.
import { fingerprint } from '../../core/fingerprint.ts';
import { MAX_POINTS } from '../../core/performance-keys.ts';
import { findElement } from '../../core/tsx-attr.ts';
import { windowOf } from '../../core/tsx-time.ts';
import { formatOf } from '../../core/tsx-tree.ts';
import { valueOf } from '../../core/tsx-values.ts';
import type { TsxState, TakeEdit } from './tsx-phase.ts';
import type { TsxPick } from './tsx-pick.ts';

function selected(state: TsxState, layer: string) {
  const { path, tree, text, revision } = state;
  if (!path || !tree || !text || state.phase !== 'ready' || state.flight || state.queue.length || state.owed) return null;
  const format = formatOf(tree);
  if (!format || !(format.width > 0 && format.height > 0)) return null;
  const hit = findElement(tree, layer);
  if ('why' in hit || hit.el.tag !== 'Layer') return null;
  for (const attr of ['x', 'y']) {
    const src = hit.el.attrs[attr];
    if (!src) return null;
    const value = valueOf(src);
    if (value.kind !== 'number' && !(value.kind === 'keys' && value.numeric)) return null;
  }
  const span = windowOf(tree, hit.path);
  if ('why' in span || !Number.isFinite(span.end - span.start)) return null;
  const { start, end } = span;
  return { path, layer, revision, width: format.width, height: format.height, start, end, expected: fingerprint(text) };
}

// Scrubbing should not have to read the tree and fingerprint the source on every frame.
const cached = new WeakMap<TsxState, { layer: string; value: ReturnType<typeof selected> }>();

export function takeTarget(state: TsxState, pick: TsxPick, at: number) {
  if (pick.kind !== 'layer' || !Number.isFinite(at)) return null;
  const layer = pick.layer;
  let entry = cached.get(state);
  if (entry?.layer !== layer) {
    entry = { layer, value: selected(state, layer) };
    cached.set(state, entry);
  }
  const target = entry.value;
  if (!target || at < target.start || at >= target.end) return null;
  return { ...target, at, from: (at - target.start) * 1000, to: (target.end - target.start) * 1000 };
}
export type TakeTarget = NonNullable<ReturnType<typeof takeTarget>>;
type Point = { ms: number; kind: 'down' | 'move' | 'up'; x: number; y: number };
export type Recording = { target: TakeTarget; points: Point[]; started: number | null; stopped: boolean; pressed: boolean; duration: number };
export const beginTake = (target: TakeTarget): Recording => ({ target, points: [], started: null, stopped: false, pressed: false, duration: 0 });

export function takeElapsed(r: Recording, now: number) {
  if (r.stopped || r.started === null) return r.duration;
  const last = (r.points.at(-1)?.ms ?? r.target.from) - r.target.from;
  return Math.min(r.target.to - r.target.from, Math.max(last, Number.isFinite(now) ? now - r.started : 0));
}

const unit = (v: number) => Math.min(1, Math.max(0, v));

export function sampleTake(r: Recording, kind: Point['kind'], x: number, y: number, now: number): Recording {
  if (r.stopped || (kind === 'down') === r.pressed || ![x, y, now].every(Number.isFinite)) return r;
  const ms = Math.min(r.target.to, r.target.from + takeElapsed(r, now));
  if (ms === r.target.to && kind === 'down') return stopTake(r, now);
  const points = [...r.points, { ms, kind, x: unit(x), y: unit(y) }];
  const next = { ...r, started: r.started ?? now, points, pressed: kind !== 'up' };
  // Two attributes share the operation's point budget. Leave room for a release when stopped mid-drag.
  return ms === r.target.to || points.length >= MAX_POINTS / 2 - 1 ? stopTake(next, now) : next;
}

export function stopTake(r: Recording, now: number): Recording {
  if (r.stopped) return r;
  const duration = takeElapsed(r, now);
  const last = r.points.at(-1);
  const ms = Math.min(r.target.to, r.target.from + duration);
  const points: Point[] = r.pressed && last ? [...r.points, { ...last, kind: 'up', ms }] : r.points;
  return { ...r, points, duration, stopped: true, pressed: false };
}

/** Until this edit is submitted the entire recording is disposable. Recheck the selected file and layer on Apply. */
export function takeEdit(r: Recording, state: TsxState, pick: TsxPick): TakeEdit | null {
  if (!r.stopped || !r.points.length || r.duration <= 0) return null;
  const t = r.target;
  const current = takeTarget(state, pick, t.at);
  if (!current || current.path !== t.path || current.layer !== t.layer || current.revision !== t.revision || current.expected !== t.expected) return null;
  return {
    expected: t.expected,
    take: { from: t.from, to: Math.min(t.to, t.from + r.duration), points: r.points },
    targets: [
      { element: t.layer, attr: 'x', channel: 'x', low: 0, high: t.width },
      { element: t.layer, attr: 'y', channel: 'y', low: 0, high: t.height },
    ],
  };
}
