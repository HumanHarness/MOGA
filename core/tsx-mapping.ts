import { bezier } from './core.ts';
import type { MappingCurve } from './mapping-input.ts';
import { controls, rangeOf } from './tool-bindings.ts';
import { instanceAttrs, trackKind, rigControls } from './tsx-inputs.ts';
import { findElement } from './tsx-attr.ts';
import { fpsOf, type TsxTree, type TsxEl } from './tsx-tree.ts';
import { dependencies } from './tsx-dependencies.ts';
import { windowOf } from './tsx-time.ts';
import type { Driver, Mapping, MappingInput, MappingPlan } from './mapping-input.ts';
import { sourceOf, valueOf } from './tsx-values.ts';

export type { Mapping } from './mapping-input.ts';
const id = /^[\w-]+$/;
import { mapSource } from './mapping-input.ts';
import { refused } from './error-code.ts';
export { mapSource };
export function readMap(src: string, tree?: TsxTree): Mapping | null {
  if (Array.from(src.matchAll(/(['"])(.*?)\1/g)).some((match) => /\s/.test(match[2]!))) return null;
  let s = src
    .replace(/\s+/g, '')
    .replaceAll('"', "'")
    .replace(/^\{(?:\(t\)|t)=>/, '')
    .replace(/\}$/, '');
  const direct = /^prop\('([\w-]+)','([\w-]+)'\)$/.exec(s);
  if (direct && src.includes('=>')) {
    const element = direct[1]!,
      attr = direct[2]!;
    const from = tree?.root[0]?.children.find((e) => e.id === element);
    const d = from && (rigControls(from)[attr] ?? tree?.definitions?.[from.tag]?.inputs[attr]);
    const min = d?.min ?? Math.min(0, Number(d?.default) || 0);
    const max = d?.max ?? Math.max(1, Number(d?.default) || 0);
    return { element, attr, min, max, low: min, high: max, clamp: false };
  }
  const original = s;
  let curve: MappingCurve | undefined;
  const wrapper = /^([^*]+\*)ease\(('smooth'|'inQuad'|\[[^\]]+\]),(clamp\(.+\))\)$/.exec(s);
  const step = /^([^*]+\*)\((clamp\(.+\))>=0\.5\?1:0\)$/.exec(s);
  if (wrapper) {
    const name = wrapper[2]!;
    curve = name === "'smooth'" ? 'smooth' : name === "'inQuad'" ? 'quad' : (name.slice(1, -1).split(',').map(Number) as [number, number, number, number]);
    s = wrapper[1]! + wrapper[3]!;
  } else if (step) {
    curve = 'step';
    s = step[1]! + step[2]!;
  }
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
  const m = {
    low: Number(full[1]),
    high: Number(full[2]),
    element: full[4]!,
    attr: full[5]!,
    min: Number(full[6]),
    max: Number(full[7]),
    clamp: !!full[3],
    ...(curve ? { curve } : {}),
  };
  if (curve) {
    try {
      if (
        mapSource(m)
          .replace(/\s+/g, '')
          .replace(/^\{\(t\)=>/, '')
          .slice(0, -1) !== original
      )
        return null;
    } catch {
      return null;
    }
  }
  return m;
}

const retimed = (el: TsxEl) => ['start', 'duration', 'time', 'offset', 'loop', 'speed', 'inPoint'].some((k) => k in el.attrs);
export function drivers(tree: TsxTree) {
  const list: Driver[] = controls(tree).flatMap((c) => {
    const r = rangeOf(c);
    if (c.type !== 'slider' || typeof c.element !== 'string' || typeof c.attr !== 'string' || !r || !id.test(c.element) || !id.test(c.attr)) return [];
    const item = findElement(tree, c.element);
    if (!('el' in item) || item.el.tag !== 'Null' || retimed(item.el) || item.path.length !== 2 || c.attr !== 'value') return [];
    const src = instanceAttrs(item.el, tree)[c.attr];
    if (!src || trackKind(tree, item.el, c.attr, src) !== 'number') return [];
    return [{ element: c.element, attr: c.attr, min: r.min, max: r.max }];
  });
  const fps = fpsOf(tree);
  for (const el of tree.root[0]?.children ?? []) {
    if (!id.test(el.id) || retimed(el)) continue;
    const rig = rigControls(el);
    for (const [attr, src] of Object.entries(instanceAttrs(el, tree))) {
      if (!id.test(attr) || (el.tag === 'Null' && rig[attr]?.type !== 'number')) continue;
      const m = readMap(src, tree);
      if (!m && trackKind(tree, el, attr, src) !== 'number') continue;
      const declared = rig[attr] ?? tree.definitions?.[el.tag]?.inputs?.[attr];
      const v = valueOf(src, fps);
      const values = m ? [m.low, m.high] : v.kind === 'keys' ? v.stops.map((k) => Number(k.value)) : v.kind === 'number' ? [v.n] : [];
      let min = declared?.min ?? 0,
        max = declared?.max ?? 1;
      for (const n of values) {
        if (declared?.min === undefined) min = Math.min(min, n);
        if (declared?.max === undefined) max = Math.max(max, n);
      }
      if (min < max) list.push({ element: el.id, attr, min, max });
    }
  }
  return list;
}
export function mapTargets(tree: TsxTree) {
  const out: { element: string; attr: string; src: string; expected: string | null; map: Mapping | null; locked: boolean }[] = [];
  const visit = (el: TsxEl, path: string) => {
    for (const [attr, src] of Object.entries(instanceAttrs(el, tree))) {
      const map = readMap(src, tree);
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
  const u = m.clamp ? Math.max(0, Math.min(1, f)) : f;
  const c = m.curve;
  const progress = Array.isArray(c) ? bezier(u, c) : c === 'quad' ? u * u : c === 'smooth' ? u * u * (3 - 2 * u) : c === 'step' ? Number(u >= 0.5) : u;
  return m.low + (m.high - m.low) * progress;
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
  if (m.curve && m.curve !== 'linear') throw Error('Keep the nonlinear mapping: converting only endpoints would change the motion');
  const src = instanceAttrs(from.el, tree)[m.attr];
  const v = src ? valueOf(src, fpsOf(tree)) : null;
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
  return sourceOf({
    kind: 'keys',
    numeric: true,
    ...(v.kind === 'keys' && v.frames ? { frames: v.frames } : {}),
    stops: stops.map((s) => ({ ...s, value: mappedValue(m, Number(s.value)) })),
  });
}

/** A proposal, a graph edit and a batch edit all go through the same checks. */
export function planMapping(tree: TsxTree, element: string, input: MappingInput): MappingPlan {
  const found = findElement(tree, element);
  if ('why' in found) throw refused(found);
  const path = found.path.slice(1).join('/');
  const target = mapTargets(tree).find((t) => t.element === path && t.attr === input.attr);
  if (!target || target.locked) throw Error('Keep the original expression or keys. Choose an editable numeric target.');
  const { expected, map: old } = target;
  if (input.expected !== undefined && expected !== input.expected) throw Error('Source changed. Read element_params again.');
  if (input.action === 'keys') {
    if (!old) throw Error('No mapping to convert to keys');
    if (['low', 'high', 'min', 'max', 'driver', 'driverAttr', 'curve', 'clamp'].some((field) => field in input))
      throw Error('Convert the existing mapping before changing keys');
    return { element: path, attr: input.attr, expected, value: independentKeys(tree, path, old), before: old, after: null };
  }
  const attr = input.driverAttr ?? (input.driver === undefined || input.driver === old?.element ? old?.attr : undefined) ?? 'value';
  const driver = drivers(tree).find((d) => d.element === (input.driver ?? old?.element) && d.attr === attr);
  if (!driver) throw Error('Choose a slider or earlier numeric input from drivers');
  const keep = driver.element === old?.element && driver.attr === old.attr ? old : null;
  const choice = input.curve ?? old?.curve ?? 'linear';
  if (Array.isArray(choice) && choice.length !== 4) throw Error('A Bézier curve needs four coordinates');
  const curve: MappingCurve = Array.isArray(choice) ? [choice[0]!, choice[1]!, choice[2]!, choice[3]!] : choice;
  const after: Mapping = {
    element: driver.element,
    attr: driver.attr,
    min: input.min ?? keep?.min ?? driver.min,
    max: input.max ?? keep?.max ?? driver.max,
    low: input.low ?? old?.low ?? 0,
    high: input.high ?? old?.high ?? 1,
    clamp: input.clamp ?? (curve !== 'linear' || (old?.clamp ?? true)),
    ...(curve !== 'linear' ? { curve } : {}),
  };
  const value = mapSource(after);
  checkedMap(tree, path, input.attr, value);
  return { element: path, attr: input.attr, expected, value, before: old, after };
}
