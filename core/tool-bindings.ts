// FR6.2. A declaration can select existing numeric attributes, never create one or overwrite an expression.
import { findElement } from './tsx-attr.ts';
import { metaOf } from './tsx-meta.ts';
import { windowOf } from './tsx-time.ts';
import { formatOf, type TsxTree } from './tsx-tree.ts';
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

type Track = { start: number; stops: Stop[] };
export type Binding = { duration: number; index: number; slider: boolean; step: number; home: number; tune: string; tracks: Map<string, Track> };
const structural = new Set(['id', 'in', 'of', 'map', 'start', 'duration', 'end', 'fps', 'time', '__proto__', 'constructor', 'prototype']);
const placement = new Set(['x', 'y', 'z', 'scale', 'scaleX', 'scaleY', 'rotate', 'rotateX', 'rotateY', 'opacity', 'blur', 'anchorX', 'anchorY']);

export function numericTarget(path: string, tree: TsxTree, element: string, index: number, c: Record<string, unknown>) {
  const slider = c.type === 'slider';
  if (!slider && c.type !== 'pad') return null;
  const found = findElement(tree, element),
    format = formatOf(tree);
  if ('why' in found || found.path.length < 2 || !format || !(format.duration > 0)) return null;
  const span = windowOf(tree, found.path);
  if ('why' in span || span.start < 0 || !Number.isFinite(span.start)) return null;
  const recordMs = Math.min(MAX_RECORD_MS, Math.floor((span.end - span.start) * 1000 + 1e-6));
  if (!(recordMs > 0)) return null;
  const { el } = found;
  const imported = tree.tops.find((t) => t.id.startsWith('import:') && t.src.match(/^\s*import\s+([\w$]+)/)?.[1] === el.tag);
  // A retimed container does not have a 1:1 playback clock. Never silently shift its keys.
  let parent = tree.root[0]!;
  for (const id of found.path.slice(1, -1)) {
    parent = parent.children.find((e) => e.id === id)!;
    if (parent.attrs.time || parent.attrs.fps || (parent.attrs.speed && parent.attrs.speed !== '{1}') || (parent.attrs.offset && parent.attrs.offset !== '{0}'))
      return null;
  }
  const range = slider && c.attr !== undefined ? rangeOf(c) : null;
  if (c.attr !== undefined && (!range || c.channels !== undefined)) return null;
  const channels: unknown = range ? [{ attr: c.attr, input: 'x' }] : c.channels;
  if (!Array.isArray(channels) || !channels.length || channels.length > 6) return null;
  const tracks = new Map<string, Track>();
  const axes: Axis[] = [];
  let home = 0.5;
  for (const ch of channels) {
    if (!ch || typeof ch !== 'object') return null;
    const { attr, input, by } = ch;
    if (
      typeof attr !== 'string' ||
      !/^(?:[A-Za-z_]\w*:)?[A-Za-z_][\w-]*$/.test(attr) ||
      structural.has(attr) ||
      !Object.hasOwn(el.attrs, attr) ||
      tracks.has(attr) ||
      (input !== 'x' && (slider || input !== 'y'))
    )
      return null;
    const v = valueOf(el.attrs[attr]!);
    // Placement is read by the parent. Imported parameters are evaluated inside the instance.
    const start = imported && !placement.has(attr) ? 0 : span.start - span.parentStart;
    if (v.kind !== 'number' && !(v.kind === 'keys' && v.numeric)) return null;
    const stops = v.kind === 'keys' ? v.stops : [];
    const base = v.kind === 'number' ? v.n : valueAt(stops, start);
    if (!Number.isFinite(base) || Math.abs(base) > 1e7) return null;
    if (range) {
      if (base < range.min || base > range.max) return null;
      home = (base - range.min) / (range.max - range.min);
      axes.push({ attr, input, low: range.min, high: range.max });
    } else {
      if (!Number.isFinite(by) || Math.abs(by) > 1e6 || Math.abs(by) < 1e-5) return null;
      const min = ch.min ?? -1e8,
        max = ch.max ?? 1e8;
      if (!Number.isFinite(min) || !Number.isFinite(max) || max <= min || min > base || max < base) return null;
      axes.push({
        attr,
        input,
        low: base - by,
        high: base + by,
        min: attr === 'opacity' ? Math.max(0, min) : min,
        max: attr === 'opacity' ? Math.min(1, max) : max,
      });
    }
    tracks.set(attr, { start, stops });
  }
  // The engine reports bare ids for editable spans. Ambiguous ids must go through the path-aware tree preview.
  const tune = 'why' in findElement(tree, el.id) ? found.path.join('/') : el.id;
  const binding: Binding = { duration: span.end - span.start, index, slider, home, step: range ? range.step / (range.max - range.min) : 0.001, tune, tracks };
  const before = JSON.stringify([path, found.path, el.tag, imported?.src, format, span, index, c, axes.map((a) => el.attrs[a.attr])]);
  return { axes, before, relative: !range, start: span.start, recordMs, maxMs: Math.min(3000, recordMs), camera: false, orbit: null, binding };
}
