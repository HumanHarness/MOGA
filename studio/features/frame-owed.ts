// The preview's frame while the playhead is dragged. In WebKit (Safari, every browser on an iPad) the stage shares the
// UI's thread and a heavy frame holds it about a second: asked at every step of a drag, the frames queued up and the
// playhead stopped following the hand. There, one frame is drawn at a time: asked while one draws, a time waits, and a
// newer one replaces it (the frames the hand passed over meanwhile are skipped); once the stage says it has drawn
// ("shown"), the UI gets a moment to catch up and the latest time waiting is drawn. So the frame shows live as the hand
// moves, as fast as this device draws, and lands on where the hand stopped. Elsewhere the stage has its own thread and
// draws each time at once.
import { untracked } from 'nsh';
import { here, perScope, scoped } from '../scope';
import { sharedThread } from './preview-quality';

/** Whether the playhead's frame is not drawn yet: drawing, or waiting for the one drawing to finish. */
export const frameOwed = scoped(false);
/** How long the UI gets between two frames drawn on its thread, ms. */
const BREATHE_MS = 60;
/** A frame drawn that never says so frees the way after this long, ms. */
const LOST_MS = 2500;

type Pace = { drawing: boolean; next: number | null; lost?: ReturnType<typeof setTimeout>; gap?: ReturnType<typeof setTimeout> };
const own = perScope((): Pace => ({ drawing: false, next: null }));
let send: (t: number) => void = () => {};

/** Draws the frame at `t` with `draw`: at once, or where the stage shares the UI's thread (and `paced`), after the one
 * drawing now, unless a newer time comes first. */
export function drawFrame(t: number, draw: (t: number) => void, paced = true) {
  send = draw;
  const o = own();
  if (!sharedThread || !paced) {
    o.next = null;
    return draw(t);
  }
  frameOwed.set(true);
  if (o.drawing) return void (o.next = t);
  start(o, t);
}

function start(o: Pace, t: number) {
  const w = here();
  o.drawing = true;
  o.next = null;
  clearTimeout(o.lost);
  o.lost = setTimeout(() => w.run(() => shown()), LOST_MS);
  send(t);
}

/** The stage drew the frame it was asked for: the next one waiting, after a breath. */
export function shown() {
  const o = own();
  const w = here();
  clearTimeout(o.lost);
  clearTimeout(o.gap);
  if (o.next === null) {
    o.drawing = false;
    return frameOwed.set(false);
  }
  o.gap = setTimeout(
    () =>
      requestAnimationFrame(() =>
        w.run(() => {
          if (o.next === null) {
            o.drawing = false;
            return frameOwed.set(false);
          }
          start(o, o.next);
        }),
      ),
    BREATHE_MS,
  );
}

/** A new page, or playing: nothing drawing any more, nothing owed. */
export function frameReset() {
  const o = own();
  clearTimeout(o.lost);
  clearTimeout(o.gap);
  o.drawing = false;
  o.next = null;
  if (untracked(frameOwed)) frameOwed.set(false);
}
