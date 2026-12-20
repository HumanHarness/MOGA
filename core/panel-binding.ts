// Which attribute of the selected element each of a panel's parameters is (docs/decisions/tool-panels.md). The person picks; an
// extension only suggests names. What can be bound is what the pads of meta.controls can already edit
// (core/tool-bindings.ts): a plain number or numeric keys, on an element whose clock runs with the composition's. Pure.
import type { Need } from './panel-view.ts';
import { numericTarget } from './tool-bindings.ts';
import { findElement } from './tsx-attr.ts';
import { formatOf, type TsxTree } from './tsx-tree.ts';
import { valueOf } from './tsx-values.ts';

/** What the person picked for a parameter; what they left out is the panel's suggestion. */
export type Pick = { attr?: string; min?: number; max?: number };
/** Why a parameter cannot be edited: nothing picked, an expression or a wire, a clock that is not the composition's, or
 * an attribute another parameter has. */
export type WhyNot = 'unbound' | 'expression' | 'time' | 'taken';
export type BoundParam = { label: string; attr: string | null; min: number; max: number; why?: WhyNot };
type Track = { attr: string; tune: string; base: number; min: number; max: number; turn: boolean; keyed: boolean };
export type Bound = {
  path: string;
  /** The element's ids from the composition, joined with /. */
  element: string;
  tag: string;
  width: number;
  height: number;
  /** Where the element starts and how long it plays, in seconds of the composition. */
  start: number;
  duration: number;
  params: Record<string, BoundParam>;
  /** The numeric attributes the person can pick from. */
  attrs: string[];
  /** Null until every parameter is bound. */
  tracks: Record<string, Track> | null;
  recordMs: number;
};

export function bindPanel(path: string, tree: TsxTree, element: string, needs: Record<string, Need>, picks: Record<string, Pick>): Bound | null {
  const found = findElement(tree, element);
  const format = formatOf(tree);
  if ('why' in found || found.path.length < 2 || !format) return null;
  const { el } = found;
  const id = found.path.join('/');
  const channel = (attr: string, min: number, max: number) => ({ attr, input: 'x', to: [min, max] });
  const target = (channels: object[]) => numericTarget(path, tree, id, 0, { type: 'pad', element: id, channels });
  const attrs = Object.keys(el.attrs).filter((a) => target([channel(a, 0, 1)]));

  const taken = new Set<string>();
  const params = Object.fromEntries(
    Object.entries(needs).map(([name, need]): [string, BoundParam] => {
      const p = Object.hasOwn(picks, name) ? picks[name]! : {};
      const attr = p.attr ?? need.attrs.find((a) => Object.hasOwn(el.attrs, a)) ?? null;
      const range = { min: p.min ?? need.min, max: p.max ?? need.max };
      const of = range.max > range.min ? range : { min: need.min, max: need.max };
      const out = { label: need.label, attr, ...of };
      if (attr === null || !Object.hasOwn(el.attrs, attr)) return [name, { ...out, why: 'unbound' }];
      if (taken.has(attr)) return [name, { ...out, why: 'taken' }];
      taken.add(attr);
      if (attrs.includes(attr)) return [name, out];
      const v = valueOf(el.attrs[attr]!);
      return [name, { ...out, why: v.kind === 'number' || (v.kind === 'keys' && v.numeric) ? 'time' : 'expression' }];
    }),
  );
  const list = Object.entries(params);
  const at = list.length && list.every(([, p]) => !p.why) ? target(list.map(([, p]) => channel(p.attr!, p.min, p.max))) : null;
  const clock = at ?? (attrs.length ? target([channel(attrs[0]!, 0, 1)]) : null);
  return {
    path,
    element: id,
    tag: el.tag,
    width: format.width,
    height: format.height,
    start: clock?.start ?? 0,
    duration: clock?.binding.duration ?? format.duration,
    params,
    attrs,
    recordMs: at?.recordMs ?? 0,
    tracks:
      at &&
      Object.fromEntries(
        list.map(([name, p]) => {
          const t = at.binding.tracks.get(p.attr!)!;
          return [name, { attr: p.attr!, tune: t.tune, base: t.base, min: p.min, max: p.max, turn: needs[name]!.turn, keyed: t.stops.length > 0 }];
        }),
      ),
  };
}

/** A value as it may be shown and written: within the person's range, or near enough for an angle that goes round. */
export const within = (t: { min: number; max: number; turn: boolean }, v: number) =>
  t.turn ? Math.min(36000, Math.max(-36000, v)) : Math.min(t.max, Math.max(t.min, v));
