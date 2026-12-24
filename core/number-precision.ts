// How many decimals a number attribute shows wherever the Studio shows its value (the properties panel, keyframe
// values, a component's params): issue #1875. An attribute's kind decides it, as an editor's property column does:
// whole numbers where a fraction means nothing (a polygon's sides, a seed), one decimal for pixels and degrees, two for
// ratios and everything else. Rounding is for display only: the field being typed in shows the value as written, and a
// fraction typed where one is allowed is kept (a whole attribute's field steps by 1, so a typed fraction is rounded).
//
// The engine's format owns the attributes (engine/format/src/format.rs, each tag's `Spec`); every number attribute it
// declares is named in one of the sets below (test/number-precision.test.ts holds them together). A name the format
// does not declare (a component's own input, a shader's uniform) takes its precision from its step.

export type NumberKind = 'whole' | 'px' | 'deg' | 'ratio';

/** Counts, indices and other values that are whole by nature. */
const WHOLE = new Set(['columns', 'count', 'digits', 'fps', 'points', 'seed', 'sides', 'staggerSeed', 'unitWeight', 'weight', 'width', 'height', 'octaves']);

/** Lengths on the canvas, in pixels (a composition's own `width`/`height` are whole: WHOLE). */
const PX = new Set([
  'x',
  'y',
  'z',
  'w',
  'h',
  'anchorX',
  'anchorY',
  'originZ',
  'radius',
  'radiusTopLeft',
  'radiusTopRight',
  'radiusBottomRight',
  'radiusBottomLeft',
  'strokeWidth',
  'dashOffset',
  'blur',
  'unitBlur',
  'unitY',
  'baselineShift',
  'size',
  'gap',
  'gapY',
  'padding',
  'paddingX',
  'paddingY',
  'paddingTop',
  'paddingRight',
  'paddingBottom',
  'paddingLeft',
  'lens',
  'aperture',
  'perspective',
  'focusDistance',
  'reach',
  'markLine',
  'gravity',
  'turbulence',
  'wind',
  'drag',
]);

/** Angles, in degrees (and a shutter's, motion blur's and a spread's). */
const DEG = new Set(['rotate', 'rotateEach', 'rotateX', 'rotateY', 'roll', 'angle', 'unitRotateX', 'motionBlur', 'shutter', 'spread']);

/** Ratios, seconds, speeds and other fine values: two decimals. Listed so every number of the format has a kind. */
const RATIO = new Set([
  'opacity',
  'opacityEach',
  'opacityOverLife',
  'unitOpacity',
  'scale',
  'scaleEach',
  'scaleOverLife',
  'scaleX',
  'scaleY',
  'scaleZ',
  'unitScale',
  'unitOriginY',
  'originX',
  'originY',
  'front',
  'when',
  'progress',
  'markProgress',
  'motionProgress',
  'trimStart',
  'trimEnd',
  'trimOffset',
  'miterLimit',
  'start',
  'end',
  'inner',
  'caret',
  'contrast',
  'exposure',
  'saturation',
  'temperature',
  'tint',
  'logStrength',
  'cstStrength',
  'lutMix',
  'roughness',
  'evolution',
  'brightness',
  'inputBlack',
  'inputWhite',
  'gamma',
  'outputBlack',
  'outputWhite',
  'threshold',
  'letterSpacing',
  'lineHeight',
  'stretch',
  'volume',
  'fadeIn',
  'fadeOut',
  'loudness',
  'loudnessGain',
  'duckedFrom',
  'truePeak',
  'speedVariance',
  'lifeVariance',
  'sizeVariance',
  'speed',
  'offset',
  'pathOffset',
  'rate',
  'stagger',
  'life',
  'duration',
  'time',
  'reveal',
  'typed',
  'value',
  'zoom',
  'resolution',
  'unitGlyph',
  'const',
]);

const DECIMALS: Record<NumberKind, number> = {
  whole: 0,
  px: 1,
  deg: 1,
  ratio: 2,
};

/** The kind of a number attribute the format declares, or null for a name it does not (a component's own input). */
export function numberKind(attr: string): NumberKind | null {
  return WHOLE.has(attr) ? 'whole' : PX.has(attr) ? 'px' : DEG.has(attr) ? 'deg' : RATIO.has(attr) ? 'ratio' : null;
}

/** The decimals a step needs: none for whole steps, 2 for 0.01. */
function stepDecimals(step: number) {
  for (let d = 0; d < 6; d++) if (Math.abs(step * 10 ** d - Math.round(step * 10 ** d)) < 1e-9) return d;
  return 6;
}

/** How a number attribute is shown and stepped: at most `decimals` decimals, and dragged or typed in `step`s. A name
 * the format does not declare is shown to its step's decimals, two at most; a whole one steps by 1. */
export function numberPrecision(attr: string, step?: number): { decimals: number; step: number } {
  const kind = numberKind(attr);
  if (kind === 'whole') return { decimals: 0, step: Math.max(1, Math.round(step ?? 1)) };
  const fallback = step ?? 0.01;
  if (!kind) return { decimals: Math.min(2, stepDecimals(fallback)), step: fallback };
  return { decimals: DECIMALS[kind], step: fallback };
}

/** A number in words with at most `decimals` decimals and no trailing zeros: 1920, 960.5, 0.86 (never -0). */
export function shownNumber(v: number, decimals: number): string {
  if (!Number.isFinite(v)) return '';
  const n = +v.toFixed(decimals);
  return String(n === 0 ? 0 : n);
}

/** How many characters the longest number from min to max takes, with `decimals` decimals: what a field beside a slider
 * keeps room for, so it never resizes the slider while a drag changes the number. */
export function longestNumber(min: number, max: number, decimals: number): number {
  const whole = (n: number) => String(Math.trunc(Math.abs(n))).length + (n < 0 ? 1 : 0);
  return Math.max(whole(min), whole(max)) + (decimals > 0 ? 1 + decimals : 0);
}

/** A number as a field being typed in shows it: as written, without float dust (0.1 + 0.2 is 0.3). */
export function typedNumber(v: number): string {
  return Number.isFinite(v) ? String(+v.toPrecision(12)) : '';
}
