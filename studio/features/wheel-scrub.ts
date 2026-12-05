// How a wheel over the preview moves the playhead. Kept free of the UI so the rules can be tested on their own.
//
// - Two fingers sideways on a touchpad (or Shift + wheel) scrub: a swipe across the frame's width is the whole film.
// - A mouse wheel turned up or down scrubs the same way, so a mouse with no sideways wheel (most of them, and most
//   Windows mice) can run through the film too: down goes forward, up goes back.
// - Alt (Option) + a mouse wheel steps one frame a notch, for landing on an exact frame.
// - A touchpad's two fingers up and down do nothing here: a person scrolling past the preview should not move time.
// - Around the frame (the room beside it, the play bar, a note open under it) only a sideways move scrubs
//   (`sidewaysScrub`): there a mouse wheel up and down is left to what scrolls, and Alt to nothing.

/** The part of nsh's `WheelEvent` that decides the move. */
export type Wheel = {
  delta: { x: number; y: number };
  /** `"lines"`: mouse wheel notches; `"points"`: a precise device (a touchpad). */
  deltaMode: 'points' | 'lines';
  modifiers: { shift: boolean; alt: boolean };
};

/** A line of a mouse wheel in points, as nsh counts one (three to a notch on Windows' and macOS' defaults). */
export const LINE = 16;
/** Lines a notch scrolls on the system's default setting. */
export const LINES_PER_NOTCH = 3;

/**
 * Where the playhead goes for one wheel event over a preview `width` points wide, or `null` when the wheel is not
 * for the preview (it stays with whatever scrolls around it). The result stays inside `0 … duration`; a frame step
 * lands on a whole frame.
 */
export function wheelScrub(e: Wheel, at: number, duration: number, width: number, fps: number): number | null {
  if (duration <= 0 || width <= 0) return null;
  const clamp = (t: number) => Math.max(0, Math.min(duration, t));
  const mouse = e.deltaMode === 'lines';
  // a frame a notch: a fast spin that comes as several notches at once still steps by each of them
  if (mouse && e.modifiers.alt) {
    const lines = e.delta.y || e.delta.x;
    if (!lines) return null;
    const notches = Math.sign(lines) * Math.max(1, Math.round(Math.abs(lines) / LINES_PER_NOTCH));
    const last = Math.max(0, Math.round(duration * fps) - 1);
    const frame = Math.max(0, Math.min(last, Math.round(at * fps) + notches));
    return frame / fps;
  }
  let d: number;
  if (e.modifiers.shift) d = e.delta.y || e.delta.x;
  else if (Math.abs(e.delta.x) > Math.abs(e.delta.y)) d = e.delta.x;
  else if (mouse) d = e.delta.y;
  else return null;
  if (!d) return null;
  return clamp(at + ((d * (mouse ? LINE : 1)) / width) * duration);
}

/**
 * Where the playhead goes for a wheel anywhere else in the preview's body, around the frame: only a sideways move
 * (two fingers sideways, a sideways wheel, or Shift + wheel) scrubs, at the frame's rate; anything else is `null`.
 */
export function sidewaysScrub(e: Wheel, at: number, duration: number, width: number, fps: number): number | null {
  if (!e.modifiers.shift && !(Math.abs(e.delta.x) > Math.abs(e.delta.y))) return null;
  return wheelScrub({ ...e, modifiers: { ...e.modifiers, alt: false } }, at, duration, width, fps);
}
