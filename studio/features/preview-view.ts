// How the preview's frame is zoomed and panned, and which wheel moves what. Kept free of the UI so the rules can be
// tested on their own.
//
// - At 1× the frame is whole and fits the body (the room above the play bar), as it always has.
// - Zoomed in, it grows past its box up to the whole body: the part that shows (`mask`) is the frame cut to the body,
//   centred across. Down the body the frame may sit higher or lower than at 1× (it starts level with the body's top),
//   so a zoom about a point low in the frame keeps that point where it is even while the frame is shorter than the
//   body; it never sits below the body's top, and never shows less of its height than at 1×. Which part shows is the
//   view's `centre`, kept so the frame always covers the mask. The stage page draws the frame at the zoomed size, so what it draws stays sharp (it is DOM,
//   not a picture), but its web view is only the mask: it moves and scales the frame itself (runtime/host.ts "view"),
//   so a web view that cannot tell what a native clip hides (WKWebView) keeps no pictures of what does not show.
//   Picking, outlines and marquees keep working in the frame's own pixels.
// - A touchpad pinch, or Ctrl/⌘ + a wheel (a mouse's notches or a touchpad's two fingers), zooms about the pointer: the
//   frame point under it stays under it, even as the mask grows from the frame's box to the body.
// - Zoomed in, two fingers on a touchpad move the picture the way they move, as a page scrolls under them.
// - Otherwise the wheel keeps its rules (wheel-scrub.ts): two fingers sideways, Shift + wheel or a mouse wheel scrub
//   time. Shift + wheel scrubs at any zoom, so time is always one gesture away.
import type { Wheel } from './wheel-scrub.ts';
import { LINE } from './wheel-scrub.ts';

export type Size = { width: number; height: number };
/** Share of the composition that fits in device pixels when the whole frame is shown. */
export function fittedPreview(room: Size, film: Size | null, dpr: number, uiZoom: number) {
  if (!film || ![film.width, film.height, room.width, room.height, dpr, uiZoom].every((v) => Number.isFinite(v) && v > 0)) return null;
  return { share: Math.min(room.width / film.width, room.height / film.height) * uiZoom * dpr, dpr };
}
export type Point = { x: number; y: number };
/** How far in (1: the frame fitted to the body) and which frame point is at the middle of what shows across and at
 * the middle of the body's height down (fractions of the frame's width and height from its top left). */
export type View = { zoom: number; centre: Point };

export const MIN_ZOOM = 1;
export const MAX_ZOOM = 8;
export const WHOLE: View = { zoom: 1, centre: { x: 0.5, y: 0.5 } };
/** The stops the zoom buttons go through. */
export const ZOOM_STEPS = [1, 1.5, 2, 3, 4, 6, 8];
/** How fast a wheel zooms: a mouse notch (three lines of 16 points) is about 1.2×. */
export const WHEEL_ZOOM = 0.004;

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
export const clampZoom = (z: number) => clamp(Number.isFinite(z) ? z : 1, MIN_ZOOM, MAX_ZOOM);
export const isZoomed = (v: View) => v.zoom > MIN_ZOOM + 1e-3;

/** The next stop in (+1) or out (−1) from `z`. */
export function stepZoom(z: number, dir: 1 | -1) {
  const next = dir > 0 ? ZOOM_STEPS.find((s) => s > z + 1e-3) : [...ZOOM_STEPS].reverse().find((s) => s < z - 1e-3);
  return next ?? (dir > 0 ? MAX_ZOOM : MIN_ZOOM);
}

/**
 * Where things are, in the body's points: `mask`, the box the frame is cut to (its left and top in the body, its size);
 * `image`, the whole frame at this zoom, its top left in the mask's points; and `view` as kept (its centre moved, where
 * needed, so the frame covers the mask).
 */
