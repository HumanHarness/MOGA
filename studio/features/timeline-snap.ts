// Snapping on the timeline panel (docs/decisions/timeline.md#snapping): while it is on (the magnet, shared with the play
// bar's), a dragged moment (the playhead on the ruler, a clip's edge, picked keyframes) is caught by the nearest moment
// within reach: the playhead, the clips' edges, the keyframes of the layers opened and whole seconds; a line down the
// panel shows where. What is being dragged is never a moment it snaps to. Pure, so it is tested alone
// (test/timeline-snap.test.ts).

/** How near (px) a dragged moment has to come to one it snaps to. */
export const SNAP_PX = 8;

/** The moments a drag can snap to on the composition's clock, sorted, one per frame: the playhead's (unless it is what
 * is dragged), every clip's edges but those of `skipClip`'s, the keyframes given (each at its moment) and whole
 * seconds up to `length`. */
export function snapMoments(o: {
  length: number;
  fps: number;
  playhead?: number;
  clips: readonly { element: string; start: number; end: number }[];
  skipClip?: string;
  keys: readonly number[];
}): number[] {
  const out: number[] = [];
  if (o.playhead !== undefined) out.push(o.playhead);
  for (const c of o.clips) if (c.element !== o.skipClip) out.push(c.start, c.end);
  out.push(...o.keys);
  for (let s = 0; s <= o.length + 1e-9; s++) out.push(s);
  const f = (t: number) => Math.round(t * o.fps);
  const seen = new Set<number>();
  return out
    .filter((t) => t >= 0 && t <= o.length + 1e-9)
    .sort((a, b) => a - b)
    .filter((t) => !seen.has(f(t)) && !!seen.add(f(t)));
}

/** The moment `t` snaps to among `moments` (sorted) within `reach` seconds: the nearest, or null when none is near. */
export function snapNear(t: number, moments: readonly number[], reach: number): number | null {
  let lo = 0;
  let hi = moments.length;
  while (lo < hi) {
    const m = (lo + hi) >> 1;
    if (moments[m]! < t - reach) lo = m + 1;
    else hi = m;
  }
  let best: number | null = null;
  let d = reach;
  for (let i = lo; i < moments.length && moments[i]! <= t + reach; i++) {
    const e = Math.abs(moments[i]! - t);
    if (e <= d) {
      d = e;
      best = moments[i]!;
    }
  }
  return best;
}

/** How many frames several moments dragged together by `by` frames move once snapped: the one of them that comes
 * nearest a moment it snaps to decides, by the frames to land on it; `by` itself when none comes near. */
export function snapBy(froms: readonly number[], by: number, fps: number, moments: readonly number[], reach: number): { by: number; at: number | null } {
  let best: { by: number; at: number | null; d: number } = { by, at: null, d: Infinity };
  for (const t of froms) {
    const to = t + by / fps;
    const s = snapNear(to, moments, reach);
    if (s === null) continue;
    const d = Math.abs(s - to);
    if (d < best.d) best = { by: Math.round((s - t) * fps), at: s, d };
  }
  return { by: best.by, at: best.at };
}

/**
 * Where a clip `len` seconds long, dragged to start at `want`, may start on a track holding `others` (docs/decisions/
 * timeline.md#move): where it is wanted when nothing is there, else stopped against the nearest edge it ran into, after
 * the clip before or before the clip after, whichever is nearer; never before 0. A drag never covers a clip: null when
 * no gap near enough holds it (the clip then stays). Times in whole frames of `fps`.
 */
export function stopAtNeighbours(want: number, len: number, others: readonly { start: number; end: number }[], fps: number): number | null {
  const f = (t: number) => Math.round(t * fps);
  const L = f(len);
  const xs = others.map((o) => [f(o.start), f(o.end)] as const);
  const free = (s: number) => s >= 0 && xs.every(([a, b]) => s + L <= a || s >= b);
  const w = Math.max(0, f(want));
  if (free(w)) return w / fps;
  const hit = xs.filter(([a, b]) => w < b && w + L > a);
  const cands = hit.flatMap(([a, b]) => [b, a - L]).filter(free);
  if (!cands.length) return null;
  return cands.reduce((p, s) => (Math.abs(s - w) < Math.abs(p - w) ? s : p)) / fps;
}
