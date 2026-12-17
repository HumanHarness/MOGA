// The label and icon of a composition the Studio names (info's list), and the colour of a track or a library row
// (ui/labels.ts holds the lists and how a label is drawn).
import { info, timeline } from '../store';
import { nodeIcon } from './node-look';
import { DEFAULT_ICON, LOOK, iconOfComposition, kindLabel, labelOf, type Label } from '../ui/labels';
import type { IconName } from '../ui/icons';
import type { Tone } from '../ui/icon';
import type { Ref } from '../api';
import type { LayerType } from '../../core/types.ts';
import type { ElementHit } from '../../core/element-search.ts';
import { ask, elementsIn } from './element-types';
import { untracked } from 'nsh';
import { here } from '../scope';

const find = (name: string | null | undefined) => (name ? info()?.compositions.find((c) => c.name === name) : undefined);
/** A composition's label and icon, by its name (the defaults for one not in this project). */
export const compositionLabel = (name: string | null | undefined): Label => labelOf(find(name)?.label);
export const compositionIcon = (name: string | null | undefined): IconName => iconOfComposition(find(name)?.icon);
/** What a track or an element is drawn from: its type, the composition it shows, a group's own look. */
type TrackLook = { type?: string; composition?: string | null; group?: { label?: string; icon?: string } };
/** A timeline track's colour: its element kind's, or the label of the composition a nested element shows. */
export const trackLabel = (t: TrackLook): Label | undefined =>
  t.group ? labelOf(t.group.label) : t.composition ? compositionLabel(t.composition) : t.type ? kindLabel(t.type === 'Camera' ? 'camera' : t.type) : undefined;
/** Every element type's icon: the one place an element is drawn from, wherever it shows (the element list, its tab,
 * an @ mention, a chip, the search, a tool call). A new type needs its icon here. */
const TYPE_ICON: Record<LayerType, IconName> = {
  text: 'type',
  image: 'image',
  rect: 'rectangle-horizontal',
  shape: 'shapes',
  component: 'component',
  composition: DEFAULT_ICON,
  code: 'file-code',
  // a frozen piece of a website (a page captured once), not code that runs
  html: 'globe',
  adjustment: 'sliders-horizontal',
  video: 'video',
  audio: 'music',
};
/** A TSX layer no JSON type names (a camera, a null; docs/decisions/camera.md) by its tag, with the icon its node has
 * in the layer list and the properties panel, so it is the same mark in every place it is shown. */
const tagIcon = (type: string | undefined): IconName => (type ? nodeIcon({ tag: type.charAt(0).toUpperCase() + type.slice(1), attrs: {} }) : 'box');
/** A timeline track's icon: a group's own, the icon of the composition a nested element shows, or its element kind's. */
export const iconOfTrack = (t: TrackLook): IconName =>
  t.group ? iconOfComposition(t.group.icon) : t.composition ? compositionIcon(t.composition) : (TYPE_ICON[t.type as LayerType] ?? tagIcon(t.type));
type Timeline = NonNullable<ReturnType<typeof timeline>>;
/** Each timeline's tracks by the elements on them, built once per timeline: a poster with a thousand elements asks for
 * every one of them, and searching every track each time made that a million steps. */
type Track = Timeline['tracks'][number];
const tracksByLayer = new WeakMap<Timeline, Map<string, { track: Track; part: Track['parts'][number] }>>();
function onTimeline(layer: string) {
  const tl = timeline();
  if (!tl) return undefined;
  let m = tracksByLayer.get(tl);
  if (!m) {
    m = new Map();
    for (const track of tl.tracks) for (const part of track.parts) if (!m.has(part.layer)) m.set(part.layer, { track, part });
    tracksByLayer.set(tl, m);
  }
  return m.get(layer);
}
const trackOf = (layer: string) => onTimeline(layer)?.track;
/** A layer as a person reads it: its own name, else its own id. The timeline names an element inside groups by its path
 * of ids under the composition (`intro/intro-look/headline`, core/tsx-attr.ts findElement), the key it is picked and
 * followed by; a composition is a TSX of its own that other compositions use, so where a layer is named it is by
 * itself, never by the groups it sits in (#1690). The key stays where something is matched or kept by it. */
