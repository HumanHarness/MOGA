// The props each element type has, in three tiers: every element, its type, and (for a component) the attrs its tag's
// schema declares. The paint code in runtime/runtime.ts and core/core.ts reads exactly these; any other prop is
// silently ignored there, so the editing ops refuse it instead, with the prop the type has for it.
import type { LayerType } from './types.ts';
import { ADJUSTMENT_PROPS } from './grade.ts';
import { PLACEMENT_PROPS } from './placement.ts';

export type PropType = Exclude<LayerType, 'rect'> | 'group';

/** x and y locate the anchor in the parent; the anchor defaults to the centre of the local box. */
export const COMMON_PROPS = [
  'x',
  'y',
  'anchorX',
  'anchorY',
  'w',
  'h',
  'scale',
  'rotate',
  'tiltX',
  'tiltY',
  'opacity',
  'z',
  'front',
  'blur',
  'clipX',
  'clipY',
  'clipW',
  'clipH',
  'clipR',
] as const;

/** Props of each type, besides the common ones. A rect is a shape with no path. */
export const TYPE_PROPS: Record<PropType, readonly string[]> = {
  text: [
    'text',
    'font',
    'fontSize',
    'fontWeight',
    'color',
    'align',
    'wrap',
    'letterSpacing',
    'typed',
    'caret',
    'hold',
    'split',
    'stagger',
    'staggerFrom',
    'staggerEase',
    'staggerSeed',
  ],
  shape: ['fill', 'stroke', 'strokeWidth', 'radius', 'shadow', 'd', 'kind', 'sides', 'inner', 'draw', 'drawStart', 'points'],
  image: ['src', 'fit', 'radius', 'fill', 'stroke', 'strokeWidth', 'shadow'],
  video: ['src', 'in', 'start', 'rate', 'fit', 'radius', 'fill', 'stroke', 'strokeWidth', 'shadow', 'volume', 'muted', 'fadeIn', 'fadeOut'],
  audio: ['src', 'in', 'volume', 'fadeIn', 'fadeOut'],
  composition: ['composition', 'in', 'start', 'rate', 'loop', 'hold', 'fit', 'crop', 'radius', 'shadow'],
  group: PLACEMENT_PROPS,
  code: ['html', 'drive', 'seed', 'start', 'radius', 'params'],
  html: ['src', 'html', 'build', 'buildGap', 'radius'],
  component: ['tag', 'attrs', 'seed'],
  adjustment: ADJUSTMENT_PROPS,
};

/** Prefixed props: a split text's units move on char:<prop>, a component's attrs are attr:<name>, a code element's
 * numbers for its page are param:<name>. */
const PREFIXED: Partial<Record<PropType, string>> = { text: 'char:', component: 'attr:', code: 'param:' };

/** A word a model reaches for, and the prop the type has for it. */
const HINTS: Record<string, string> = {
  width: 'w',
  height: 'h',
  left: 'x',
  top: 'y',
  rotation: 'rotate',
  angle: 'rotate',
  alpha: 'opacity',
  size: 'fontSize',
  content: 'text',
  label: 'text',
  textColor: 'color',
  fontColor: 'color',
  backgroundColor: 'fill',
  background: 'fill',
  borderColor: 'stroke',
  borderWidth: 'strokeWidth',
  borderRadius: 'radius',
  cornerRadius: 'radius',
  start: 'in',
  offset: 'in',
  speed: 'rate',
  playbackRate: 'rate',
  url: 'src',
  path: 'd',
  progress: 'draw',
  gain: 'volume',
};
/** Element fields a model puts among the props, and where each goes. */
const FIELDS: Record<string, string> = {
  allow: 'the element\'s allow in the document put_composition writes, e.g. { "overlap": "why" }',
  motion: 'edit_elements motion',
  keyframes: 'edit_elements keyframes',
  name: 'edit_elements name',
  end: 'edit_elements end',
  space: 'edit_elements { element: "<nested composition id>", space: "shared" } (beside props, not in them)',
  card: 'edit_elements { element: "<id>", card: "<the card\'s element>" } (beside props, not in them)',
};
/** A colour prop, by the type that has it. */
const COLOUR: Partial<Record<PropType, string>> = { text: 'color', shape: 'fill' };

export const propType = (type: LayerType | undefined, group = false): PropType => (group ? 'group' : !type || type === 'rect' ? 'shape' : type);

