// FR6.3. A declaration can select existing numeric attributes, never create one or overwrite an expression.
import { remap, transforms } from './tool-functions.ts';
import { exactFps } from './rate.ts';
import { elementAt, findElement } from './tsx-attr.ts';
import { metaOf } from './tsx-meta.ts';
import { windowOf } from './tsx-time.ts';
import { formatOf, fpsOf, type TsxTree } from './tsx-tree.ts';
import { valueOf, valueAt, type Stop } from './tsx-values.ts';
import type { Axis } from './tool-mapping.ts';
import { MAX_RECORD_MS } from './tool-recording.ts';

export function controls(tree: TsxTree) {
  const list = metaOf(tree).controls;
  if (!Array.isArray(list) || list.length > 64) return [];
  return list.map((v): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? v : {}));
}

export function rangeOf(c: Record<string, unknown>) {
  const { min, max, step } = c;
  if (
    typeof min === 'number' &&
    typeof max === 'number' &&
    typeof step === 'number' &&
    min >= -1e6 &&
    max <= 1e6 &&
    max > min &&
    step >= 0.000001 &&
    step <= max - min
  )
    return { min, max, step };
  return null;
}

type Track = { element: string; attr: string; tune: string; start: number; stops: Stop[]; frames?: number; hold: boolean; absolute: boolean; base: number };
export type Binding = {
  /** Empty string is the composition. Absent for controls editing node attributes directly. */
  owner?: string;
  linked: boolean;
  fps: number;
  duration: number;
  index: number;
  slider: boolean;
  step: number;
  home: number;
  tune: string;
  tracks: Map<string, Track>;
};
const structural = new Set(['id', 'in', 'of', 'map', 'start', 'duration', 'end', 'fps', 'time', '__proto__', 'constructor', 'prototype']);

/** An element with the window it plays in, or null when it has none its keys can count from. */
function played(tree: TsxTree, element: string) {
  const found = findElement(tree, element);
  if ('why' in found || found.path.length < 2) return null;
  const span = windowOf(tree, found.path);
  if ('why' in span || span.start < 0 || !Number.isFinite(span.start) || !(span.end > span.start)) return null;
  // A retimed container does not have a 1:1 playback clock. Never silently shift its keys.
  for (let k = 2; k < found.path.length; k++) {
    const { attrs } = elementAt(tree, found.path.slice(0, k))!;
    if (attrs.time || attrs.fps || (attrs.speed && attrs.speed !== '{1}') || (attrs.offset && attrs.offset !== '{0}')) return null;
  }
  return { found, span };
}

function destination(tree: TsxTree, element: string) {
  const at = played(tree, element);
  if (!at) return null;
  const { found, span } = at;
  const { el } = found;
  const imported = tree.tops.find((t) => t.id.startsWith('import:') && t.src.match(/^\s*import\s+([\w$]+)/)?.[1] === el.tag);
  const tune = 'why' in findElement(tree, el.id) ? found.path.join('/') : el.id;
  return { el, span, tune, imported, signature: [found.path, el.tag, imported?.src, span] };
}

// Every value of an element counts from its own start (a node's from its layer's): its place, its look and what an
// instance is given alike.
export function attributeOffset(tree: TsxTree, element: string) {
  return played(tree, element)?.span.start ?? 0;
}

export const axisKey = (a: Axis) => (a.element === undefined ? a.attr : a.element + '/' + a.attr);
const allowed = new Set(['input', 'attr', 'by', 'min', 'max', 'element', 'map', 'to']);
const endpoint = (v: unknown): v is number => typeof v === 'number' && Math.abs(v) <= 1e7;

