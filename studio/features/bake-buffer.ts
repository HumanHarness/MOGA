// 等烘焙 (preview-quality.ts, the default where the preview bakes): playing up to a second this computer cannot paint at
// the film's rate, and which is not baked yet, stops before it, as a video player stops to buffer, and plays on by
// itself once that second and the next ones are baked (BUFFER of them), so what plays is the film at its own rate.
// A second counts as heavy once it played too slowly here (bake-preview.ts heardPace); and while playing, a second whose
// frames come too slowly (fewer than SHORT of the film's in a quarter second) stops playing where it is.
// Meanwhile the bake runs at once, those seconds first (bake-preview.ts), and the preview says how far it is
// (bake-bar.tsx BufferNote), and each second baked asks whether it can play on (resume). Pressing play or moving the
// playhead ends the wait; 直接播放 plays on live too, and the seconds it skipped are not waited for again until the
// film changes.
import { WEB } from '../api';
import { duration, playhead, playing } from '../store';
import { bakeView, buffering, markSlow, ready, slowSeconds } from './bake-status';
import { previewStall } from './preview-quality';

/** Seconds baked before playing on. */
const BUFFER = 3;
/** How near the end of a second (s) playing must be to stop before the next. */
const LEAD = 0.12;
/** Seconds played through live while 等烘焙 was on, per film as it is (bakeView's key). */
const passed = new Map<string, Set<number>>();

/** How long a stretch of frames the pace is read over (ms), and how long after playing starts it is not read (the
 * stage's first frames are slow everywhere). */
const WINDOW_MS = 250;
const WARM_MS = 500;
/** Fewer frames than this share of the film's in the window: this computer cannot paint the second playing live. */
const SHORT = 0.7;
/** When the stage's frames came lately, and when this run of playing began. */
let heard: number[] = [];
let runFrom = 0;
let lastT = -1;

/** The stage showed the frame at t now: whether frames come too slowly to be the film at its rate. */
function behind(t: number, fps: number, now: number): boolean {
  if (t < lastT || now - (heard.at(-1) ?? 0) > 400) {
    heard = [];
    runFrom = now;
  }
  lastT = t;
  heard.push(now);
  while (heard.length && heard[0]! < now - WINDOW_MS) heard.shift();
  return now - runFrom > WARM_MS && heard.length < SHORT * fps * (WINDOW_MS / 1000);
}

/** Playing at t: where to stop and wait (t itself when the second playing turns out too heavy, or the start of the next
 * second when that one is known heavy), or null to play on. */
export function stallAt(name: string, t: number, fps: number, now = performance.now()): number | null {
  const late = behind(t, fps, now);
  if (WEB || previewStall() !== 'wait') return null;
  const v = bakeView();
  if (!v.key.startsWith(`${name}|`)) return null;
  const here = Math.floor(t);
  const done = (s: number) => ready(v, s) || passed.get(v.key)?.has(s);
  // the second playing paints too slowly and is not baked: stop where it is (the first time through costs a moment)
  if (late && !done(here)) {
    markSlow(name, [here]);
    return Math.round(t * fps) / fps;
  }
  const s = here + 1;
  if (s >= Math.ceil(duration()) || t < s - LEAD || done(s)) return null;
  const slow = slowSeconds().get(name);
  return slow?.has(s) || slow?.has(s - 1) ? s : null;
}

/** Stops at t and waits for its second and the next ones to bake. */
export function stall(name: string, t: number) {
  const v = bakeView();
  const seconds: number[] = [];
  for (let k = Math.floor(t); k < Math.min(Math.floor(t) + BUFFER, Math.ceil(duration())); k++) if (!ready(v, k)) seconds.push(k);
  heard = [];
  // stopped first, so the wait does not read as play pressed during it
  playing.set(false);
  playhead.set(t);
  buffering.set({ composition: name, at: t, seconds });
}

/** Plays on from where it waits, live where seconds are still not baked. */
export function playThrough() {
  const b = waiting();
  if (!b) return;
  const key = bakeView().key;
  const set = passed.get(key) ?? passed.set(key, new Set()).get(key)!;
  for (const s of b.seconds) set.add(s);
  buffering.set(null);
  playing.set(true);
}

/** What playing waits for now: none once play was pressed or the playhead moved away meanwhile. */
export function waiting() {
  const b = buffering();
  return b && !playing() && Math.abs(playhead() - b.at) <= 0.5 && bakeView().key.startsWith(`${b.composition}|`) ? b : null;
}

/** A second was baked (bake-preview.ts): plays on once every second waited for is. */
export function resume() {
  const b = waiting();
  const v = bakeView();
  if (!b || !b.seconds.every((s) => ready(v, s))) return;
  buffering.set(null);
  playing.set(true);
}
