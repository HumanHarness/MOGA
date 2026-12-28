// The keyframes of a composition written in TSX on the play bar's keyframe row (docs/decisions/nodes.md TB8): every
// node value written as a keyframe list is a value of the row, with its chip, its colour and its keyframes, read from
// the file's tree as the element values of an element's tab are read from element_params (param-data.ts Params). What
// the row does to one (set_param's input: a keyframe set, moved, eased, taken away, added where the value already is)
// is worked out here on its keyframe list, into the source write_tsx_nodes writes, or refused with why: nothing is
// silently left out. Pure.
import { inDepth, visibleTransform } from '../../core/layer-depth.ts';
import { pageValuesOf } from '../../core/page-values.ts';
import { attributes } from '../../core/tsx-properties.ts';
export { attributes };
import { windowOf } from '../../core/tsx-time.ts';
import { attributeOffset } from '../../core/tool-bindings.ts';
import { fitKeys, insertKey } from '../../core/tsx-key-motion.ts';
import { trackKind, isDiscrete, keyable, lensPx, resting } from '../../core/tsx-inputs.ts';
import { checkKeyStops, keyClockOffset, keyDomain, resolveKeyAt } from '../../core/keyframe-domain.ts';
import { findElement } from '../../core/tsx-attr.ts';
import { inlineControls, sliderOf } from '../../core/tool-panel.ts';
import { keysOf, SLIDER_RANGES } from '../../core/params.ts';
import { fpsOf, holdsNodes, isNode, lengthOf, type TsxEl, type TsxTree } from '../../core/tsx-tree.ts';
import type { SoundEffectKind } from '../../core/sound-effect.ts';
import type { NodeAt, Param, Params } from '../param-data.ts';
import type { PropertyField } from './preview-layout.ts';
import { sourceOf, textSource, valueOf, type Kind, type Stop } from '../../core/tsx-values.ts';

/** The layers of a file with nodes of their own, wherever they are in it: a video or an image is one once it has effects. */
export function layersOf(els: TsxEl[]): TsxEl[] {
  return els.flatMap((e) => (holdsNodes(e) ? [e, ...layersOf(e.children)] : layersOf(e.children)));
}

/** A number the composition's root writes as a literal (`fps={30}`), else `or`. */
function rootNumber(tree: TsxTree, attr: string, or: number): number {
  const v = Number(tree.root[0]?.attrs[attr]?.replace(/^\{(.*)\}$/s, '$1') ?? '');
  return Number.isFinite(v) && v > 0 ? v : or;
}

// Include the layer when siblings reuse a node id.
export const nameOf = (at: NodeAt) => ('layer' in at ? at.layer + '/' + at.node : at.element) + '/' + at.attr;
/** A slider's step for a span: a power of ten about a hundredth of it, so a few hundred stops cover it. */
const stepOf = (span: number) => 10 ** Math.floor(Math.log10(span / 100));

// Both resting and animated numbers use the same editor. Only an explicit
// slider limits numeric input: a rotation can still be typed past one turn.
export function propertyControl(
  tree: TsxTree | null | undefined,
  element: string,
  tag: string,
  name: string,
  value: Kind,
  range?: Pick<Param, 'min' | 'max' | 'step'>,
) {
  let declared: ReturnType<typeof sliderOf> = null;
  let slider: ReturnType<typeof sliderOf> = null;
  let field: PropertyField = 'wide';
  // a clip's constant speed: its own field with the usual steps, written by set_speed (tsx-field.tsx SpeedField)
  if ((tag === 'Video' || tag === 'Audio') && name === 'speed' && value.kind === 'number')
    return { field: 'wide' as PropertyField, declared, slider, speed: true };
  if (value.kind === 'number' || (value.kind === 'keys' && value.numeric)) {
    declared = tree ? sliderOf(tree, element, name) : null;
    if (declared) slider = declared;
    else if (name === 'opacity' || name === 'rotate' || name === 'scale') slider = SLIDER_RANGES[name];
    else if ((name === 'logStrength' || name === 'cstStrength') && (tag === 'Image' || tag === 'Video')) slider = { min: 0, max: 100, step: 1 };
    else if (name === 'volume' && (tag === 'Audio' || tag === 'Video')) slider = SLIDER_RANGES.volume;
    // a value whose table gives its range (a sound effect's: tsx-keys effectParams)
    else if (range?.min !== undefined && range.max !== undefined)
      slider = { min: range.min, max: range.max, step: range.step ?? stepOf(range.max - range.min) };
    if (!slider) field = 'number';
  } else if (value.kind === 'switch') field = 'boolean';
  else if (value.kind === 'color') field = 'color';
  return { field, declared, slider, speed: false };
}

