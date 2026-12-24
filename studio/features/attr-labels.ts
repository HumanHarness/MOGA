// What a person calls a node's attribute, in the Studio's language (studio/locales/attr.yml): the properties panel's
// rows, the timeline's key rows, the parameter chips and the key popover all name an attribute through attrLabel, so
// `opacity` reads 不透明度 everywhere. The engine's format (engine/format/src/format.rs, each tag's `Spec`) owns the
// attributes; a word here follows the attribute's meaning on its tag, so `radius` is a corner radius on a Rect and a
// blur radius on a Glow. A name with no word here (a component's own input, a shader's uniform, a text animator's unit
// value, which unit-rows.ts names) is shown as it is written in the source, and every row's hint still shows that name.
import { t as tr } from 'nsh/i18n';
import type { ElementParams, Param } from '../../core/params.ts';

type Key = Parameters<typeof tr>[0];

/** An attribute every placed element takes (the format's PLACE), a component's instance included. */
const PLACE: Record<string, Key> = {
  rotate: 'attr.rotate',
  scale: 'attr.scale',
  opacity: 'attr.opacity',
  blur: 'attr.blur',
  parent: 'attr.parent',
  fixed: 'attr.fixed',
  front: 'attr.front',
  when: 'attr.when',
  motionBlur: 'attr.motion_blur',
  position: 'attr.motion_path',
};

/** The attributes of the engine's own tags, where the word does not depend on the tag. */
const OWN: Record<string, Key> = {
  fill: 'attr.fill',
  stroke: 'attr.stroke',
  strokeWidth: 'attr.stroke_width',
  strokeBehind: 'attr.stroke_behind',
  trimStart: 'attr.trim_start',
  trimEnd: 'attr.trim_end',
  w: 'attr.width',
  h: 'attr.height',
  width: 'attr.width',
  height: 'attr.height',
  radiusTopLeft: 'attr.radius_top_left',
  radiusTopRight: 'attr.radius_top_right',
  radiusBottomRight: 'attr.radius_bottom_right',
  radiusBottomLeft: 'attr.radius_bottom_left',
  sides: 'attr.sides',
  inner: 'attr.inner',
  d: 'attr.path',
  progress: 'attr.progress',
  logPreset: 'attr.log_preset',
  logEnabled: 'attr.log_enabled',
  logStrength: 'attr.log_strength',
  cstSource: 'attr.cst_source',
  cstTarget: 'attr.cst_target',
  cstEnabled: 'attr.cst_enabled',
  cstStrength: 'attr.cst_strength',
  fit: 'attr.fit',
  src: 'attr.src',
  text: 'attr.text',
  font: 'attr.font',
  size: 'attr.size',
  weight: 'attr.weight',
  color: 'attr.color',
  align: 'attr.align',
  wrap: 'attr.wrap',
  letterSpacing: 'attr.letter_spacing',
  lineHeight: 'attr.line_height',
  balance: 'attr.balance',
  hug: 'attr.hug',
  stretch: 'attr.stretch',
  tabular: 'attr.tabular',
  upper: 'attr.upper',
  value: 'attr.value',
  digits: 'attr.digits',
  typed: 'attr.typed',
  hold: 'attr.hold',
  caret: 'attr.caret',
  mark: 'attr.mark',
  markColor: 'attr.mark_color',
  markProgress: 'attr.mark_progress',
  markLine: 'attr.mark_line',
  markStyle: 'attr.mark_style',
  markText: 'attr.mark_text',
  glyphs: 'attr.glyphs',
  pathOffset: 'attr.path_offset',
  start: 'attr.start',
  end: 'attr.end',
  duration: 'attr.duration',
  speed: 'attr.speed',
  pitch: 'attr.pitch',
  time: 'attr.time',
  fps: 'attr.fps',
  blend: 'attr.blend',
  mask: 'attr.mask',
  clip: 'attr.clip',
  perspective: 'attr.perspective',
  gap: 'attr.gap',
  gapY: 'attr.gap_y',
  padding: 'attr.padding',
  paddingTop: 'attr.padding_top',
  paddingBottom: 'attr.padding_bottom',
  paddingLeft: 'attr.padding_left',
  paddingRight: 'attr.padding_right',
  justify: 'attr.justify',
  count: 'attr.count',
  columns: 'attr.columns',
  exposure: 'attr.exposure',
  contrast: 'attr.contrast',
  saturation: 'attr.saturation',
  temperature: 'attr.temperature',
  tint: 'attr.tint',
  lut: 'attr.lut',
  lutMix: 'attr.lut_mix',
  seed: 'attr.seed',
  angle: 'attr.angle',
  spread: 'attr.spread',
  life: 'attr.life',
  gravity: 'attr.gravity',
  wind: 'attr.wind',
  drag: 'attr.drag',
  shrink: 'attr.shrink',
  volume: 'attr.volume',
  fadeIn: 'attr.fade_in',
  fadeOut: 'attr.fade_out',
  track: 'attr.track',
  background: 'attr.background',
  theme: 'attr.theme',
  variant: 'attr.variant',
};

