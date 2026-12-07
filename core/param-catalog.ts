// The values a person tunes on any element by its type, beside a code element's params and a component's schema props:
// what core/props.ts says each type has, sorted into groups (变换 where it sits, 外观 how it shows, then the type's
// own), each with its kind, range, unit, resting value and whether a keyframe can move it. The engine keyframes any
// prop, but a keyframe only means something on a value that changes smoothly: text, a font, a source or a fit change
// at once, so they are listed to set and never keyframed. Props a person never tunes here (timing a trim sets, typing
// and split machinery, lists, raw markup) are left out: edit_elements still sets them.

/** The kinds a value comes in: a code element's or component's five, and focus (a depth: a number, or "@<element>"
 * to follow that element). */
export type ValueKind = 'number' | 'color' | 'boolean' | 'text' | 'choice' | 'focus';

/** A group of values, in the order a person reads them: where it sits, how it shows, then its type's own. A code
 * element's params are `code`, a component's schema props `component`. */
export type ParamGroup =
  | 'transform'
  | 'look'
  | 'text'
  | 'shape'
  | 'image'
  | 'video'
  | 'composition'
  | 'html'
  | 'adjustment'
  | 'audio'
  | 'camera'
  | 'code'
  | 'component';

/** One built-in value: its prop, kind, range and unit, its resting value when the element sets none, whether a
 * keyframe can move it, whether it shows without unfolding (common), and the control it is part of (compound: the
 * four or five clip props are one 裁切 control, each keyframed on its own). */
export type BuiltIn = {
  prop: string;
  type: ValueKind;
  label: string;
  keyable: boolean;
  common?: boolean;
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
  options?: string[];
  rest?: unknown;
  compound?: 'clip';
  /** Only listed when the element has one of these props (a shape's draw needs a path or a line). */
  needs?: string[];
};

const num = (prop: string, label: string, o: Partial<BuiltIn> = {}): BuiltIn => ({ prop, label, type: 'number', keyable: true, ...o });
const color = (prop: string, label: string, o: Partial<BuiltIn> = {}): BuiltIn => ({ prop, label, type: 'color', keyable: true, ...o });
const fixed = (prop: string, label: string, type: ValueKind, o: Partial<BuiltIn> = {}): BuiltIn => ({ prop, label, type, keyable: false, ...o });

const PX = { unit: 'px' };
const DEG = { unit: '°' };
const UNIT = { min: 0, max: 1, step: 0.01 };

/** Where it sits: every element on screen. */
export const TRANSFORM: BuiltIn[] = [
  num('x', 'X', { ...PX, common: true }),
  num('y', 'Y', { ...PX, common: true }),
  num('w', 'Width', { ...PX, min: 0 }),
  num('h', 'Height', { ...PX, min: 0 }),
  num('scale', 'Scale', { min: 0, step: 0.01, rest: 1, common: true }),
  num('rotate', 'Rotate', { ...DEG, rest: 0, common: true }),
  num('tiltX', 'Tilt X', { ...DEG, rest: 0 }),
  num('tiltY', 'Tilt Y', { ...DEG, rest: 0 }),
  num('z', 'Depth', { ...PX, rest: 0 }),
];

/** How it shows: opacity, blur, and a clip box (its centre, size and corner, in world px; none while w or h is 0). */
export const LOOK: BuiltIn[] = [
  num('opacity', 'Opacity', { ...UNIT, rest: 1, common: true }),
  num('blur', 'Blur', { ...PX, min: 0, rest: 0 }),
  num('clipX', 'Clip X', { ...PX, rest: 0, compound: 'clip' }),
  num('clipY', 'Clip Y', { ...PX, rest: 0, compound: 'clip' }),
  num('clipW', 'Clip width', { ...PX, min: 0, rest: 0, compound: 'clip' }),
  num('clipH', 'Clip height', { ...PX, min: 0, rest: 0, compound: 'clip' }),
  num('clipR', 'Clip corner', { ...PX, min: 0, rest: 0, compound: 'clip' }),
];

const FITS = ['cover', 'contain', 'fill'];
const box = (fit: string): BuiltIn[] => [
  num('radius', 'Corner', { ...PX, min: 0, rest: 0, common: true }),
  color('fill', 'Fill'),
  color('stroke', 'Stroke'),
  num('strokeWidth', 'Stroke width', { ...PX, min: 0, rest: 2 }),
  fixed('src', 'Source', 'text'),
  fixed('fit', 'Fit', 'choice', { options: FITS, rest: fit }),
  fixed('shadow', 'Shadow', 'boolean', { rest: false }),
];
// the engine plays at in + (lt − start) × rate(lt), so a keyed rate jumps the picture rather than ramping its speed:
// set where it rests until time is integrated over the rate
const RATE = fixed('rate', 'Speed', 'number', { min: 0, step: 0.01, rest: 1 });

