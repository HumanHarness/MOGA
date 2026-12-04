// How the camera panel frames its picture at a zoom and a pan. Kept free of the UI so the rules can be tested alone.
//
// - Fit `contain` (the default) at 1×: the picture is whole, at its own aspect, as large as the room allows. Fit `cover`
//   at 1×: it is cropped to the room's aspect and fills it (a tall, narrow panel loses the sides).
// - The zoom scales either. Wherever the picture is larger than the room, it is cut to the room on that side and the
//   part shown is where the pan puts it, kept inside the picture, so what shows is always covered.
// - The pan is kept in the camera's own picture (fractions of its width and height from its centre, before any
//   mirroring), so it survives a resize, a new zoom or turning the mirror on; on screen a mirrored picture runs the
//   other way, and a drag moves the picture with the pointer either way.

export type Size = { width: number; height: number };
/** Where the part shown is centred, as a fraction of the picture from its centre (−0.5 … 0.5), unmirrored. */
export type Pan = { x: number; y: number };
/** What the panel shows of one camera: how far in, and where. */
export type View = { zoom: number; pan: Pan };

export const MIN_ZOOM = 1;
export const MAX_ZOOM = 4;
/** The stops the zoom buttons go through. */
export const ZOOM_STEPS = [1, 1.5, 2, 3, 4];
export const WHOLE: View = { zoom: 1, pan: { x: 0, y: 0 } };

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
export const clampZoom = (z: number) => clamp(Number.isFinite(z) ? z : 1, MIN_ZOOM, MAX_ZOOM);
/** The next stop in (+1) or out (−1) from `z`. */
export function stepZoom(z: number, dir: 1 | -1) {
  const next = dir > 0 ? ZOOM_STEPS.find((s) => s > z + 1e-3) : [...ZOOM_STEPS].reverse().find((s) => s < z - 1e-3);
  return next ?? (dir > 0 ? MAX_ZOOM : MIN_ZOOM);
}

/** How the picture meets the body at 1×: whole and letterboxed (`contain`), or cropped to fill it (`cover`). */
export type Fit = 'contain' | 'cover';

/**
 * The box the picture is cut to (`mask`, centred in the room) and where the picture lies in it (`image`, its top left
 * in the mask's points and its size), on screen: for a mirrored picture the pan runs the other way. The picture is
 * scaled by the fit, then by the zoom; the mask is the picture's box cut to the room, so in `contain` at 1× it is the
 * whole picture, and wherever the picture is larger than the room it fills the room on that side and pans there.
 * `pan` is the pan kept inside the picture at this size.
 */
export function frame(room: Size, picture: Size, view: View, mirror: boolean, fit: Fit = 'contain') {
  const a = picture.width > 0 && picture.height > 0 ? picture : { width: 16, height: 9 };
  const contain = Math.max(0, Math.min(room.width / a.width, room.height / a.height));
  const cover = Math.max(0, Math.max(room.width / a.width, room.height / a.height));
  const k = (fit === 'cover' ? cover : contain) * clampZoom(view.zoom);
  const w = a.width * k;
  const h = a.height * k;
  const mask = { width: Math.floor(Math.min(room.width, w)), height: Math.floor(Math.min(room.height, h)) };
  // how far the centre of what shows may move from the picture's centre, as a fraction of the picture
  const mx = w > mask.width + 0.5 ? (w - mask.width) / 2 / w : 0;
  const my = h > mask.height + 0.5 ? (h - mask.height) / 2 / h : 0;
  const pan = { x: clamp(view.pan.x, -mx, mx), y: clamp(view.pan.y, -my, my) };
  const sx = mirror ? -1 : 1;
  return {
    mask,
    image: { x: (mask.width - w) / 2 - sx * pan.x * w, y: (mask.height - h) / 2 - pan.y * h, width: w, height: h },
    pan,
    pannable: mx > 0 || my > 0,
  };
}

/** The pan after the picture is dragged `dx`, `dy` points on screen from where it was at `from`: it follows the pointer. */
export function dragPan(room: Size, picture: Size, from: View, dx: number, dy: number, mirror: boolean, fit: Fit = 'contain'): Pan {
  const f = frame(room, picture, from, mirror, fit);
  if (!f.pannable) return f.pan;
  const moved = { x: f.pan.x - ((mirror ? -1 : 1) * dx) / f.image.width, y: f.pan.y - dy / f.image.height };
  return frame(room, picture, { zoom: from.zoom, pan: moved }, mirror, fit).pan;
}

/**
 * The view at zoom `z`, keeping the point of the picture under `at` (points from the mask's top left) where it is,
 * as a wheel or a pinch zooms about the pointer; without `at`, about the middle of what shows.
 */
export function zoomAt(room: Size, picture: Size, from: View, z: number, mirror: boolean, at?: { x: number; y: number }, fit: Fit = 'contain'): View {
  const zoom = clampZoom(z);
  const before = frame(room, picture, from, mirror, fit);
  const after = frame(room, picture, { zoom, pan: before.pan }, mirror, fit);
  if (!at || !before.pannable) return { zoom, pan: after.pan };
  const sx = mirror ? -1 : 1;
  // the picture's point under the pointer, as a fraction from its centre, unmirrored
  const u = (sx * (at.x - before.image.x - before.image.width / 2)) / before.image.width;
  const v = (at.y - before.image.y - before.image.height / 2) / before.image.height;
  // put it under the pointer again at the new size
  const ox = sx * (at.x - after.mask.width / 2);
  const oy = at.y - after.mask.height / 2;
  const pan = { x: u - ox / after.image.width, y: v - oy / after.image.height };
  return { zoom, pan: frame(room, picture, { zoom, pan }, mirror, fit).pan };
}

/** A saved view read back: anything that is not one is the whole picture. */
export function readView(v: unknown): View {
  const o = v as { zoom?: unknown; pan?: { x?: unknown; y?: unknown } } | null;
  if (!o || typeof o.zoom !== 'number') return WHOLE;
  const n = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) ? clamp(x, -0.5, 0.5) : 0);
  return { zoom: clampZoom(o.zoom), pan: { x: n(o.pan?.x), y: n(o.pan?.y) } };
}