/** A word that names one attribute on some tags and another on the rest (`radius`, `offset`, `points`, ...). */
const BY_TAG: Record<string, Record<string, Key>> = {
  radius: {
    Rect: 'attr.corner_radius',
    Image: 'attr.corner_radius',
    Video: 'attr.corner_radius',
    Row: 'attr.corner_radius',
    Column: 'attr.corner_radius',
    Blur: 'attr.blur_radius',
    Glow: 'attr.blur_radius',
  },
  offset: {
    Group: 'attr.time_offset',
    Layer: 'attr.time_offset',
    Video: 'attr.time_offset',
    Audio: 'attr.time_offset',
  },
  points: { Star: 'attr.star_points' },
  rate: { Emitter: 'attr.rate' },
  speed: { Emitter: 'attr.initial_speed' },
  seed: { Composition: 'attr.scheme' },
  start: { Trim: 'attr.trim_start' },
  end: { Trim: 'attr.trim_end' },
};
/** Where a tag has no word of its own for one of BY_TAG's attributes. */
const BY_TAG_ELSE: Record<string, Key> = {
  radius: 'attr.radius',
  offset: 'attr.trim_offset',
  points: 'attr.path_points',
};

/** The camera's values, in the words of its two property groups (camera-values.tsx). */
const CAMERA: Record<string, Key> = {
  lens: 'timeline.camera_focal',
  focusDistance: 'timeline.camera_focus',
  aperture: 'timeline.camera_aperture',
  zoom: 'timeline.camera_zoom',
  roll: 'timeline.camera_roll',
  target: 'timeline.camera_target',
};

/** The tags the engine draws itself (node-look.ts's, the composition's root and the containers), whose attributes are
 * the format's. Any other tag is a component's, whose own inputs are named by its author. */
const ENGINE = new Set(
  'Composition Layer Group Rect Ellipse Star Polygon Path Text Image Video Audio Html Shader Noise Camera Null Union Subtract Intersect Xor Morph Repeat Row Column Trim Units Draw Output Blur Glow Shadow Grade Displace Emitter Solver Instances'.split(
    ' ',
  ),
);

/** A sound's effects (docs/decisions/media.md#sound-effects, the format's sound_effects.rs): their values are an audio
 * engineer's, named as a mixer names them. */
const SOUND_TAGS = new Set('Denoise HighPass LowPass Eq Compressor Gate DeEsser DeHum Limiter Reverb PitchShift RingModulator Echo Distortion'.split(' '));
const SOUND: Record<string, Key> = {
  frequency: 'attr.sound_frequency',
  gain: 'attr.gain',
  mix: 'attr.mix',
  output: 'attr.output',
  drive: 'attr.drive',
  feedback: 'attr.feedback',
  predelay: 'attr.predelay',
  damping: 'attr.damping',
  q: 'attr.q',
  range: 'attr.range',
  ratio: 'attr.ratio',
  threshold: 'attr.threshold',
  attack: 'attr.attack',
  release: 'attr.release',
  knee: 'attr.knee',
  makeup: 'attr.makeup',
  ceiling: 'attr.ceiling',
  harmonics: 'attr.harmonics',
  reduce: 'attr.reduce',
  semitones: 'attr.semitones',
  slope: 'attr.slope',
};
/** Where an effect's value means something of its own. */
const SOUND_BY_TAG: Record<string, Record<string, Key>> = {
  DeHum: { frequency: 'attr.mains_frequency' },
  Echo: { time: 'attr.delay_time' },
  Gate: { hold: 'attr.gate_hold' },
  Reverb: { size: 'attr.room_size', width: 'attr.stereo_width' },
  Eq: { shape: 'attr.eq_shape' },
  Denoise: { model: 'attr.denoise_model' },
};

