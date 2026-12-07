// The values of an element at a moment, worked out in the Studio from the keyframes element_params gave once: what the
// rows show between keyframes as the playhead moves, with no request per frame. Each value's stops become the segments
// set_param writes (core/params.ts paramSegments), each segment's curve is parsed once (core's easeSpec), and a moment
// finds its segment by halving (a baked path of thousands of stops costs what a handful does), then eases between its
// two ends as the stage draws them (core's easeAt and mixValue, tokens resolved in the composition's theme).
// TODO: a parallel change is adding a compiled stop sampler to core for the curve area; once it lands, sample through it.
import { easeAt, easeSpec, mixValue, resolve } from '../../core/core.ts';
import { paramSegments } from '../../core/params.ts';
import type { CompiledSegment, EaseSpec, Tokens, Value } from '../../core/types.ts';

export type NowStop = { t: number; v: unknown; ease?: unknown };

/** A value's keyframes as a function of the moment (seconds from the element's start). */
export function sampler(stops: readonly NowStop[], tokens: Tokens, theme: string): (lt: number) => unknown {
  if (!stops.length) return () => undefined;
  const segs = paramSegments('v', [...stops]) as CompiledSegment[];
  const specs: (EaseSpec | null)[] = segs.map((s) => easeSpec(s, tokens));
  const first = segs[0]!;
  return (lt) => {
    // the last segment that has begun (the segments are in time order, each from where the one before lands)
    let lo = 0,
      hi = segs.length - 1,
      i = -1;
    while (lo <= hi) {
      const m = (lo + hi) >> 1;
      if (segs[m]!.at <= lt) {
        i = m;
        lo = m + 1;
      } else hi = m - 1;
    }
    if (i < 0) return resolve(first.from, tokens, theme);
    const seg = segs[i]!;
    return mixValue(seg.from as Value, seg.to, easeAt(specs[i]!, lt - seg.at), tokens, theme);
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
