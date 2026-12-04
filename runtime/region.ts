// What a circled region holds (runtime/host.ts `hit`): an element counts only when the part of it on the frame lies wholly
// inside what was drawn, a box (the marquee) or a freehand outline (the lasso). An element that only touches the region,
// such as a background that fills the frame, is not in it.

export type Box = { x: number; y: number; w: number; h: number };
/** A lasso: the outline as drawn, in composition pixels, closed from its last point back to its first. */
export type Outline = [number, number][];

/** The part of `b` on a frame `w` × `h`; null when none of it is. */
export function onFrame(b: Box, w: number, h: number): Box | null {
  const x0 = Math.max(0, b.x),
    y0 = Math.max(0, b.y),
    x1 = Math.min(w, b.x + b.w),
    y1 = Math.min(h, b.y + b.h);
  return x1 > x0 && y1 > y0 ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } : null;
}

/** Whether point (x, y) is inside the outline (even-odd: a loop drawn over itself leaves its crossed part out). */
export function insideOutline(x: number, y: number, o: Outline): boolean {
  let inside = false;
  for (let i = 0, j = o.length - 1; i < o.length; j = i++) {
    const [xi, yi] = o[i]!,
      [xj, yj] = o[j]!;
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** Whether segments p1p2 and p3p4 cross (touching ends count). */
function cross(p1: [number, number], p2: [number, number], p3: [number, number], p4: [number, number]) {
  const d = (a: [number, number], b: [number, number], c: [number, number]) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  const d1 = d(p3, p4, p1),
    d2 = d(p3, p4, p2),
    d3 = d(p1, p2, p3),
    d4 = d(p1, p2, p4);
  return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0));
}

/** Whether box `b` lies wholly inside the region: the box `r`, or the outline `o` when there is one. */
export function within(b: Box, r: Box, o?: Outline | null): boolean {
  if (b.x < r.x || b.y < r.y || b.x + b.w > r.x + r.w || b.y + b.h > r.y + r.h) return false;
  if (!o || o.length < 3) return true;
  const c: [number, number][] = [
    [b.x, b.y],
    [b.x + b.w, b.y],
    [b.x + b.w, b.y + b.h],
    [b.x, b.y + b.h],
  ];
  if (!c.every(([x, y]) => insideOutline(x, y, o))) return false;
  // every corner inside and no stretch of the outline cutting across an edge: a bite taken out of the box is outside
  for (let i = 0, j = o.length - 1; i < o.length; j = i++) for (let e = 0; e < 4; e++) if (cross(o[j]!, o[i]!, c[e]!, c[(e + 1) % 4]!)) return false;
  return true;
}

/** The box around an outline. */
export function outlineBox(o: Outline): Box {
  const xs = o.map((p) => p[0]),
    ys = o.map((p) => p[1]);
  const x = Math.min(...xs),
    y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
}
