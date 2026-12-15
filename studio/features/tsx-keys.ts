// The keyframes of a composition written in TSX on the play bar's keyframe row (docs/decisions/nodes.md TB8): every
// node value written as a keyframe list is a value of the row, with its chip, its colour and its keyframes, read from
// the file's tree as the element values of an element's tab are read from element_params (param-data.ts Params). What
// the row does to one (set_param's input: a keyframe set, moved, eased, taken away, added where the value already is)
// is worked out here on its keyframe list, into the source write_tsx_nodes writes, or refused with why: nothing is
// silently left out. Pure.
import { attributeOffset } from '../../core/tool-bindings.ts';
import { findElement } from '../../core/tsx-attr.ts';
import { inlineControls } from '../../core/tool-panel.ts';
import { keysOf } from '../../core/params.ts';
import type { TsxEl, TsxTree } from '../../core/tsx-tree.ts';
import type { NodeAt, Param, Params } from '../param-data.ts';
import { sourceOf, valueOf, type Stop } from '../../core/tsx-values.ts';

/** The layers of a file, wherever they are in it. */
export function layersOf(els: TsxEl[]): TsxEl[] {
  return els.flatMap((e) => (e.tag === 'Layer' ? [e, ...layersOf(e.children)] : layersOf(e.children)));
}

/** A number the composition's root writes as a literal (`fps={30}`), else `or`. */
function rootNumber(tree: TsxTree, attr: string, or: number): number {
  const v = Number(tree.root[0]?.attrs[attr]?.replace(/^\{(.*)\}$/s, '$1') ?? '');
  return Number.isFinite(v) && v > 0 ? v : or;
}

/** A value's name on the row: its node and attribute, as the engine's values are keyed (stage-values.ts). */
export const nameOf = (at: NodeAt) => `${at.node}/${at.attr}`;

