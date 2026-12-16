// The values whose curves the curve area under the timeline's lanes shows (timeline-curves.tsx), a panel each, top
// first; its own module so what opens them (the pick toolbar's 曲线) does not load the curve area.
import { scoped } from '../scope';

/** The values the curve area under the lanes shows, a panel each, top first. */
export const laneCurves = scoped<readonly { element: string; name: string }[]>([]);