/** Each element's values as last worked out, with what they were worked out from besides the element itself (`from`). An
 * edit leaves every element it does not change the same object (core/tree-share.ts), so its values stand until one of
 * these changes, and an edit costs the elements it changed, not the film (#1834). For one `named` and one language. */
export type KeptParams = WeakMap<TsxEl, { from: unknown[]; params: Param[] }>;

/** The file's node values with keyframes, as the row's values: a number's, a colour's or a text's, in the file's order.
 * Include resting numbers in the inspector for first-key focus. Expressions and springs remain read-only on the row.
 * `named` says what a person calls an attribute of a tag (attr-labels.ts attrLabel); unset, it is named as written. */
export function tsxParams(
  path: string,
  tree: TsxTree,
  includeResting = false,
  named: (tag: string, attr: string) => string = (_, attr) => attr,
  effects: SoundEffectKind[] | null = null,
  kept: KeptParams = new WeakMap(),
): Params {
  const fps = fpsOf(tree);
  const params: Param[] = [];
  // A parameter exposed by several controls still has just one track. The row uses
  // composition time, including for parameters evaluated inside an imported instance.
  const bound = new Map<TsxEl, Set<string>>();
  for (const { at, title } of inlineControls(path, tree)) {
    const binding = at.binding;
    if (!binding) continue;
    for (const track of binding.tracks.values()) {
      if (!track.stops.length && !includeResting) continue;
      const { attr, element } = track;
      const found = findElement(tree, element);
      if ('why' in found || !visibleTransform(tree, found.el, attr)) continue;
      const attrs = bound.get(found.el) ?? new Set<string>();
      bound.set(found.el, attrs);
      const offset = at.start - track.start;
      const node: NodeAt = { element, node: track.tune, attr, offset };
      const name = found.path.slice(1).join('/') + '/' + attr;
      if (attrs.has(attr)) continue;
      attrs.add(attr);
      params.push({
        name,
        prop: attr,
        label: binding.owner !== undefined ? (title ?? element) : element + ' · ' + named(found.el.tag, attr),
        type: 'number',
        value: track.stops[0]?.value ?? track.base,
        owner: binding.owner,
        keyable: true,
        node,
        stops: track.stops.map((s, i) => ({ t: s.at + offset, v: s.value, ...(s.ease !== undefined || i > 0 ? { ease: s.ease ?? 'linear' } : {}) })),
      });
    }
  }
  // Nodes on a layer share one local clock. Resolve the layer once, even on a large graph.
  const offsets = new Map<string, number>();
  const layers = layersOf(tree.root);
  const rows = new Map<TsxEl, string>();
  for (const n of tree.root[0]?.children ?? []) rows.set(n, '');
  for (const l of layers) {
    const at = findElement(tree, l.id);
    if ('path' in at) {
      const span = windowOf(tree, at.path);
      if ('start' in span) offsets.set(l.id, span.start);
    }
    rows.set(l, '');
    // a video's sound effects are not on it: they are read with every sound's (effectParams)
    for (const n of l.children) if (isNode(l.tag, n)) rows.set(n, l.id);
  }
  for (const [n, layer] of rows) {
    const offset = layer ? (offsets.get(layer) ?? 0) : attributeOffset(tree, n.id);
    const from = [layer, offset, includeResting, inDepth(tree, n), tree.tops, tree.definitions?.[n.tag], pageValuesOf(tree, n), tree.root[0]?.attrs.width, fps];
    let had = kept.get(n);
    if (!had || !had.from.every((v, i) => v === from[i])) kept.set(n, (had = { from, params: elementParams(tree, n, layer, offset, includeResting, named) }));
    const own = bound.get(n);
    for (const x of had.params) if (!own?.has(x.prop)) params.push(x);
  }
  if (effects) params.push(...effectParams(tree, rows.keys(), effects, includeResting, named));
  return {
    element: path,
    type: 'tsx',
    start: 0,
    end: (tree.root[0] && lengthOf(tree.root[0])) || 1,
    fps,
    params,
    keys: keysOf(Object.fromEntries(params.filter((x) => x.stops!.length).map((x) => [x.name, x.stops!])), fps),
    tsx: path,
  };
}

