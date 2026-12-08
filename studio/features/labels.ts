// The label and icon of a composition the Studio names (info's list), and the colour of a track or a library row
// (ui/labels.ts holds the lists and how a label is drawn).
import { info, timeline } from '../store';
import { LOOK, iconOfComposition, kindLabel, labelOf, type CompositionIcon, type Label } from '../ui/labels';
import type { IconName } from '../ui/icons';
import type { Tone } from '../ui/icon';
import type { Ref } from '../api';

const find = (name: string | null | undefined) => (name ? info()?.compositions.find((c) => c.name === name) : undefined);
/** A composition's label and icon, by its name (the defaults for one not in this project). */
export const compositionLabel = (name: string | null | undefined): Label => labelOf(find(name)?.label);
export const compositionIcon = (name: string | null | undefined): CompositionIcon => iconOfComposition(find(name)?.icon);
/** A timeline track's colour: its element kind's, or the label of the composition a nested element shows. */
export const trackLabel = (t: { type: string; composition?: string | null }): Label | undefined =>
  t.composition ? compositionLabel(t.composition) : kindLabel(t.type);
const TYPE_ICON: Record<string, IconName> = {
  text: 'type',
  image: 'image',
  rect: 'rectangle-horizontal',
  shape: 'shapes',
  component: 'component',
  code: 'file-code',
  // a frozen piece of a website (a page captured once), not code that runs
  html: 'globe',
  adjustment: 'sliders-horizontal',
  video: 'video',
  audio: 'music',
};
/** A timeline track's icon: its element kind's, or the icon of the composition a nested element shows. */
export const iconOfTrack = (t: { type: string; composition?: string | null }): IconName =>
  t.composition ? compositionIcon(t.composition) : (TYPE_ICON[t.type] ?? 'box');
const trackOf = (layer: string) => timeline()?.tracks.find((t) => t.parts.some((p) => p.layer === layer));
/** An element's colour, by its id in the composition shown: its track's (blue for one the timeline does not list). */
export const elementLabel = (layer: string): Label => ((t) => (t ? trackLabel(t) : undefined))(trackOf(layer)) ?? labelOf(undefined);
/** An element's icon, by its id in the composition shown: its track's (a box for one the timeline does not list). */
export const elementIcon = (layer: string): IconName => ((t) => (t ? iconOfTrack(t) : 'box'))(trackOf(layer));
const SOUND = /\.(mp3|wav|m4a|aac|ogg|flac|opus)$/i;
/** What a reference (a chip in the composer or a message) names, in its colour: a composition with its own icon, an
 * element, a nested composition, a video, a picture or a sound in its kind's colour. Nothing for the rest. */
export function refLook(r: Pick<Ref, 'kind' | 'id'>): { icon?: IconName; ink?: Tone } {
  if (r.kind === 'composition') return { icon: compositionIcon(r.id), ink: LOOK[compositionLabel(r.id)].ink };
  if (r.kind === 'scene') {
    const s = timeline()?.scenes.find((x) => x.id === r.id);
    return s ? { icon: iconOfComposition(s.icon), ink: LOOK[labelOf(s.label)].ink } : {};
  }
  if (r.kind === 'layer') return { ink: LOOK[elementLabel(r.id)].ink };
  if (r.kind === 'reference') return { ink: LOOK.clay.ink };
  if (r.kind === 'media') return { ink: LOOK[SOUND.test(r.id) ? 'pink' : 'green'].ink };
  return {};
}
