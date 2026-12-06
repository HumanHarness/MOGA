// What an element's values look like on screen, worked out without drawing anything (test/param-looks.test.ts): each
// value's colour, and what the play bar's keyframe row holds at the playhead.

/** FNV-1a over a name's UTF-16 code units: the same name lands on the same number wherever it is listed. */
export function fnv1a(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193) >>> 0;
  return h;
}

/** Each value's colour label (one of `labels`, ui/labels.ts LABELS), by its name: a value keeps its colour when others
 * are added, removed or reordered. Two values of one element that land on the same label: the later in the list moves
 * to the next label not taken yet (in the labels' order, round to the start); past eight values, colours repeat. */
export function paramLooks<L extends string>(names: readonly string[], labels: readonly L[]): Record<string, L> {
  const used = new Set<L>();
  const out: Record<string, L> = {};
  for (const n of names) {
    let i = fnv1a(n) % labels.length;
    for (let k = 0; k < labels.length && used.has(labels[i]!); k++) i = (i + 1) % labels.length;
    used.add(labels[i]!);
    out[n] = labels[i]!;
  }
  return out;
}

/** One diamond on the keyframe row: a moment (seconds on the composition's clock, `frame` its frame), and the value it
 * stands for. `mine`: a keyframe of the value the row follows, in its colour; otherwise a moment only other values have
 * a keyframe at, small and muted. `names`: every value with a keyframe there, in the list's order. */
export type RowKey = { t: number; frame: number; name: string; names: string[]; mine: boolean; here: boolean };

/** A moment of the keyframe row, as its keyframes make it, whatever the playhead: its frame, and each value with a
 * keyframe there (in the list's order) with that keyframe's own moment. */
export type RowMoment = { frame: number; names: string[]; ts: number[] };
/** The keyframe row worked out once per change of the keyframes (or of the value picked): every moment in time order
 * (`ts`: the first keyframe's moment of each, for binary search), and each value's keyframes' moments in time order.
 * What follows the playhead (the value followed, the moment at the playhead) is looked up in it, never rebuilt. */
export type RowPlan = { picked: string | null; moments: RowMoment[]; ts: Float64Array; frames: Float64Array; values: { name: string; ts: Float64Array }[] };

const sorted = (ts: readonly number[]) => Float64Array.from(ts).sort();
/** The first of `ts` (in time order) at or after t. */
function lowerBound(ts: Float64Array, t: number): number {
  let lo = 0,
    hi = ts.length;
  while (lo < hi) {
    const m = (lo + hi) >> 1;
    if (ts[m]! < t) lo = m + 1;
    else hi = m;
  }
  return lo;
}

/** The keyframe row's moments. `keyed`: the values with keyframes in the list's order, each with its keyframes'
 * moments; with a value picked, the row holds its keyframes alone. One moment per frame, never two. */
export function rowPlan(keyed: readonly { name: string; ts: readonly number[] }[], picked: string | null, fps: number): RowPlan {
  const only = picked && keyed.some((x) => x.name === picked) ? picked : null;
  const values = keyed.filter((x) => !picked || x.name === picked).map((x) => ({ name: x.name, ts: sorted(x.ts) }));
  const byFrame = new Map<number, RowMoment>();
  for (const x of values)
    for (const t of x.ts) {
      const f = Math.round(t * fps);
      const m = byFrame.get(f);
      if (!m) byFrame.set(f, { frame: f, names: [x.name], ts: [t] });
      else if (!m.names.includes(x.name)) {
        m.names.push(x.name);
        m.ts.push(t);
      }
    }
  const moments = [...byFrame.values()].sort((a, b) => a.frame - b.frame);
  return {
    picked: only,
    moments,
    ts: Float64Array.from(moments, (m) => m.ts[0]!),
    frames: Float64Array.from(moments, (m) => m.frame),
    values: picked && !only ? [] : values,
  };
}

/** The value the row follows at the playhead: the picked one, or the one whose keyframe is nearest (at one distance,
 * the first in the list). A binary search per value. */
export function rowFollows(plan: RowPlan, playhead: number): string | null {
  if (plan.picked) return plan.picked;
  let best = Infinity,
    follows: string | null = null;
  for (const x of plan.values) {
    const i = lowerBound(x.ts, playhead);
    for (const k of [i - 1, i]) {
      if (k < 0 || k >= x.ts.length) continue;
      const d = Math.abs(x.ts[k]! - playhead);
      if (d < best - 1e-9) {
        best = d;
        follows = x.name;
      }
    }
  }
  return follows;
}