/** One element's own values. What it reads besides the element is what `tsxParams` keeps them by. */
function elementParams(tree: TsxTree, n: TsxEl, layer: string, offset: number, includeResting: boolean, named: (tag: string, attr: string) => string): Param[] {
  const params: Param[] = [];
  const fps = fpsOf(tree);
  for (const [attr, src] of Object.entries(includeResting ? attributes(n, tree) : n.attrs)) {
    if (!visibleTransform(tree, n, attr)) continue;
    const v = valueOf(src, fps);
    const type = trackKind(tree, n, attr, src);
    if (!type || (!includeResting && v.kind !== 'keys')) continue;
    const stopOffset = keyClockOffset(n.tag, attr, offset);
    const domainTag = keyDomain(n.tag, attr).kind !== 'clock' ? { tag: n.tag } : {};
    const node: NodeAt = layer
      ? { layer, node: n.id, attr, ...domainTag, ...(stopOffset ? { offset: stopOffset } : {}) }
      : { element: n.id, node: n.id, attr, ...domainTag, offset: stopOffset };
    const stops = v.kind === 'keys' ? v.stops : [];
    const page = pageValuesOf(tree, n)?.[attr];
    params.push({
      name: nameOf(node),
      prop: attr,
      label: [layer, n.id, page?.label ?? named(n.tag, attr)].filter(Boolean).join(' · '),
      type,
      ...(page?.min !== undefined ? { min: page.min } : {}),
      ...(page?.max !== undefined ? { max: page.max } : {}),
      value: n.tag === 'Camera' && attr === 'lens' && v.kind === 'text' ? lensPx(src, rootNumber(tree, 'width', 1920)) : resting(v)!,
      keyable: keyable(n.tag, attr),
      stops: stops.map((s, i) => ({
        t: s.at + stopOffset,
        v: s.value,
        ...(isDiscrete(type) && !(n.tag === 'Path' && attr === 'd') ? { ease: 'hold' } : s.ease !== undefined || i > 0 ? { ease: s.ease ?? 'linear' } : {}),
      })),
      node,
    });
  }
  return params;
}

/** The values of the elements in `ids` alone, and only their keyframes. */
export function paramsWithin(p: Params, ids: ReadonlySet<string>): Params {
  // an element inside another composition is named by its path of ids
  const inside = (at: NodeAt) => ('layer' in at ? at.layer : at.element).split('/').some((id) => ids.has(id));
  const params = p.params.filter((x) => !x.node || inside(x.node));
  return { ...p, params, keys: keysOf(Object.fromEntries(params.map((x) => [x.name, x.stops ?? []])), p.fps) };
}

/** The values of a sound's effects (docs/decisions/media.md#sound-effects), for each <Audio> and <Video> among `els`:
 * every value each turns, those not written at their defaults (with includeResting), with the range, unit, choices
 * and whether it keys from the effect's table (list_sound_effects). Each is named by its clip's id and its own,
 * `voice/pitchShift/semitones`, as the tab column's rows name it, and written with set_tsx_attr there; keys count
 * from the sound's start. */