/** Each type's own values, past where it sits and how it shows. */
export const OWN: Partial<Record<ParamGroup, BuiltIn[]>> = {
  text: [
    color('color', 'Color', { common: true }),
    num('fontSize', 'Font size', { ...PX, min: 1, common: true }),
    num('letterSpacing', 'Letter spacing', { unit: 'em', step: 0.01, rest: 0 }),
    num('fontWeight', 'Font weight', { min: 100, max: 900, step: 1, rest: 700 }),
    fixed('text', 'Text', 'text'),
    fixed('font', 'Font', 'text', { rest: 'sans' }),
    fixed('align', 'Align', 'choice', { options: ['left', 'center', 'right'], rest: 'center' }),
    fixed('wrap', 'Wrap', 'boolean', { rest: false }),
  ],
  shape: [
    num('draw', 'Draw', { ...UNIT, rest: 1, common: true, needs: ['d', 'points'] }),
    num('drawStart', 'Draw start', { ...UNIT, rest: 0, needs: ['d', 'points'] }),
    color('fill', 'Fill'),
    color('stroke', 'Stroke'),
    num('strokeWidth', 'Stroke width', { ...PX, min: 0, rest: 8 }),
    num('radius', 'Corner', { ...PX, min: 0, rest: 0, common: true }),
    fixed('d', 'Path', 'text', { needs: ['d'] }),
    fixed('shadow', 'Shadow', 'boolean', { rest: false }),
  ],
  image: box('cover'),
  video: [{ ...RATE, common: true }, ...box('cover')],
  composition: [
    num('radius', 'Corner', { ...PX, min: 0, rest: 0, common: true }),
    RATE,
    fixed('fit', 'Fit', 'choice', { options: FITS, rest: 'contain' }),
    fixed('shadow', 'Shadow', 'boolean', { rest: false }),
  ],
  html: [num('radius', 'Corner', { ...PX, min: 0, rest: 0, common: true }), fixed('src', 'Source', 'text')],
  adjustment: [
    num('exposure', 'Exposure', { min: -8, max: 8, step: 0.01, unit: 'EV', rest: 0, common: true }),
    num('contrast', 'Contrast', { min: -1, max: 1, step: 0.01, rest: 0, common: true }),
    num('saturation', 'Saturation', { min: 0, max: 2, step: 0.01, rest: 1, common: true }),
    num('temperature', 'Temperature', { min: -1, max: 1, step: 0.01, rest: 0, common: true }),
    num('tint', 'Tint', { min: -1, max: 1, step: 0.01, rest: 0 }),
    num('lutMix', 'LUT mix', { ...UNIT, rest: 1 }),
    fixed('lut', 'LUT', 'text'),
  ],
  // a sound: only its level (fades and trims are set where they are drawn, on its track)
  audio: [num('volume', 'Volume', { min: 0, step: 0.01, rest: 1, common: true })],
};

/** A camera's values ("@camera", "<group>@camera"): the point at the frame centre, zoom, depth (lower pushes in), roll,
 * lens (above 0, a depth space), focus (a depth, or "@<element>" to follow it) and aperture (depth-of-field blur). */
export const CAMERA: BuiltIn[] = [
  num('x', 'X', { ...PX, common: true }),
  num('y', 'Y', { ...PX, common: true }),
  num('zoom', 'Zoom', { min: 0.01, step: 0.01, rest: 1, common: true }),
  num('z', 'Dolly', { ...PX, rest: 0, common: true }),
  num('roll', 'Roll', { ...DEG, rest: 0, common: true }),
  num('lens', 'Lens', { ...PX, min: 0, rest: 0, common: true }),
  { prop: 'focus', label: 'Focus', type: 'focus', keyable: true, rest: 0, common: true },
  num('aperture', 'Aperture', { min: 0, step: 0.1, rest: 0, common: true }),
];

/** A camera at rest in a composition w × h: centred, flat, all sharp (core.ts compiles one the same). */
export const cameraRest = (w: number, h: number): Record<string, unknown> => ({ x: w / 2, y: h / 2, zoom: 1, z: 0, roll: 0, lens: 0, focus: 0, aperture: 0 });

/** The Studio word for a value's label (studio/locales: call.yml's props, params.yml's camera words). */
export const labelKey = (group: ParamGroup, prop: string): string => (group === 'camera' && prop === 'z' ? 'params.camera.z' : `call.prop.${prop}`);

/** A type's built-in groups, in order: a camera or a sound has only its own; an adjustment has no box, so only its
 * opacity and grade; a group (a composition of elements) none; every other element where it sits and how it shows,
 * then its type's own. */
export function builtInGroups(kind: string): [ParamGroup, BuiltIn[]][] {
  if (kind === 'camera') return [['camera', CAMERA]];
  if (kind === 'audio') return [['audio', OWN.audio!]];
  if (kind === 'group') return [];
  if (kind === 'adjustment')
    return [
      ['look', LOOK.filter((b) => b.prop === 'opacity')],
      ['adjustment', OWN.adjustment!],
    ];
  const own = (kind === 'rect' ? 'shape' : kind) as ParamGroup;
  const out: [ParamGroup, BuiltIn[]][] = [
    ['transform', TRANSFORM],
    ['look', LOOK],
  ];
  if (OWN[own] && own !== 'audio' && own !== 'adjustment') out.push([own, OWN[own]!]);
  return out;
}
