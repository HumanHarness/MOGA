// Bake, then play (the round button beside play, where the preview bakes): as an editor renders a stretch before it
// plays it, the seconds from the playhead to the end of the play bar's stretch are baked first (bake-preview.ts puts
// them before all others), the button's ring fills as they are, and the film plays from there once every one is, at its
// own rate. Pressing play, the button again, or moving the playhead ends it. Play alone plays at once: baked seconds
// play as video, the rest live, dropping frames where this computer cannot keep up (as an editor's preview does).
import { frameCoverage } from '../../core/preview-frames.ts';
import { BAKES } from '../api';
import { duration, playhead, playing, timeline } from '../store';
import { playbackFps } from './preview-stage';
import { bakeView, bakeFirst, bakePlayed, bakeProgress, ready, repairFrames, type BakeView } from './bake-status';
import { layerSpan } from './layer-focus';

function buffered(v: BakeView, seconds: number[], from: number, to: number) {
  if (v.checking) return false;
  if (!v.frameParts) return seconds.every((s) => ready(v, s));
  const ranges = frameCoverage(v.frameParts, v.ram);
  return seconds.every((s) => v.live.has(s) || ranges.some((r) => r.from <= Math.max(s, from) && r.to >= Math.min(s + 1, to)));
}

/** Bakes from the playhead (the start, at the stretch's end) to the end of the play bar's stretch, then plays. */
export function bakeThenPlay(name: string) {
  if (!BAKES || !name) return;
  if (waiting()) return bakeFirst.set(null);
  const span = layerSpan();
  const from = span?.from ?? 0;
  const to = Math.min(span?.to ?? duration(), duration());
  let at = playhead();
  if (at < from || at >= to - 1 / (timeline()?.fps ?? 30)) at = from;
  const v = bakeView();
  const seconds: number[] = [];
  for (let s = Math.floor(at); s < Math.ceil(to); s++) seconds.push(s);
  playing.set(false);
  playhead.set(at);
  if (buffered(v, seconds, at, to)) {
    bakePlayed.set(true);
    return playing.set(true);
  }
  bakeFirst.set({ composition: name, at, to, seconds });
  // only seconds seen dropping frames are baked unasked (bake-preview.ts): the rest waited for are asked for now
  for (const s of seconds) if (!ready(v, s)) repairFrames().ask?.(s);
}

/** What is being baked before playing: none once play was pressed or the playhead moved away meanwhile. */
export function waiting() {
  const b = bakeFirst();
  return b && !playing() && playhead() === b.at && bakeView().key.startsWith(`${b.composition}|`) ? b : null;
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
  const count = coverage(b);
  const p = partial(b);
  const active = p && !bakeView().frameParts ? overlap(b, p.second, p.second + p.share * (Math.min(duration(), p.second + 1) - p.second)) : 0;
  return Math.max(FIRST_ARC, (count.done + active) / (count.total || 1));
}

function overlap(b: { at: number; to: number }, from: number, to: number) {
  return Math.max(0, Math.min(b.to, to) - Math.max(b.at, from));
}
function coverage(b: { at: number; to: number; seconds: number[] }) {
  const v = bakeView();
  if (!v.checking && v.frameParts) return { done: frameCoverage(v.frameParts, v.ram).reduce((n, r) => n + overlap(b, r.from, r.to), 0), total: b.to - b.at };
  const done = v.checking ? 0 : b.seconds.reduce((sum, s) => sum + (v.baked.has(s) ? overlap(b, s, s + 1) : 0), 0);
  return { done, total: b.to - b.at };
}

/** Seconds done and seconds in all, for the words beside the button ("12 / 55 s"), or null when nothing is waiting. */
export function bakeCount(): { done: number; total: number } | null {
  const b = waiting();
  if (!b) return null;
  const { done, total } = coverage(b);
  return { done: +done.toFixed(2), total: +total.toFixed(2) };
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
  if (fps === null || fps >= rate * STALL_SHARE) return false;
  const v = bakeView();
  const t = playhead();
  if (v.frameParts) {
    const n = Math.round(t * rate),
      p = v.frameParts.find((p) => p.second === Math.floor(n / rate));
    return !p?.files[n % rate] && !v.ram?.has(p?.missing?.[n % rate] ?? '');
  }
  return !v.baked.has(Math.floor(t));
}

/** Only the current capture gets the accent colour. Published files have the buffered tone. */
export function bakingRanges(): { from: number; to: number }[] {
  const b = waiting();
  if (!b || bakeView().checking || bakeView().frameParts) return [];
  const p = partial(b);
  if (!p) return [];
  const end = p.second + p.share * (Math.min(duration(), p.second + 1) - p.second);
  const from = Math.max(b.at, p.second),
    to = Math.min(b.to, end);
  return to > from ? [{ from, to }] : [];
}

/** A second was baked (bake-preview.ts): plays once every second waited for is. */
export function resume() {
  const b = waiting();
  const v = bakeView();
  if (!b || !buffered(v, b.seconds, b.at, b.to)) return;
  bakeFirst.set(null);
  bakePlayed.set(true);
  playing.set(true);
}

/** Playing what bake, then play baked: nothing else bakes meanwhile, so it plays at the film's rate. Ends once it
 * stops playing (preview-stage.ts). */
export const playingBaked = () => bakePlayed() && playing();