/** An attribute's name with its axis: `x` → 位置 X, `scaleY` → 缩放 Y, `originZ` → 轴心 Z, `paddingX` → 内边距 X. */
function axis(tag: string, attr: string): string | undefined {
  if (attr === 'x' || attr === 'y' || attr === 'z') {
    // a shadow and a displacement move their picture by x and y; an emitter gives birth there
    const base = tag === 'Shadow' || tag === 'Displace' ? 'attr.offset' : tag === 'Emitter' ? 'attr.emit' : 'attr.position';
    return tr(base) + ' ' + attr.toUpperCase();
  }
  const m = /^(scale|rotate|origin|padding)([XYZ])$/.exec(attr);
  if (!m) return;
  if (m[1] !== 'scale' && m[1] !== 'rotate' && attr !== 'originZ' && !ENGINE.has(tag)) return;
  const base: Key =
    m[1] === 'scale'
      ? 'attr.scale'
      : m[1] === 'rotate'
        ? tag === 'Camera'
          ? 'timeline.camera_rotation'
          : 'attr.tilt'
        : m[1] === 'origin'
          ? 'attr.origin'
          : 'attr.padding';
  return tr(base) + ' ' + m[2];
}

/** What a person calls attribute `attr` of a node tagged `tag` (`Rect`, `Text`, a component's tag), in the Studio's
 * language; the attribute as written when it has no word here. */
export function attrLabel(tag: string | undefined, attr: string): string {
  const t = tag ?? '';
  const ax = axis(t, attr);
  if (ax) return ax;
  if (SOUND_TAGS.has(t)) {
    const key = SOUND_BY_TAG[t]?.[attr] ?? SOUND[attr];
    return key ? tr(key) : attr;
  }
  if (PLACE[attr]) return tr(PLACE[attr]);
  if (!ENGINE.has(t)) return attr;
  if (t === 'Camera') {
    if (attr === 'shutter') return tr('timeline.camera_shutter') + ' °';
    if (CAMERA[attr]) return tr(CAMERA[attr]);
  }
  const key = BY_TAG[attr]?.[t] ?? BY_TAG_ELSE[attr] ?? OWN[attr];
  return key ? tr(key) : attr;
}

/** An attribute's word when no tag is known (a call's arguments in the chat): the word most tags give it, a radius a
 * box's corners; undefined when it has none. */
export function attrWord(attr: string): string | undefined {
  const ax = axis('Layer', attr);
  if (ax) return ax;
  const key = attr === 'radius' ? 'attr.corner_radius' : (PLACE[attr] ?? BY_TAG_ELSE[attr] ?? OWN[attr]);
  return key ? tr(key) : undefined;
}

/** A value's name as a row shows it: its own label when something names it (a control's title, a component's schema, a
 * text animator's unit row), else its attribute's word on the element's tag. */
export function paramLabel(x: Pick<Param, 'label' | 'prop' | 'control'>, tag: string | undefined): string {
  return x.control || x.label !== x.prop ? x.label : attrLabel(tag, x.prop);
}

const named = new WeakMap<ElementParams, { locale: string; out: ElementParams }>();
/** An element's values (element_params) with each attribute named in the Studio's language (`locale`, read so a change
 * of language names them again); the same answer for the same values and language. */
export function namedParams<P extends ElementParams>(p: P, locale: string): P {
  const had = named.get(p);
  if (had?.locale === locale) return had.out as P;
  const out = {
    ...p,
    params: p.params.map((x) => ({ ...x, label: paramLabel(x, p.tag) })),
  };
  named.set(p, { locale, out });
  return out;
}

/** In depth the same planar rotation is the Z axis. Keep the usual label in 2D. */
export function rotationLabel(name: string, deep: boolean) {
  if (!deep || !['rotate', 'rotateX', 'rotateY'].includes(name)) return undefined;
  return tr('attr.rotate') + ' ' + (name.slice('rotate'.length) || 'Z');
}
