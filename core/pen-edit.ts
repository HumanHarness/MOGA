import { anchor, segments, type Anchor, type XY } from './pen.ts';
import { apply, type Mat } from './preview-boxes.ts';

// A straight L and a C with both handles collapsed interpolate differently.
type Vertex = Anchor & { line?: boolean };
export type Outline = { points: Vertex[]; closed: boolean; implicit: boolean };
export type Part = keyof Anchor;
const mix = (a: XY, b: XY, t: number): XY => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
const plus = (a: XY, b: XY): XY => [a[0] + b[0], a[1] + b[1]];
const diff = (a: XY, b: XY): XY => [a[0] - b[0], a[1] - b[1]];
export const distance = (a: XY, b: XY) => Math.hypot(...diff(a, b));
const same = (a: XY, b: XY) => distance(a, b) < 1e-7;
export const transform = (a: Anchor, m: Mat): Anchor => ({ point: apply(m, a.point), incoming: apply(m, a.incoming), outgoing: apply(m, a.outgoing) });

/** A single editable contour. Never write back a partial parse of an unsupported path. */
export function readOutline(d: string): Outline | null {
  const tokens = d.match(/[a-zA-Z]|[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?|[^\s,]/g) ?? [];
  const points: Vertex[] = [];
  let i = 0,
    cmd = '',
    previous = '',
    closed = false;
  let q: XY | undefined;
  while (i < tokens.length) {
    if (/^[a-z]$/i.test(tokens[i]!)) cmd = tokens[i++]!;
    const kind = cmd.toUpperCase();
    const last = points.at(-1);
    if (kind === 'Z' && last && i === tokens.length) {
      closed = true;
      break;
    }
    if (!kind || !'MLHVCSQT'.includes(kind) || (kind === 'M') === !!last) return null;
    const p: XY = last?.point ?? [0, 0];
    const base: XY = cmd === kind ? [0, 0] : p;
    const num = () => Number(tokens[i++]);
    const pair = (): XY => plus(base, [num(), num()]);
    let out = p,
      incoming: XY | undefined;
    if (kind === 'C' || kind === 'S') {
      out = kind === 'C' ? pair() : previous === 'C' || previous === 'S' ? mix(last!.incoming, p, 2) : p;
      incoming = pair();
    }
    if (kind === 'Q' || kind === 'T') {
      q = kind === 'Q' ? pair() : q ? mix(q, p, 2) : p;
      out = mix(p, q, 2 / 3);
    } else q = undefined;
    const end: XY = kind === 'H' ? [base[0] + num(), p[1]] : kind === 'V' ? [p[0], base[1] + num()] : pair();
    if (q) incoming = mix(end, q, 2 / 3);
    if (![...end, ...out, ...(incoming ?? [])].every(Number.isFinite)) return null;
    if (last) {
      last.outgoing = out;
      last.line = 'LHV'.includes(kind);
    }
    points.push({ ...anchor(end), incoming: incoming ?? end });
    if (kind === 'M') cmd = cmd === 'M' ? 'L' : 'l';
    previous = kind;
  }
  if (points.length < 2) return null;
  const implicit = closed && !same(points[0]!.point, points.at(-1)!.point);
  if (closed && !implicit) points[0]!.incoming = points.pop()!.incoming;
  return points.length >= 2 ? { points, closed, implicit } : null;
}

export function writeOutline(o: Outline) {
  const pair = ([x, y]: XY) => `${+x.toFixed(8)} ${+y.toFixed(8)}`;
  const curves = segments(o.points, o.closed && !o.implicit);
  return [
    'M' + pair(o.points[0]!.point),
    ...curves.map(([a, b, c, d], i) => (o.points[i]!.line && same(a, b) && same(c, d) ? 'L' + pair(d) : 'C' + [b, c, d].map(pair).join(' '))),
    ...(o.closed ? ['Z'] : []),
  ].join(' ');
}

export const sameStructure = (a: Outline, b: Outline) => a.closed === b.closed && a.implicit === b.implicit && a.points.length === b.points.length;

// Hit testing and splitting must use the same cubic parameter as the engine, even on a straight segment.
function straight(o: Outline, i: number) {
  const a = o.points[i]!,
    b = o.points[(i + 1) % o.points.length]!;
  return (o.implicit && i === o.points.length - 1) || (a.line && same(a.point, a.outgoing) && same(b.incoming, b.point));
}

export function lifted(o: Outline, closing = false) {
  const pts = o.points.map((p) => ({ ...p }));
  segments(pts, o.closed && (!o.implicit || closing)).forEach(([a, , , d], i) => {
    if (straight(o, i)) {
      pts[i]!.outgoing = mix(a, d, 1 / 3);
      pts[(i + 1) % pts.length]!.incoming = mix(a, d, 2 / 3);
    }
  });
  return pts;
}

export function blendOutline(a: Outline, b: Outline, t: number): Outline | null {
  if (!sameStructure(a, b)) return null;
  const right = lifted(b);
  const points = lifted(a).map((p, i): Vertex => {
    const r = right[i]!;
    return { point: mix(p.point, r.point, t), incoming: mix(p.incoming, r.incoming, t), outgoing: mix(p.outgoing, r.outgoing, t) };
  });
  // An L between two line keys remains a corner when dragged at an intermediate frame.
  for (let i = 0; i < points.length - (a.closed && !a.implicit ? 0 : 1); i++) {
    if (!straight(a, i) || !straight(b, i)) continue;
    const p = points[i]!,
      next = points[(i + 1) % points.length]!;
    p.line = true;
    p.outgoing = p.point;
    next.incoming = next.point;
  }
  return {
    ...a,
    points,
  };
}

export function movePart(o: Outline, ids: number[], index: number, part: Part, delta: XY, alt: boolean, shift: boolean): Outline {
  const points = o.points.map((p, i) => {
    if (part === 'point')
      return ids.includes(i) ? { ...p, point: plus(p.point, delta), incoming: plus(p.incoming, delta), outgoing: plus(p.outgoing, delta) } : p;
    if (i !== index) return p;
    const other = part === 'incoming' ? 'outgoing' : 'incoming';
    const v = diff(plus(p[part], delta), p.point);
    const next = anchor(p.point, ...v, false, shift).outgoing;
    const length = distance(next, p.point);
    const linked =
      distance(p[part], p.point) > 0 &&
      distance(p[other], p.point) > 0 &&
      same(mix(p[part], p[other], distance(p[part], p.point) / (distance(p[part], p.point) + distance(p[other], p.point))), p.point);
    return { ...p, [part]: next, [other]: !alt && linked && length ? mix(p.point, next, -distance(p[other], p.point) / length) : p[other] };
  });
  return { ...o, points };
}

export function toggleAnchor(o: Outline, i: number): Outline {
  const points = o.points.slice(),
    p = points[i]!;
  const before = points[i - 1] ?? (o.closed ? points.at(-1)! : p),
    after = points[i + 1] ?? (o.closed ? points[0]! : p);
  const tangent = diff(after.point, before.point);
  const len = Math.hypot(...tangent);
  const smooth = same(p.incoming, p.point) && same(p.outgoing, p.point) && len > 0;
  const handle = (other: Anchor, sign: number) =>
    smooth ? mix(p.point, plus(p.point, tangent), (sign * distance(p.point, other.point)) / (3 * len)) : p.point;
  points[i] = { point: p.point, incoming: handle(before, -1), outgoing: handle(after, 1) };
  return { ...o, points, implicit: o.implicit && same(points[0]!.incoming, points[0]!.point) && same(points.at(-1)!.outgoing, points.at(-1)!.point) };
}

/** Split by de Casteljau so inserting an anchor leaves the curve in place. */
export function splitAt(o: Outline, i: number, t: number): Outline {
  const points = o.points.slice(),
    j = (i + 1) % points.length;
  const a = points[i]!,
    b = points[j]!;
  if (straight(o, i)) {
    points[i] = { ...a, line: true };
    points.splice(i + 1, 0, { ...anchor(mix(a.point, b.point, t)), line: true });
    return { ...o, points };
  }
  const left = mix(a.point, a.outgoing, t),
    mid = mix(a.outgoing, b.incoming, t),
    right = mix(b.incoming, b.point, t);
  const incoming = mix(left, mid, t),
    outgoing = mix(mid, right, t);
  points[i] = { ...a, outgoing: left };
  points[j] = { ...b, incoming: right };
  points.splice(i + 1, 0, { point: mix(incoming, outgoing, t), incoming, outgoing });
  return { ...o, points, implicit: o.implicit && j !== 0 };
}

export function onCurve(points: Anchor[], closed: boolean, p: XY, reach: number) {
  let best = reach,
    hit: { index: number; t: number } | undefined;
  for (const [index, [a, b, c, d]] of segments(points, closed).entries()) {
    const at = (t: number) => mix(mix(mix(a, b, t), mix(b, c, t), t), mix(mix(b, c, t), mix(c, d, t), t), t);
    const steps = Math.min(512, Math.max(12, Math.ceil((distance(a, b) + distance(b, c) + distance(c, d)) / reach)));
    let prev = a;
    for (let k = 1; k <= steps; k++) {
      const next = at(k / steps),
        [x, y] = diff(next, prev),
        [u, v] = diff(p, prev);
      const s = Math.max(0, Math.min(1, (u * x + v * y) / (x * x + y * y || 1)));
      const t = (k - 1 + s) / steps,
        dist = distance(p, at(t));
      if (dist < best) {
        best = dist;
        hit = { index, t };
      }
      prev = next;
    }
  }
  return hit;
}