/** Every prop name a type has (not the prefixed ones). A sound is not on screen, and a group paints none of its own. */
export const propsOf = (t: PropType): string[] =>
  t === 'audio' || t === 'group' ? [...TYPE_PROPS[t]] : t === 'adjustment' ? ['opacity', ...TYPE_PROPS[t]] : [...COMMON_PROPS, ...TYPE_PROPS[t]];

/**
 * Why a type has no such prop, with the one it has for it, or undefined when it has it. attrs is the component's
 * schema (its attr names), when known.
 */
export function unknownProp(t: PropType, prop: string, attrs?: string[]): string | undefined {
  const pre = PREFIXED[t];
  if (pre && prop.startsWith(pre)) {
    const name = prop.slice(pre.length);
    if (t === 'component' && attrs && !attrs.includes(name)) return `this component has no attr "${name}": its attrs are ${attrs.join(', ')}`;
    return undefined;
  }
  const have = propsOf(t);
  if (have.includes(prop)) return undefined;
  const label = t === 'group' ? 'a group' : t;
  // fields of the element itself, not props: allow, motion, start, end, name
  if (FIELDS[prop]) return `${prop} is not a prop but the element's own field: ${FIELDS[prop]}`;
  if (t === 'component' && attrs?.includes(prop)) return `${label} has no ${prop}; it is an attr: attrs: { ${prop}: … } (or "attr:${prop}" to keyframe it)`;
  const swap = /colou?r|fill/i.test(prop) && COLOUR[t] ? COLOUR[t] : HINTS[prop];
  const use = swap && have.includes(swap) ? swap : undefined;
  const near = use ?? have.find((p) => p.toLowerCase() === prop.toLowerCase());
  const which = (Object.keys(TYPE_PROPS) as PropType[]).filter((k) => k !== t && TYPE_PROPS[k].includes(prop)).map((k) => (k === 'group' ? 'group' : k));
  return [
    `${label} has no ${prop}`,
    near ? `use ${near}` : `${label} props: ${have.join(', ')}`,
    which.length ? `${prop} is a prop of ${which.join(', ')}` : '',
  ]
    .filter(Boolean)
    .join('; ');
}

/** The props by type in one line each, for a tool's description. */
export function propsGuide(): string {
  const own = (t: PropType) => TYPE_PROPS[t].join(', ');
  return [
    `every element: ${COMMON_PROPS.join(', ')} (x, y: where the anchor is in the parent; a shape with 3D points instead has its own x/y/z origin and no local box; anchorX, anchorY: pixels from the local box's top left (default: half its width and height); scale and rotate about this point; tiltX, tiltY: degrees it turns about its horizontal or vertical axis, in perspective, for a flip; z: stacking, or with a camera lens its depth in px, higher nearer; front: 1 draws it over everything in a depth space wherever its z is, a carrier that never goes behind a card it flies past)`,
    ...(['text', 'shape', 'image', 'video', 'html'] as const).map((t) => `${t === 'shape' ? 'shape (rect)' : t}: ${own(t)}`),
    `composition: ${own('composition')}; crop { x, y, w, h } (its own px) shows only that region, fitted into the box`,
    `code: ${own('code')}; values for its page as "param:<name>" (keyframe them for a curve the page reads), each declared in params { <name>: { type, label, min, max, step, unit, options, default } } so a person can tune it`,
    `audio (no picture, none of the above): ${own('audio')}; keyframes on volume make its level curve (a duck under a voice, a swell), eased like any keyframe`,
    `component: ${own('component')}; its attrs in attrs{} (read_item component <tag>), keyframed as "attr:<name>"`,
    `adjustment (grades everything under it; no box): opacity (how much of the grade), ${own('adjustment')}`,
    `inline composition (elements in the document): ${own('group')}, keyframed on the composition element in its parent; its box is the full composition frame. A shared composition puts its elements into the parent depth space, with no flat transform`,
    'the camera ("@camera", "<group>@camera"): x, y (the point at the frame centre), zoom, z (lower pushes in), lens (px; above 0 every element is drawn in perspective at its z, nearer over farther), focus (a z, or "@<element>" to follow that element: keyframe it from one element to another for a focus pull), aperture (depth-of-field blur); lens and aperture change every element, so keep them unless asked',
  ].join('; ');
}