export function numericTarget(path: string, tree: TsxTree, element: string, index: number, c: Record<string, unknown>, from = 0) {
  const slider = c.type === 'slider';
  if ((!slider && c.type !== 'pad') || c.map !== undefined) return null;
  const format = formatOf(tree),
    owner = destination(tree, element);
  if (!owner || !format || !(format.duration > 0)) return null;
  const range = slider && c.attr !== undefined ? rangeOf(c) : null;
  if (c.attr !== undefined && (!range || c.channels !== undefined)) return null;
  let scope: string | undefined;
  if (c.scope !== undefined) {
    if (
      !range ||
      c.attr !== 'value' ||
      owner.el.tag !== 'Null' ||
      owner.el.id !== element ||
      !tree.root[0]?.children.includes(owner.el) ||
      owner.el.attrs.start ||
      owner.el.attrs.duration
    )
      return null;
    if (c.scope === 'composition') scope = '';
    else {
      if (!c.scope || typeof c.scope !== 'object' || !('layer' in c.scope) || typeof c.scope.layer !== 'string') return null;
      const layer = findElement(tree, tree.root[0].id + '/' + c.scope.layer);
      if ('why' in layer || layer.el.tag !== 'Layer' || layer.path.length !== 2) return null;
      scope = layer.el.id;
    }
  }
  const channels: unknown = range ? [{ attr: c.attr, input: 'x' }] : c.channels;
  if (!Array.isArray(channels) || !channels.length || channels.length > 6) return null;
  const tracks = new Map<string, Track>();
  const axes: Axis[] = [];
  const targets = new Map([[element, owner]]);
  let start = Math.max(from, owner.span.start),
    end = owner.span.end;
  for (const ch of channels) {
    if (!ch || typeof ch !== 'object' || Object.keys(ch).some((k) => !allowed.has(k))) return null;
    if (ch.element === undefined || targets.has(ch.element)) continue;
    if (typeof ch.element !== 'string' || !ch.element) return null;
    const dest = destination(tree, ch.element);
    if (!dest) return null;
    targets.set(ch.element, dest);
    start = Math.max(start, dest.span.start);
    end = Math.min(end, dest.span.end);
  }
  const recordMs = Math.min(MAX_RECORD_MS, Math.floor((end - start) * 1000 + 1e-6));
  if (!(recordMs > 0)) return null;
  const seen = new Set<string>();
  const sources: unknown[] = [];
  let home = 0.5,
    linked = false;
  for (const ch of channels) {
    const { attr, input, by, to } = ch;
    const name = ch.element ?? element;
    const { el, span, signature, tune } = targets.get(name)!;
    const identity = JSON.stringify([tune, attr]);
    if (
      typeof attr !== 'string' ||
      !/^(?:[A-Za-z_]\w*:)?[A-Za-z_][\w-]*$/.test(attr) ||
      structural.has(attr) ||
      !Object.hasOwn(el.attrs, attr) ||
      seen.has(identity) ||
      (input !== 'x' && (slider || input !== 'y'))
    )
      return null;
    seen.add(identity);
    sources.push([signature, attr, el.attrs[attr]]);
    const v = valueOf(el.attrs[attr]!, fpsOf(tree));
    if (v.kind !== 'number' && !(v.kind === 'keys' && v.numeric)) return null;
    // Project the common start onto the element's own clock.
    const local = start - span.start;
    const stops = v.kind === 'keys' ? v.stops : [];
    const base = v.kind === 'number' ? v.n : valueAt(stops, local);
    const map = transforms(ch.map);
    if (!endpoint(base) || !map) return null;
    let low: number, high: number;
    if (range) {
      if (base < range.min || base > range.max) return null;
      low = range.min;
      high = range.max;
      home = (base - low) / (high - low);
    } else if (to !== undefined) {
      if (by !== undefined || !Array.isArray(to) || to.length !== 2 || !to.every(endpoint) || to[0] === to[1]) return null;
      low = to[0];
      high = to[1];
    } else {
      if (!Number.isFinite(by) || Math.abs(by) > 1e6 || Math.abs(by) < 1e-5) return null;
      // Anchor relative mappings at the authored value even for an asymmetric response.
      low = base - 2 * by * remap(0.5, map);
      high = low + 2 * by;
    }
    const min = ch.min === undefined ? -1e8 : ch.min,
      max = ch.max === undefined ? 1e8 : ch.max;
    if (!Number.isFinite(min) || !Number.isFinite(max) || max <= min || (to === undefined && (min > base || max < base))) return null;
    const axis: Axis = {
      attr,
      input,
      low,
      high,
      ...(name !== element ? { element: name } : {}),
      ...(map.length ? { map } : {}),
      min: attr === 'opacity' ? Math.max(0, min) : min,
      max: attr === 'opacity' ? Math.min(1, max) : max,
    };
    if (axis.min! >= axis.max!) return null;
    axes.push(axis);
    if (el !== owner.el) linked = true;
    const hold = map.some((op) => typeof op === 'object' && 'threshold' in op);
    tracks.set(axisKey(axis), {
      element: name,
      attr,
      tune,
      start: local,
      stops,
      ...(v.kind === 'keys' && v.frames ? { frames: v.frames } : {}),
      hold,
      absolute: to !== undefined,
      base,
    });
  }
  const fps = exactFps(format.fps >= 1 && format.fps <= 120 ? format.fps : 30);
  const binding: Binding = {
    owner: scope,
    linked,
    fps,
    duration: end - start,
    index,
    slider,
    home,
    step: range ? range.step / (range.max - range.min) : 0.001,
    tune: owner.tune,
    tracks,
  };
  const before = JSON.stringify([path, owner.signature, format, index, c, sources]);
  return { axes, before, relative: !range, start, recordMs, maxMs: Math.min(3000, recordMs), camera: false, orbit: null, binding };
}
