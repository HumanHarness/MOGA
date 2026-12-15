import { controls, rangeOf } from './tool-bindings.ts';
import { instanceAttrs, trackKind } from './tsx-inputs.ts';
import { findElement } from './tsx-attr.ts';
import type { TsxTree, TsxEl } from './tsx-tree.ts';
import { dependencies } from './tsx-dependencies.ts';
import { valueOf } from './tsx-values.ts';

export type Mapping = { element: string; attr: string; min: number; max: number; low: number; high: number; clamp: boolean };
const id = /^[\w-]+$/;
export function mapSource(m: Mapping) {
  if (!id.test(m.element) || !id.test(m.attr) || ![m.min, m.max, m.low, m.high].every(Number.isFinite) || m.min >= m.max) throw Error('Invalid range');
  const read = `prop('${m.element}', '${m.attr}')`;
  const fraction = `((${read} - (${m.min})) / (${m.max} - (${m.min})))`;
  return `{(t) => ${m.low} + (${m.high} - (${m.low})) * ${m.clamp ? 'clamp(' + fraction + ', 0, 1)' : fraction}}`;
}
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
