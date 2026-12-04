// Where things sit on a frame, as operations answer it: a box's place in the frame (its centre, corners, ninth and
// margins) and the elements drawn nearest to some others (core/near.ts, as the Studio offers them). Part of the
// operation registry (DP6).
import { nearest } from '../../core/near.ts';

/** Where a box sits in a frame of width × height: its center and four corners, the ninth of the frame it is in (place:
 * top-left … center … bottom-right) and its distance to each edge, so moving it "to the top right" is arithmetic. */
export function geometry(b: { x: number; y: number; w: number; h: number }, width: number, height: number) {
  const cx = Math.round(b.x + b.w / 2);
  const cy = Math.round(b.y + b.h / 2);
  const col = cx < width / 3 ? 'left' : cx > (2 * width) / 3 ? 'right' : 'center';
  const row = cy < height / 3 ? 'top' : cy > (2 * height) / 3 ? 'bottom' : 'middle';
  const place = row === 'middle' ? col : col === 'center' ? row : `${row}-${col}`;
  return {
    center: [cx, cy],
    corners: { tl: [b.x, b.y], tr: [b.x + b.w, b.y], bl: [b.x, b.y + b.h], br: [b.x + b.w, b.y + b.h] },
    place,
    margin: { left: b.x, right: width - b.x - b.w, top: b.y, bottom: height - b.y - b.h },
  };
}
/** An element as elements_at answers it, with where its box sits (and, over a stretch, where it went). */
export function withPlace(e: Record<string, any>, width: number, height: number) {
  const to = e.boxTo ? geometry(e.boxTo, width, height) : undefined;
  return { ...e, ...(e.box ? geometry(e.box, width, height) : {}), ...(to ? { placeTo: to.place, centerTo: to.center } : {}) };
}

/** The elements of a frame drawn nearest to the `near` ones, nearest first, each with its gap (composition pixels). */
export function nearIn<L extends { layer: string; box: { x: number; y: number; w: number; h: number } }>(
  layers: L[],
  near: string[],
  size: { width: number; height: number },
  max?: number,
) {
  const by = new Map(layers.map((l) => [l.layer, l]));
  const ranked = nearest(
    layers.map((l) => ({ element: l.layer, box: l.box })),
    near,
    { w: size.width, h: size.height },
    max,
  );
  return ranked.map((n) => ({ l: by.get(n.element)!, gap: n.gap }));
}
