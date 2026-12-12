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

/** How many frames the picked keyframes can move by when the hand has gone `by`: never earlier to before the element's
 * start (one already there, its start trimmed past it, moves only later). */
export function clampMove(picked: ReadonlySet<string>, by: number): number {
  const first = Math.min(...[...picked].map((id) => keyOf(id).frame));
  return Math.max(by, -Math.max(0, first)) || 0;
}
