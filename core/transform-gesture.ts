// The transform box's gestures on the frame (docs/decisions/timeline.md §7.19), as After Effects' selection tool has them: a
// drag on an element moves it, on a corner handle scales it (Shift: freely), on a side handle stretches it, just outside
// a corner or on the turn handle above the box turns it, on the anchor with ⌘ or Ctrl held
// (one element) moves the anchor alone. Several picked elements share one box and change around its centre. Pure: frame pixels in, the
// change transform_elements writes and the boxes as they will be drawn out, whichever renderer drew them.
import { apply, boundsOf, inQuad, invert, multiply, quadOf, type Mat, type PreviewBox, type Pt, type Quad } from './preview-boxes.ts';

export type Grab = { kind: 'move' } | { kind: 'scale'; hx: number; hy: number } | { kind: 'rotate' } | { kind: 'anchor' };
/** shift and alt as each gesture reads them; snap: whether a move snaps (the magnet, flipped while ⌘ or Ctrl is held),
 * on when left out. */
export type Keys = { shift?: boolean; alt?: boolean; snap?: boolean };
/** What a drag changes, as transform_elements takes it. */
export type Change = {
  move?: { x: number; y: number };
  scale?: number;
  /** factors along each element's own x and y (its scaleX and scaleY) */
  stretch?: { x?: number; y?: number };
  rotate?: number;
  pivot?: { x: number; y: number };
  anchor?: { x: number; y: number };
  /** By element: its own move, scale, stretch and pivot, in place of the shared ones (fitting each picked element to
   * the frame changes each by its own size). */
  each?: Record<string, Omit<Change, 'each' | 'anchor'>>;
};
/** A line the move snapped to: x = at (a vertical line) or y = at. */
export type Guide = { axis: 'x' | 'y'; at: number };

const dist = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/** Turning snaps to this many degrees with Shift. */
export const TURN_STEP = 15;
/** How far outside a corner a drag still turns, in handle sizes. */
const TURN_REACH = 3;

/** The box the handles go on: the one element's own, or around all of several. */
export function handleBox(boxes: readonly PreviewBox[]): PreviewBox {
  if (boxes.length === 1) return boxes[0]!;
  const { x0, y0, x1, y1 } = boundsOf(boxes.map((b) => b.quad));
  const w = x1 - x0,
    h = y1 - y0;
  const matrix: Mat = [1, 0, 0, 1, x0, y0];
  return { id: '', w, h, anchorX: w / 2, anchorY: h / 2, matrix, quad: quadOf(matrix, w, h), parent: [1, 0, 0, 1, 0, 0], flat: true, visible: true };
}

/** The eight scale handles: (hx, hy) of −1, 0, 1 across and down the box, and where each is on the frame. One closer
 * to the box's middle than twice tol is left out (a thin line of text keeps its corners and side handles, and a drag
 * on it still moves it), as Figma does. */
export function handles(b: PreviewBox, tol = 0): { hx: number; hy: number; at: Pt }[] {
  const out: { hx: number; hy: number; at: Pt }[] = [];
  const mid = onBox(b, [b.w / 2, b.h / 2]);
  for (const hy of [-1, 0, 1])
    for (const hx of [-1, 0, 1]) {
      const at = onBox(b, [(b.w * (hx + 1)) / 2, (b.h * (hy + 1)) / 2]);
      if ((hx || hy) && dist(at, mid) >= 2 * tol) out.push({ hx, hy, at });
    }
  return out;
}

/** A local point of the box on the frame: through its quad (exact also under perspective, bilinear between corners). */
function onBox(b: PreviewBox, [x, y]: Pt): Pt {
  const u = b.w ? x / b.w : 0,
    v = b.h ? y / b.h : 0;
  const [tl, tr, br, bl] = b.quad;
  const top: Pt = [tl[0] + (tr[0] - tl[0]) * u, tl[1] + (tr[1] - tl[1]) * u];
  const bottom: Pt = [bl[0] + (br[0] - bl[0]) * u, bl[1] + (br[1] - bl[1]) * u];
  return [top[0] + (bottom[0] - top[0]) * v, top[1] + (bottom[1] - top[1]) * v];
}

