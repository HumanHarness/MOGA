import { sourcesOf, clockPoint, timed, type Sources } from './tool-sources.ts';
import { remap } from './tool-functions.ts';
import { axisKey, controls, numericTarget, rangeOf, type Binding } from './tool-bindings.ts';
import { MAX_RECORD_MS, MAX_RECORD_POINTS, keyIndices, smoothTake, nearestPoint, framePoints, type Sample } from './tool-recording.ts';
import { performanceKeys, type PerformanceInput } from './performance-keys.ts';
import { orbitOf, orbitPose, mappedAxes, usesCamera, validMapping, type Axis, type Mapping } from './tool-mapping.ts';
import { keyAt, sourceOf, stopsOf, type Stop } from './tsx-values.ts';
import { windowOf } from './tsx-time.ts';
import { findElement } from './tsx-attr.ts';
import { formatOf, type TsxTree } from './tsx-tree.ts';

export type ToolPanel = { version: 1; title: string; mapping: Mapping; revision: string };
export type { Sample };
export type Gesture = { revision: string; element: string; before: string; points: Sample[]; recorded?: boolean; control?: number; keyTime?: number };
export const PANEL_FILE = 'tool-panel.json';

export function control(raw: unknown): Omit<ToolPanel, 'revision'> {
  if (raw && typeof raw === 'object') {
    const { version, title, mapping } = raw as Partial<ToolPanel>;
    if (
      Object.keys(raw).length === 3 &&
      version === 1 &&
      typeof title === 'string' &&
      title.trim() &&
      title.length <= 48 &&
      !/[\p{Cc}\p{Cf}]/u.test(title) &&
      validMapping(mapping)
    ) {
      return { version, title: title.trim(), mapping };
    }
  }
  throw Error('Expected one GesturePad with version 1, a short title and a supported mapping (position, turn, orbit, dolly or explicit channels)');
}

export function target(path: string, tree: TsxTree, element: string, mapping: ToolPanel['mapping']) {
  const found = findElement(tree, element);
  const format = formatOf(tree);
  const camera = usesCamera(mapping);
  if (
    'why' in found ||
    found.el.tag !== (camera ? 'Camera' : 'Layer') ||
    found.path.length !== 2 ||
    !format ||
    format.width <= 0 ||
    format.height <= 0 ||
    format.duration <= 0
  )
    return null;
  const span = windowOf(tree, found.path);
  if ('why' in span || span.start < 0 || span.end <= span.start) return null;
  // a take starts where the element does, and its keys count from there, on the element's own clock
  const start = span.start;
  const recordMs = Math.min(MAX_RECORD_MS, Math.floor(1000 * (span.end - span.start) + 1e-6));
  const maxMs = Math.min(3000, recordMs);
  if (maxMs < 1) return null;
  const axes = mappedAxes(found.el, mapping, format.width, format.height, 0, format.fps);
  if (!axes) return null;
  const orbit = mapping === 'orbit' ? orbitOf(found.el, 0, format.fps) : null;
  if (mapping === 'orbit' && !orbit) return null;
  const { attrs } = found.el;
  const cameras = camera ? tree.root[0]!.children.filter((c) => c.tag === 'Camera').map((c) => [c.id, c.attrs.start, c.attrs.duration]) : null;
  const before = JSON.stringify([
    path,
    found.path,
    format,
    attrs.start,
    attrs.end,
    attrs.duration,
    cameras,
    camera ? attrs : null,
    ...axes.map((a) => attrs[a.attr]),
  ]);
  const relative = camera || typeof mapping === 'object';
  return { axes, before, relative, start, maxMs, recordMs, camera, orbit };
}

export type PadTarget = NonNullable<ReturnType<typeof target>> & { sources?: Sources; binding?: Binding; controlIndex?: number };
function sample(axis: Axis, p: Sample) {
  const u = axis.map ? remap(p[axis.input], axis.map) : p[axis.input];
  const value = axis.low + u * (axis.high - axis.low);
  return Math.max(axis.min ?? -Infinity, Math.min(axis.max ?? Infinity, value));
}
export function preview(at: PadTarget, p: Sample): Record<string, number> {
  if (at.orbit) return orbitPose(at.orbit, p);
  return Object.fromEntries(at.axes.map((a) => [axisKey(a), sample(a, p)]));
}

// Group all outputs before sending one stage update, including repeated attr names on different nodes.
export function previewTargets(at: PadTarget, element: string, p: Sample) {
  const values = preview(at, p);
  if (!at.binding) return { [element]: values };
  const result: Record<string, Record<string, number>> = Object.create(null);
  for (const [key, track] of at.binding.tracks) (result[track.tune] ??= {})[track.attr] = values[key]!;
  return result;
}

function mapped(at: PadTarget) {
  return at.binding && (at.binding.owner !== undefined || at.binding.linked || at.sources || at.axes.some((a) => a.map));
}