export function effectParams(
  tree: TsxTree,
  els: Iterable<TsxEl>,
  effects: SoundEffectKind[],
  includeResting: boolean,
  named: (tag: string, attr: string) => string,
): Param[] {
  const params: Param[] = [];
  const fps = fpsOf(tree);
  for (const clip of els) {
    if (clip.tag !== 'Audio' && clip.tag !== 'Video') continue;
    for (const e of clip.children) {
      const kind = effects.find((k) => k.tag === e.tag);
      if (!kind) continue;
      const element = clip.id + '/' + e.id;
      const offset = attributeOffset(tree, element);
      const values = kind.params.map((d) => ({
        attr: d.id,
        src: e.attrs[d.id] ?? `{${d.defaultValue}}`,
        look: { min: d.minValue, max: d.maxValue, ...(d.type === 'int' ? { step: 1 } : {}), ...(d.units ? { unit: d.units } : {}), keyable: d.keys },
      }));
      const c = kind.choice;
      const all = c ? [...values, { attr: c.id, src: e.attrs[c.id] ?? `"${c.values[0]}"`, look: { options: c.values, keyable: false } }] : values;
      for (const { attr, src, look } of all) {
        const v = valueOf(src, fps);
        if (!includeResting && v.kind !== 'keys') continue;
        const stops = v.kind === 'keys' ? v.stops : [];
        const node: NodeAt = { element, node: element, attr, offset };
        params.push({
          name: nameOf(node),
          prop: attr,
          label: [clip.id, e.id, named(e.tag, attr)].join(' · '),
          type: 'options' in look ? 'choice' : 'number',
          value: resting(v)!,
          ...look,
          keyable: look.keyable && v.kind !== 'source' && v.kind !== 'ref',
          stops: stops.map((s, i) => ({ t: s.at + offset, v: s.value, ...(s.ease !== undefined || i > 0 ? { ease: s.ease ?? 'linear' } : {}) })),
          node,
        });
      }
    }
  }
  return params;
}