export function frame(room: Size, film: Size, view: View) {
  const a = film.width > 0 && film.height > 0 ? film : { width: 16, height: 9 };
  const zoom = clampZoom(view.zoom);
  // The web view has an integer viewport. Keep both fitted dimensions inside its zoomed mask so the
  // stage can recover the fitted scale from that viewport even when only the film's bottom edge shows.
  if (zoom > 1) room = { width: Math.floor(room.width), height: Math.floor(room.height) };
  const fit = Math.max(0, Math.min(room.width / a.width, room.height / a.height));
  const fitW = a.width * fit,
    fitH = a.height * fit;
  const w = fitW * zoom,
    h = fitH * zoom;
  const maskSize = (available: number, visible: number, whole: number) =>
    Math.min(Math.floor(available), Math.max(Math.floor(visible), zoom > 1 ? Math.ceil(whole) : 0));
  const mw = maskSize(room.width, w, fitW);
  // down, the frame's top (`t`, the body's points) is at or above the body's top, and as much of the frame shows as
  // at 1× (`a.height * fit`)
  const mid = room.height / 2;
  const t = clamp(mid - view.centre.y * h, fitH - h, 0);
  const mh = maskSize(room.height, t + h, fitH);
  // At a zoom barely above 1×, rounding the mask up can add a fraction of a pixel. Fill that pixel too.
  const cover = zoom > 1 && w && h ? Math.max(1, mw / w, mh / h) : 1;
  const width = w * cover,
    height = h * cover;
  const cx = width > mw + 0.5 ? clamp(view.centre.x, mw / 2 / width, 1 - mw / 2 / width) : 0.5;
  const x = mw / 2 - cx * width;
  const y = clamp(mid - view.centre.y * height, Math.min(0, mh - height), 0);
  return {
    mask: {
      left: Math.floor((room.width - mw) / 2),
      top: 0,
      width: mw,
      height: mh,
    },
    image: { x, y, width, height },
    view: { zoom, centre: { x: cx, y: h > fitH + 0.5 ? (mid - y) / height : 0.5 } },
    pannable: width > mw + 0.5 || height > fitH + 0.5,
  };
}

/** The view at zoom `z`, keeping the frame point under `at` (the body's points) where it is; without `at`, about the
 * middle of what shows. */
export function zoomAt(room: Size, film: Size, from: View, z: number, at?: Point): View {
  const before = frame(room, film, from);
  const zoom = clampZoom(z);
  // without a pointer, about the middle of what shows
  const p = at ?? { x: before.mask.left + before.mask.width / 2, y: before.mask.top + before.mask.height / 2 };
  // the frame point under the pointer
  const u = (p.x - before.mask.left - before.image.x) / before.image.width;
  const v = (p.y - before.mask.top - before.image.y) / before.image.height;
  // at the new size the mask may have grown; put that point under the pointer again
  const sized = frame(room, film, { zoom, centre: before.view.centre });
  const centre = {
    x: u + (sized.mask.left + sized.mask.width / 2 - p.x) / sized.image.width,
    y: v + (room.height / 2 - p.y) / sized.image.height,
  };
  return frame(room, film, { zoom, centre }).view;
}

/** The view after the picture is moved `dx`, `dy` points on screen: it follows the fingers or the pointer. */
export function panBy(room: Size, film: Size, from: View, dx: number, dy: number): View {
  const f = frame(room, film, from);
  if (!f.pannable) return f.view;
  const centre = {
    x: f.view.centre.x - dx / f.image.width,
    y: f.view.centre.y - dy / f.image.height,
  };
  return frame(room, film, { zoom: f.view.zoom, centre }).view;
}

/** A wheel that also says whether Ctrl or ⌘ is held. */
export type ZoomWheel = Wheel & {
  modifiers: Wheel['modifiers'] & { control?: boolean; platform?: boolean };
};

/** What a wheel over the preview does: zoom by a factor, move the picture by points, or neither (`null`: the wheel's
 * time rules decide, wheel-scrub.ts). */
export type WheelMove = { zoom: number } | { pan: Point } | null;

export function previewWheel(e: ZoomWheel, zoomed: boolean): WheelMove {
  const lines = e.deltaMode === 'lines';
  if (e.modifiers.control || e.modifiers.platform) {
    const d = (lines ? LINE : 1) * (e.delta.y || e.delta.x);
    return d ? { zoom: Math.exp(-d * WHEEL_ZOOM) } : null;
  }
  // a touchpad's two fingers move what shows once it is larger than the box; a mouse wheel still scrubs, and Shift
  // scrubs with either
  if (zoomed && !lines && !e.modifiers.shift && (e.delta.x || e.delta.y)) return { pan: { x: -e.delta.x, y: -e.delta.y } };
  return null;
}

/** The zoom as people read it, against the frame fitted to the body: 100%, 250%. */
export const zoomText = (zoom: number) => `${Math.round(zoom * 100)}%`;
