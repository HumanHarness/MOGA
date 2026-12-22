// A JSON composition's element's keyframes as the timeline panel's keyframe chip counts them (timeline_rows). Its anim
// segments are read as their stops: one where each starts, and one where each with a duration lands.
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