// Count stops, including simultaneous ones on different values. Each binding is indexed once.
export function keyCounts(p: Params | null) {
  const counts = new Map<string, number>();
  for (const x of p?.params ?? []) {
    const n = x.stops?.length;
    if (!n || !x.node) continue;
    const parts = x.owner !== undefined ? [x.owner] : x.name.split('/').slice(0, -1);
    for (let i = 1; i <= parts.length; i++) {
      const id = parts.slice(0, i).join('/');
      counts.set(id, (counts.get(id) ?? 0) + n);
    }
  }
  return counts;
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

/** Why a change to a node value's keyframes is not made (preview.tsx_key_refused.<why>, or error.key_life_range). */
export type KeyRefusal = 'not_keyed' | 'no_key' | 'taken' | 'eased_split' | 'bad_value' | 'bad_ease' | 'no_fit' | 'life_range';

const frame = (t: number, fps: number) => Math.round(t * fps);
const onFrame = (t: number, fps: number) => frame(t, fps) / fps + 0;
const localAt = (t: number, offset: number, fps: number) =>
  Math.abs(offset * fps - Math.round(offset * fps)) < 1e-6 ? onFrame(t - offset, fps) : +(t - offset).toFixed(6) + 0;
const isEase = (e: unknown): e is Stop['ease'] =>
  typeof e === 'string' || (Array.isArray(e) && e.length === 4 && e.every((n) => typeof n === 'number' && Number.isFinite(n)));

// Sound effects can get their resting value from the effect table alone.
export function editParamKeys(x: Param, src: string | undefined, ask: KeyAsk, fps: number): ReturnType<typeof keyEdit> {
  if (!x.keyable) return { refused: 'not_keyed' };
  if (ask.ease && ask.ease !== 'hold' && isDiscrete(x.type)) return { refused: 'bad_ease' };
  const offset = x.node?.offset ?? 0;
  const domain = x.node?.tag ? { tag: x.node.tag, attr: x.node.attr } : undefined;
  const v = src === undefined ? undefined : valueOf(src, fps);
  if (src !== undefined && v?.kind === 'keys') return keyEdit(src, ask, fps, offset, domain);
  if (v?.kind === 'source' || v?.kind === 'ref' || ask.t === undefined) return { refused: 'not_keyed' };
  const value = ask.value;
  if (typeof value !== 'string' && typeof value !== 'boolean' && !(typeof value === 'number' && Number.isFinite(value))) return { refused: 'bad_value' };
  const local = domain && !keyDomain(domain.tag, domain.attr).shiftsWithClock ? ask.t : localAt(onFrame(ask.t, fps), offset, fps);
  const resolved = resolveKeyAt(domain?.tag, domain?.attr ?? x.prop, local, fps);
  if (!resolved.ok) return { refused: resolved.refusal.code === 'key/life_range' ? 'life_range' : 'no_key' };
  return { src: sourceOf({ kind: 'keys', numeric: typeof value === 'number', stops: [{ at: resolved.at, value }] }) };
}

/** One change of a value's keyframes (`src`, its source) on a whole frame at `fps`: the source to write, or why not.
 * - a value at t: the keyframe there takes it, or one is made there (a number in a list of numbers, a text in one of
 *   texts);
 * - t and to: the keyframe moves there, unless another stands there;
 * - t (or ts) and an ease: the curve into that keyframe (a name, a token, or four numbers);
 * - t and remove: the keyframe goes; the last one going leaves the value resting at it (N6: a value with keyframes has
 *   at least one);
 * - t and split: a keyframe where the value already is, the motion unchanged (core/tsx-key-motion.ts insertKey); on a
 *   curve that has no exact halves (a spring) it is refused, not approximated;
 * - fit: a run of a number's keyframes replaced by fewer (fitKeys); a run that jumps is refused. */
export function keyEdit(src: string, ask: KeyAsk, fps: number, offset = 0, domain?: { tag?: string; attr: string }): { src: string } | { refused: KeyRefusal } {
  const v = valueOf(src, fps);
  if (v.kind !== 'keys') return { refused: 'not_keyed' };
  const bounded = !!domain && keyDomain(domain.tag, domain.attr).range !== null;
  const geometric = domain?.tag === 'Camera' && domain.attr === 'zoom';
  const stops = v.stops.map((s) => ({ ...s, at: s.at + offset })).sort((a, b) => a.at - b.at);
  const at = (t: number) => stops.findIndex((s) => (bounded ? Math.abs(s.at - t) < 1e-6 : frame(s.at, fps) === frame(t, fps)));
  const out = (next: Stop[]): { src: string } | { refused: KeyRefusal } => {
    const localStops = offset ? next.map((s) => ({ ...s, at: localAt(s.at, offset, fps) })) : next;
    const bad = domain ? checkKeyStops(domain.tag, domain.attr, localStops) : null;
    if (bad) return { refused: bad.code === 'key/life_range' ? 'life_range' : 'no_key' };
    return {
      src: sourceOf({
        ...v,
        stops: localStops,
        numeric: next.every((s) => typeof s.value === 'number'),
      }),
    };
  };
  if (ask.fit !== undefined) {
    const r = geometric ? { why: 'jump' } : fitKeys(stops, fps, ask.fit as Parameters<typeof fitKeys>[2]);
    return 'why' in r ? { refused: 'no_fit' } : out(r.stops);
  }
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
    const next = insertKey(stops, bounded ? ask.t : onFrame(ask.t, fps), geometric);
    return next ? out(next) : { refused: 'eased_split' };
  }
  if (ask.remove) {
    if (i < 0) return { refused: 'no_key' };
    const rest = stops.filter((_, j) => j !== i);
    if (rest.length) return out(rest);
    const last = stops[i]!.value;
    return {
      src:
        typeof last === 'number'
          ? sourceOf({ kind: 'number', n: last })
          : typeof last === 'boolean'
            ? sourceOf({ kind: 'switch', on: last })
            : textSource(last),
    };
  }
  if (ask.to !== undefined) {
    if (i < 0) return { refused: 'no_key' };
    const j = at(ask.to);
    if (j === i) return { src };
    if (j >= 0) return { refused: 'taken' };
    return out(stops.map((s, k) => (k === i ? { ...s, at: bounded ? ask.to! : onFrame(ask.to!, fps) } : s)).sort((x, y) => x.at - y.at));
  }
  if (ask.ease !== undefined) {
    if (i < 0) return { refused: 'no_key' };
    if (!isEase(ask.ease)) return { refused: 'bad_ease' };
    return out(stops.map((s, k) => (k === i ? { ...s, ease: ask.ease as Stop['ease'] } : s)));
  }
  if (ask.value !== undefined) {
    const value = ask.value;
    if (v.numeric ? typeof value !== 'number' || !Number.isFinite(value) : typeof value !== typeof stops[0]?.value) return { refused: 'bad_value' };
    // narrowed above: a number in a list of numbers, a text in one of texts
    if (i >= 0) return out(stops.map((s, k) => (k === i ? { ...s, value: value as Stop['value'] } : s)));
    return out([...stops, { at: bounded ? ask.t : onFrame(ask.t, fps), value: value as Stop['value'] }].sort((x, y) => x.at - y.at));
  }
  return { refused: 'no_key' };
}
