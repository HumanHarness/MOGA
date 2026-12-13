// Where an element is drawn as a turned box, not only the box around it (core/preview-boxes.ts PreviewBox): what the
// Studio's transform box is drawn from (docs/decisions/timeline.md §7.19). Read from the page's own layout and transforms,
// up to the stage, and checked against the box the browser says it covers: when the two differ (a transform this walk
// does not see), the box around it stands in, marked not flat.
import type { Mat, PreviewBox, Pt, Quad } from '../core/preview-boxes.ts';
import type { paintedView } from './host-view.ts';
import { depthOf } from './depth.ts';
import { project } from '../core/depth.ts';

/** How far (frame pixels) the walked box may miss the browser's own before it is not trusted. */
const CHECK = 1.5;

/** An element's map to its offset parent's pixels: its place, then its transform about its origin. */
function ownMap(n: HTMLElement): DOMMatrix {
  const cs = getComputedStyle(n);
  let m = new DOMMatrix().translate(n.offsetLeft, n.offsetTop);
  if (cs.transform && cs.transform !== 'none') {
    const [ox = 0, oy = 0] = cs.transformOrigin.split(' ').map(parseFloat);
    m = m.translate(ox, oy).multiply(new DOMMatrix(cs.transform)).translate(-ox, -oy);
  }
  return m;
}

/** Its parent's perspective, as a map about the parent's perspective origin (identity without one). */
function perspectiveOf(p: HTMLElement): DOMMatrix {
  const cs = getComputedStyle(p);
  const d = parseFloat(cs.perspective);
  if (!(d > 0)) return new DOMMatrix();
  const [ox = 0, oy = 0] = cs.perspectiveOrigin.split(' ').map(parseFloat);
  return new DOMMatrix()
    .translate(ox, oy)
    .multiply(new DOMMatrix([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, -1 / d, 0, 0, 0, 1]))
    .translate(-ox, -oy);
}

const onFrame = (m: DOMMatrix, x: number, y: number): Pt => {
  const p = m.transformPoint(new DOMPoint(x, y));
  return [p.x / p.w, p.y / p.w];
};

/** The element's box as drawn on the frame shown (frame pixels), or null when it is not under the stage. */
export function boxFrame(l: HTMLElement, id: string, view: ReturnType<typeof paintedView>, visible: boolean): PreviewBox | null {
  const own = ownMap(l);
  // what is above it, up to the stage: its offset parents' places and transforms, their perspectives
  let above = new DOMMatrix();
  for (let n: HTMLElement = l; ;) {
    const parent = n.offsetParent as HTMLElement | null;
    if (!parent) return null;
    above = perspectiveOf(parent).multiply(above);
    if (parent.id === 'stage') break;
    above = ownMap(parent).multiply(above);
    n = parent;
  }
  const m = above.multiply(own);
  // the space its x and y are in: in a depth space the camera projects them (core/depth.ts project, a similarity at its z)
  let space = above.translate(l.offsetLeft, l.offsetTop);
  const depth = depthOf.get(l);
  if (depth) {
    const { cam, z, W, H } = depth;
    const o = project(0, 0, z, cam, W, H),
      ex = project(1, 0, z, cam, W, H),
      ey = project(0, 1, z, cam, W, H);
    space = space.multiply(new DOMMatrix([ex.sx - o.sx, ex.sy - o.sy, ey.sx - o.sx, ey.sy - o.sy, o.sx, o.sy]));
  }
  const parent: Mat = [space.a, space.b, space.c, space.d, space.e, space.f];
  const w = l.offsetWidth,
    h = l.offsetHeight;
  const quad: Quad = [onFrame(m, 0, 0), onFrame(m, w, 0), onFrame(m, w, h), onFrame(m, 0, h)];
  const flat = Math.abs(m.m14) + Math.abs(m.m24) + Math.abs(m.m34) < 1e-9;
  // the anchor: where the transform's first translate puts it, in the element's own pixels
  const at = /^translate\(\s*(-?[\d.e+-]+)px\s*,\s*(-?[\d.e+-]+)px\s*\)/.exec(l.style.transform);
  const inv = own.inverse();
  const local = at ? inv.transformPoint(new DOMPoint(Number(at[1]) + l.offsetLeft, Number(at[2]) + l.offsetTop)) : new DOMPoint(w / 2, h / 2);
  const anchorX = local.x / (local.w || 1),
    anchorY = local.y / (local.w || 1);
  // checked against the browser's own box around it
  const r = l.getBoundingClientRect();
  const k = view.scale;
  const seen = { x0: (r.left - view.x) / k, y0: (r.top - view.y) / k, x1: (r.right - view.x) / k, y1: (r.bottom - view.y) / k };
  const xs = quad.map((p) => p[0]),
    ys = quad.map((p) => p[1]);
  const fits =
    Math.abs(Math.min(...xs) - seen.x0) < CHECK &&
    Math.abs(Math.max(...xs) - seen.x1) < CHECK &&
    Math.abs(Math.min(...ys) - seen.y0) < CHECK &&
    Math.abs(Math.max(...ys) - seen.y1) < CHECK;
  if (!fits) {
    const bw = seen.x1 - seen.x0,
      bh = seen.y1 - seen.y0;
    const sx = w ? bw / w : 1,
      sy = h ? bh / h : 1;
    const matrix: Mat = [sx, 0, 0, sy, seen.x0, seen.y0];
    const box: Quad = [
      [seen.x0, seen.y0],
      [seen.x1, seen.y0],
      [seen.x1, seen.y1],
      [seen.x0, seen.y1],
    ];
    return { id, w, h, anchorX, anchorY, matrix, quad: box, parent, flat: false, visible };
  }
  // the affine map through three corners: exact when flat, the best fit under perspective
  const [tl, tr, , bl] = quad;
  const matrix: Mat = [w ? (tr[0] - tl[0]) / w : 1, w ? (tr[1] - tl[1]) / w : 0, h ? (bl[0] - tl[0]) / h : 0, h ? (bl[1] - tl[1]) / h : 1, tl[0], tl[1]];
  return { id, w, h, anchorX, anchorY, matrix, quad, parent, flat, visible };
}
