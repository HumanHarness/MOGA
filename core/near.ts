// What is near what is picked, as a person sees it on the frame: every other element drawn there, ranked by the gap
// between its box and the picked ones' box (edge to edge, so one that overlaps or touches is 0 and comes first), the
// smaller one first when two are as near. What covers nearly the whole frame (a ground, a grain, a vignette) is listed
// too, after every other element: it overlaps everything, so by its gap alone it would crowd out the real neighbours.
// On the DOM stage a click on the frame still picks what is drawn at the point before such a layer (groundsLast); the
// engine's stages let a click through a veil by how opaque it is drawn there (core/pick-under.ts). The Studio's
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
 * a title picks the title, not a grain or vignette laid over the whole frame (the DOM stage's pick; the right-click
 * menu's 选择图层 still reaches those). */
export function groundsLast<T extends { box: NearBox }>(under: T[], frame: { w: number; h: number }): T[] {
  return [...under.filter((u) => !isGround(u.box, frame)), ...under.filter((u) => isGround(u.box, frame))];
}

/**
 * The elements nearest to the picked ones on one frame. `drawn` is every element on that frame with its box; `picked`
 * names the ones picked (those not drawn on this frame do not count towards where the pick is). Nothing picked is on
 * the frame: nothing is near it.
 */
export function nearest(drawn: { element: string; box: NearBox }[], picked: string[], frame: { w: number; h: number }, max = NEAR_MAX): NearOne[] {
  return ranked(drawn, picked, frame)
    .map((n) => ({ element: n.element, box: n.box, gap: n.gap }))
    .slice(0, Math.max(0, max));
}

type Ranked = { element: string; box: NearBox; gap: number; ground: boolean };
const order = (a: Ranked, b: Ranked) => +a.ground - +b.ground || a.gap - b.gap || a.box.w * a.box.h - b.box.w * b.box.h;

function ranked(drawn: { element: string; box: NearBox }[], picked: string[], frame: { w: number; h: number }): Ranked[] {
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
    .sort(order);
}

/**
 * The elements nearest to the picked ones over several frames (a note's start and its end, in time order): each
 * ranked by the smallest gap it has on any of them, with its box (and `frame`, the index of the frame it is taken from)
 * from the first frame it is drawn near the pick on, so a card shows it as the note's start shows it whenever it can.
 * One frame is `nearest` on that frame. What a note is about does not move with the playhead: these are its own frames
 * (docs/decisions/studio.md#selection-model).
 */
export function nearestOver(
  frames: { element: string; box: NearBox }[][],
  picked: string[],
  frame: { w: number; h: number },
  max = NEAR_MAX,
): (NearOne & { frame: number })[] {
  const best = new Map<string, Ranked & { frame: number }>();
  frames.forEach((drawn, i) => {
    for (const n of ranked(drawn, picked, frame)) {
      const had = best.get(n.element);
      if (!had) best.set(n.element, { ...n, frame: i });
      else if (n.gap < had.gap) best.set(n.element, { ...had, gap: n.gap });
    }
  });
  return [...best.values()]
    .sort(order)
    .slice(0, Math.max(0, max))
    .map((n) => ({ element: n.element, box: n.box, gap: n.gap, frame: n.frame }));
}
