// The stretch of time the timeline panel's lanes show (docs/decisions/timeline.md §7.16): a zoom, in points a second,
// and where the shown stretch starts. The ruler, the range bar, the lanes and the curve plots under them
// all draw time from it. Fit (the zoom unset) shows the whole composition across the lanes, and they scroll on to any
// clip past its end; zoomed in, at most 32 points a frame. It is the device's, not the document's: each window keeps its own.
import { untracked } from 'nsh';
import { scoped, scopedComputed } from '../scope';
import { playhead, playing } from '../store';
import { rows } from './timeline-rows';
import { aboutPoint, MOST_PX_A_FRAME } from './timeline-zoom';

export { timeWheel, type TimeWheel } from './timeline-zoom';

/** How much one press of zoom in or out, or one key, zooms. */
export const ZOOM_STEP = 2;

/** How wide the lanes' window on time is (points), as laid out. */
export const lanesRoom = scoped(0);
/** The zoom (points a second; null: fit) and where the shown stretch starts (seconds), as last set; `at` counts the
 * sets, `hand` says this one was a scroll by hand while playing. */
const view = scoped<{ pps: number | null; from: number; at: number; hand: boolean }>({ pps: null, from: 0, at: 0, hand: false });

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const room = () => Math.max(1, lanesRoom());
/** The composition's length (seconds). */
export const compositionLength = () => Math.max(rows()?.duration ?? 0, 1e-3);
/** How far the lanes run (seconds): the composition, and on past its end to the last clip that runs past it (§7.11),
 * so a clip moved or trimmed out there is still seen, reached and dragged back. */
export const timeLength = scopedComputed(() =>
  Math.max(compositionLength(), ...(rows()?.rows ?? []).flatMap((r) => r.clips.map((c) => c.end))),
);
const fps = () => rows()?.fps ?? 30;
/** The zoom at which the whole composition fits the lanes, and the most it may be. A clip past its end does not change
 * it (the zoom does not jump as one is moved out there): the lanes scroll on to it instead. */
const fit = () => room() / compositionLength();
const most = () => Math.max(fit(), MOST_PX_A_FRAME * fps());

/** Points a second, as drawn: the zoom set, held between fit and the most (a lane widened or a composition lengthened
 * since it was set moves fit). */
export const pps = () => clamp(view().pps ?? fit(), fit(), most());
/** How many seconds the lanes show. */
export const shownLength = () => room() / pps();
/** Where the shown stretch starts, as set or as playing turned the page (§7.5): while playing, a playhead that runs off
 * the shown stretch starts the next one where it is, until the person scrolls by hand; the next play follows again. A
 * set of the view takes over from the page turned. */
const paged = scopedComputed<{ from: number; at: number; hand: boolean }>((prev) => {
  const v = view();
  const fresh = !prev || prev.at !== v.at;
  let from = fresh ? v.from : prev.from;
  // stopped, the next play follows the playhead again
  const hand = playing() && (fresh ? v.hand : prev.hand);
  if (playing() && !hand && !fitted()) {
    const t = playhead();
    if (t < from || t > from + shownLength()) from = t;
  }
  return { from, at: v.at, hand };
});
/** Where the shown stretch starts (seconds), held so the lanes never run past either end of the composition. */
export const viewFrom = () => clamp(paged().from, 0, Math.max(0, timeLength() - shownLength()));
/** How far the lanes' content is scrolled (points). */
export const scrollPx = () => viewFrom() * pps();
/** Whether the lanes show the whole composition. */
export const fitted = () => pps() <= fit() * (1 + 1e-6);
/** Whether there is more time than the lanes show to scroll to: zoomed in, or a clip past the composition's end. */
export const scrollable = () => shownLength() < timeLength() * (1 - 1e-6);

/** Shows from `from` seconds at `p` points a second (null: fit, the whole composition). */
export function setView(p: number | null, from: number, hand = false) {
  const z = p === null ? null : clamp(p, fit(), most());
  const at = untracked(view).at + 1;
  // at fit too it keeps where it starts: the lanes scroll on to a clip past the composition's end
  view.set({ pps: z === null || z <= fit() * (1 + 1e-6) ? null : z, from: Math.max(0, from), at, hand: hand && untracked(playing) });
}

/** Zooms by `k` about a point `at` points into the lanes' window (default its middle): the moment under it stays. */
export function zoomBy(k: number, at = room() / 2) {
  const v = aboutPoint({ pps: pps(), from: viewFrom() }, k, at, fit(), most());
  setView(v.pps, v.from);
}
export const zoomTimeIn = () => zoomBy(ZOOM_STEP);
export const zoomTimeOut = () => zoomBy(1 / ZOOM_STEP);
export const fitTime = () => setView(null, 0);
/** Scrolls time by hand by `px` points (positive: later); while playing the view stops following the playhead. */
export const scrollTimeBy = (px: number) => setView(untracked(view).pps, untracked(viewFrom) + px / untracked(pps), true);
/** Shows from `t` seconds at the zoom it has, scrolled by hand. */
export const scrollTimeTo = (t: number) => setView(untracked(view).pps, t, true);

/** The zoom as a slider holds it: 0 at fit, 1 all the way in, even steps of it zooming by the same factor. */
export function zoomLevel() {
  const [a, b] = [fit(), most()];
  return b <= a ? 0 : clamp(Math.log(pps() / a) / Math.log(b / a), 0, 1);
}
/** Zooms to `level` (as zoomLevel) about the middle. */
export function setZoomLevel(level: number) {
  const [a, b] = [fit(), most()];
  zoomBy((a * (b / a) ** clamp(level, 0, 1)) / pps());
}