const COLOR = /^(#[0-9a-f]{3,8}|rgba?\(.*\)|hsla?\(.*\))$/i;

/** The file's node values with keyframes, as the row's values: a number's, a colour's or a text's, in the file's order.
 * A value written any other way (an expression, a spring) has no keyframes the row can move and is not one. */
export function tsxParams(path: string, tree: TsxTree): Params {
  const fps = rootNumber(tree, 'fps', 30);
  const params: Param[] = [];
  // A parameter exposed by several controls still has just one track. The row uses
  // composition time, including for parameters evaluated inside an imported instance.
  const bound = new Map<TsxEl, Set<string>>();
  for (const { at, title } of inlineControls(path, tree)) {
    const binding = at.binding;
    if (!binding) continue;
    for (const track of binding.tracks.values()) {
      if (!track.stops.length) continue;
      const { attr, element } = track;
      const found = findElement(tree, element);
      if ('why' in found) continue;
      const attrs = bound.get(found.el) ?? new Set<string>();
      bound.set(found.el, attrs);
      const offset = at.start - track.start;
      const node: NodeAt = { element, node: track.tune, attr, offset };
      const name = nameOf(node);
      if (attrs.has(attr)) continue;
      attrs.add(attr);
      params.push({
        name,
        prop: attr,
        label: binding.owner !== undefined ? (title ?? element) : element + ' · ' + attr,
        type: 'number',
        value: track.stops[0]!.value,
        keyable: true,
        node,
        stops: track.stops.map((s) => ({ t: s.at + offset, v: s.value, ...(s.ease !== undefined ? { ease: s.ease } : {}) })),
      });
    }
  }
  const layers = layersOf(tree.root);
  const rows = new Map<TsxEl, string>();
  for (const n of tree.root[0]?.children ?? []) rows.set(n, '');
  for (const l of layers) {
    rows.set(l, '');
    for (const n of l.children) rows.set(n, l.id);
  }
  for (const [n, layer] of rows)
    for (const [attr, src] of Object.entries(n.attrs)) {
      const v = valueOf(src);
      if (v.kind !== 'keys') continue;
      const offset = layer ? 0 : attributeOffset(tree, n.id, attr);
      const node: NodeAt = layer ? { layer, node: n.id, attr } : { element: n.id, node: n.id, attr, offset };
      if (bound.get(n)?.has(attr)) continue;
      params.push({
        name: nameOf(node),
        prop: attr,
        label: `${n.id} · ${attr}`,
        type: v.numeric ? 'number' : v.stops.every((s) => COLOR.test(String(s.value))) ? 'color' : 'text',
        value: v.stops[0]!.value,
        keyable: true,
        stops: v.stops.map((s) => ({
          t: s.at + offset,
          v: s.value,
          ...(s.ease !== undefined ? { ease: s.ease } : {}),
        })),
        node,
      });
    }
  return {
    element: path,
    type: 'tsx',
    start: 0,
    end: rootNumber(tree, 'duration', 1),
    fps,
    params,
    keys: keysOf(Object.fromEntries(params.map((x) => [x.name, x.stops!])), fps),
    tsx: path,
  };
}

/** What the row asks of one value's keyframes: set_param's input, times in seconds from the composition's start. */
export type KeyAsk = {
  t?: number;
  ts?: number[];
  value?: unknown;
  to?: number;
  ease?: unknown;
  remove?: boolean;
  split?: boolean;
  fit?: unknown;
};

/** Why a change to a node value's keyframes is not made (preview.tsx_key_refused.<why>). */
export type KeyRefusal = 'not_keyed' | 'no_key' | 'taken' | 'eased_split' | 'bad_value' | 'bad_ease' | 'no_fit';

const frame = (t: number, fps: number) => Math.round(t * fps);
const onFrame = (t: number, fps: number) => +(frame(t, fps) / fps).toFixed(6);
const isEase = (e: unknown): e is Stop['ease'] =>
  typeof e === 'string' || (Array.isArray(e) && e.length === 4 && e.every((n) => typeof n === 'number' && Number.isFinite(n)));

/** One change of a value's keyframes (`src`, its source) on a whole frame at `fps`: the source to write, or why not.
 * - a value at t: the keyframe there takes it, or one is made there (a number in a list of numbers, a text in one of
 *   texts);
 * - t and to: the keyframe moves there, unless another stands there;
 * - t (or ts) and an ease: the curve into that keyframe (a name, a token, or four numbers);
 * - t and remove: the keyframe goes; the last one going leaves the value resting at it (N6: a value with keyframes has
 *   at least one);
 * - t and split: a keyframe where the value already is, the motion unchanged: only on a straight stretch (one whose
 *   keyframe after has no ease), where the value is the straight line's; on an eased stretch it is refused, not
 *   approximated;
 * - fit is not offered for a node value yet, and is refused. */
export function keyEdit(src: string, ask: KeyAsk, fps: number, offset = 0): { src: string } | { refused: KeyRefusal } {
  const v = valueOf(src);
  if (v.kind !== 'keys') return { refused: 'not_keyed' };
  if (offset && (ask.to ?? ask.t ?? offset) < offset) return { refused: 'no_key' };
  const stops = v.stops.map((s) => ({ ...s, at: s.at + offset })).sort((a, b) => a.at - b.at);
  const at = (t: number) => stops.findIndex((s) => frame(s.at, fps) === frame(t, fps));
  const out = (next: Stop[]) => ({
    src: sourceOf({
      kind: 'keys',
      stops: offset ? next.map((s) => ({ ...s, at: s.at - offset })) : next,
      numeric: next.every((s) => typeof s.value === 'number'),
    }),
  });
  if (ask.fit !== undefined) return { refused: 'no_fit' };
  if (ask.ts && ask.ease !== undefined) {
    if (!isEase(ask.ease)) return { refused: 'bad_ease' };
    const is = ask.ts.map(at);
    if (is.some((i) => i < 0)) return { refused: 'no_key' };
    return out(stops.map((s, i) => (is.includes(i) ? { ...s, ease: ask.ease as Stop['ease'] } : s)));
  }
  if (ask.t === undefined) return { refused: 'no_key' };
  const i = at(ask.t);
  if (ask.split) {
    if (i >= 0) return { src };
    if (!v.numeric) return { refused: 'eased_split' };
    const after = stops.findIndex((s) => s.at > ask.t!);
    // the keyframes either side of t: past the last one there is none after
    const a = after < 0 ? stops.at(-1) : stops[after - 1];
    const b = after < 0 ? undefined : stops[after];
    if (b?.ease !== undefined && a) return { refused: 'eased_split' };
    const n = !a
      ? (b!.value as number)
      : !b
        ? (a.value as number)
        : (a.value as number) + (((b.value as number) - (a.value as number)) * (ask.t - a.at)) / (b.at - a.at);
    return out([...stops, { at: onFrame(ask.t, fps), value: +n.toFixed(6) }].sort((x, y) => x.at - y.at));
  }
  if (ask.remove) {
    if (i < 0) return { refused: 'no_key' };
    const rest = stops.filter((_, j) => j !== i);
    if (rest.length) return out(rest);
    const last = stops[i]!.value;
    return {
      src: typeof last === 'number' ? sourceOf({ kind: 'number', n: last }) : JSON.stringify(last),
    };
  }
  if (ask.to !== undefined) {
    if (i < 0) return { refused: 'no_key' };
    const j = at(ask.to);
    if (j === i) return { src };
    if (j >= 0) return { refused: 'taken' };
    return out(stops.map((s, k) => (k === i ? { ...s, at: onFrame(ask.to!, fps) } : s)).sort((x, y) => x.at - y.at));
  }
  if (ask.ease !== undefined) {
    if (i < 0) return { refused: 'no_key' };
    if (!isEase(ask.ease)) return { refused: 'bad_ease' };
    return out(stops.map((s, k) => (k === i ? { ...s, ease: ask.ease as Stop['ease'] } : s)));
  }
  if (ask.value !== undefined) {
    const value = ask.value;
    if (v.numeric ? typeof value !== 'number' || !Number.isFinite(value) : typeof value !== 'string') return { refused: 'bad_value' };
    // narrowed above: a number in a list of numbers, a text in one of texts
    if (i >= 0) return out(stops.map((s, k) => (k === i ? { ...s, value: value as Stop['value'] } : s)));
    return out([...stops, { at: onFrame(ask.t, fps), value: value as Stop['value'] }].sort((x, y) => x.at - y.at));
  }
  return { refused: 'no_key' };
}
