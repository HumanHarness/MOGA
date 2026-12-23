// How a timeline row and a clip look (timeline-panel.tsx): their label colour, their element's own or their kind's, and
// their kind's icon (docs/decisions/timeline.md#any-track), and its words for a screen reader (#2439). A row of a composition in TSX takes its kind from its tag
// (ui/labels.ts tagKind): a group, a camera and a null are drawn neutral, an imported composition as a composition.
import type { RowClip, TimelineRow } from '../../core/timeline-edit-rpc.ts';
import type { IconName } from '../ui/icons';
import { LOOK, NEUTRAL_LOOK, labelOf, tagKind, type Label, type Look } from '../ui/labels';
import { t as tr } from 'nsh/i18n';
import { iconOfTrack, layerName, trackLabel } from './labels';

/** A row's layer label colour: its element's own label, else its kind's (or the composition it shows); null for a row
 * drawn neutral. */
export const labelOfRow = (r: TimelineRow): Label | null => {
  if (r.layer?.label) return labelOf(r.layer.label);
  if (r.tsx) {
    const kind = tagKind(r.tsx.tag);
    return kind === null ? null : (trackLabel({ type: kind }) ?? labelOf(undefined));
  }
  return trackLabel({ type: r.layer?.type ?? r.clips[0]?.type, composition: r.layer?.composition ?? null }) ?? labelOf(undefined);
};
/** A row's colours as drawn. */
export const lookOfRow = (r: TimelineRow): Look => {
  const l = labelOfRow(r);
  return l ? LOOK[l] : NEUTRAL_LOOK;
};
/** A clip's colour and icon on a track: its own label, else its kind's (or the composition it shows), whatever track it
 * is on. */
export const labelOfClip = (c: RowClip): Label =>
  c.label ? labelOf(c.label) : (trackLabel({ type: c.type, composition: c.composition ?? null }) ?? labelOf(undefined));
export const iconOfClip = (c: RowClip): IconName => iconOfTrack({ type: c.type, composition: c.composition ?? null });
export const iconOfRow = (r: TimelineRow): IconName => iconOfTrack({ type: r.layer?.type ?? r.clips[0]?.type, composition: r.layer?.composition ?? null });
/** A TSX row that is a group: a folder of rows (docs/decisions/tsx-expressions.md#layers-and-nodes). */
export const isFolder = (r: TimelineRow): boolean => r.tsx?.tag === 'Group' && r.tsx.children.length > 0;

const seconds = (t: number) => String(Math.round(t * 100) / 100);

/** A clip in words, what a screen reader reads on it: its name, its track (on a track composition) and its time, then what is off about it. */
export function clipWords(c: RowClip, track?: TimelineRow): string {
  const name = c.name ?? layerName(c.element);
  const at = { name, from: seconds(c.start), to: seconds(c.end) };
  const words = track ? tr('timeline.say_clip_track', { ...at, track: track.label }) : tr('timeline.say_clip_layer', at);
  const state = [c.off && tr('timeline.say_hidden'), c.muted && tr('timeline.clip_muted'), track?.locked && tr('timeline.say_locked')];
  return [words, ...state.filter((s): s is string => !!s)].join(', ');
}
