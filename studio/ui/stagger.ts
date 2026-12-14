// A pane of many heavy views (a node graph of hundreds of boxes, a long list) is shown at once and filled in after: the
// press that opens it paints its frame and a light block where each view goes, and the views themselves are made a few
// at a time, one batch after each painted frame. Without it, the press waits until every view is made before anything
// on screen changes.
import { cleanup, signal, untracked } from 'nsh';

/** After the frame being drawn now has been painted (a timer queued from the next frame runs once it is on screen). */
const afterPaint = (f: () => void): (() => void) => {
  let t: ReturnType<typeof setTimeout> | undefined;
  if (typeof requestAnimationFrame !== 'function') {
    t = setTimeout(f, 16);
    return () => clearTimeout(t);
  }
  const raf = requestAnimationFrame(() => (t = setTimeout(f, 0)));
  return () => {
    cancelAnimationFrame(raf);
    clearTimeout(t);
  };
};

/** How many of `total()` views to make by now: none while the first frame paints, then `step` more after each frame,
 * until all are made; from then on every one (views that come later, as a pane scrolls, are made at once). Call it while
 * the pane is made: it stops when the pane goes. */
export function staggered(total: () => number, step = 4): () => number {
  const made = signal(0);
  let stop = afterPaint(function more() {
    const next = untracked(made) + step;
    if (next >= untracked(total)) return made.set(Infinity);
    made.set(next);
    stop = afterPaint(more);
  });
  cleanup(() => stop());
  return made;
}
