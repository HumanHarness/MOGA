// How a timeline row and a clip look (timeline-panel.tsx): their label colour, their element's own or their kind's, and
// their kind's icon (docs/decisions/timeline.md#any-track).
import type { RowClip, TimelineRow } from '../../core/timeline-edit-rpc.ts';
import type { IconName } from '../ui/icons';
import { labelOf, type Label } from '../ui/labels';
import { iconOfTrack, trackLabel } from './labels';

/** A row's layer label colour: its element's own label, else its kind's (or the composition it shows). */
export const labelOfRow = (r: TimelineRow): Label =>
  r.layer?.label
    ? labelOf(r.layer.label)
    : (trackLabel({ type: r.layer?.type ?? r.clips[0]?.type, composition: r.layer?.composition ?? null }) ?? labelOf(undefined));
/** A clip's colour and icon on a track: its own label, else its kind's (or the composition it shows), whatever track it
 * is on. */
export const labelOfClip = (c: RowClip): Label =>
  c.label ? labelOf(c.label) : (trackLabel({ type: c.type, composition: c.composition ?? null }) ?? labelOf(undefined));
export const iconOfClip = (c: RowClip): IconName => iconOfTrack({ type: c.type, composition: c.composition ?? null });
export const iconOfRow = (r: TimelineRow): IconName => iconOfTrack({ type: r.layer?.type ?? r.clips[0]?.type, composition: r.layer?.composition ?? null });