export const layerName = (layer: string): string => onTimeline(layer)?.part.name ?? layer.slice(layer.lastIndexOf('/') + 1);
export type ElementLook = { icon: IconName; label: Label };
/** What an element is drawn as when it is not (yet) known: a box in the default colour. */
const UNKNOWN: ElementLook = { icon: 'box', label: labelOf(undefined) };
/** An element as search kind element finds it, drawn as the timeline draws its track: a group with its own icon and
 * colour, a composition element as the composition it shows, the rest by their type. */
export function lookOfHit(h: Pick<ElementHit, 'type' | 'shows' | 'group'> | undefined): ElementLook {
  if (!h) return UNKNOWN;
  const t = { type: h.type, composition: h.shows ?? null, group: h.group };
  return { icon: iconOfTrack(t), label: trackLabel(t) ?? labelOf(undefined) };
}
/** An element's icon and colour, by its composition (default the one loaded) and its id: from the timeline when its
 * composition is the one loaded, else from its composition's elements (read once per version). */
export function elementLook(id: string, composition?: string | null): ElementLook {
  const tl = timeline();
  if (!composition || tl?.composition === composition) {
    const g = tl?.scenes.find((s) => s.id === id);
    if (g) return { icon: iconOfComposition(g.icon), label: labelOf(g.label) };
    const t = trackOf(id);
    if (t) return { icon: iconOfTrack(t), label: trackLabel(t) ?? labelOf(undefined) };
  }
  if (!composition) return UNKNOWN;
  // asked for after this read, in this window's scope: a read draws, it writes nothing
  const s = here();
  const c = composition;
  if (elementsIn(c) === null) queueMicrotask(() => s.run(() => untracked(() => ask(c))));
  const els = elementsIn(composition);
  return lookOfHit(els?.find((e) => e.id === id) ?? els?.find((e) => e.name === id));
}
/** An element's colour and icon, by its id in the composition shown (elementLook). */
export const elementLabel = (layer: string): Label => elementLook(layer).label;
export const elementIcon = (layer: string): IconName => elementLook(layer).icon;
const SOUND = /\.(mp3|wav|m4a|aac|ogg|flac|opus)$/i;
/** A file MOGA shows or plays itself (a picture, sound, subtitles, a look); any other under media/ is kept as a file. */
const SHOWN = /\.(png|jpe?g|gif|webp|svg|avif|mp3|wav|m4a|aac|ogg|flac|opus|srt|vtt|ass|ssa|cube|mp4|mov|webm|m4v|mkv|mxf)$/i;
const MODEL = /\.(glb|gltf|vrm|pmx|pmd|fbx|obj|usdz|stl|ply)$/i;
/** A kept file's icon: a cube for a 3D model, else a file. */
export const fileIcon = (name: string): IconName => (MODEL.test(name) ? 'box' : 'file');
/** What a reference (a chip in the composer or a message) names, in its colour: a composition or an element with its
 * own icon, a nested composition, a video, a picture or a sound in its kind's colour. Nothing for the rest. */
export function refLook(r: Pick<Ref, 'kind' | 'id' | 'composition'>): { icon?: IconName; ink?: Tone } {
  if (r.kind === 'composition') return { icon: compositionIcon(r.id), ink: LOOK[compositionLabel(r.id)].ink };
  if (r.kind === 'scene') {
    const s = timeline()?.scenes.find((x) => x.id === r.id);
    return s ? { icon: iconOfComposition(s.icon), ink: LOOK[labelOf(s.label)].ink } : {};
  }
  if (r.kind === 'layer') return ((l) => ({ icon: l.icon, ink: LOOK[l.label].ink }))(elementLook(r.id, r.composition));
  if (r.kind === 'reference') return { ink: LOOK.clay.ink };
  if (r.kind === 'media') return SHOWN.test(r.id) ? { ink: LOOK[SOUND.test(r.id) ? 'pink' : 'green'].ink } : { icon: fileIcon(r.id) };
  return {};
}
