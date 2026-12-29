import type { Transform } from './tool-functions.ts';
import { valueOf } from './tsx-values.ts';
import { windowOf } from './tsx-time.ts';
import type { TsxEl, TsxTree } from './tsx-tree.ts';

type Channel = { attr: string; input: 'x' | 'y'; by: number };
export type Mapping = 'position' | 'turn' | 'orbit' | 'dolly' | { target: 'Layer' | 'Camera'; channels: Channel[] };
export type Axis = { attr: string; input: 'x' | 'y'; low: number; high: number; min?: number; max?: number; element?: string; map?: Transform[] };
const attrs = { Camera: ['x', 'y', 'z', 'focusDistance', 'roll', 'zoom', 'rotateX', 'rotateY'], Layer: ['x', 'y', 'z', 'rotate', 'scale', 'opacity'] };

export function validMapping(m: unknown): m is Mapping {
  if (m === 'position' || m === 'turn' || m === 'dolly' || m === 'orbit') return true;
  if (!m || typeof m !== 'object' || Object.keys(m).length !== 2) return false;
  const { target, channels } = m as Partial<Exclude<Mapping, string>>;
  if ((target !== 'Camera' && target !== 'Layer') || !Array.isArray(channels) || !channels.length || channels.length > 6) return false;
  const seen = new Set<string>();
  for (const c of channels) {
    if (
      !c ||
      typeof c !== 'object' ||
      Object.keys(c).length !== 3 ||
      !attrs[target].includes(c.attr) ||
      seen.has(c.attr) ||
      (c.input !== 'x' && c.input !== 'y') ||
      !Number.isFinite(c.by) ||
      Math.abs(c.by) > 1e6 ||
      Math.abs(c.by) < 1e-5
    )
      return false;
    seen.add(c.attr);
  }
  return true;
}

export const usesCamera = (m: Mapping) => m === 'orbit' || m === 'dolly' || (typeof m === 'object' && m.target === 'Camera');

// A camera shoots on its container's clock. The last live sibling is the one filming.
export function cameraAt(tree: TsxTree, t: number, timeline?: import('./timeline-edit-rpc.ts').TimelineRows | null) {
  if (timeline?.rows.some((r) => r.tsx?.filming)) {
    const f = Math.round(t * timeline.fps);
    return timeline.rows.find((r) => r.tsx?.filming?.some(([a, b]) => a <= f && f < b))?.id ?? null;
  }
  const root = tree.root[0];
  if (!root) return null;
  for (let i = root.children.length - 1; i >= 0; i--) {
    const c = root.children[i]!;
    if (c.tag !== 'Camera' || c.attrs.off === '{true}' || c.attrs.off === '') continue;
    const span = windowOf(tree, [root.id, c.id]);
    if ('why' in span) return null;
    if (t >= span.start && t < span.end) return c.id;
  }
  return null;
}

function initial(el: TsxEl, attr: string, at: number, fallback: number, fps: number) {
  const src = el.attrs[attr];
  if (src === undefined) return fallback;
  const v = valueOf(src, fps);
  if (v.kind === 'number') return v.n;
  if (v.kind === 'keys' && v.numeric && v.stops[0]!.at >= at) return Number(v.stops[0]!.value);
  return NaN;
}

export function mappedAxes(el: TsxEl, m: Mapping, width: number, height: number, start: number, fps: number): Axis[] | null {
  if (m === 'position')
    return [
      { attr: 'x', input: 'x', low: 0, high: width },
      { attr: 'y', input: 'y', low: 0, high: height },
    ];
  if (m === 'turn')
    return [
      { attr: 'rotate', input: 'x', low: -180, high: 180 },
      { attr: 'scale', input: 'y', low: 2, high: 0.25 },
    ];
  const camera = usesCamera(m);
  const lens = initial(el, 'lens', start, 0, fps);
  if (camera && (!(lens > 0) || lens > 1e6 || valueOf(el.attrs.lens!).kind !== 'number')) return null;
  if (m === 'orbit') return [];
  const channels: Channel[] =
    m === 'dolly'
      ? [
          { attr: 'x', input: 'x', by: width / 4 },
          { attr: 'z', input: 'y', by: lens },
        ]
      : m.channels;
  const axes: Axis[] = [];
  for (const { attr, input, by } of channels) {
    const base = initial(
      el,
      attr,
      camera ? start : 0,
      attr === 'focusDistance' || (camera && attr === 'z') ? lens : ['zoom', 'scale', 'opacity'].includes(attr) ? 1 : 0,
      fps,
    );
    const bounds =
      attr === 'zoom'
        ? { min: 0.001, max: 1000 }
        : attr === 'opacity'
          ? { min: 0, max: 1 }
          : attr === 'focusDistance'
            ? { min: 0.001, max: 1e7 }
            : camera && attr === 'z'
              ? { min: 0.001 }
              : {};
    if (!Number.isFinite(base) || Math.abs(base) > 1e7 || base < (bounds.min ?? -Infinity) || base > (bounds.max ?? Infinity)) return null;
    axes.push({ attr, input, low: base - by, high: base + by, ...bounds });
  }
  return axes;
}

// XZ orbit about the authored target. The engine keeps looking at it. Height and focal length stay fixed.
export function orbitOf(el: TsxEl, start: number, fps: number) {
  const { target, parent, rotateX, rotateY } = el.attrs;
  if (el.attrs.y && valueOf(el.attrs.y).kind !== 'number') return null;
  if (!target || parent || rotateX || rotateY || !target.startsWith('{[')) return null;
  let point: unknown;
  try {
    point = JSON.parse(target.slice(1, -1));
  } catch {
    return null;
  }
  if (!Array.isArray(point) || point.length !== 3 || !point.every((v) => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= 1e7)) return null;
  const [x, y, z] = point as [number, number, number];
  const dx = initial(el, 'x', start, 0, fps) - x,
    dz = initial(el, 'z', start, initial(el, 'lens', start, 0, fps), fps) - z;
  const h = initial(el, 'y', start, 0, fps) - y;
  const radius = Math.hypot(dx, dz);
  if (
    ![radius, h].every(Number.isFinite) ||
    radius < 1 ||
    radius > 4e6 ||
    Math.abs(h) > 4e6 ||
    !Number.isFinite(initial(el, 'focusDistance', start, radius, fps))
  )
    return null;
  return { x, y, z, h, radius, angle: Math.atan2(dx, dz) };
}

export function orbitPose(o: NonNullable<ReturnType<typeof orbitOf>>, p: { x: number; y: number }) {
  const angle = o.angle + (p.x - 0.5) * 2 * Math.PI;
  const radius = o.radius * 2 ** (2 * p.y - 1);
  const round = (n: number) => Number(n.toFixed(6));
  return { x: round(o.x + radius * Math.sin(angle)), z: round(o.z + radius * Math.cos(angle)), focusDistance: round(Math.hypot(radius, o.h)) };
}
