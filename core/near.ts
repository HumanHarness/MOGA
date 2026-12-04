// What is near what is picked, as a person sees it on the frame: every other element drawn there, ranked by the gap
// between its box and the picked ones' box (edge to edge, so one that overlaps or touches is 0 and comes first), the
// smaller one first when two are as near. What covers nearly the whole frame (a ground, a grain, a vignette) is listed
// too, after every other element: it overlaps everything, so by its gap alone it would crowd out the real neighbours.
// A click on the frame still picks what is drawn at the point before such a layer (groundsLast). The Studio's
// selection toolbar offers these to add to a pick, and
// elements_at answers them with `near`, so an agent and a person mean the same "the ones next to it".

export type NearBox = { x: number; y: number; w: number; h: number };
export type NearOne = { element: string; box: NearBox; gap: number };

/** At most this many, by default: enough to reach what sits around a pick without listing the whole frame. */
export const NEAR_MAX = 8;
/** A box over this share of the frame is a ground: a click picks what else is drawn there first. */
export const GROUND_SHARE = 0.9;

/** The box around several boxes; null when there are none. */
export function around(boxes: NearBox[]): NearBox | null {
  if (!boxes.length) return null;
  const x = Math.min(...boxes.map((b) => b.x)),
    y = Math.min(...boxes.map((b) => b.y));
  return { x, y, w: Math.max(...boxes.map((b) => b.x + b.w)) - x, h: Math.max(...boxes.map((b) => b.y + b.h)) - y };
}

/** The distance between two boxes' edges (0 when they touch or overlap). */
export function gap(a: NearBox, b: NearBox): number {
  const dx = Math.max(0, a.x - (b.x + b.w), b.x - (a.x + a.w));
  const dy = Math.max(0, a.y - (b.y + b.h), b.y - (a.y + a.h));
  return Math.hypot(dx, dy);
}

/** The part of a box on a frame w × h, as a share of the frame. */
function share(b: NearBox, w: number, h: number) {
  const x0 = Math.max(0, b.x),
    y0 = Math.max(0, b.y),
    x1 = Math.min(w, b.x + b.w),
    y1 = Math.min(h, b.y + b.h);
  return x1 > x0 && y1 > y0 ? ((x1 - x0) * (y1 - y0)) / (w * h) : 0;
}

/** Whether a box covers nearly the whole frame: a ground, a full-bleed picture, a grain or a vignette over it all. */
export const isGround = (b: NearBox, frame: { w: number; h: number }) => share(b, frame.w, frame.h) >= GROUND_SHARE;

/** The elements under a point, topmost first, with what covers nearly the whole frame moved after the rest: a click on
 * a title picks the title, not a grain or vignette laid over the whole frame (Alt+click still reaches those). */
export function groundsLast<T extends { box: NearBox }>(under: T[], frame: { w: number; h: number }): T[] {
  return [...under.filter((u) => !isGround(u.box, frame)), ...under.filter((u) => isGround(u.box, frame))];
}

/**
 * The elements nearest to the picked ones on one frame. `drawn` is every element on that frame with its box; `picked`
 * names the ones picked (those not drawn on this frame do not count towards where the pick is). Nothing picked is on
 * the frame: nothing is near it.
 */
export function nearest(drawn: { element: string; box: NearBox }[], picked: string[], frame: { w: number; h: number }, max = NEAR_MAX): NearOne[] {
  const on = new Set(picked);
  const at = around(drawn.filter((d) => on.has(d.element)).map((d) => d.box));
  if (!at) return [];
  const seen = new Set<string>();
  return drawn
    .filter((d) => {
      if (on.has(d.element) || seen.has(d.element)) return false;
      seen.add(d.element);
      return share(d.box, frame.w, frame.h) > 0;
    })
    .map((d) => ({ element: d.element, box: d.box, gap: Math.round(gap(at, d.box)), ground: isGround(d.box, frame) }))
    .sort((a, b) => +a.ground - +b.ground || a.gap - b.gap || a.box.w * a.box.h - b.box.w * b.box.h)
    .map((n) => ({ element: n.element, box: n.box, gap: n.gap }))
    .slice(0, Math.max(0, max));
}
