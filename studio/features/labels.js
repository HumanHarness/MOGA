// The label and icon of a composition the Studio names (info's list), and the colour of a track or a library row
// (ui/labels.ts holds the lists and how a label is drawn).
import { info, timeline } from '../store';
import { LOOK, iconOfComposition, kindLabel, labelOf } from '../ui/labels';
const find = (name) => (name ? info()?.compositions.find((c) => c.name === name) : undefined);
/** A composition's label and icon, by its name (the defaults for one not in this project). */
export const compositionLabel = (name) => labelOf(find(name)?.label);
export const compositionIcon = (name) => iconOfComposition(find(name)?.icon);
/** A timeline track's colour: its element kind's, or the label of the composition a nested element shows. */
export const trackLabel = (t) => t.composition ? compositionLabel(t.composition) : kindLabel(t.type);
const TYPE_ICON = {
    text: 'type',
    image: 'image',
    rect: 'rectangle-horizontal',
    shape: 'shapes',
    component: 'component',
    video: 'video',
    audio: 'mic',
};
/** A timeline track's icon: its element kind's, or the icon of the composition a nested element shows. */
export const iconOfTrack = (t) => t.composition ? compositionIcon(t.composition) : (TYPE_ICON[t.type] ?? 'box');
const trackOf = (layer) => timeline()?.tracks.find((t) => t.parts.some((p) => p.layer === layer));
/** An element's colour, by its id in the composition shown: its track's (blue for one the timeline does not list). */
export const elementLabel = (layer) => ((t) => (t ? trackLabel(t) : undefined))(trackOf(layer)) ?? labelOf(undefined);
/** An element's icon, by its id in the composition shown: its track's (a box for one the timeline does not list). */
export const elementIcon = (layer) => ((t) => (t ? iconOfTrack(t) : 'box'))(trackOf(layer));
const SOUND = /\.(mp3|wav|m4a|aac|ogg|flac|opus)$/i;
/** What a reference (a chip in the composer or a message) names, in its colour: a composition with its own icon, an
 * element, a nested composition, a video, a picture or a sound in its kind's colour. Nothing for the rest. */
export function refLook(r) {
    if (r.kind === 'composition')
        return { icon: compositionIcon(r.id), ink: LOOK[compositionLabel(r.id)].ink };
    if (r.kind === 'scene') {
        const s = timeline()?.scenes.find((x) => x.id === r.id);
        return s ? { icon: iconOfComposition(s.icon), ink: LOOK[labelOf(s.label)].ink } : {};
    }
    if (r.kind === 'layer')
        return { ink: LOOK[elementLabel(r.id)].ink };
    if (r.kind === 'reference')
        return { ink: LOOK.clay.ink };
    if (r.kind === 'media')
        return { ink: LOOK[SOUND.test(r.id) ? 'pink' : 'green'].ink };
    return {};
}
