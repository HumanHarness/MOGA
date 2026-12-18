// The preview's axis handles (#2000): an element in depth, picked alone, shows three arrows from its anchor along the
// X, Y and Z of the space it is seen in (its container's, where camera_rig reads a camera), as After Effects' 3D layer
// gizmo. A drag on one moves the element along that axis only: the pointer's place is read back onto the axis as the
// camera sees it, so the anchor stays under the pointer's foot on the arrow, near or far. The stage says how the element
// is seen (engine/format/src/boxes.rs `Depth`: the camera's whole projection to the frame, the anchor, and where a step
// of its own x, y and z takes it through the layers it follows), so this module works in frame pixels and that space
// alone, and the write is a change of its own x, y and z (transform_elements `shift`), the values an agent edits in
// the file. Pure: the Studio draws and drags with it (transform-box.tsx, held-axis.ts); test/axis-handles.test.ts walks
// it at random against the engine.

export type Vec = [number, number, number];
/** A point of the frame, in pixels (as core/preview-boxes.ts Pt). */
export type Pt = [number, number];
/** How the engine says an element is seen in depth (PreviewBox `depth`). */
export type Depth = {
  /** (x, y, z, 1) of its container's 3D space to the composition's frame, a projective map row by row (3 × 4). */
  view: number[];
  /** Its anchor in that space. */
  pivot: Vec;
  /** Where a step of 1 of its own x, y and z moves the anchor in that space. */
  moves: [Vec, Vec, Vec];
  /** Its own x, y and z now. */
  own: Vec;
  /** The plane it is drawn on runs along these (unit, in that space). */
  plane: [Vec, Vec];
  /** Who sees it: the camera filming ("camera") or a layer's own 50 mm lens where none films ("own"). */
  lens: 'camera' | 'own';
  /** How it is turned, for the rotation rings (core/axis-rings.ts); none where its own turn in depth is not drawn. */
  turn?: Turn;
};
/** How an element in depth is turned (engine/format/src/boxes.rs `Turn`): its plane as drawn is `parent · Rx · Ry · Rz`
 * of its own rotateX, rotateY and rotate, turned about `about`. */
export type Turn = {
  /** Its own rotateX, rotateY and rotate (degrees). */
  angles: Vec;
  /** The turn of the layers it follows, as columns (where its own x, y and z directions go), scale left out. */
  parent: [Vec, Vec, Vec];
  /** The point it turns about (originZ in front of its anchor). */
  about: Vec;
  /** −1 where it is drawn mirrored along its own x or y. */
  mirror: [number, number];
};

export type Axis = 'x' | 'y' | 'z';
/** Drawn in this order: the last is on top, and wins a press equally near two. */
export const AXES: Axis[] = ['x', 'y', 'z'];
/** The axes of the space it is seen in (world), or its own as drawn (local: core/axis-rings.ts axesOf). */
export type Axes = Record<Axis, Vec>;
export const UNIT: Axes = { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] };

/** An arrow as drawn: from the anchor to its tip, in frame pixels, along `dir` in the element's space. */
export type Handle = { axis: Axis; from: Pt; to: Pt; dir: Vec };

/** Below this share of the longest arrow's pull, an axis runs nearly along the line of sight (about 8.6° off it): a
 * drag along it would race to the horizon, so it is neither drawn nor taken. */
export const EDGE_ON = 0.15;
/** Nothing nearer the eye than this share of the frame's width is drawn (the camera's own near limit, `seen` in Cam). */
const NEAR = 1e-3;

export const row = (v: number[], r: number, p: Vec, w: number) => v[r * 4]! * p[0] + v[r * 4 + 1]! * p[1] + v[r * 4 + 2]! * p[2] + v[r * 4 + 3]! * w;
export const add = (a: Vec, b: Vec, k = 1): Vec => [a[0] + k * b[0], a[1] + k * b[1], a[2] + k * b[2]];

/** A point of the space on the frame, or null at or behind the eye. */
export function seen(d: Depth, p: Vec): Pt | null {
  const w = row(d.view, 2, p, 1);
  if (!(w > NEAR)) return null;
  return [row(d.view, 0, p, 1) / w, row(d.view, 1, p, 1) / w];
}

