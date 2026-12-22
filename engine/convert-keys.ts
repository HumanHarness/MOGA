// A converted element's keys as its author wrote them: each of a 0.x layer's segments (start, target, ease) becomes
// the 1.0 keys that draw it (engine/format/src/eval/keys.rs: a key pins its value at its time, the segment into it eases as
// the key says), with the ease kept as written: a spring or bezier token stays a token, a felt spring stays
// { bounce, duration }, a named curve keeps its name. So a converted film stays editable on the timeline instead of
// being a key on every few frames.
//
// The two models differ where a segment starts before the one before it has arrived (0.x carries on from the moving
// value) and, by a hair, where a spring is cut at its settle time. So the keys are checked against every frame core
// draws, and the converter falls back to keys sampled from the frames when they do not match within its tolerance.
import { bezier, clamp, DEFAULT_EASE, easeSpec, isRef, namedEase, resolve, spring } from '../core/core.ts';
import type { Compiled, CompiledLayer, EaseSpec, Segment } from '../core/types.ts';

/** A key as the engine reads it: time, value, and how the segment into it goes (null: linear). */
export type Key = { at: number; value: number; ease: EaseSpec | null; written: string };

/** The value of keys at t, in 1.0's model (engine/format/src/eval/keys.rs sample, for the eases written here). */
export function sampleKeys(keys: Key[], t: number): number {
  const first = keys[0];
  if (!first) return 0;
  if (t <= first.at) return first.value;
  let i = 0;
  for (let j = 0; j < keys.length; j++) if (keys[j]!.at <= t) i = j;
  let b = i + 1;
  if (b >= keys.length) {
    if (i > 0 && keys[i]!.ease?.kind === 'spring') b = i;
    else return keys[i]!.value;
  }
  const A = keys[b - 1]!,
    B = keys[b]!;
  const span = Math.max(B.at - A.at, 1e-9);
  const u = clamp((t - A.at) / span);
  const e = B.ease;
  const p = !e || e.kind === 'linear' ? u : e.kind === 'spring' ? spring(t - A.at, e.k, e.z) : e.kind === 'bezier' ? bezier(u, e.p) : namedEase(e.name)!(u);
  return A.value + (B.value - A.value) * p;
}

const num = (v: number) => String(+v.toFixed(Math.abs(v) < 10 ? 4 : 2));
const sec = (v: number) => String(+v.toFixed(6));

/**
 * What the source format accepts for a spring (engine/format/src/format.rs, the spring check): core reads any, so a
 * 0.x spring outside these (a damping ratio of 18, a negative bounce) has no source form and is sampled instead.
 */
const SPRING_RANGE = {
  bounce: (n: number) => n >= 0 && n < 1,
  duration: (n: number) => n > 0 && n <= 60,
  stiffness: (n: number) => n > 0 && n <= 100_000,
  damping: (n: number) => n > 0 && n <= 10,
};

/** How a 0.x ease is written in the source format, or null when the source format has no way to say it. */
function written(ease: Segment['ease'] | undefined, spec: EaseSpec): string | null {
  const e = ease || DEFAULT_EASE;
  if (spec.kind === 'linear') return '';
  // M3's motion tokens are the engine's own (Ease::token); any other token is written as what it resolves to
  if (typeof e === 'string' && isRef(e) && /^\{md\.sys\.motion\.(spring|easing)\./.test(e))
    return spec.kind === 'spring' ? `spring: ${JSON.stringify(e)}` : spec.kind === 'bezier' ? `ease: ${JSON.stringify(e)}` : null;
  if (typeof e === 'object' && 'bounce' in e) {
    const [bounce, duration] = [Number(num(Number(e.bounce))), Number(num(Number(e.dur)))];
    if (SPRING_RANGE.bounce(bounce) && SPRING_RANGE.duration(duration)) return `spring: { bounce: ${bounce}, duration: ${duration} }`;
  }
  if (spec.kind === 'spring') {
    const [stiffness, damping] = [Number(num(spec.k)), Number(num(spec.z))];
    return SPRING_RANGE.stiffness(stiffness) && SPRING_RANGE.damping(damping) ? `spring: { stiffness: ${stiffness}, damping: ${damping} }` : null;
  }
  if (spec.kind === 'bezier') return `ease: [${spec.p.map(num).join(', ')}]`;
  if (spec.kind === 'curve') return `ease: ${JSON.stringify(spec.name)}`;
  return null;
}

/**
 * The keys of `prop` as `l`'s segments write it, at times from `t0` (the converted element's own zero), or null
 * when it has none, its values are not numbers, or an ease has no source form.
 */
export function authoredKeys(l: CompiledLayer, prop: string, c: Compiled, theme: string, t0: number): Key[] | null {
  const segs = l.anim.filter((s) => s.prop === prop).sort((a, b) => a.at - b.at);
  if (!segs.length || l.path?.length) return null;
  const n = (v: unknown) => {
    const r = resolve(v, c.tokens, theme);
    return typeof r === 'number' && Number.isFinite(r) ? r : null;
  };
  const shift = l.start - t0;
  let value = n(segs[0]!.from !== undefined ? segs[0]!.from : l.props[prop]);
  if (value === null) return null;
  const keys: Key[] = [{ at: segs[0]!.at + shift, value, ease: null, written: '' }];
  for (const seg of segs) {
    const spec = easeSpec(seg, c.tokens);
    const to = n(seg.to);
    if (!spec || to === null) return null;
    const how = written(seg.ease, spec);
    if (how === null) return null;
    const at = seg.at + shift;
    const from = seg.from !== undefined ? n(seg.from) : value;
    if (from === null) return null;
    // the segment starts here: pin where it starts from (a held value, or a jump to its own `from`: a key at the same
    // time, which the engine reads as a step)
    const last = keys[keys.length - 1]!;
    if (at > last.at + 1e-9) keys.push({ at, value: last.value, ease: null, written: '' });
    if (Math.abs(from - keys[keys.length - 1]!.value) > 1e-12) keys.push({ at, value: from, ease: null, written: 'ease: "hold"' });
    const dur = spec.kind === 'spring' ? spec.settle : spec.d;
    keys.push({ at: at + Math.max(dur, 1e-6), value: to, ease: spec.kind === 'linear' ? null : spec, written: how });
    value = to;
  }
  return keys;
}

/** The keys as the source format writes them. */
export const writeKeys = (keys: Key[]): string =>
  `[${keys.map((k) => `{ at: ${sec(Math.abs(k.at) < 1e-9 ? 0 : k.at)}, value: ${num(k.value)}${k.written ? ', ' + k.written : ''} }`).join(', ')}]`;
