// The values of an element at a moment, worked out in the Studio from the keyframes element_params gave once: what the
// rows show between keyframes as the playhead moves, with no request per frame. Each value's keyframes are compiled
// once by core's sampler (core/sampler.ts, the one the keyframe row and the curve area read too): each ease parsed once
// over the segments set_param writes, a moment's stretch found by binary search (a baked path of thousands of stops
// costs what a handful does), then eased between its two ends as the stage draws them (core's easeAt and mixValue,
// tokens resolved in the composition's theme).
import { sampler as compile } from '../../core/sampler.ts';
import type { Tokens } from '../../core/types.ts';

export type NowStop = { t: number; v: unknown; ease?: unknown };

/** A value's keyframes as a function of the moment (seconds from the element's start). */
export function sampler(stops: readonly NowStop[], tokens: Tokens, theme: string): (lt: number) => unknown {
  if (!stops.length) return () => undefined;
  const s = compile(stops, tokens, theme);
  if (!stops.some((stop) => stop.ease === 'hold')) return (lt) => s.at(lt);
  return (lt) => {
    const i = Math.max(0, s.before(lt));
    return s.stops[i + 1]?.ease === 'hold' ? s.stops[i]!.v : s.at(lt);
  };
}

/** Every keyframed value of an element at a moment: one sampler per value, made once. */
export function nowOf(params: readonly { name: string; stops?: readonly NowStop[] }[], tokens: Tokens, theme: string): (lt: number) => Record<string, unknown> {
  const each = params.filter((p) => p.stops?.length).map((p) => [p.name, sampler(p.stops!, tokens, theme)] as const);
  return (lt) => {
    const out: Record<string, unknown> = {};
    for (const [name, at] of each) out[name] = at(lt);
    return out;
  };
}
