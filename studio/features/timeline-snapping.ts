// Snapping on the timeline panel, as the Studio has it now (timeline-snap.ts works it out): what a drag on the panel can
// snap to, read from the rows and the open layers' values, and where it last snapped, drawn as a line down the panel.
// Design: docs/decisions/timeline.md#snapping.
import { scoped } from '../scope';
import { snapping } from './params';
import { laneRows, timelineCompares } from './compare-rows';
import { keyParams } from './timeline-rows';
import { snapMoments } from './timeline-snap';

/** Where a drag on the panel snapped, on the composition's clock (a line down the panel shows it); null: nowhere. */
export const snapLine = scoped<number | null>(null);

/** The moments a drag on the panel can snap to now (timeline-snap.ts): the playhead's unless the playhead is dragged,
 * the clips' edges but `skipClip`'s, the open layers' keyframes but `skipKeys` (element, value name, frame) and whole
 * seconds. None while snapping is off. */
export function panelMoments(o: { playhead?: number; skipClip?: string; skipKeys?: ReadonlySet<string> }): number[] {
  const r = laneRows();
  if (!r || !snapping()) return [];
  const keys = Object.entries(timelineCompares() ? {} : keyParams()).flatMap(([element, p]) =>
    p.params.flatMap((x) =>
      (x.stops ?? []).filter((s) => !o.skipKeys?.has(`${element}\u0000${x.name}\u0000${Math.round(s.t * r.fps)}`)).map((s) => p.start + s.t),
    ),
  );
  return snapMoments({ length: r.duration, fps: r.fps, playhead: o.playhead, clips: r.rows.flatMap((x) => x.clips), skipClip: o.skipClip, keys });
}
