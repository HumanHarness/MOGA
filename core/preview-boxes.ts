// What a preview renderer says about the elements it draws, for the transform box on the frame (docs/decisions/timeline.md
// §7.19, TB35): where each is drawn and what is under a point. The WebView stage answers it today (runtime/box-frame.ts);
// the wgpu engine answers the same (Comp::boxes, Comp::hit), so the Studio's box and its gestures do not change when
// the preview does.
import type { Depth } from './axis-handles.ts';

/** A 2D affine map [a, b, c, d, e, f]: x' = a·x + c·y + e, y' = b·x + d·y + f (CSS's and canvas's order). */
export type Mat = [number, number, number, number, number, number];
export type Pt = [number, number];
/** Four corners: top-left, top-right, bottom-right, bottom-left. */
export type Quad = [Pt, Pt, Pt, Pt];

/** One element as drawn on the frame shown. */
export type PreviewBox = {
  /** The element's editable path: "title", or "card/title" inside a nested composition. */
  id: string;
  /** Its own box (local pixels) and its anchor in it. */
  w: number;
  h: number;
  anchorX: number;
  anchorY: number;
  /** Local pixels to frame pixels. Exact when flat; under perspective only the best affine fit. */
  matrix: Mat;
  /** The local box's corners in frame pixels, exact also under perspective: draw the box and its handles from these. */
  quad: Quad;
  /** The space its x and y are in (its parent's, a camera's at its depth) to frame pixels: a move on the frame is
   * worked out in that space. */
  parent: Mat;
  /** Whether matrix is exact (no perspective, no 3D). */
  flat: boolean;
  /** Whether anything of it shows at this time (on screen, not fully transparent). */
  visible: boolean;
  /** Whether it is drawn at all (not fully transparent), on the frame or off it: the Studio's canvas outlines and picks
   * what lies outside the frame. The engine says it; the DOM stage does not. */
  drawn?: boolean;
  /** The elements holding it (its groups, the components placing it), innermost first: the engine says them
   * (core/pick-under.ts `clicked`); the DOM stage does not. */
  within?: string[];
  /** The track whose clip it is, or is in; the engine says it. */
  track?: string;
  /** A split text's units as drawn at t (moved and scaled by their looks), in the text's unit order; the engine says
   * them, the DOM stage does not. */
  units?: Quad[];
  /** How it is seen in depth, for the axis handles (core/axis-handles.ts, #2000): the engine says it for an element a
   * camera, or its own 50 mm lens, sees in perspective; none when flat, fixed, a line in depth, a camera or a null. */
  depth?: Depth;
};

/** What a preview renderer answers. Times are composition seconds; points are frame pixels. */
export interface PreviewBoxes {
  /** Where the elements named are drawn at t; one not drawn at t is left out. */
  boxes(t: number, ids: string[]): Promise<PreviewBox[]>;
  /** The elements under a point as drawn (a shape by its outline, what is clipped or masked away, or fully transparent,
   * does not count), front to back. */
  hit(t: number, x: number, y: number): Promise<string[]>;
}

export const apply = (m: Mat, [x, y]: Pt): Pt => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];

export function invert(m: Mat): Mat | null {
  const [a, b, c, d, e, f] = m;
  const det = a * d - b * c;
  if (Math.abs(det) < 1e-12) return null;
  return [d / det, -b / det, -c / det, a / det, (c * f - d * e) / det, (b * e - a * f) / det];
}

export const multiply = (m: Mat, n: Mat): Mat => [
  m[0] * n[0] + m[2] * n[1],
  m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3],
  m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4],
  m[1] * n[4] + m[3] * n[5] + m[5],
];

export const quadOf = (m: Mat, w: number, h: number): Quad => [apply(m, [0, 0]), apply(m, [w, 0]), apply(m, [w, h]), apply(m, [0, h])];

/** An element's placement as a map from its local pixels to its parent's: T(x, y) · R(rotate) · S(scale) · T(−anchor). */
export function placementMatrix(p: { x: number; y: number; scale: number; rotate: number; anchorX: number; anchorY: number }): Mat {
  const r = (p.rotate * Math.PI) / 180;
  const cos = Math.cos(r) * p.scale,
    sin = Math.sin(r) * p.scale;
  return [cos, sin, -sin, cos, p.x - cos * p.anchorX + sin * p.anchorY, p.y - sin * p.anchorX - cos * p.anchorY];
}

/** Whether a point is inside a convex quad (either winding). */
export function inQuad(q: Quad, [x, y]: Pt): boolean {
  let sign = 0;
  for (let i = 0; i < 4; i++) {
    const [ax, ay] = q[i]!,
      [bx, by] = q[(i + 1) % 4]!;
    const cross = (bx - ax) * (y - ay) - (by - ay) * (x - ax);
    if (Math.abs(cross) < 1e-9) continue;
    const s = Math.sign(cross);
    if (sign && s !== sign) return false;
    sign = s;
  }
  return true;
}

/** The axis-aligned box around quads. */
export function boundsOf(qs: readonly Quad[]): { x0: number; y0: number; x1: number; y1: number } {
  const xs = qs.flatMap((q) => q.map((p) => p[0])),
    ys = qs.flatMap((q) => q.map((p) => p[1]));
  return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
}

/** Both engine stages use the bounds for picking and keep the exact corners and coordinate spaces for editing. */
export function drawnBoxes(boxes: PreviewBox[]) {
  return boxes
    .filter((b) => b.drawn ?? b.visible)
    .map((frame) => {
      const { x0, y0, x1, y1 } = boundsOf([frame.quad]);
      return { id: frame.id, box: { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }, frame, within: frame.within ?? [] };
    });
}

/** Whether the Studio's solo or hide names this element: by its id, by its track, or by the path of ids the timeline
 * names it by (`v1/street` on a track, `intro/title` in a group), as the engine reads them
 * (engine/format/src/boxes.rs `called`). */
export function calledIn(names: readonly string[], b: Pick<PreviewBox, 'id' | 'within' | 'track'>): boolean {
  const under = (path: string, id: string) => (path.endsWith('/' + id) ? path.slice(0, -id.length - 1) : null);
  return names.some((name) => {
    if (name === b.id || name === b.track) return true;
    let left = under(name, b.id);
    if (left === null) return false;
    for (const id of b.within ?? []) {
      if (left === id) return true;
      left = under(left, id) ?? left;
    }
    return left === b.track;
  });
}

/** Only followed elements send their full geometry to the Studio, in drawing order. */
export function followedBoxes(boxes: ReturnType<typeof drawnBoxes>, follow: { scene: string; layer: string }[]) {
  return boxes.flatMap(({ id, box, frame }) => {
    const p = follow.find((f) => f.layer === id);
    return p ? [{ scene: p.scene, layer: id, box, frame }] : [];
  });
}
