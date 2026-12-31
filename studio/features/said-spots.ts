// What shows on the frame of what was said is about (feedback-lit.tsx fills it, notes-on-stage.tsx puts an icon by it),
// and where the icons sit.
type Rect = { x: number; y: number; w: number; h: number };

/** The parts of the frame it is about: its circled regions, else its elements where they are drawn (`boxes`). An element
 * named with a region can cover the whole frame (a web page drawn as one layer), which would hide what was circled. */
export function partsOnFrame<B extends { layer: string }>(
  about: { regions: Rect[]; elements: ReadonlySet<string> },
  boxes: readonly B[],
): { regions: Rect[]; boxes: B[] } {
  return about.regions.length ? { regions: about.regions, boxes: [] } : { regions: [], boxes: boxes.filter((b) => about.elements.has(b.layer)) };
}

/** Clear of a picked element's corner handle. */
const GAP = 8;
/** Between two icons side by side. */
const APART = 4;

/** For each of `about` (points on the frame), its icon's top-left: just past its upper right corner, or inside that
 * corner where the frame ends; one that would lie on another goes to its left, and under the row once that is full. */
export function besideCorners(about: Rect[], icon: number, frame: { w: number; h: number }): { x: number; y: number }[] {
  const put: { x: number; y: number }[] = [];
  const step = icon + APART;
  for (const r of about) {
    const right = r.x + r.w + GAP;
    const inside = right + icon > frame.w;
    const corner = inside ? Math.min(r.x + r.w, frame.w) - GAP - icon : right;
    let x = Math.max(0, corner);
    let y = Math.max(0, Math.min(r.y + (inside ? GAP : 0), frame.h - icon));
    while (put.some((p) => Math.abs(p.x - x) < step && Math.abs(p.y - y) < step)) {
      x -= step;
      if (x < 0) {
        x = Math.max(0, corner);
        y += step;
      }
    }
    put.push({ x, y });
  }
  return put;
}
