// "+N" / "-N": a value written relative to where an element rests, as motion presets and hand-keyed segments take it.
import type { Props, Segment, StageComponent, Value } from './types.ts';

const REL = /^([+-])(\d+(?:\.\d+)?)$/;

/** v as it is, or the resting value moved by N when v is "+N" / "-N" (by replaces N). */
export function relativeValue(v: unknown, rest: () => number, by?: number): Value {
  const m = typeof v === 'string' ? REL.exec(v) : null;
  if (!m) return v as Value;
  return rest() + (m[1] === '-' ? -1 : 1) * (by ?? parseFloat(m[2]!));
}

/** Where a prop rests: the element's props, a component's attrs for "attr:<prop>", then the defaults in order. */
export function restOf(props: Props, prop: string, defaults: Record<string, number>[]): unknown {
  const attrs = prop.startsWith('attr:') ? (props.attrs as Props | undefined) : undefined;
  return props[prop] ?? attrs?.[prop.slice(5)] ?? defaults.map((d) => d[prop]).find((v) => v !== undefined);
}

/** A hand-keyed segment with its "+N" / "-N" from and to made absolute; num reads a resting value (a token) as a number.
 * Its fields come in name order: copies of a live-synced project can hold one keyframe's fields in another order (one
 * wrote it whole, the other took its fields one by one), and the frame keys hash what is compiled (core/bake-key.ts). */
export function relativeSegment<S extends Segment>(seg: S, props: Props, num: (v: unknown) => number, defaults: Record<string, number>[]): S {
  const rest = () => num(restOf(props, seg.prop, defaults));
  const out = { ...seg, to: relativeValue(seg.to, rest), ...(seg.from !== undefined ? { from: relativeValue(seg.from, rest) } : {}) };
  return Object.fromEntries(Object.entries(out).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) as S;
}

/** An "attr:<prop>" keyed with no resting value of its own rests where the component does: its attrs, else its schema's
 * default. Without it the value before the first keyframe is nothing, and the component is handed undefined. */
export function restingAttrs(props: Props, segs: readonly { prop: string }[], components?: Record<string, StageComponent>): Props {
  for (const { prop } of segs) {
    if (!prop.startsWith('attr:') || props[prop] !== undefined) continue;
    const v = (props.attrs as Props | undefined)?.[prop.slice(5)] ?? components?.[String(props.tag)]?.props[prop.slice(5)]?.default;
    if (v !== undefined) props[prop] = v as Value;
  }
  return props;
}