export const anchorAt = (b: PreviewBox): Pt => onBox(b, [b.anchorX, b.anchorY]);

/** The turn handle, `stem` frame pixels out from the middle of the box's top edge, square to it (it turns with the
 * box), as Figma and Keynote put it: the way to turn that shows, beside the ring just outside a corner. */
export function turnHandle(b: PreviewBox, stem: number): { from: Pt; at: Pt } {
  const from = onBox(b, [b.w / 2, 0]);
  const [tl, tr] = b.quad;
  const len = dist(tl, tr) || 1;
  // square to the top edge, away from the box (its quad runs clockwise on screen)
  const out: Pt = [(tr[1] - tl[1]) / len, -(tr[0] - tl[0]) / len];
  return { from, at: [from[0] + out[0] * stem, from[1] + out[1] * stem] };
}

/** What a press at p takes hold of, nearest first: with `pan` held (⌘ or Ctrl, After Effects' Pan Behind), the anchor
 * (one element); the turn handle `stem` out (none at 0); a handle; the body; the ring just outside a corner. tol: a
 * handle's reach in frame pixels. */
export function grab(boxes: readonly PreviewBox[], p: Pt, tol: number, pan = false, stem = 0): Grab | null {
  if (!boxes.length) return null;
  const b = handleBox(boxes);
  if (pan && boxes.length === 1 && dist(anchorAt(b), p) <= tol) return { kind: 'anchor' };
  if (stem > 0 && dist(turnHandle(b, stem).at, p) <= tol) return { kind: 'rotate' };
  const near = handles(b, tol)
    .map((h) => ({ h, d: dist(h.at, p) }))
    .sort((x, y) => x.d - y.d)[0];
  if (near && near.d <= tol) return { kind: 'scale', hx: near.h.hx, hy: near.h.hy };
  if (inQuad(b.quad, p) || boxes.some((x) => inQuad(x.quad, p))) return { kind: 'move' };
  if (b.quad.some((c) => dist(c, p) <= tol * TURN_REACH)) return { kind: 'rotate' };
  return null;
}

/** The frame-space map a change makes: T(move) · T(pivot) · R · S · T(−pivot). */
function frameMap(c: Change, pivot: Pt): Mat {
  const s = c.scale ?? 1,
    r = ((c.rotate ?? 0) * Math.PI) / 180;
  const cos = Math.cos(r) * s,
    sin = Math.sin(r) * s;
  const [px, py] = pivot;
  return [cos, sin, -sin, cos, px - cos * px + sin * py + (c.move?.x ?? 0), py - sin * px - cos * py + (c.move?.y ?? 0)];
}

/** The boxes as they will be drawn once the change is written: what the overlay draws while dragging. */
export function changed(boxes: readonly PreviewBox[], c: Change): PreviewBox[] {
  return boxes.map((b) => {
    if (c.each?.[b.id]) return changed([b], c.each[b.id]!)[0]!;
    if (c.anchor) return { ...b, anchorX: c.anchor.x, anchorY: c.anchor.y };
    const pivot: Pt = c.pivot ? [c.pivot.x, c.pivot.y] : apply(b.matrix, [b.anchorX, b.anchorY]);
    // a stretch is along its own axes, about the pivot as it is in its own pixels
    const own = c.stretch ? apply(invert(b.matrix) ?? [1, 0, 0, 1, 0, 0], pivot) : null;
    const [kx, ky] = [c.stretch?.x ?? 1, c.stretch?.y ?? 1];
    const stretched = own ? multiply(b.matrix, [kx, 0, 0, ky, own[0] * (1 - kx), own[1] * (1 - ky)]) : b.matrix;
    const m = multiply(frameMap(c, pivot), stretched);
    return { ...b, matrix: m, quad: quadOf(m, b.w, b.h) };
  });
}

/** An element's placement as its box now says (flat boxes only), in the space its x and y are in: what the stage draws
 * while a drag is not yet written. Its scale is its box's width's, and scaleY what its height has on top. */
