// What a circled region holds, as Figma's marquee picks: an element counts when the part of it on
// the frame touches what was drawn, a box (the marquee) or a freehand outline (the lasso). An element the drag began on
// counts only when the region holds it whole, as Figma leaves a frame the drag starts inside alone: so a background
// under the whole drag, or a large picture behind where it began, is not picked with what is on it.

export type Box = { x: number; y: number; w: number; h: number };
/** The outline as drawn, in composition pixels, from where the drag began, closed from its last point back to its first:
 * a box's four corners, or a lasso. */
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
  const c = corners(b);
  if (!c.every(([x, y]) => insideOutline(x, y, o))) return false;
  // every corner inside and no stretch of the outline cutting across an edge: a bite taken out of the box is outside
  return !edgesCross(c, o);
}

/** Whether box `b` touches the region: the box `r`, or the outline `o` when there is one. */
export function touches(b: Box, r: Box, o?: Outline | null): boolean {
  if (!(b.x <= r.x + r.w && b.x + b.w >= r.x && b.y <= r.y + r.h && b.y + b.h >= r.y)) return false;
  if (!o || o.length < 3) return true;
  const c = corners(b);
  // a corner of the box inside the outline, a point of the outline inside the box, or their edges crossing
  return c.some(([x, y]) => insideOutline(x, y, o)) || o.some(([x, y]) => x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) || edgesCross(c, o);
}

/** Whether the region picks box `b`: it touches it, and holds it whole when the drag began on it (with no outline to
 * say where that was, when it covers the whole region). */
export function picks(b: Box, r: Box, o?: Outline | null): boolean {
  const s = o?.[0];
  const under = s
    ? s[0] >= b.x && s[0] <= b.x + b.w && s[1] >= b.y && s[1] <= b.y + b.h
    : b.x <= r.x && b.y <= r.y && b.x + b.w >= r.x + r.w && b.y + b.h >= r.y + r.h;
  return touches(b, r, o) && (!under || within(b, r, o));
}

/** An element as a stage draws it: its id, the group it is in and its box. */
export type Drawn = { element: string; scene: string; box: Box };

/** What a region holds over the frames asked: the elements it picks (with their boxes, on a single frame), or, when it
 * picks none, the code layers (`codeLayers`) it lies on. A page is one element however much it draws, and a drag on a page
 * that fills the frame begins on it, so it is left alone as a background is; it is still what the person circled. It is
 * said apart from `layers`, so the next drag there circles again instead of moving it. */
export function regionOf(frames: Drawn[][], r: Box, o: Outline | null, on: { codeLayers: readonly string[]; locked: readonly string[] }) {
  const free = frames.flat().filter((d) => !on.locked.includes(d.element));
  const got = free.filter((d) => picks(d.box, r, o));
  const under = got.length ? [] : free.filter((d) => on.codeLayers.includes(d.element) && touches(d.box, r, o));
  const ids = (ds: Drawn[]) => [...new Set(ds.map((d) => d.element))];
  return {
    scene: (got[0] ?? under[0])?.scene ?? '',
    layers: ids(got),
    boxes: frames.length === 1 ? Object.fromEntries(got.map((d) => [d.element, d.box])) : {},
    ...(under.length ? { codeLayers: ids(under) } : {}),
  };
}

const corners = (b: Box): [number, number][] => [
  [b.x, b.y],
  [b.x + b.w, b.y],
  [b.x + b.w, b.y + b.h],
  [b.x, b.y + b.h],
];
function edgesCross(c: [number, number][], o: Outline) {
  for (let i = 0, j = o.length - 1; i < o.length; j = i++) for (let e = 0; e < 4; e++) if (cross(o[j]!, o[i]!, c[e]!, c[(e + 1) % 4]!)) return true;
  return false;
}

/** The box around an outline. */
export function outlineBox(o: Outline): Box {
  const xs = o.map((p) => p[0]),
    ys = o.map((p) => p[1]);
  const x = Math.min(...xs),
    y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
}
