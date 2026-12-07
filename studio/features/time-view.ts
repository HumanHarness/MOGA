// The window of time the preview's play bar shows, zoomed in to work on keyframes, and how the wheel, a pinch and a
// drag move it. Kept free of the UI so the rules can be tested on their own (test/time-view.test.ts).
//
// - Over the play bar a mouse wheel up zooms in and down zooms out, about the pointer: the moment under it stays under
//   it. Ctrl/⌘ + wheel (a browser's touchpad pinch) and a touchpad pinch zoom the same way.
// - Zoomed in, two fingers sideways, a sideways wheel or Shift + wheel move the window along the film; zoomed out they
//   scrub, as anywhere around the frame (wheel-scrub.ts). Alt + a mouse wheel steps a frame a notch, as over the frame.
// - The window never goes past the bar's stretch, and never shows less than `MIN_SPAN` seconds.
// - While the playhead moves on outside the window (it plays on, or a comment took it elsewhere), the window turns
//   page by page to keep it in sight; moved by hand away from a playhead that stays still, it stays where it was put.
// - Dragging time: Alt moves it a tenth as fast, for an exact frame; Shift three times as fast.
import { LINE, wheelScrub, type Wheel } from './wheel-scrub.ts';

/** A stretch of the composition's clock, in seconds. */
export type Span = { from: number; to: number };
/** The window as it was last set by hand: over which stretch (`full`, so a window set on one tab is not read on another
 * with a different stretch), and where the playhead was then (`at`). */
export type TimeZoom = { full: Span; view: Span; at: number };

/** The least the bar shows when zoomed all the way in (seconds): a quarter of a second, about eight frames. */
export const MIN_SPAN = 0.25;
/** How much a point of wheel zooms (the camera's rate, camera.tsx): a notch of three lines is about 1.2×. */
export const WHEEL_ZOOM = 0.004;
/** How fast a drag moves time with a modifier held, against the pointer's travel. */
export const TIME_SPEEDS = { shift: 3, alt: 0.1 } as const;

/** The speed a drag moves time at with these modifiers held. */
export const timeSpeed = (m?: { shift?: boolean; alt?: boolean }) => (m?.alt ? TIME_SPEEDS.alt : m?.shift ? TIME_SPEEDS.shift : 1);

const len = (s: Span) => s.to - s.from;
const EPS = 1e-6;

/** Whether two stretches are the same, to a microsecond. */
export const sameSpan = (a: Span, b: Span) => Math.abs(a.from - b.from) < EPS && Math.abs(a.to - b.to) < EPS;

/** `v` held inside `full`: no shorter than MIN_SPAN (or the whole, when that is shorter), no longer than the whole,
 * moved back inside it rather than cut. */
export function clampView(v: Span, full: Span): Span {
  const whole = len(full);
  const span = Math.min(whole, Math.max(Math.min(MIN_SPAN, whole), len(v)));
  const from = Math.max(full.from, Math.min(full.to - span, v.from));
  return { from, to: from + span };
}

/** Whether `v` shows all of `full`. */
export const isWhole = (v: Span, full: Span) => len(v) >= len(full) - EPS;

/** The window zoomed by `k` (above 1 in, below 1 out) about the moment `t`: `t` stays where it was in the window. */
export function zoomAbout(v: Span, full: Span, t: number, k: number): Span {
  if (!(k > 0) || !Number.isFinite(k)) return v;
  const f = len(v) > 0 ? Math.max(0, Math.min(1, (t - v.from) / len(v))) : 0.5;
  const span = len(v) / k;
  const whole = len(full);
  const s = Math.min(whole, Math.max(Math.min(MIN_SPAN, whole), span));
  return clampView({ from: t - f * s, to: t - f * s + s }, full);
}

/** The window moved along the film by `dt` seconds, held inside it. */
export const panBy = (v: Span, full: Span, dt: number): Span => clampView({ from: v.from + dt, to: v.to + dt }, full);

/** The window the bar shows: the whole stretch until a zoom set on this stretch; then that window, or, once the playhead
 * has moved away from where it was when the window was set and is outside it, the page of it (a whole window further
 * on or back) that holds the playhead. */
export function shownView(z: TimeZoom | null, full: Span, playhead: number): Span {
  if (!z || !sameSpan(z.full, full)) return full;
  const v = clampView(z.view, full);
  if (isWhole(v, full)) return full;
  if (Math.abs(playhead - z.at) < EPS || (playhead >= v.from - EPS && playhead <= v.to + EPS)) return v;
  const span = len(v);
  const pages = Math.floor((playhead - v.from) / span);
  return clampView({ from: v.from + pages * span, to: v.from + pages * span + span }, full);
}

/** The zoom kept after a window is set by hand: none once it shows the whole stretch. */
export const keep = (view: Span, full: Span, playhead: number): TimeZoom | null =>
  isWhole(view, full) ? null : { full, view: clampView(view, full), at: playhead };

/** What one wheel event over the play bar does: a new window (`view`), a new playhead (`t`), or nothing (`null`).
 * `x` is the pointer's place on the bar and `width` the bar's, in points. */
export function barWheel(
  e: Wheel & { modifiers: { control?: boolean; platform?: boolean } },
  view: Span,
  full: Span,
  at: number,
  x: number,
  width: number,
  fps: number,
): { view: Span } | { t: number } | null {
  if (width <= 0 || len(full) <= 0) return null;
  const mouse = e.deltaMode === 'lines';
  const pointer = view.from + (Math.max(0, Math.min(width, x)) / width) * len(view);
  // Ctrl/⌘ + wheel (a browser's pinch), or a mouse wheel turned up or down: zoom about the pointer
  if (e.modifiers.control || e.modifiers.platform || (mouse && !e.modifiers.shift && !e.modifiers.alt && Math.abs(e.delta.y) >= Math.abs(e.delta.x))) {
    const d = (mouse ? LINE : 1) * e.delta.y;
    if (!d) return null;
    return { view: zoomAbout(view, full, pointer, Math.exp(-d * WHEEL_ZOOM)) };
  }
  // Alt + a mouse wheel: a frame a notch
  if (mouse && e.modifiers.alt) {
    const t = wheelScrub(e, at, full.to, width, fps);
    return t === null ? null : { t: Math.max(full.from, t) };
  }
  const sideways = e.modifiers.shift || Math.abs(e.delta.x) > Math.abs(e.delta.y);
  if (!sideways) return null;
  const d = (e.modifiers.shift ? e.delta.y || e.delta.x : e.delta.x) * (mouse ? LINE : 1);
  if (!d) return null;
  // zoomed in, the window moves under the fingers as a page scrolls; zoomed out, time moves (a swipe across the bar
  // is the whole stretch)
  if (!isWhole(view, full)) return { view: panBy(view, full, (d / width) * len(view)) };
  return { t: Math.max(full.from, Math.min(full.to, at + (d / width) * len(full))) };
}

/** The window a touchpad pinch leaves: `delta` is how much bigger the pinch made things (0.1: 10 % closer). */
export function pinchView(view: Span, full: Span, delta: number, x: number, width: number): Span {
  if (width <= 0) return view;
  const pointer = view.from + (Math.max(0, Math.min(width, x)) / width) * len(view);
  return zoomAbout(view, full, pointer, 1 + delta);
}