export function placementOf(b: PreviewBox): {
  x: number;
  y: number;
  scale: number;
  scaleX: number;
  scaleY: number;
  rotate: number;
  anchorX: number;
  anchorY: number;
} {
  const m = multiply(invert(b.parent) ?? [1, 0, 0, 1, 0, 0], b.matrix);
  const [x, y] = apply(m, [b.anchorX, b.anchorY]);
  const [sx, sy] = [Math.hypot(m[0], m[1]), Math.hypot(m[2], m[3])];
  return { x, y, scale: sx, scaleX: 1, scaleY: sx ? sy / sx : 1, rotate: (Math.atan2(m[1], m[0]) * 180) / Math.PI, anchorX: b.anchorX, anchorY: b.anchorY };
}

/** Snaps the moved boxes' edges and centres to the frame's and to the other elements' (within tol): the change in x and
 * y it adds, and the lines it snapped to. */
function snapMove(moving: readonly Quad[], others: readonly Quad[], frame: { w: number; h: number }, d: Pt, tol: number): { d: Pt; guides: Guide[] } {
  const m = boundsOf(moving);
  const lines = (a: number, b: number) => [a, (a + b) / 2, b];
  const targets = { x: [0, frame.w / 2, frame.w], y: [0, frame.h / 2, frame.h] };
  for (const q of others) {
    const o = boundsOf([q]);
    targets.x.push(...lines(o.x0, o.x1));
    targets.y.push(...lines(o.y0, o.y1));
  }
  const guides: Guide[] = [];
  const out: Pt = [...d];
  for (const [axis, k] of [
    ['x', 0],
    ['y', 1],
  ] as const) {
    const own = axis === 'x' ? lines(m.x0 + d[0], m.x1 + d[0]) : lines(m.y0 + d[1], m.y1 + d[1]);
    let best: { off: number; at: number } | null = null;
    for (const a of own)
      for (const t of targets[axis]) if (Math.abs(t - a) <= tol && (!best || Math.abs(t - a) < Math.abs(best.off))) best = { off: t - a, at: t };
    if (best) {
      out[k] += best.off;
      guides.push({ axis, at: best.at });
    }
  }
  return { d: out, guides };
}

/** The move that puts the boxes' bounds in the middle of the frame, across (`x`), down (`y`) or both, as After Effects'
 * Center In View and Figma's align to the frame do: the box as drawn, so a turned or scaled element lands centred as
 * seen. */
export function centreMove(boxes: readonly PreviewBox[], frame: { w: number; h: number }, axis: 'x' | 'y' | 'both' = 'both'): Change {
  const b = boundsOf(boxes.map((x) => x.quad));
  const dx = axis === 'y' ? 0 : frame.w / 2 - (b.x0 + b.x1) / 2;
  const dy = axis === 'x' ? 0 : frame.h / 2 - (b.y0 + b.y1) / 2;
  return { move: { x: dx, y: dy } };
}

/**
 * A drag from `from` to `to` with what it took hold of: the change to write, and the snap lines to show. others: the
 * boxes of the elements not picked (for snapping a move); frame: its size; tol: a handle's reach in frame pixels.
 */
