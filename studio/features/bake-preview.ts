// Baking the preview as the Studio goes (docs/decisions/studio.md#baked-frames): every second of the composition shown
// is baked (ops/registry/bake.ts) when the Studio is quiet (studio/background.ts), and while it plays, one second at a
// time (moga-capture paints each with one view per performance core), so playing shows video instead of painting the
// page wherever the bake keeps ahead of the playhead. The order:
//   0. what bake, then play waits for (bake-buffer.ts), first to last;
//   1. one stretch forward to the end, as a video player buffers: paused, from the playhead; playing, from a second or
//      two ahead of it (the one playing is played before it could be baked), and on from where that stretch got to,
//      until the playhead catches up with it (a bake slower than the film), when it starts again ahead of the playhead.
//      So what is baked ahead grows as one piece and the playhead runs into it, instead of a second here and there;
//   2. then from the start of the film up to there, so the next time through (a loop) plays those seconds baked too.
//      Frames painted live are not kept: reading them back from the preview costs what baking them does.
// A second already baked as the film is now is kept, so after an edit only the seconds it touched are baked again.
// Only where the Studio has its own MOGA (the desktop app or `moga serve`): the web version has no encoder.
import { op, WEB } from '../api';
import { composition, mode, playhead, playing, revision, timeline } from '../store';
import { later, rushWhile } from '../background';
import { bakeCache, bakeScale, bakeWhilePlaying, previewMotion } from './preview-quality';
import { here, scopeEffect } from '../scope';
import { baked, baking, startView } from './bake-status';
import { resume, waiting } from './bake-buffer';

/** Each window's latest asking: a second asked for before the latest edit or switch is dropped as it comes up. */
const generation = new Map<string, number>();

/** How many seconds ahead of the playhead baking starts when the playhead has caught up with it: about what a second
 * takes to bake, so the one it bakes is not played before it is done. */
const LEAD = 2;
/** Where baking ahead of a playing film goes on from, per window: it only moves forward while it stays ahead of the
 * playhead, so what is baked grows as one stretch from there instead of chasing the playhead in steps. */
const anchors = new Map<string, { at: number; from: number }>();

/** Where the stretch baked ahead starts: the playhead's second when paused; playing, the anchor while it is still
 * ahead, else LEAD seconds ahead of the playhead. */
function anchorFor(key: string, at: number) {
  const here = Math.floor(at) + 1;
  if (!playing()) {
    anchors.delete(key);
    return Math.floor(at);
  }
  const a = anchors.get(key);
  // still ahead, and the playhead did not jump back (a loop, a press on the bar) to well before it
  if (a && a.from >= here && at >= a.at) {
    a.at = at;
    return a.from;
  }
  anchors.set(key, { at, from: here + LEAD - 1 });
  return here + LEAD - 1;
}

/** The order a second is baked in: higher first (see the top of this file). What bake, then play waits for goes before
 * all; then one stretch forward from the anchor, nearest first, to the end; then from the start up to it. */
function priority(name: string, s: number, at: number, key: string) {
  const wait = waiting();
  if (wait?.composition === name && wait.seconds.includes(s)) return 10000 - s;
  const from = anchorFor(key, at);
  return s >= from ? 5000 - (s - from) : 3000 - s;
}

/** Bakes every second of the composition shown, in the order above, again after each edit. */
export function bakeAsShown() {
  if (WEB) return;
  rushWhile(() => !!waiting());
  scopeEffect(() => {
    const name = composition();
    const tl = timeline();
    const theme = mode();
    const motion = previewMotion();
    const scale = bakeScale();
    revision();
    if (!name || !tl?.duration) return;
    const w = here();
    const gen = (generation.get(w.key) ?? 0) + 1;
    generation.set(w.key, gen);
    const now = () => generation.get(w.key) === gen;
    const view = `${name}|${theme}|${motion}|${scale}|${gen}`;
    startView(view);
    const seconds = Math.ceil(tl.duration);
    for (let s = 0; s < seconds; s++)
      later({
        // one asked for before the latest edit goes first: it is dropped at once
        priority: () => (now() && !w.closed ? w.run(() => priority(name, s, playhead(), w.key)) : 1e9),
        // baking ahead of the playhead goes on while it plays, so those seconds play as video when it gets there
        alongside: () => bakeWhilePlaying() && now() && !w.closed && w.run(() => playing()),
        // playing or scrubbing stops it (the request is dropped, and MOGA stops rendering): it is asked again later
        run: async (signal) => {
          if (!now() || w.closed) return;
          w.run(() => baking(view, s));
          try {
            const r = await op<{ skipped?: number }>('bake', { composition: name, theme, motion, scale, keep: bakeCache(), seconds: [s] }, w, signal);
            w.run(() => {
              baked(view, s, !!r.skipped);
              resume();
            });
          } catch (e) {
            // a second that fails to bake plays live, so playing never waits on it
            if (!signal.aborted)
              w.run(() => {
                baked(view, s, true);
                resume();
              });
            throw e;
          } finally {
            w.run(() => baking(view, null));
          }
        },
      });
  });
}
