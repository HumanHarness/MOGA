import { performanceKeys, type PerformanceInput } from './performance-keys.ts';
import { orbitOf, orbitPose, mappedAxes, usesCamera, validMapping, type Axis, type Mapping } from './tool-mapping.ts';
import { sourceOf, stopsOf } from './tsx-values.ts';
import { windowOf } from './tsx-time.ts';
import { findElement } from './tsx-attr.ts';
import { formatOf, type TsxTree } from './tsx-tree.ts';

export type ToolPanel = { version: 1; title: string; mapping: Mapping; revision: string };
export type Sample = { ms: number; x: number; y: number };
export type Gesture = { revision: string; element: string; before: string; points: Sample[] };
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
  const start = camera ? span.start : 0;
  const maxMs = Math.min(3000, Math.floor(1000 * (span.end - span.start) + 1e-6));
  if (maxMs < 1) return null;
  const axes = mappedAxes(found.el, mapping, format.width, format.height, start);
  if (!axes) return null;
  const orbit = mapping === 'orbit' ? orbitOf(found.el, start) : null;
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
  return { axes, before, relative, start, maxMs, camera, orbit };
}

export type PadTarget = NonNullable<ReturnType<typeof target>>;
function sample(axis: Axis, p: Sample) {
  const value = axis.low + p[axis.input] * (axis.high - axis.low);
  return Math.max(axis.min ?? -Infinity, Math.min(axis.max ?? Infinity, value));
}
export function preview(at: PadTarget, p: Sample): Record<string, number> {
  if (at.orbit) return orbitPose(at.orbit, p);
  return Object.fromEntries(at.axes.map((a) => [a.attr, sample(a, p)]));
}

export function canPull(at: PadTarget) {
  return !!at.orbit || (at.camera && at.axes.some((a) => a.attr === 'z' && a.input === 'y' && a.high > a.low));
}

// A two-second ease in and out, or the camera's available time on a shorter shot.
export function pullBack(at: PadTarget): Sample[] {
  if (!canPull(at)) throw Error('Pull back needs a perspective camera with positive vertical Z travel');
  return easeTo({ x: 0.5, y: 1, ms: Math.min(2000, at.maxMs) });
}

export function easeTo(end: Sample) {
  const ms = end.ms;
  const steps = Math.min(60, ms);
  return Array.from({ length: steps + 1 }, (_, i) => {
    const t = i / steps,
      f = t * t * (3 - 2 * t);
    return { ms: Math.round(ms * t), x: 0.5 + (end.x - 0.5) * f, y: 0.5 + (end.y - 0.5) * f };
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

export function gestureSets(at: PadTarget, g: Gesture) {
  const last = g.points.at(-1);
  if (
    !last ||
    last.ms <= 0 ||
    g.points.length < 2 ||
    g.points.length > 1024 ||
    g.points[0]?.ms !== 0 ||
    g.points.some(
      (p, i) =>
        !Number.isInteger(p.ms) || p.ms > 3000 || (i > 0 && p.ms <= g.points[i - 1]!.ms) || ![p.x, p.y].every((n) => Number.isFinite(n) && n >= 0 && n <= 1),
    )
  )
    throw Error('Record an ordered stroke of up to three seconds');
  if (last.ms > at.maxMs) throw Error('Stroke exceeds the available shot');
  if (at.relative && (g.points[0]!.x !== 0.5 || g.points[0]!.y !== 0.5)) throw Error('Relative mappings start at the centre');
  // Sample sparse orbit input along the arc. Joining two eye positions directly would cut through the subject.
  const points = at.orbit ? arcSamples(g.points) : g.points;
  const poses = points.map((p) => preview(at, p));
  const sets = [];
  for (const attr of Object.keys(poses[0]!)) {
    const values = poses.map((v) => v[attr]!);
    const low = Math.min(...values),
      high = Math.max(...values);
    if (at.relative && low === high) {
      if (at.orbit) sets.push({ element: g.element, attr, value: sourceOf({ kind: 'number', n: low }) });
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
    const value = at.start ? sourceOf({ kind: 'keys', numeric: true, stops: stopsOf(raw)!.map((k) => ({ ...k, at: k.at + at.start })) }) : raw;
    sets.push({ element: g.element, attr, value });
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
