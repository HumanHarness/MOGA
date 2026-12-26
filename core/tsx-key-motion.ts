// Two changes of a value's keyframe list that keep its motion (set_param split and fit on a TSX composition; the play
// bar's keyframe row and the curve area, studio/features/tsx-keys.ts): a keyframe added where the value already is, and
// a run of keyframes replaced by fewer. Pure; a list that cannot take the change comes back as null or with why.
import { fitStops, type FitOptions } from './fit-keys.ts';
import { sampler } from './sampler.ts';
import { divide } from './tsx-split.ts';
import type { Stop } from './tsx-values.ts';

const near = (a: number, b: number) => Math.abs(a - b) < 1e-9;

/** The keyframes with one more at `at`, holding the value already there, every moment drawn as before: a straight or
 * held stretch, or a speed curve, is cut in two. Null where the curve has no exact halves (a spring, a named curve
 * other than in and out, an eased colour). One already there: unchanged. `geometric`: a camera's zoom, which moves by
 * ratios. */
export function insertKey(stops: Stop[], at: number, geometric = false): Stop[] | null {
  if (stops.some((s) => near(s.at, at))) return stops;
  const [left, right] = divide(stops, at, geometric);
  const last = left.at(-1)!;
  if (near(last.at, at)) return [...left, ...right.filter((s) => !near(s.at, at))];
  // past the last keyframe the value rests there
  return right.length === 1 && near(right[0]!.at, at) ? [...left, right[0]!] : null;
}

/** Why a run of keyframes is not fitted. */
export type NoFit = 'numbers' | 'run' | 'jump' | 'tolerance';
export type Fitted = { stops: Stop[]; fitted: number; missed: number };

/** The run of a number's keyframes between `from` and `to` (its first and last by default) replaced by fewer with speed
 * curves (core/fit-keys.ts): `fitted` how many stay, `missed` the most the new motion misses the old by on a frame. A
 * run that jumps (a hold, a spring cut short, steps) is no one motion, and is refused. */
export function fitKeys(stops: Stop[], fps: number, ask: FitOptions & { from?: number; to?: number }): Fitted | { why: NoFit } {
  if (!stops.every((s) => typeof s.value === 'number')) return { why: 'numbers' };
  const own = stops.map((s, i) => ({ t: s.at, v: s.value, ...(s.ease !== undefined || i > 0 ? { ease: s.ease ?? 'linear' } : {}) }));
  const frame = (t: number) => Math.round(t * fps);
  const index = (t: number | undefined, otherwise: number) => (t === undefined ? otherwise : own.findIndex((s) => frame(s.t) === frame(t)));
  const i0 = index(ask.from, 0);
  const i1 = index(ask.to, own.length - 1);
  if (i0 < 0 || i1 - i0 < 2) return { why: 'run' };
  const old = sampler(own, {});
  for (let i = i0 + 1; i <= i1; i++) {
    const spec = old.spec(i);
    if (!spec || (spec.kind === 'curve' && /^\s*steps\b/.test(spec.name))) return { why: 'jump' };
    const at = own[i]!.t;
    const [before, after] = [old.numberAt(at - 1e-8), old.numberAt(at)];
    if (Math.abs(after - before) > 1e-4 * Math.max(1, Math.abs(before), Math.abs(after))) return { why: 'jump' };
  }
  const r = fitStops(own, i0, i1, old.numberAt, fps, ask);
  if (ask.tolerance !== undefined && r.error > ask.tolerance) return { why: 'tolerance' };
  const kept = r.stops.slice(i0 + 1, i0 + r.kept.length);
  return {
    stops: [...stops.slice(0, i0 + 1), ...kept.map((s): Stop => ({ at: s.t, value: s.v as number, ease: s.ease as number[] })), ...stops.slice(i1 + 1)],
    fitted: r.kept.length,
    missed: r.error,
  };
}
