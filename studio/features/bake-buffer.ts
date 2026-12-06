// 等烘焙 (preview-quality.ts, the default where the preview bakes): playing up to a second this computer cannot paint at
// the film's rate, and which is not baked yet, stops before it, as a video player stops to buffer, and plays on by
// itself once that second and the next ones are baked (BUFFER of them), so what plays is the film at its own rate.
// A second counts as heavy once it played too slowly here (bake-preview.ts heardPace), or while the second playing does.
// Meanwhile the bake runs at once, those seconds first (bake-preview.ts), and the preview says how far it is
// (bake-bar.tsx BufferNote), and each second baked asks whether it can play on (resume). Pressing play or moving the
// playhead ends the wait; 直接播放 plays on live too, and the seconds it skipped are not waited for again until the
// film changes.
import { WEB } from '../api';
import { duration, playhead, playing } from '../store';
import { bakeView, buffering, ready, slowSeconds } from './bake-status';
import { previewStall } from './preview-quality';

/** Seconds baked before playing on. */
const BUFFER = 3;
/** How near the end of a second (s) playing must be to stop before the next. */
const LEAD = 0.12;
/** Seconds played through live while 等烘焙 was on, per film as it is (bakeView's key). */
const passed = new Map<string, Set<number>>();

/** Playing at t: the second to stop before, or null to play on. */
export function stallAt(name: string, t: number): number | null {
  if (WEB || previewStall() !== 'wait') return null;
  const v = bakeView();
  if (!v.key.startsWith(`${name}|`)) return null;
  const s = Math.floor(t) + 1;
  if (s >= Math.ceil(duration()) || t < s - LEAD || ready(v, s) || passed.get(v.key)?.has(s)) return null;
  const slow = slowSeconds().get(name);
  return slow?.has(s) || slow?.has(s - 1) ? s : null;
}

/** Stops before second s and waits for it and the next ones to bake. */
export function stall(name: string, s: number) {
  const v = bakeView();
  const seconds: number[] = [];
  for (let k = s; k < Math.min(s + BUFFER, Math.ceil(duration())); k++) if (!ready(v, k)) seconds.push(k);
  // stopped first, so the wait does not read as play pressed during it
  playing.set(false);
  playhead.set(s);
  buffering.set({ composition: name, at: s, seconds });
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
