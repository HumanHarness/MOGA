// Zooming and moving the curve area's plot (curve-area.tsx), kept free of the UI so the rules can be tested on their
// own (test/curve-zoom.test.ts). Its time runs with the play bar's, so a zoom in time is the play bar's zoom
// (time-view.ts) and the two stay lined up; its values have a window of their own.
//
// - A mouse wheel, Ctrl/⌘ + wheel (a browser's pinch) or a touchpad pinch zooms time and value together about the
//   pointer: the point under it stays under it. Alt + a mouse wheel zooms the value only.
// - Two fingers on a touchpad move the plot the way they move, as a page scrolls under them; Shift + a mouse wheel
//   moves it along time.
// - Held with the hand (Space over the curve area, or the hand button), a drag moves the plot under the pointer.
// - However far in, a handle dragged moves with the pointer, point for point: zoomed in, the same travel changes the
//   curve less, which is what zooming in is for.
import { LINE } from './wheel-scrub.ts';
import { panBy, WHEEL_ZOOM, zoomAbout, type Span } from './time-view.ts';

/** The values the plot spans, bottom to top. */
export type Range = [number, number];

/** The plot's least and most height (points), and the height it opens at. */
export const PLOT_MIN = 160;
export const PLOT_MAX = 720;
export const PLOT_DEFAULT = 232;
/** The room above and under the curve inside the plot (points). */
export const PLOT_PAD = 18;

/** A plot height held between its least and most. */
export const clampHeight = (h: number) => Math.round(Math.max(PLOT_MIN, Math.min(PLOT_MAX, Number.isFinite(h) ? h : PLOT_DEFAULT)));

/** The range zoomed by `k` (above 1 in) about the value `v`: `v` stays where it was. Never narrower than a millionth of
 * its size, so a flat stretch still has a scale. */
export function zoomRange(r: Range, v: number, k: number): Range {
  if (!(k > 0) || !Number.isFinite(k)) return r;
  const span = r[1] - r[0];
  const next = Math.max(Math.abs(span) * 1e-6, 1e-9, span / k);
  const f = span > 0 ? (v - r[0]) / span : 0.5;
  return [v - f * next, v - f * next + next];
}

/** The range moved by `dv`. */
export const panRange = (r: Range, dv: number): Range => [r[0] + dv, r[1] + dv];

/** Where the plot is and how big, for turning points into time and values. */
export type Frame = { left: number; width: number; top: number; bottom: number };

const timeAt = (f: Frame, view: Span, x: number) => view.from + ((x - f.left) / Math.max(1, f.width)) * (view.to - view.from);
const valueAt = (f: Frame, r: Range, y: number) => r[0] + ((f.bottom - y) / Math.max(1, f.bottom - f.top)) * (r[1] - r[0]);

/** What one wheel event over the plot does: a new time window (`time`, the play bar's: time-view.ts), a new value range
 * (`range`), both, or nothing. `at` is the pointer in the plot; `view` the window shown, on the composition's clock. */
export function plotWheel(
  e: { delta: { x: number; y: number }; deltaMode: 'points' | 'lines'; modifiers: { shift: boolean; alt: boolean; control?: boolean; platform?: boolean } },
  at: { x: number; y: number },
  f: Frame,
  view: Span,
  full: Span,
  r: Range,
): { time?: Span; range?: Range } | null {
  const mouse = e.deltaMode === 'lines';
  const k = (d: number) => Math.exp(-d * (mouse ? LINE : 1) * WHEEL_ZOOM);
  if (e.modifiers.control || e.modifiers.platform || (mouse && !e.modifiers.shift)) {
    const d = e.delta.y || e.delta.x;
    if (!d) return null;
    const range = zoomRange(r, valueAt(f, r, at.y), k(d));
    // Alt: the value only, to stretch a curve that barely moves without losing the time around it
    if (e.modifiers.alt && !e.modifiers.control && !e.modifiers.platform) return { range };
    return { time: zoomAbout(view, full, timeAt(f, view, at.x), k(d)), range };
  }
  // two fingers (or Shift + wheel) move the plot as a page scrolls under them
  const dx = (e.modifiers.shift ? e.delta.x || e.delta.y : e.delta.x) * (mouse ? LINE : 1);
  const dy = e.modifiers.shift ? 0 : e.delta.y;
  if (!dx && !dy) return null;
  const out: { time?: Span; range?: Range } = {};
  if (dx) out.time = panBy(view, full, (dx / Math.max(1, f.width)) * (view.to - view.from));
  // fingers up show what is under: lower values
  if (dy) out.range = panRange(r, (-dy / Math.max(1, f.bottom - f.top)) * (r[1] - r[0]));
  return out;
}

/** A touchpad pinch over the plot: time and value zoomed together about the pointer. */
export function plotPinch(delta: number, at: { x: number; y: number }, f: Frame, view: Span, full: Span, r: Range): { time: Span; range: Range } {
  const k = 1 + delta;
  return { time: zoomAbout(view, full, timeAt(f, view, at.x), k), range: zoomRange(r, valueAt(f, r, at.y), k) };
}

/** A drag with the hand: the plot moved under the pointer by (dx, dy) points since it went down, from where it was then. */
export function handDrag(dx: number, dy: number, f: Frame, view0: Span, full: Span, r0: Range): { time: Span; range: Range } {
  return {
    time: panBy(view0, full, (-dx / Math.max(1, f.width)) * (view0.to - view0.from)),
    range: panRange(r0, (dy / Math.max(1, f.bottom - f.top)) * (r0[1] - r0[0])),
  };
}
