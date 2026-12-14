import { performanceKeys, type PerformanceInput } from './performance-keys.ts';
import { findElement } from './tsx-attr.ts';
import { formatOf, type TsxTree } from './tsx-tree.ts';

export type ToolPanel = { version: 1; title: string; mapping: 'position' | 'turn'; revision: string };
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
      (mapping === 'position' || mapping === 'turn')
    ) {
      return { version, title: title.trim(), mapping };
    }
  }
  throw Error('Expected one GesturePad with version 1, a short title and mapping position or turn');
}

export function target(path: string, tree: TsxTree, element: string, mapping: ToolPanel['mapping']) {
  const found = findElement(tree, element);
  const format = formatOf(tree);
  if ('why' in found || found.el.tag !== 'Layer' || found.path.length !== 2 || !format || format.width <= 0 || format.height <= 0 || format.duration <= 0)
    return null;
  const { attrs } = found.el;
  const axes =
    mapping === 'position'
      ? ([
          { attr: 'x', low: 0, high: format.width },
          { attr: 'y', low: 0, high: format.height },
        ] as const)
      : ([
          { attr: 'rotate', low: -180, high: 180 },
          { attr: 'scale', low: 2, high: 0.25 },
        ] as const);
  const before = JSON.stringify([path, found.path, format, attrs.start, attrs.end, attrs.duration, ...axes.map((a) => attrs[a.attr])]);
  return { axes, before };
}

export type PadTarget = NonNullable<ReturnType<typeof target>>;
export function preview(at: PadTarget, { x, y }: Sample) {
  const [a, b] = at.axes;
  return { [a.attr]: a.low + x * (a.high - a.low), [b.attr]: b.low + y * (b.high - b.low) };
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
  const takes: PerformanceInput['takes'] = [
    { from: 0, to: last.ms, points: g.points.map((p, i) => ({ ...p, kind: i === 0 ? 'down' : p === last ? 'up' : 'move' })) },
  ];
  return at.axes.map(({ attr, low, high }, i) => ({ element: g.element, attr, value: performanceKeys({ takes, channel: i ? 'y' : 'x', low, high }).value }));
}
