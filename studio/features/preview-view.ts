// How the preview's canvas is zoomed and moved, and which wheel moves what. Kept free of the UI so the rules can be
// tested on their own.
//
// - The preview's body is a canvas, as After Effects' composition panel or Figma's: the frame sits on it, and the
//   canvas around it shows no content (only the frame's area is drawn) but keeps outlines and handles, so an element
//   placed outside the frame (a title that enters from above) is still seen, picked and dragged there.
// - At 1× and unmoved (`WHOLE`) the frame is whole and fits the body, centred across and level with its top, as it
//   always has. From there it zooms out to see what lies around the frame (`MIN_ZOOM`) or in for detail (`MAX_ZOOM`),
//   and moves freely, but always keeps `KEEP` points of itself inside the body, so it can never be lost.
// - The stage draws only the part of the frame inside the body (`mask`), told where the whole frame is in it
//   (`stage`): a native renderer or a web view never holds pictures of what does not show.
// - A touchpad pinch, or Ctrl/⌘ + a wheel (a mouse's notches or a touchpad's two fingers), zooms about the pointer: the
//   frame point under it stays under it.
// - Any other wheel moves the canvas, as a page scrolls: a mouse wheel up and down, Shift + wheel across, two fingers
//   on a touchpad the way they move. Alt + wheel is left to time (wheel-scrub.ts: a frame a notch).
import type { Wheel } from './wheel-scrub.ts';
import { LINE } from './wheel-scrub.ts';

export type Size = { width: number; height: number };
export type Point = { x: number; y: number };
/** Inset from the canvas edges where the fitted whole frame sits at 1× (the canvas itself still reaches edge-to-edge);
 * `middle`, in the middle of the height left rather than level with the top. */
export type Inset = { top?: number; left?: number; right?: number; bottom?: number; middle?: boolean };
/** How far in (1: the frame fitted to the body) and how far the frame is moved from where it sits fitted (the body's
 * points). */
export type View = { zoom: number; pan: Point };

export const MIN_ZOOM = 0.1;
export const MAX_ZOOM = 8;
export const WHOLE: View = { zoom: 1, pan: { x: 0, y: 0 } };
/** The stops the zoom buttons go through. */
export const ZOOM_STEPS = [0.1, 0.25, 0.5, 0.75, 1, 1.5, 2, 3, 4, 6, 8];
/** How fast a wheel zooms: a mouse notch (three lines of 16 points) is about 1.2×. */
export const WHEEL_ZOOM = 0.004;
/** How much of the frame (points) stays inside the body however far the canvas is moved. */
export const KEEP = 48;

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
export const clampZoom = (z: number) => clamp(Number.isFinite(z) ? z : 1, MIN_ZOOM, MAX_ZOOM);
/** Whether the canvas shows anything but the frame fitted (zoomed, or moved). */
export const isMoved = (v: View) => Math.abs(v.zoom - 1) > 1e-3 || Math.abs(v.pan.x) > 0.5 || Math.abs(v.pan.y) > 0.5;

/** The next stop in (+1) or out (−1) from `z`. */
export function stepZoom(z: number, dir: 1 | -1) {
  const next = dir > 0 ? ZOOM_STEPS.find((s) => s > z + 1e-3) : [...ZOOM_STEPS].reverse().find((s) => s < z - 1e-3);
  return next ?? (dir > 0 ? MAX_ZOOM : MIN_ZOOM);
}

/** The frame fitted whole to the body: its size, and where its centre sits (centred across, level with the top inset). */
function fitted(room: Size, film: Size, inset?: Inset) {
  const top = inset?.top ?? 0,
    left = inset?.left ?? 0,
    right = inset?.right ?? 0,
    bottom = inset?.bottom ?? 0;
  const innerW = Math.max(0, room.width - left - right);
  const innerH = Math.max(0, room.height - top - bottom);
  const a = film.width > 0 && film.height > 0 ? film : { width: 16, height: 9 };
  const fit = Math.max(0, Math.min(innerW / a.width, innerH / a.height));
  const width = a.width * fit,
    height = a.height * fit;
  return { width, height, home: { x: left + innerW / 2, y: top + (inset?.middle ? innerH : height) / 2 } };
}

/** A centre along one axis kept so that `keep` points of a frame `size` long stay inside `0 … span`. */
function kept(c: number, size: number, span: number) {
  const keep = Math.min(KEEP, size, span);
  return clamp(c, keep - size / 2, span - keep + size / 2);
}