export function gesturePath(at: PadTarget, raw: Sample[], recorded: boolean) {
  let points = recorded ? smoothTake(raw) : raw;
  const s = at.sources;
  if (recorded && s && timed(s)) {
    // Keep the beat attack and envelope. Only the performed axes need smoothing.
    points = raw.map((p) => clockPoint(s, nearestPoint(points, p.ms), p));
  }
  if (at.binding && mapped(at)) return framePoints(points, at.start, at.binding.fps);
  return !recorded && at.orbit ? arcSamples(points) : points;
}

export function canPull(at: PadTarget) {
  return !!at.orbit || (at.camera && at.axes.some((a) => a.attr === 'z' && a.input === 'y' && a.high > a.low));
}

// A two-second ease in and out, or the camera's available time on a shorter shot.
export function pullBack(at: PadTarget): Sample[] {
  if (!canPull(at)) throw Error('Pull back needs a perspective camera with positive vertical Z travel');
  return easeTo({ x: 0.5, y: 1, ms: Math.min(2000, at.maxMs) });
}

export function easeTo(end: Sample, homeX = 0.5) {
  const ms = end.ms;
  const steps = Math.min(60, ms);
  return Array.from({ length: steps + 1 }, (_, i) => {
    const t = i / steps,
      f = t * t * (3 - 2 * t);
    return { ms: Math.round(ms * t), x: homeX + (end.x - homeX) * f, y: 0.5 + (end.y - 0.5) * f };
  });
}

// Keep the ray from the centre fixed while Shift is held. Only the radius changes.
export function projectPoint(p: Sample, lock?: Sample): Sample {
  const clamp = (n: number) => Math.max(0, Math.min(1, n));
  if (!lock) return { ms: p.ms, x: clamp(p.x), y: clamp(p.y) };
  const dx = lock.x - 0.5,
    dy = lock.y - 0.5;
  if (!dx && !dy) return projectPoint(p);
  const scale = Math.min(0.5 / Math.max(Math.abs(dx), Math.abs(dy)), Math.hypot(p.x - 0.5, p.y - 0.5) / Math.hypot(dx, dy));
  return { ms: p.ms, x: clamp(0.5 + dx * scale), y: clamp(0.5 + dy * scale) };
}

// TSX stores six decimals. A rounded-up switch would otherwise fire one picture late.
export const mappedTime = (time: number) => Math.floor(time * 1e6 + 1e-8) / 1e6;

export function gestureSets(at: PadTarget, g: Gesture) {
  if (g.keyTime !== undefined) {
    const p = g.points[0];
    if (
      !at.binding ||
      g.recorded ||
      !p ||
      g.points.length !== 1 ||
      p.ms !== 0 ||
      ![p.x, p.y].every((n) => Number.isFinite(n) && n >= 0 && n <= 1) ||
      !Number.isFinite(g.keyTime) ||
      g.keyTime < at.start ||
      g.keyTime >= at.start + at.binding.duration
    )
      throw Error('A key needs one position and a playhead within the element');
    const offset = g.keyTime - at.start;
    return Object.entries(preview(at, p)).map(([key, n]) => {
      const track = at.binding!.tracks.get(key)!;
      const time = track.start + offset;
      const stops = keyAt(track.stops, time, n);
      if (mapped(at)) {
        const index = stops.findIndex((stop) => Math.abs(stop.at - +time.toFixed(4)) < 1 / 240);
        stops[index] = { ...stops[index]!, at: mappedTime(time), ...(track.hold ? { ease: 'hold' } : {}) };
      }
      return { element: track.element, attr: track.attr, value: sourceOf({ kind: 'keys', numeric: true, stops, frames: track.frames }) };
    });
  }
  const last = g.points.at(-1);
  if (
    !last ||
    last.ms <= 0 ||
    g.points.length < 2 ||
    g.points.length > (g.recorded ? MAX_RECORD_POINTS : 1024) ||
    g.points[0]?.ms !== 0 ||
    g.points.some(
      (p, i) =>
        !Number.isInteger(p.ms) ||
        p.ms > (g.recorded ? MAX_RECORD_MS : 3000) ||
        (i > 0 && p.ms <= g.points[i - 1]!.ms) ||
        ![p.x, p.y].every((n) => Number.isFinite(n) && n >= 0 && n <= 1),
    )
  )
    throw Error('Use ordered points within the gesture or recording limit');
  if (last.ms > (g.recorded ? at.recordMs : at.maxMs)) throw Error('Stroke exceeds the available shot');
  const centered = (axis: 'x' | 'y') => typeof at.sources?.[axis] === 'object' || g.points[0]![axis] === 0.5;
  if (at.relative && (!centered('x') || !centered('y'))) throw Error('Relative mappings start at the centre');
  const points = gesturePath(at, g.points, !!g.recorded);
  const poses = points.map((p) => preview(at, p));
  const isMapped = mapped(at);
  const indices = g.recorded || isMapped ? keyIndices(points, poses) : null;
  if (g.recorded && poses.every((p) => Object.keys(p).every((k) => p[k] === poses[0]![k]))) throw Error('The recording did not move any mapped parameter');
  const sets = [];
  for (const key of Object.keys(poses[0]!)) {
    const track = at.binding?.tracks.get(key);
    const start = track?.start ?? 0;
    const attr = track?.attr ?? key,
      element = track?.element ?? g.element;
    const values = poses.map((v) => v[key]!);
    const low = Math.min(...values),
      high = Math.max(...values);
    if (at.relative && low === high && !(track && (track.absolute || at.sources) && track.base !== low) && !(isMapped && track?.stops.length)) {
      if (at.orbit) sets.push({ element, attr, value: sourceOf({ kind: 'number', n: low }) });
      continue;
    }
    if (indices) {
      const stops: Stop[] = indices.map((i) => {
        const raw = start + points[i]!.ms / 1000;
        const time = isMapped ? mappedTime(raw) : raw;
        return track?.hold ? { at: time, value: values[i]!, ease: 'hold' } : { at: time, value: values[i]! };
      });
      // Different clips can have different clocks. Keep keys outside the linked take.
      if (track && isMapped) {
        for (const old of track.stops) if (old.at < start - 1e-6 || old.at > start + last.ms / 1000 + 1e-6) stops.push(old);
        stops.sort((a, b) => a.at - b.at);
      }
      sets.push({ element, attr, value: sourceOf({ kind: 'keys', numeric: true, stops, frames: track?.frames }) });
      continue;
    }
    const takes: PerformanceInput['takes'] = [
      {
        from: 0,
        to: last.ms,
        points: points.map((p, i) => {
          const u = high === low ? 0 : (values[i]! - low) / (high - low);
          return { ms: p.ms, x: u, y: 0, kind: i === 0 ? 'down' : p === last ? 'up' : 'move' };
        }),
      },
    ];
    const raw = performanceKeys({ takes, channel: 'x', low, high }).value;
    const value = start ? sourceOf({ kind: 'keys', numeric: true, stops: stopsOf(raw, 30)!.map((k) => ({ ...k, at: k.at + start })) }) : raw;
    sets.push({ element, attr, value });
  }
  if (!sets.length) throw Error('The gesture did not move any mapped parameter');
  return sets;
}

