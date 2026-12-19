// How a keyframe is drawn on the timeline's key rows and the preview's keyframe row (docs/decisions/timeline.md §7.13),
// as After Effects draws its keyframes: in two halves, the left one for how the value moves into the keyframe, the right
// one for how it moves out of it. Each half is one of four: linear (a point), eased (a notch: the speed comes down to
// nothing there), hold (a flat side: the value jumps) or smooth (a round side: auto). A segment's `ease` is on the
// keyframe it reaches; whether its curve is flat at either end decides the halves of the keyframes at its two ends.
import { easeAt, easeSpec } from './core.ts';

export type KeySide = 'linear' | 'eased' | 'hold' | 'smooth';
/** A keyframe's two halves: into it, and out of it. */
export type KeyShape = { in: KeySide; out: KeySide };

/** Below this share of the segment's mean speed, an end of its curve counts as eased. */
const FLAT = 0.3;
const H = 0.02;

/** The two ends of a segment's curve: how it leaves the keyframe before (start) and reaches the next (end). */
export function easeEnds(ease: unknown): { start: KeySide; end: KeySide } {
  const both = (s: KeySide) => ({ start: s, end: s });
  // none of its own: the default, a spring
  if (ease === undefined || ease === null) return both('eased');
  if (ease === 'hold' || (typeof ease === 'object' && ease !== null && 'hold' in ease)) return both('hold');
  if (ease === 'smooth' || ease === 'auto') return both('smooth');
  if (ease === 'linear' || (typeof ease === 'object' && ease !== null && !Array.isArray(ease) && 'linear' in ease)) return both('linear');
  // a cubic Bézier or a named curve: flat at an end where it moves slower than FLAT of its mean speed
  const e = Array.isArray(ease) ? { bezier: ease, dur: 1 } : typeof ease === 'string' && !ease.startsWith('{') ? { curve: ease, dur: 1 } : ease;
  const spec = easeSpec({ ease: e as never, dur: 1 }, {});
  if (spec && (spec.kind === 'bezier' || spec.kind === 'curve')) {
    const at = (s: number) => easeAt(spec, s * spec.d);
    return { start: at(H) / H < FLAT ? 'eased' : 'linear', end: (1 - at(1 - H)) / H < FLAT ? 'eased' : 'linear' };
  }
  if (spec?.kind === 'linear') return both('linear');
  // a spring (a token, { stiffness }, { bounce }) starts and settles at rest; so does the default ease
  return both('eased');
}

/** Keyframe i of a value: its left half from the curve into it, its right half from the curve out of it (the next
 * keyframe's ease); a first or last keyframe has one curve, which shapes both halves; a lone one is a diamond. A
 * keyframe without an ease of its own takes the default (a spring). */
export function keyShape(stops: readonly { ease?: unknown }[], i: number): KeyShape {
  const into = i > 0 ? easeEnds(stops[i]?.ease).end : null;
  const out = i + 1 < stops.length ? easeEnds(stops[i + 1]?.ease).start : null;
  return { in: into ?? out ?? 'linear', out: out ?? into ?? 'linear' };
}

/** A clip's keyframes as one row of marks along its foot (a track composition's clip, closed, docs/decisions/timeline.md
 * §7.4): every value's keyframes, each moment once (to the frame), shaped as the first value with a keyframe there
 * draws it. `t` is in seconds from the element's start, as each value's stops are. */
export function keyMarks(values: readonly (readonly { t: number; ease?: unknown }[])[], fps: number): { t: number; shape: KeyShape }[] {
  const at = new Map<number, KeyShape>();
  for (const stops of values)
    stops.forEach((s, i) => {
      const f = Math.round(s.t * fps);
      if (!at.has(f)) at.set(f, keyShape(stops, i));
    });
  return [...at.entries()].sort((a, b) => a[0] - b[0]).map(([f, shape]) => ({ t: f / fps, shape }));
}