/**
 * Where things are, in the body's points: `image`, the whole frame at this zoom (it may reach past the body, or lie
 * well inside it); `mask`, the part of it inside the body (whole points), which the stage draws; `stage`, the whole
 * frame in the mask's points, as the stage is told it; `view` as kept (moved back where it would lose the frame);
 * `fitWidth`, the frame's width fitted whole.
 */
export function frame(room: Size, film: Size, view: View, inset?: Inset) {
  const f = fitted(room, film, inset);
  const zoom = clampZoom(view.zoom);
  const width = f.width * zoom,
    height = f.height * zoom;
  const px = Number.isFinite(view.pan.x) ? view.pan.x : 0;
  const py = Number.isFinite(view.pan.y) ? view.pan.y : 0;
  const cx = kept(f.home.x + px, width, room.width);
  const cy = kept(f.home.y + py, height, room.height);
  const image = { x: cx - width / 2, y: cy - height / 2, width, height };
  const left = clamp(Math.round(image.x), 0, Math.floor(room.width)),
    top = clamp(Math.round(image.y), 0, Math.floor(room.height));
  const right = clamp(Math.round(image.x + width), left, Math.floor(room.width)),
    bottom = clamp(Math.round(image.y + height), top, Math.floor(room.height));
  const mask = { left, top, width: right - left, height: bottom - top };
  return {
    room,
    mask,
    image,
    stage: { x: image.x - left, y: image.y - top, width, height },
    view: { zoom, pan: { x: cx - f.home.x, y: cy - f.home.y } },
    fitWidth: f.width,
  };
}

/** The view at zoom `z`, keeping the frame point under `at` (the body's points) where it is; without `at`, about the
 * middle of the part of the frame that shows. */
export function zoomAt(room: Size, film: Size, from: View, z: number, at?: Point, inset?: Inset): View {
  const before = frame(room, film, from, inset);
  const zoom = clampZoom(z);
  if (before.image.width <= 0 || before.image.height <= 0) return { zoom, pan: before.view.pan };
  const p = at ?? { x: before.mask.left + before.mask.width / 2, y: before.mask.top + before.mask.height / 2 };
  // the frame point under the pointer, put under it again at the new size
  const u = (p.x - before.image.x) / before.image.width;
  const v = (p.y - before.image.y) / before.image.height;
  const f = fitted(room, film, inset);
  const width = f.width * zoom,
    height = f.height * zoom;
  const pan = { x: p.x - u * width + width / 2 - f.home.x, y: p.y - v * height + height / 2 - f.home.y };
  return frame(room, film, { zoom, pan }, inset).view;
}

/** The view after the canvas is moved `dx`, `dy` points on screen: it follows the fingers or the pointer. */
export function panBy(room: Size, film: Size, from: View, dx: number, dy: number, inset?: Inset): View {
  const f = frame(room, film, from, inset);
  if (!dx && !dy) return f.view;
  return frame(room, film, { zoom: f.view.zoom, pan: { x: f.view.pan.x + dx, y: f.view.pan.y + dy } }, inset).view;
}

/** A wheel that also says whether Ctrl or ⌘ is held. */
export type ZoomWheel = Wheel & {
  modifiers: Wheel['modifiers'] & { control?: boolean; platform?: boolean };
};

/** What a wheel over the preview does: zoom by a factor, move the canvas by points, or neither (`null`: Alt, left to
 * time, wheel-scrub.ts). */
export type WheelMove = { zoom: number } | { pan: Point } | null;

export function previewWheel(e: ZoomWheel): WheelMove {
  const lines = e.deltaMode === 'lines' ? LINE : 1;
  if (e.modifiers.control || e.modifiers.platform) {
    const d = lines * (e.delta.y || e.delta.x);
    return d ? { zoom: Math.exp(-d * WHEEL_ZOOM) } : null;
  }
  if (e.modifiers.alt) return null;
  let dx = e.delta.x * lines,
    dy = e.delta.y * lines;
  // Shift turns a wheel sideways (macOS does it already, and gives the move across)
  if (e.modifiers.shift && !dx) [dx, dy] = [dy, 0];
  return dx || dy ? { pan: { x: -dx, y: -dy } } : null;
}

/** The zoom as people read it, against the frame fitted to the body: 100%, 250%. */
export const zoomText = (zoom: number) => `${Math.round(zoom * 100)}%`;
