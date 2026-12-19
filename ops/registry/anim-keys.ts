// A JSON composition's element's keyframes as the timeline panel's rows draw them (timeline_rows): the keyframe chip's
// counts and, on a track, the marks along a clip's foot. Its anim segments are read as their stops: one where each
// starts, and one where each with a duration lands.
import { keyMarks } from '../../core/key-shape.ts';
import type { RowClip } from '../../core/timeline-edit-rpc.ts';
import type { Layer, Time } from '../../core/types.ts';

/** An element's keyframes from its anim, as the keyframe chip counts them: a value per prop, a keyframe per frame a
 * stop sits on (one segment alone is its one stop; each segment of a run ends on the next). */
export function keyCount(el: Layer, frame: (t: Time) => number): { values: number; frames: number } | null {
  const by = new Map<string, Set<number>>();
  for (const s of el.anim ?? []) {
    const at = frame(s.at ?? 0);
    const set = by.get(s.prop) ?? by.set(s.prop, new Set()).get(s.prop)!;
    set.add(at);
    if (s.dur !== undefined && s.from !== undefined) set.add(at + frame(s.dur));
  }
  let frames = 0;
  for (const set of by.values()) frames += set.size;
  return by.size ? { values: by.size, frames } : null;
}
/** A track composition's clip's keyframes as the marks along its foot: each value's keyframes where its segments start
 * and land, in seconds from the element's start. */
export function animMarks(el: Layer, frame: (t: Time) => number, fps: number): RowClip['marks'] {
  const by = new Map<string, { t: number; ease?: unknown }[]>();
  for (const s of el.anim ?? []) {
    const at = frame(s.at ?? 0);
    const list = by.get(s.prop) ?? by.set(s.prop, []).get(s.prop)!;
    list.push({ t: at / fps });
    if (s.dur !== undefined && s.from !== undefined) list.push({ t: (at + frame(s.dur)) / fps, ease: s.ease });
  }
  return keyMarks(
    [...by.values()].map((l) => l.sort((a, b) => a.t - b.t)),
    fps,
  );
}