/** How far on the frame a step of 1 along `dir` from `at` (the anchor) goes, in frame pixels (0 when it cannot be seen). */
export function pull(d: Depth, dir: Vec, at: Vec = d.pivot): number {
  const a = seen(d, at);
  // a small step: the slope there
  const b = seen(d, add(at, dir, 1e-3));
  return a && b ? Math.hypot(b[0] - a[0], b[1] - a[1]) / 1e-3 : 0;
}

/** The arrows for an element seen as `d`, each about `length` frame pixels long on the frame, along the axes of its
 * space (or `axes`: its own, local); an axis nearly along the line of sight (EDGE_ON), one no change of its own values
 * reaches, or one whose tip is behind the eye has none. */
export function handlesOf(d: Depth, length: number, axes: Axes = UNIT): Handle[] {
  const from = seen(d, d.pivot);
  if (!from) return [];
  const pulls = AXES.map((a) => pull(d, axes[a]));
  const most = Math.max(...pulls);
  if (!(most > 0)) return [];
  return AXES.flatMap((axis, i) => {
    // nothing of its own reaches that way (a zero scale on the way): no arrow to pull
    if (pulls[i]! < EDGE_ON * most || !ownShift(d, axes[axis])) return [];
    const to = seen(d, add(d.pivot, axes[axis], length / pulls[i]!));
    return to ? [{ axis, from, to, dir: axes[axis] }] : [];
  });
}

/** The arrow a press at `p` takes (frame pixels; reach: how near counts): the nearest within reach of its shaft's outer
 * four fifths or its tip (the anchor itself stays the transform box's), the last drawn on a tie. */
export function grabAxis(handles: Handle[], p: Pt, reach: number): Handle | null {
  let best: Handle | null = null;
  let near = reach;
  for (const h of handles) {
    const n = toSegment(p, lerp(h.from, h.to, 0.2), h.to);
    if (n <= near) [best, near] = [h, n];
  }
  return best;
}

export const lerp = (a: Pt, b: Pt, k: number): Pt => [a[0] + k * (b[0] - a[0]), a[1] + k * (b[1] - a[1])];
export function toSegment(p: Pt, a: Pt, b: Pt): number {
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
  const len = dx * dx + dy * dy;
  const k = len > 0 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len)) : 0;
  return Math.hypot(p[0] - a[0] - k * dx, p[1] - a[1] - k * dy);
}

/** Where along the arrow `h` (in the element's space, from its anchor) the frame point `p` is read: `p` taken to its
 * foot on the arrow's line as drawn, then back through the camera onto the axis. Null where that foot is at or past
 * the axis's vanishing point, or behind the eye. */
export function along(d: Depth, h: Handle, p: Pt): number | null {
  const [dx, dy] = [h.to[0] - h.from[0], h.to[1] - h.from[1]];
  const len = dx * dx + dy * dy;
  if (!(len > 0)) return null;
  const k = ((p[0] - h.from[0]) * dx + (p[1] - h.from[1]) * dy) / len;
  const f: Pt = [h.from[0] + k * dx, h.from[1] + k * dy];
  // (A + tB) / (C + tD) = f on the coordinate the arrow runs along most
  const r = Math.abs(dx) >= Math.abs(dy) ? 0 : 1;
  const [A, B] = [row(d.view, r, d.pivot, 1), row(d.view, r, h.dir, 0)];
  const [C, D] = [row(d.view, 2, d.pivot, 1), row(d.view, 2, h.dir, 0)];
  const den = B - f[r] * D;
  if (Math.abs(den) < 1e-12) return null;
  const t = (f[r] * C - A) / den;
  return Number.isFinite(t) && C + t * D > NEAR ? t : null;
}

/** A move of `by` in the element's space as a change of its own x, y and z (through the layers it follows); null when
 * no change of its own values reaches it, or more than one does. A layer that flattens a direction away (a zero scale
 * on the way) still moves along the others: its own values whose step goes somewhere are solved for, those whose step
 * goes nowhere are left as they are, and two whose steps go the same way leave the move ambiguous (null, nothing
 * written). */