/** The moment on a frame (its place in the plan), or -1. */
export function momentOnFrame(plan: RowPlan, frame: number): number {
  const i = lowerBound(plan.frames, frame);
  return i < plan.frames.length && plan.frames[i] === frame ? i : -1;
}

/** The moments from `from` to `to` (seconds), as places in the plan: [first, last + 1). */
export function momentsIn(plan: RowPlan, from: number, to: number): [number, number] {
  return [lowerBound(plan.ts, from - 1e-3), lowerBound(plan.ts, to + 1e-3 + 1e-9)];
}

/** A moment as a diamond: the value it stands for (the one followed when it has a keyframe there, else the first) and
 * that keyframe's moment. */
export function rowKey(plan: RowPlan, i: number, follows: string | null, hereFrame: number): RowKey {
  const m = plan.moments[i]!;
  const j = follows ? m.names.indexOf(follows) : -1;
  const k = Math.max(0, j);
  return { t: m.ts[k]!, frame: m.frame, name: m.names[k]!, names: m.names, mine: j >= 0, here: m.frame === hereFrame };
}

/** Which moment a press at x (points along the row) takes: the nearest drawn there, if it is within `reach` points. The
 * nearest is always within half the gap to its neighbours, so a press never lands on the one beside it, however
 * close they are drawn. `x` maps a moment to its place along the row. */
export function pressedMoment(plan: RowPlan, at: number, x: (t: number) => number, reach: number): number {
  const n = plan.ts.length;
  if (!n) return -1;
  let lo = 0,
    hi = n;
  while (lo < hi) {
    const m = (lo + hi) >> 1;
    if (x(plan.ts[m]!) < at) lo = m + 1;
    else hi = m;
  }
  let best = -1,
    d = reach;
  for (const k of [lo - 1, lo]) {
    if (k < 0 || k >= n) continue;
    const e = Math.abs(x(plan.ts[k]!) - at);
    if (e <= d) {
      d = e;
      best = k;
    }
  }
  return best;
}

/** How a moment is drawn, by how near its neighbours are drawn (`gap`, points): a diamond with room for one (12 and up),
 * pressed and dragged; a tick (3 to 12); under 3, a part of a band, too dense to tell apart. */
export type RowLook = 'diamond' | 'tick' | 'band';
export const DIAMOND_PX = 12;
export const TICK_PX = 3;
export const lookAt = (gap: number): RowLook => (gap >= DIAMOND_PX ? 'diamond' : gap >= TICK_PX ? 'tick' : 'band');

/** The keyframe row at the playhead: the value it follows (the picked one, or the one whose keyframe is nearest the
 * playhead), and one diamond per moment, never two (rowPlan, rowFollows and rowKey together, for a whole row). */
export function keyRow(
  keyed: readonly { name: string; ts: readonly number[] }[],
  picked: string | null,
  playhead: number,
  fps: number,
): { follows: string | null; keys: RowKey[] } {
  const plan = rowPlan(keyed, picked, fps);
  const follows = rowFollows(plan, playhead);
  const at = Math.round(playhead * fps);
  return { follows, keys: plan.moments.map((_, i) => rowKey(plan, i, follows, at)) };
}

/** How far (px) a press on a keyframe travels before it is a drag: less is a press. */
export const DRAG_PX = 4;

/** Where a keyframe dragged to `raw` (seconds) lands: on a whole frame, at least a frame after the value's keyframe
 * before it and a frame before the one after it (a keyframe never passes another), and inside `lo`–`hi`. `ts`: the
 * value's keyframes' moments; `t`: the dragged one's. */
export function keyDrag(ts: readonly number[], t: number, raw: number, fps: number, lo: number, hi: number): number {
  const f = Math.round(t * fps);
  const fs = ts.map((x) => Math.round(x * fps));
  const before = Math.max(Math.ceil(lo * fps - 1e-6), ...fs.filter((x) => x < f).map((x) => x + 1));
  const after = Math.min(Math.floor(hi * fps + 1e-6), ...fs.filter((x) => x > f).map((x) => x - 1));
  return Math.max(before, Math.min(after, Math.round(raw * fps))) / fps + 0;
}
