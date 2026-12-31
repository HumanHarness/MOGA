// Where the words open (selection-toolbar.tsx) until the person moves them, all in the window's points: right by what
// they are about on the frame, never over it, or beside the whole frame (docs/decisions/feedback.md#pick-toolbar).

export type Size = { w: number; h: number };
export type Rect = { x: number; y: number; w: number; h: number };
/** Left edge, and foot from the window's foot: it grows upward. */
export type At = { x: number; b: number };

/** Between what the words are about and the words opened by it. */
const GAP = 16;
/** Room between the words and the window's edge. */
const EDGE = 8;
/** Left free past the words' side when there is room, so words that wrap onto a few more lines do not send them to
 * another side while the person types. */
const GROW = 96;

const within = (v: number, size: number, room: number) => Math.max(EDGE, Math.min(v, room - size - EDGE));

/** By `it`, a part of the frame: under it, else over it, else at its right, else at its left; null when no side has room. */
export function byPick(area: Size, size: Size, it: Rect | null): At | null {
  if (!it) return null;
  const x = within(it.x + (it.w - size.w) / 2, size.w, area.w);
  const y = within(it.y + (it.h - size.h) / 2, size.h, area.h);
  const sides = [
    { room: area.h - (it.y + it.h) - size.h, x, y: it.y + it.h + GAP, grows: true },
    { room: it.y - size.h, x, y: it.y - GAP - size.h, grows: true },
    { room: area.w - (it.x + it.w) - size.w, x: it.x + it.w + GAP, y, grows: false },
    { room: it.x - size.w, x: it.x - GAP - size.w, y, grows: false },
  ].filter((s) => s.room >= GAP + EDGE);
  const side = sides.find((s) => !s.grows || s.room >= GAP + EDGE + GROW) ?? sides[0];
  return side ? { x: side.x, b: area.h - side.y - size.h } : null;
}

/** Beside the whole `frame`, so it stays in sight: at its right (their foot on the frame's foot), else
 * under it, else at its left, over the panels there; null when there is no room by it or the frame is not known. */
export function besideFrame(area: Size, size: Size, frame: Rect | null): At | null {
  if (!frame) return null;
  const foot = Math.max(EDGE, area.h - (frame.y + frame.h));
  const right = frame.x + frame.w + GAP;
  if (right + size.w + EDGE <= area.w) return { x: right, b: foot };
  const below = frame.y + frame.h + GAP;
  if (below + size.h + EDGE <= area.h) return { x: within(frame.x + (frame.w - size.w) / 2, size.w, area.w), b: area.h - below - size.h };
  const left = frame.x - GAP - size.w;
  if (left >= EDGE) return { x: left, b: foot };
  return null;
}
