// Keyframes picked on the timeline panel's keyframe rows (timeline-keys.tsx), as a set of ids: a press on a diamond picks
// it alone (Shift, ⌘ or Ctrl adds it, or takes it out when it is picked), and leaves the playhead where it is; a press
// on one already picked keeps the others, so a drag moves them all. Delete takes the picked ones out (delete_keyframes);
// a drag moves them all by as many frames (move_keyframes), held as a trim is (held-picked.ts). Both are one change.
// Design: docs/decisions/timeline.md#keyframe-rows.

/** A picked keyframe: an element, one of its values (element_params' name) and the frame its keyframe is on, counted
 * from the element's start. */
export type KeyRef = { element: string; name: string; frame: number };
export const keyId = (k: KeyRef) => `${k.element}\u0000${k.name}\u0000${k.frame}`;
export function keyOf(id: string): KeyRef {
  const [element, name, frame] = id.split('\u0000');
  return { element: element!, name: name!, frame: Number(frame) };
}

/** What is picked after a press on a keyframe: with `add` (Shift, ⌘ or Ctrl) it goes in, or out when it was in; without,
 * it alone, unless it was picked already (then all stay, for a drag of them all). */
export function pressed(picked: ReadonlySet<string>, id: string, add: boolean): Set<string> {
  if (!add) return picked.has(id) ? new Set(picked) : new Set([id]);
  const next = new Set(picked);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  return next;
}

/** The picked keyframes after a move by `by` frames, so they stay picked where they landed. */
export const pickedAfter = (picked: ReadonlySet<string>, by: number) =>
  new Set([...picked].map((id) => keyOf(id)).map((k) => keyId({ ...k, frame: k.frame + by })));

/** The picked keyframes as move_keyframes and delete_keyframes take them, at each element's frame rate. */
export const keysInput = (picked: ReadonlySet<string>, fps: number) =>
  [...picked].map(keyOf).map((k) => ({ element: k.element, value: k.name, t: k.frame / fps }));

/** A row of the timeline panel's lanes, top first, as a box drawn over them reads it: its height and, for a keyframe
 * row, its element, value, the element's start (composition seconds) and its keyframes' frames from that start; for a
 * layer or track row, its clips (composition seconds). */
export type LaneSlot = {
  h: number;
  /** A layer or track row's id. */
  row?: string;
  key?: { element: string; name: string; start: number; frames: readonly number[] };
  clips?: readonly { element: string; start: number; end: number }[];
};

/** How far down the lanes row `row` starts. */
export const topOf = (slots: readonly LaneSlot[], row: string) => {
  const at = slots.findIndex((s) => s.row === row);
  return slots.slice(0, Math.max(0, at)).reduce((y, s) => y + s.h, 0);
};

/** The elements a box drawn over the lanes touches, top first: those whose clip on a row the box overlaps runs into its
 * stretch, from `t0` to `t1` on the composition's clock (`y0`, `y1` as keysInBox takes them). */
export function clipsInBox(slots: readonly LaneSlot[], y0: number, y1: number, t0: number, t1: number): string[] {
  const [top, bottom] = y0 <= y1 ? [y0, y1] : [y1, y0];
  const [from, to] = t0 <= t1 ? [t0, t1] : [t1, t0];
  const out: string[] = [];
  let y = 0;
  for (const s of slots) {
    if (y < bottom && y + s.h > top) for (const c of s.clips ?? []) if (c.start < to && c.end > from && !out.includes(c.element)) out.push(c.element);
    y += s.h;
  }
  return out;
}

/** The clips in the rectangle of time and rows that two of them span, both included (none when either is gone). */
export function clipsBetween(rows: readonly Pick<LaneSlot, 'clips'>[], a: string, b: string): string[] {
  const at = (id: string) => rows.flatMap((r, row) => (r.clips ?? []).filter((c) => c.element === id).map((c) => ({ row, c })))[0];
  const [p, q] = [at(a), at(b)];
  if (!p || !q) return [];
  const [from, to] = [Math.min(p.c.start, q.c.start), Math.max(p.c.end, q.c.end)];
  return rows
    .slice(Math.min(p.row, q.row), Math.max(p.row, q.row) + 1)
    .flatMap((r) => (r.clips ?? []).filter((c) => c.start < to && c.end > from).map((c) => c.element));
}

/** The keyframes inside a box drawn over the lanes, from `y0` to `y1` down them (points from the top of the first row)
 * and `t0` to `t1` on the composition's clock: those of every keyframe row the box overlaps, across values and layers. */
export function keysInBox(slots: readonly LaneSlot[], fps: number, y0: number, y1: number, t0: number, t1: number): Set<string> {
  const [top, bottom] = y0 <= y1 ? [y0, y1] : [y1, y0];
  const [from, to] = t0 <= t1 ? [t0, t1] : [t1, t0];
  const out = new Set<string>();
  let y = 0;
  for (const s of slots) {
    const k = s.key;
    if (k && y < bottom && y + s.h > top)
      for (const f of k.frames) {
        const t = k.start + f / fps;
        if (t >= from - 1e-9 && t <= to + 1e-9) out.add(keyId({ element: k.element, name: k.name, frame: f }));
      }
    y += s.h;
  }
  return out;
}

/** A copied keyframe: its element, value, moment on the composition's clock (frames) and stop (value and ease). */
export type CopiedKey = { element: string; name: string; at: number; v: unknown; ease?: unknown };

/** Where copied keyframes go when pasted at the playhead (`now`, frames): the earliest there, the rest as far after it
 * as they were copied; each as a frame from its element's start (`starts`, frames). Those whose element is gone are
 * left out. */
export function pastedKeys(copied: readonly CopiedKey[], now: number, starts: Readonly<Record<string, number>>): (KeyRef & { v: unknown; ease?: unknown })[] {
  const first = Math.min(...copied.map((k) => k.at));
  return copied.flatMap((k) => {
    const start = starts[k.element];
    if (start === undefined) return [];
    return [{ element: k.element, name: k.name, frame: now + (k.at - first) - start, v: k.v, ...(k.ease !== undefined ? { ease: k.ease } : {}) }];
  });
}
