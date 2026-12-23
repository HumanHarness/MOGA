// The timeline's time zoom as numbers (timeline-view.ts holds the view; docs/decisions/timeline.md §7.16): zooming
// about a point keeps the moment under it, and what a wheel over the lanes asks for.

import type { TimelineRow } from '../../core/timeline-edit-rpc.ts';

/** The ruler and lanes reach the last clip without changing the composition's duration. */
export function laneEnd(duration: number, rows: TimelineRow[]) {
  let end = duration;
  for (const row of rows) for (const clip of row.clips) end = Math.max(end, clip.end);
  return end;
}

/** The most points one frame may take, zoomed all the way in. */
export const MOST_PX_A_FRAME = 32;

/** A view on time: points a second and the first second shown. */
export type TimeView = { pps: number; from: number };

/** `v` zoomed by `k` about the point `at` points into the lanes' window, the zoom held between `least` and `most`:
 * the moment under `at` stays under it. */
export function aboutPoint(v: TimeView, k: number, at: number, least: number, most: number): TimeView {
  const t = v.from + at / v.pps;
  const pps = Math.max(least, Math.min(most, v.pps * k));
  return { pps, from: t - at / pps };
}

/** What a wheel over the lanes does: Ctrl or ⌘ zooms about the pointer, Shift or a sideways move scrolls time (points,
 * positive later); up and down alone is the rows' (null). */
export type TimeWheel = { zoom: number } | { scroll: number } | null;
/** One wheel notch's points, for wheels that count notches. */
const LINE = 40;
/** How much a point of wheel zooms (a notch about 1.25×). */
const WHEEL_ZOOM = 0.0056;
export function timeWheel(e: {
  delta: { x: number; y: number };
  deltaMode: 'points' | 'lines';
  modifiers: { control: boolean; platform: boolean; shift: boolean };
}): TimeWheel {
  const k = e.deltaMode === 'lines' ? LINE : 1;
  if (e.modifiers.control || e.modifiers.platform) {
    const d = k * (e.delta.y || e.delta.x);
    return d ? { zoom: Math.exp(-d * WHEEL_ZOOM) } : null;
  }
  if (e.modifiers.shift) {
    const d = k * (e.delta.y || e.delta.x);
    return d ? { scroll: d } : null;
  }
  return Math.abs(e.delta.x) > Math.abs(e.delta.y) ? { scroll: k * e.delta.x } : null;
}

/** Manual scrolling reaches the last clip. Playback turns pages within the composition. */
export function pageFrom(from: number, shown: number, end: number, duration: number, follow: number | null) {
  const start = Math.max(0, Math.min(from, end - shown));
  if (follow === null || (follow >= start && follow < start + shown)) return start;
  return Math.max(0, Math.min(follow, duration - shown));
}
