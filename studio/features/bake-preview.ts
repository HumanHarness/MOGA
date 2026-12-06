// Baking the preview as the Studio goes (docs/decisions/studio.md#baked-frames): every second of the composition shown
// is baked (ops/registry/bake.ts) when the Studio is quiet (studio/background.ts), one second at a time, so playing
// soon shows video instead of painting the page. The order:
//   1. seconds this computer could not paint at the film's rate when they last played, just ahead of the playhead;
//   2. the other seconds it could not paint, nearest the playhead first;
//   3. every other second, outward from the playhead (ahead before behind).
// A second already baked as the film is now is kept, so after an edit only the seconds it touched are baked again.
// Only where the Studio has its own MOGA (the desktop app or `moga serve`): the web version has no encoder.
import { op, WEB } from '../api';
import { composition, mode, playhead, revision, timeline } from '../store';
import { later } from '../background';
import { bakeCache, bakeScale, previewMotion } from './preview-quality';
import { here, scopeEffect } from '../scope';

/** Seconds of each composition painted too slowly here when they last played (frames a second under 90 % of the film's). */
const slow = new Map<string, Set<number>>();
let last: { composition: string; t: number; frames: number } | null = null;

/** Hears the stage's tally (once a second while playing: the film's time and how many of its frames it has shown). */
export function heardPace(name: string, fps: number, m: { t: number; frames: number }) {
  const was = last;
  last = { composition: name, t: m.t, frames: m.frames };
  if (!was || was.composition !== name || m.t <= was.t || m.frames < was.frames) return;
  const shown = m.frames - was.frames;
  // a wall second in which fewer frames than the film's rate showed: the seconds of film it played were too heavy here
  const wanted = (m.t - was.t) * fps;
  if (shown >= 0.9 * Math.max(wanted, fps * 0.5)) return;
  const set = slow.get(name) ?? slow.set(name, new Set()).get(name)!;
  for (let s = Math.floor(was.t); s <= Math.floor(m.t); s++) set.add(s);
}

/** Each window's latest asking: a second asked for before the latest edit or switch is dropped as it comes up. */
const generation = new Map<string, number>();

/** The order a second is baked in: higher first (see the top of this file). */
function priority(name: string, s: number, at: number) {
  const d = s - Math.floor(at);
  const near = d >= 0 ? d : -2 * d;
  const heavy = slow.get(name)?.has(s);
  return (heavy ? (d >= 0 && d <= 5 ? 2000 : 1000) : 0) - near;
}

/** Bakes every second of the composition shown, in the order above, again after each edit. */
export function bakeAsShown() {
  if (WEB) return;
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
    const seconds = Math.ceil(tl.duration);
    for (let s = 0; s < seconds; s++)
      later({
        // one asked for before the latest edit goes first: it is dropped at once
        priority: () =>
          now() && !w.closed
            ? priority(
                name,
                s,
                w.run(() => playhead()),
              )
            : 1e9,
        // playing or scrubbing stops it (the request is dropped, and MOGA stops rendering): it is asked again later
        run: async (signal) => {
          if (!now() || w.closed) return;
          await op('bake', { composition: name, theme, motion, scale, keep: bakeCache(), seconds: [s] }, w, signal);
        },
      });
  });
}
