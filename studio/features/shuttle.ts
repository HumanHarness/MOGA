// J K L (docs/decisions/timeline.md §7.6): back, stop, forward, as in Premiere and DaVinci Resolve. Forward is play.
// The stage plays forward only, so back steps the paused playhead one frame earlier each frame's time, drawing each
// frame as a scrub does, until it reaches 0, K, play or any seek stops it. A second J while going back does nothing
// more (one speed).
import { signal, untracked } from 'nsh';
import { playhead, playing } from '../store';
import { frameRate } from './frame-rate';

/** True while J plays backward. */
export const goingBack = signal(false);
let timer: ReturnType<typeof setTimeout> | null = null;
/** The playhead the last backward step set: a different one means someone else moved it, which stops going back. */
let placed = -1;

function stopBack() {
  if (timer) clearTimeout(timer);
  timer = null;
  goingBack.set(false);
}

function stepBack() {
  const fps = frameRate();
  const now = untracked(playhead);
  if (untracked(playing) || Math.abs(now - placed) > 1e-6 || now <= 0) return stopBack();
  placed = Math.max(0, (Math.round(now * fps) - 1) / fps);
  playhead.set(placed);
  timer = setTimeout(stepBack, 1000 / fps);
}

/** J: plays backward from the playhead (paused first). */
export function shuttleBack() {
  if (timer) return;
  playing.set(false);
  goingBack.set(true);
  placed = untracked(playhead);
  stepBack();
}

/** K: stops, whichever way it plays. */
export function shuttleStop() {
  stopBack();
  playing.set(false);
}

/** L: plays forward (stops going back first). */
export function shuttleForward() {
  stopBack();
  playing.set(true);
}
