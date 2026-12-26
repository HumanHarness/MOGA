// The props each element type has, in three tiers: every element, its type, and (for a component) the attrs its tag's
// schema declares. core/core.ts reads exactly these; any other prop is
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

export const propType = (type: LayerType | undefined, group = false): PropType => (group ? 'group' : !type || type === 'rect' ? 'shape' : type);

/** Every prop name a type has (not the prefixed ones). A sound is not on screen, and a group paints none of its own. */
export const propsOf = (t: PropType): string[] =>
  t === 'audio' || t === 'group' ? [...TYPE_PROPS[t]] : t === 'adjustment' ? ['opacity', ...TYPE_PROPS[t]] : [...COMMON_PROPS, ...TYPE_PROPS[t]];