export function dragTo(
  boxes: readonly PreviewBox[],
  g: Grab,
  from: Pt,
  to: Pt,
  keys: Keys,
  others: readonly Quad[],
  frame: { w: number; h: number },
  tol: number,
): { change: Change; guides: Guide[] } {
  const b = handleBox(boxes);
  if (g.kind === 'move') {
    let d: Pt = [to[0] - from[0], to[1] - from[1]];
    // Shift keeps to the axis moved along more
    if (keys.shift) d = Math.abs(d[0]) >= Math.abs(d[1]) ? [d[0], 0] : [0, d[1]];
    const s =
      keys.snap === false
        ? { d: [...d] as Pt, guides: [] as Guide[] }
        : snapMove(
            boxes.map((x) => x.quad),
            others,
            frame,
            d,
            tol,
          );
    if (keys.shift) s.d = d[1] === 0 ? [s.d[0], 0] : [0, s.d[1]];
    return { change: { move: { x: s.d[0], y: s.d[1] } }, guides: s.guides.filter((x) => !keys.shift || (x.axis === 'x') === (d[1] === 0)) };
  }
  if (g.kind === 'anchor') {
    const inv = invert(b.matrix);
    if (!inv) return { change: {}, guides: [] };
    // it snaps to the handles and the centre of its box
    const spots: Pt[] = [[b.w / 2, b.h / 2], ...handles(b).map((h): Pt => [(b.w * (h.hx + 1)) / 2, (b.h * (h.hy + 1)) / 2])];
    const spot = spots.find((s) => dist(onBox(b, s), to) <= tol);
    const [x, y] = spot ?? apply(inv, to);
    return { change: { anchor: { x, y } }, guides: [] };
  }
  const centre = onBox(b, [b.w / 2, b.h / 2]);
  if (g.kind === 'rotate') {
    // one element turns around its anchor, several around their box's centre
    const p = boxes.length === 1 ? anchorAt(b) : centre;
    const angle = (q: Pt) => (Math.atan2(q[1] - p[1], q[0] - p[0]) * 180) / Math.PI;
    let turn = angle(to) - angle(from);
    turn = ((((turn + 180) % 360) + 360) % 360) - 180;
    if (keys.shift) {
      const now = boxes.length === 1 ? placementOf(b).rotate : 0;
      turn = Math.round((now + turn) / TURN_STEP) * TURN_STEP - now;
    }
    return { change: { rotate: turn, pivot: { x: p[0], y: p[1] } }, guides: [] };
  }
  // a handle scales from the one across from it (Alt: from the centre): a corner keeps the proportions (scale), with
  // Shift it scales each axis freely, a side stretches its own axis (scaleX or scaleY)
  const inv = invert(b.matrix);
  if (!inv) return { change: {}, guides: [] };
  const h: Pt = [(b.w * (g.hx + 1)) / 2, (b.h * (g.hy + 1)) / 2];
  const fixed: Pt = keys.alt ? [b.w / 2, b.h / 2] : [(b.w * (1 - g.hx)) / 2, (b.h * (1 - g.hy)) / 2];
  const lp = apply(inv, to);
  const v: Pt = [h[0] - fixed[0], h[1] - fixed[1]];
  const p = apply(b.matrix, fixed);
  const pivot = { x: p[0], y: p[1] };
  const along = (k: 0 | 1) => (v[k] ? Math.max(0.01, (lp[k] - fixed[k]) / v[k]) : 1);
  if (!g.hx || !g.hy) return { change: { stretch: g.hx ? { x: along(0) } : { y: along(1) }, pivot }, guides: [] };
  if (keys.shift) return { change: { stretch: { x: along(0), y: along(1) }, pivot }, guides: [] };
  const len = v[0] * v[0] + v[1] * v[1];
  const s = len ? Math.max(0.01, ((lp[0] - fixed[0]) * v[0] + (lp[1] - fixed[1]) * v[1]) / len) : 1;
  return { change: { scale: s, pivot }, guides: [] };
}

/** How fitting to the frame sizes an element, as After Effects' Fit to Comp keys do: `fill` stretches it to the frame's
 * width and height (its x and y scaled apart, Ctrl/⌘+Alt+F), `width` and `height` scale it evenly until it is as wide
 * or as tall as the frame (Ctrl/⌘+Alt+Shift+H, +G), so its shape stays. */
export type Fit = 'fill' | 'width' | 'height';

/** The change that fits each box to the frame and centres it there: each element by its own size along its own axes
 * (a turned element's own width is fitted, as After Effects does), about its box's middle, which goes to the frame's.
 * An element with no size is left out; null when none has one. */
export function fitChange(boxes: readonly PreviewBox[], frame: { w: number; h: number }, how: Fit): Change | null {
  const each: NonNullable<Change['each']> = {};
  for (const b of boxes) {
    const m = b.matrix;
    // its drawn width and height along its own axes
    const [w, h] = [b.w * Math.hypot(m[0], m[1]), b.h * Math.hypot(m[2], m[3])];
    if (!(w > 1e-6) || !(h > 1e-6)) continue;
    const [cx, cy] = onBox(b, [b.w / 2, b.h / 2]);
    const pivot = { x: cx, y: cy };
    const move = { x: frame.w / 2 - cx, y: frame.h / 2 - cy };
    each[b.id] =
      how === 'fill' ? { move, pivot, stretch: { x: frame.w / w, y: frame.h / h } } : { move, pivot, scale: how === 'width' ? frame.w / w : frame.h / h };
  }
  return Object.keys(each).length ? { each } : null;
}