export function ownShift(d: Depth, by: Vec): Vec | null {
  const [a, b, c] = d.moves;
  // columns a, b, c: solve [a b c] s = by (Cramer)
  const det = dot(a, cross(b, c));
  if (Math.abs(det) > 1e-9) {
    const s: Vec = [dot(by, cross(b, c)) / det, dot(a, cross(by, c)) / det, dot(a, cross(b, by)) / det];
    return s.every(Number.isFinite) ? s : null;
  }
  // flattened: least squares on the columns that go somewhere, kept only if they are independent and reach `by`
  const live = [0, 1, 2].filter((i) => Math.hypot(...d.moves[i]!) > 1e-9);
  const cols = live.map((i) => d.moves[i]!);
  let k: number[];
  if (cols.length === 1) k = [dot(cols[0]!, by) / dot(cols[0]!, cols[0]!)];
  else if (cols.length === 2) {
    const [g00, g01, g11] = [dot(cols[0]!, cols[0]!), dot(cols[0]!, cols[1]!), dot(cols[1]!, cols[1]!)];
    const g = g00 * g11 - g01 * g01;
    if (!(g > 1e-9 * g00 * g11)) return null;
    const [r0, r1] = [dot(cols[0]!, by), dot(cols[1]!, by)];
    k = [(g11 * r0 - g01 * r1) / g, (g00 * r1 - g01 * r0) / g];
  } else return null;
  const s: Vec = [0, 0, 0];
  live.forEach((i, j) => (s[i] = k[j]!));
  const got = [0, 1, 2].map((r) => a[r]! * s[0] + b[r]! * s[1] + c[r]! * s[2]);
  const miss = Math.hypot(got[0]! - by[0], got[1]! - by[1], got[2]! - by[2]);
  return s.every(Number.isFinite) && miss <= 1e-6 * Math.max(1, Math.hypot(...by)) ? s : null;
}
export const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: Vec, b: Vec): Vec => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/** A drag on arrow `h` from frame point `from` to `to`: how far the anchor moved along it, in the element's space, and
 * the change of its own x, y and z that makes it; null where either point cannot be read onto the axis or no change of
 * its own values reaches it (the drag then keeps its last good place). */
export function axisDrag(d: Depth, h: Handle, from: Pt, to: Pt): { by: number; shift: Vec } | null {
  const [a, b] = [along(d, h, from), along(d, h, to)];
  if (a === null || b === null) return null;
  const by = b - a;
  const shift = ownShift(d, [h.dir[0] * by, h.dir[1] * by, h.dir[2] * by]);
  return shift && { by, shift };
}

/** The anchor after a move of `by` along `dir`. */
export const movedPivot = (d: Depth, dir: Vec, by: number): Vec => add(d.pivot, dir, by);

/** The point of its plane drawn at frame point `q`: where the line of sight through `q` meets the plane through the
 * anchor along `plane` (null when it runs along it). For checking corners as drawn against a move (the monkey test). */
export function onPlane(d: Depth, q: Pt): Vec | null {
  const [u, v] = d.plane;
  const ab = meet(d, d.pivot, u, v, q);
  return ab && add(add(d.pivot, u, ab[0]), v, ab[1]);
}

/** Where the line of sight through frame point `q` meets the plane through `origin` along `u` and `v`: (a, b) of
 * `origin + a·u + b·v`; null when it runs along the plane, or meets it at or behind the eye. */
export function meet(d: Depth, origin: Vec, u: Vec, v: Vec, q: Pt): Pt | null {
  // (P0 − qx·P2)·X = 0 and (P1 − qy·P2)·X = 0 with X = origin + a·u + b·v: two lines in a and b
  const eq = (r: number, k: number) => {
    const at = (p: Vec, w: number) => row(d.view, r, p, w) - k * row(d.view, 2, p, w);
    return [at(u, 0), at(v, 0), -at(origin, 1)] as const;
  };
  const [a1, b1, c1] = eq(0, q[0]);
  const [a2, b2, c2] = eq(1, q[1]);
  const det = a1 * b2 - a2 * b1;
  if (Math.abs(det) < 1e-12) return null;
  const [a, b] = [(c1 * b2 - c2 * b1) / det, (a1 * c2 - a2 * c1) / det];
  return row(d.view, 2, add(add(origin, u, a), v, b), 1) > NEAR ? [a, b] : null;
}

/** A change of its own values with what is only rounding left out: a component that does not move is not written (a
 * keyed x stays keyed where it was when only z moves), the rest to 4 places as the file keeps them. */
export const tidyShift = (s: Vec): { x?: number; y?: number; z?: number } =>
  Object.fromEntries((['x', 'y', 'z'] as const).flatMap((a, i) => (Math.abs(s[i]!) > 1e-6 ? [[a, +s[i]!.toFixed(4)]] : [])));
