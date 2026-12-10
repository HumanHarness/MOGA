// Bake, then play (the round button beside play, where the preview bakes): as an editor renders a stretch before it
// plays it, the seconds from the playhead to the end of the play bar's stretch are baked first (bake-preview.ts puts
// them before all others), the button's ring fills as they are, and the film plays from there once every one is, at its
// own rate. Pressing play, the button again, or moving the playhead ends it. Play alone plays at once: baked seconds
// play as video, the rest live, dropping frames where this computer cannot keep up (as an editor's preview does).
import { BAKES } from '../api';
import { duration, playhead, playing, timeline } from '../store';
import { playbackFps } from './preview-stage';
import { bakeView, bakeFirst, bakePlayed, bakeProgress, ready } from './bake-status';
import { layerSpan } from './layer-focus';

/** Bakes from the playhead (the start, at the stretch's end) to the end of the play bar's stretch, then plays. */
export function bakeThenPlay(name: string) {
  if (!BAKES || !name) return;
  if (waiting()) return bakeFirst.set(null);
  const span = layerSpan();
  const from = span?.from ?? 0;
  const to = Math.min(span?.to ?? duration(), duration());
  let at = playhead();
  if (at < from || at >= to - 1 / 30) at = from;
  const v = bakeView();
  const seconds: number[] = [];
  for (let s = Math.floor(at); s < Math.ceil(to); s++) seconds.push(s);
  playing.set(false);
  playhead.set(at);
  if (!v.checking && seconds.every((s) => ready(v, s))) {
    bakePlayed.set(true);
    return playing.set(true);
  }
  bakeFirst.set({ composition: name, at, seconds });
}

/** What is being baked before playing: none once play was pressed or the playhead moved away meanwhile. */
export function waiting() {
  const b = bakeFirst();
  return b && !playing() && Math.abs(playhead() - b.at) <= 0.5 && bakeView().key.startsWith(`${b.composition}|`) ? b : null;
}

/** The least the ring shows once it waits, so pressing the button shows at once that it started. */
const FIRST_ARC = 0.04;

/** How far the second baking now is (0 to 1), if it is one waited for. */
function partial(b: { composition: string; seconds: number[] }) {
  const p = bakeProgress();
  const v = bakeView();
  return p && p.composition === b.composition && v.baking === p.second && b.seconds.includes(p.second) && !ready(v, p.second)
    ? { second: p.second, share: p.share }
    : null;
}

/** How far it is, frame by frame: the seconds waited for that are baked, and the part of the one baking now, as a
 * share of them all (at least a first arc), or null when nothing is waiting. */
export function bakedShare(): number | null {
  const b = waiting();
  if (!b) return null;
  const v = bakeView();
  const done = b.seconds.filter((s) => ready(v, s)).length + (partial(b)?.share ?? 0);
  return Math.max(FIRST_ARC, done / Math.max(1, b.seconds.length));
}

/** Seconds done and seconds in all, for the words beside the button ("12 / 55 s"), or null when nothing is waiting. */
export function bakeCount(): { done: number; total: number } | null {
  const b = waiting();
  if (!b) return null;
  const v = bakeView();
  return { done: b.seconds.filter((s) => ready(v, s)).length, total: b.seconds.length };
}

/** Playing at under this share of the composition's frame rate counts as stalling. */
const STALL_SHARE = 0.6;
/** Whether playing stalls because the seconds it plays are not baked yet: it paints them live, and this computer cannot
 * keep up. The flame beside play then says so and what to do (BakeCount, BakePlayButton), so a person sees why it is
 * slow, as an editor's render bar does. */
export function stalling(): boolean {
  if (!BAKES || !playing() || waiting()) return false;
  const fps = playbackFps();
  const rate = timeline()?.fps ?? 30;
  return fps !== null && fps < rate * STALL_SHARE && !ready(bakeView(), Math.floor(playhead()));
}

/** What this wait has baked so far, for the play bar to draw in the accent colour as it grows: its baked seconds,
 * joined where they meet, and the part of the second baking now from its start. Empty when nothing is waiting. */
export function bakingRanges(): { from: number; to: number }[] {
  const b = waiting();
  if (!b) return [];
  const v = bakeView();
  const p = partial(b);
  const ends = b.seconds
    .filter((s) => v.baked.has(s))
    .map((s) => ({ from: s, to: s + 1 }))
    .concat(p && p.share > 0 ? [{ from: p.second, to: p.second + p.share }] : [])
    .sort((x, y) => x.from - y.from);
  const out: { from: number; to: number }[] = [];
  for (const r of ends) {
    const prev = out[out.length - 1];
    if (prev && prev.to >= r.from) prev.to = Math.max(prev.to, r.to);
    else out.push({ ...r });
  }
  return out;
}

/** A second was baked (bake-preview.ts): plays once every second waited for is. */
export function resume() {
  const b = waiting();
  const v = bakeView();
  if (!b || v.checking || !b.seconds.every((s) => ready(v, s))) return;
  bakeFirst.set(null);
  bakePlayed.set(true);
  playing.set(true);
}

/** Playing what bake, then play baked: nothing else bakes meanwhile, so it plays at the film's rate. Ends once it
 * stops playing (preview-stage.ts). */
export const playingBaked = () => bakePlayed() && playing();
