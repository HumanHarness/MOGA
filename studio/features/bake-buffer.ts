// Bake, then play (the round button beside play, where the preview bakes): as an editor renders a stretch before it
// plays it, the seconds from the playhead to the end of the play bar's stretch are baked first (bake-preview.ts puts
// them before all others), the button's ring fills as they are, and the film plays from there once every one is, at its
// own rate. Pressing play, the button again, or moving the playhead ends it. Play alone plays at once: baked seconds
// play as video, the rest live, dropping frames where this computer cannot keep up (as an editor's preview does).
import { WEB } from '../api';
import { duration, playhead, playing } from '../store';
import { bakeView, bakeFirst, bakePlayed, ready } from './bake-status';
import { layerSpan } from './layer-focus';

/** Bakes from the playhead (the start, at the stretch's end) to the end of the play bar's stretch, then plays. */
export function bakeThenPlay(name: string) {
  if (WEB || !name) return;
  if (waiting()) return bakeFirst.set(null);
  const span = layerSpan();
  const from = span?.from ?? 0;
  const to = Math.min(span?.to ?? duration(), duration());
  let at = playhead();
  if (at < from || at >= to - 1 / 30) at = from;
  const v = bakeView();
  const seconds: number[] = [];
  for (let s = Math.floor(at); s < Math.ceil(to); s++) if (!ready(v, s)) seconds.push(s);
  playing.set(false);
  playhead.set(at);
  if (!seconds.length) {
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

/** How far it is: the share of its seconds baked, or null when nothing is waiting. */
export function bakedShare(): number | null {
  const b = waiting();
  if (!b) return null;
  const v = bakeView();
  return b.seconds.filter((s) => ready(v, s)).length / Math.max(1, b.seconds.length);
}

/** A second was baked (bake-preview.ts): plays once every second waited for is. */
export function resume() {
  const b = waiting();
  const v = bakeView();
  if (!b || !b.seconds.every((s) => ready(v, s))) return;
  bakeFirst.set(null);
  bakePlayed.set(true);
  playing.set(true);
}

/** Playing what bake, then play baked: nothing else bakes meanwhile, so it plays at the film's rate. Ends once it
 * stops playing (preview-stage.ts). */
export const playingBaked = () => bakePlayed() && playing();
