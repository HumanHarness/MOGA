import { controls, rangeOf } from './tool-bindings.ts';
import { instanceAttrs, trackKind } from './tsx-inputs.ts';
import { findElement } from './tsx-attr.ts';
import type { TsxTree, TsxEl } from './tsx-tree.ts';
import { dependencies } from './tsx-dependencies.ts';
import { windowOf } from './tsx-time.ts';
import type { Mapping, MappingInput, MappingPlan } from './mapping-input.ts';
import { sourceOf, valueOf } from './tsx-values.ts';

export type { Mapping } from './mapping-input.ts';
const id = /^[\w-]+$/;
import { mapSource } from './mapping-input.ts';
export { mapSource };
export function readMap(src: string): Mapping | null {
  if (/["'][^"']*\s[^"']*["']/.test(src.replace(/['"]\s*,\s*['"]/g, ','))) return null;
  const s = src
    .replace(/\s+/g, '')
    .replaceAll('"', "'")
    .replace(/^\{(?:\(t\)|t)=>/, '')
    .replace(/\}$/, '');
  const number = String.raw`(-?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?)`;
  const read = String.raw`prop\('([\w-]+)','([\w-]+)'\)`;
  const sample = new RegExp(`^${number}\\+${number}\\*(\\(1-)?${read}(\\))?$`).exec(s);
  if (sample && !!sample[3] === !!sample[6]) {
    const a = Number(sample[1]),
      b = a + Number(sample[2]);
    return { element: sample[4]!, attr: sample[5]!, min: 0, max: 1, low: sample[3] ? b : a, high: sample[3] ? a : b, clamp: false };
  }
  const full = new RegExp(String.raw`^${number}\+\(${number}-\(\1\)\)\*(clamp\()?\(\(${read}-\(${number}\)\)\/\(${number}-\(\6\)\)\)(,0,1\))?$`).exec(s);
  if (!full || !!full[3] !== !!full[8]) return null;
  return { low: Number(full[1]), high: Number(full[2]), clamp: !!full[3], element: full[4]!, attr: full[5]!, min: Number(full[6]), max: Number(full[7]) };
}

export function drivers(tree: TsxTree) {
  return controls(tree).flatMap((c) => {
    const r = rangeOf(c);
    if (c.type !== 'slider' || typeof c.element !== 'string' || typeof c.attr !== 'string' || !r || !id.test(c.element) || !id.test(c.attr)) return [];
    const item = findElement(tree, c.element);
    if (!('el' in item) || item.el.tag !== 'Null' || item.path.length !== 2 || c.attr !== 'value') return [];
    const src = instanceAttrs(item.el, tree)[c.attr];
    if (!src || trackKind(tree, item.el, c.attr, src) !== 'number') return [];
    return [{ element: c.element, attr: c.attr, min: r.min, max: r.max }];
  });
}
export function mapTargets(tree: TsxTree) {
  const out: { element: string; attr: string; src: string; expected: string | null; map: Mapping | null; locked: boolean }[] = [];
  const visit = (el: TsxEl, path: string) => {
    for (const [attr, src] of Object.entries(instanceAttrs(el, tree))) {
      const map = readMap(src);
      const v = valueOf(src);
      if (!map && trackKind(tree, el, attr, src) !== 'number' && !(v.kind === 'source' && src.includes('=>'))) continue;
      out.push({ element: path, attr, src, expected: el.attrs[attr] ?? null, map, locked: !map && v.kind !== 'number' });
    }
    for (const c of el.children) visit(c, path + '/' + c.id);
  };
  for (const el of tree.root[0]?.children ?? []) visit(el, el.id);
  return out;
}

export function earlier(tree: TsxTree, driver: string, target: string) {
  const roots = tree.root[0]?.children ?? [];
  const index = roots.findIndex((e) => e.id === driver);
  return index >= 0 && index < roots.findIndex((e) => e.id === target.split('/')[0]);
}
export function checkedMap(tree: TsxTree, element: string, attr: string, value: string | null) {
  const t = mapTargets(tree).find((t) => t.element === element && t.attr === attr);
  if (!t || t.locked || !value) throw Error('Keep the original expression or keys');
  if (t.map && valueOf(value).kind === 'number') return;
  const m = readMap(value);
  if (!m || mapSource(m) !== value || !drivers(tree).some((d) => d.element === m.element && d.attr === m.attr)) throw Error('Unknown control or mapping');
  if (!earlier(tree, m.element, element)) throw Error('Place the control before its target');
  const reachable = new Set([element.split('/')[0]!]);
  const { edges } = dependencies(tree);
  for (const layer of reachable) for (const e of edges) if (e.from.layer === layer) reachable.add(e.to.layer);
  if (reachable.has(m.element)) throw Error('Control cycle');
}

export function mappedValue(m: Mapping, n: number) {
  const f = (n - m.min) / (m.max - m.min);
  return m.low + (m.high - m.low) * (m.clamp ? Math.max(0, Math.min(1, f)) : f);
}

export function protectDriven(src: string | undefined, attr: string) {
  if (!src) return;
  const v = valueOf(src);
  if (v.kind === 'source' && /=>|\bprop\s*\(/.test(src))
    throw Error(attr + ' is driven by an expression. Read element_params and use mapping to change its range or convert to keys.');
}

function independentKeys(tree: TsxTree, target: string, m: Mapping) {
  const from = findElement(tree, m.element),
    to = findElement(tree, target);
  if ('why' in from || 'why' in to) throw Error('Mapping endpoint missing');
  const src = from.el.attrs[m.attr];
  const v = src ? valueOf(src) : null;
  if (!v || !(v.kind === 'number' || (v.kind === 'keys' && v.numeric))) throw Error('Expected a numeric control');
  const ends = [from, to].map((e) => windowOf(tree, e.path));
  if (
    ends.some((w) => 'why' in w || w.start !== 0) ||
    [from, to].some((e) =>
      e.path.slice(1).some((_, i) => {
        const item = findElement(tree, e.path.slice(0, i + 2).join('/'));
        return 'el' in item && ['time', 'speed', 'loop', 'inPoint'].some((a) => a in item.el.attrs);
      }),
    )
  )
    throw Error('Keep the mapping: independent keys need the same unretimed clock');
  const stops = v.kind === 'number' ? [{ at: 0, value: v.n }] : v.stops;
  if (
    stops.some(
      (s) =>
        typeof s.value !== 'number' ||
        (m.clamp && (s.value < m.min || s.value > m.max || (s.ease !== undefined && !['linear', 'hold'].includes(String(s.ease))))),
    )
  )
    throw Error('Keep the mapping: clipping the curve may change its motion');
  return sourceOf({ kind: 'keys', numeric: true, stops: stops.map((s) => ({ ...s, value: mappedValue(m, Number(s.value)) })) });
}

/** A proposal, a graph edit and a batch edit all go through the same checks. */
export function planMapping(tree: TsxTree, element: string, input: MappingInput): MappingPlan {
  const found = findElement(tree, element);
  if ('why' in found) throw Error(found.why);
  const path = found.path.slice(1).join('/');
  const target = mapTargets(tree).find((t) => t.element === path && t.attr === input.attr);
  if (!target || target.locked) throw Error('Keep the original expression or keys. Choose an editable numeric target.');
  const { expected, map: old } = target;
  if (input.expected !== undefined && expected !== input.expected) throw Error('Source changed. Read element_params again.');
  if (input.action === 'keys') {
    if (!old) throw Error('No mapping to convert to keys');
    if (['low', 'high', 'min', 'max', 'driver', 'clamp'].some((field) => field in input)) throw Error('Convert the existing mapping before changing keys');
    return { element: path, attr: input.attr, expected, value: independentKeys(tree, path, old), before: old, after: null };
  }
  const driver = drivers(tree).find((d) => d.element === (input.driver ?? old?.element));
  if (!driver) throw Error('Choose a declared Null slider from drivers');
  const keep = driver.element === old?.element ? old : null;
  const after: Mapping = {
    element: driver.element,
    attr: driver.attr,
    min: input.min ?? keep?.min ?? driver.min,
    max: input.max ?? keep?.max ?? driver.max,
    low: input.low ?? old?.low ?? 0,
    high: input.high ?? old?.high ?? 1,
    clamp: input.clamp ?? old?.clamp ?? true,
  };
  const value = mapSource(after);
  checkedMap(tree, path, input.attr, value);
  return { element: path, attr: input.attr, expected, value, before: old, after };
}
