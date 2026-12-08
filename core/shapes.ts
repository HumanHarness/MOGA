// A shape's kind (ellipse, polygon, star) as the SVG path it draws in its w × h box, worked out each frame from values a
// person tunes and keyframes: sides (a polygon's sides, a star's points; whole numbers, so a key steps), inner (a star's
// inner radius, 0–1 of its outer one) and radius (each corner rounded by that many pixels, at most half of either edge).
// A shape with neither kind nor d is a box (fill, radius, stroke); one with d draws d; kind wins over d. The path is
// drawn like any other (runtime/runtime.ts): pathLength 1, so draw / drawStart grow it along its outline.

export const SHAPE_KINDS = ['ellipse', 'polygon', 'star'] as const;
export type ShapeKind = (typeof SHAPE_KINDS)[number];
export const isShapeKind = (v: unknown): v is ShapeKind => typeof v === 'string' && (SHAPE_KINDS as readonly string[]).includes(v);

/** Each kind's resting values: a triangle, a five-pointed star with a classic inner radius, sharp corners. */
export const SHAPE_REST = { sides: { polygon: 3, star: 5 }, inner: 0.45, radius: 0 } as const;

const f = (n: number) => +n.toFixed(2);
const num = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? v : d);

/** The corners of a polygon or star in a w × h box: the first at the top, clockwise, on the ellipse the box holds. */
export function cornersOf(kind: 'polygon' | 'star', w: number, h: number, sides: number, inner: number): [number, number][] {
  const n = kind === 'star' ? Math.max(2, Math.round(sides)) * 2 : Math.max(3, Math.round(sides));
  const rx = w / 2,
    ry = h / 2;
  return Array.from({ length: n }, (_, i) => {
    const a = -Math.PI / 2 + (i * 2 * Math.PI) / n;
    const k = kind === 'star' && i % 2 ? Math.min(1, Math.max(0, inner)) : 1;
    return [rx + rx * k * Math.cos(a), ry + ry * k * Math.sin(a)];
  });
}

/** A closed path through corners, each rounded by r pixels (cut back along both edges, joined by a curve through it). */
export function roundedPath(pts: [number, number][], r: number): string {
  if (r <= 0) return `M${pts.map(([x, y]) => `${f(x)} ${f(y)}`).join(' L')} Z`;
  const n = pts.length;
  const cut = (from: [number, number], to: [number, number], k: number): [number, number] => {
    const d = Math.hypot(to[0] - from[0], to[1] - from[1]) || 1;
    const t = Math.min(k, d / 2) / d;
    return [from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t];
  };
  let d = '';
  for (let i = 0; i < n; i++) {
    const p = pts[i]!,
      prev = pts[(i + n - 1) % n]!,
      next = pts[(i + 1) % n]!;
    const a = cut(p, prev, r),
      b = cut(p, next, r);
    d += `${i ? ' L' : 'M'}${f(a[0])} ${f(a[1])} Q${f(p[0])} ${f(p[1])} ${f(b[0])} ${f(b[1])}`;
  }
  return d + ' Z';
}

/** The path a shape's kind draws in its w × h box, or null when it has no kind. */
export function kindPath(p: Record<string, unknown>, w: number, h: number): string | null {
  if (!isShapeKind(p.kind)) return null;
  if (p.kind === 'ellipse') {
    const rx = f(w / 2),
      ry = f(h / 2);
    return `M0 ${ry} A${rx} ${ry} 0 1 1 ${f(w)} ${ry} A${rx} ${ry} 0 1 1 0 ${ry} Z`;
  }
  const sides = num(p.sides, SHAPE_REST.sides[p.kind]);
  return roundedPath(cornersOf(p.kind, w, h, sides, num(p.inner, SHAPE_REST.inner)), Math.max(0, num(p.radius, 0)));
}

/** What a shape draws as a path: its kind's, else its own d; '' for a box. */
export const pathOf = (p: Record<string, unknown>, w: number, h: number): string => kindPath(p, w, h) ?? String(p.d || '');
/** Whether a shape draws a path (an SVG) rather than a box. */
export const drawsPath = (p: Record<string, unknown>) => isShapeKind(p.kind) || p.d !== undefined;