function arcSamples(points: Sample[]) {
  const out = [points[0]!];
  for (const b of points.slice(1)) {
    const a = out.at(-1)!;
    const span = b.ms - a.ms;
    const n = Math.ceil(span / 17);
    for (let i = 1; i < n; i++) {
      const ms = Math.round((span * i) / n),
        t = ms / span;
      out.push({ ms: a.ms + ms, x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
    }
    out.push(b);
  }
  return out;
}

// Presentation hints in a composition are data, checked on read and again at write time.
export function sliderOf(tree: TsxTree, element: string, attr: string) {
  for (const c of controls(tree)) {
    if (c.type !== 'slider' || c.element !== element || c.attr !== attr || c.source !== undefined || c.map !== undefined || c.channels !== undefined) continue;
    const range = rangeOf(c);
    if (range) return range;
  }
  return null;
}

function resolve(path: string, tree: TsxTree, element: string, index: number, c: Record<string, unknown>): PadTarget | null {
  const at = resolveTarget(path, tree, element, index, c);
  if (!at || c.source === undefined) return at;
  const sources = sourcesOf(tree, c.source, !!at.binding?.slider);
  if (!sources) return null;
  if (!at.orbit && at.axes.some((axis) => !sources[axis.input])) return null;
  return { ...at, sources, before: JSON.stringify([at.before, sources]) };
}

function resolveTarget(path: string, tree: TsxTree, element: string, index: number, c: Record<string, unknown>): PadTarget | null {
  if (c.element !== element || c.map !== undefined) return null;
  const mapping = c.type === 'pad' ? { target: 'Camera', channels: c.channels } : c.type;
  if (((c.type === 'pad' && c.source === undefined) || c.type === 'orbit' || c.type === 'dolly') && validMapping(mapping)) {
    const at = target(path, tree, element, mapping);
    if (at) return { ...at, controlIndex: index, before: JSON.stringify([index, mapping, at.before]) };
  }
  const numeric = numericTarget(path, tree, element, index, c);
  return numeric ? { ...numeric, controlIndex: index } : null;
}

export function inlineTarget(path: string, tree: TsxTree, element: string, control?: number) {
  const list = controls(tree);
  for (const [index, c] of list.entries()) {
    if (control !== undefined && index !== control) continue;
    const at = resolve(path, tree, element, index, c);
    if (at) return at;
  }
  return null;
}

export function inlineControls(path: string, tree: TsxTree) {
  return controls(tree).flatMap((c, index) => {
    const element = c.element;
    if (typeof element !== 'string') return [];
    const at = resolve(path, tree, element, index, c);
    if (!at) return [];
    const title = [at.binding?.owner !== undefined ? c.label : undefined, c.title]
      .find((s): s is string => typeof s === 'string' && !!s.trim() && s.length <= 48 && !/[\p{Cc}\p{Cf}]/u.test(s))
      ?.trim();
    return [{ element, at, index, path, title, panel: { revision: 'inline' } }];
  });
}
