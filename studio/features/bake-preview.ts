// Baking the preview as the Studio goes (docs/decisions/studio.md#baked-frames): every second of the composition shown
// is baked (ops/registry/bake.ts) when the Studio is quiet (studio/background.ts), one second at a time, so playing
// soon shows video instead of painting the page. The order:
//   1. seconds this computer could not paint at the film's rate when they last played, just ahead of the playhead;
//   2. the other seconds it could not paint, nearest the playhead first;
//   3. every other second, outward from the playhead (ahead before behind).
// Before any of them, on a Mac, one frame of each second is timed in WebKit (the bake op's probe), so seconds too heavy
// to play live are known before they first play, and 等烘焙 (bake-buffer.ts) stops before them the first time too.
// A second already baked as the film is now is kept, so after an edit only the seconds it touched are baked again.
// Only where the Studio has its own MOGA (the desktop app or `moga serve`): the web version has no encoder.
import { op, WEB } from '../api';
import { composition, mode, playhead, revision, timeline } from '../store';
import { later, rushWhile } from '../background';
import { bakeCache, bakeScale, previewMotion } from './preview-quality';
import { here, scopeEffect } from '../scope';
import { baked, baking, markSlow, slowSeconds, startView } from './bake-status';
import { resume, waiting } from './bake-buffer';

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
  const seconds: number[] = [];
  for (let s = Math.floor(was.t); s <= Math.floor(m.t); s++) seconds.push(s);
  markSlow(name, seconds);
}

/** Seconds probed at a time (ops/registry/bake.ts probe): about a second of work on a Mac, so playing stops little. */
const PROBE = 8;
/** The seconds a probe found too heavy to paint live: a frame that took the film's frame time longer than the lightest
 * one probed (which is the capture's own cost of reading a frame back). */
export function heavySeconds(probe: Record<string, number> | null | undefined, fps: number, lightest = Infinity): number[] {
  const ms = Object.entries(probe ?? {});
  const base = Math.min(lightest, ...ms.map(([, v]) => v));
  return ms.filter(([, v]) => v > base + 1000 / fps).map(([s]) => Number(s));
}

/** Each window's latest asking: a second asked for before the latest edit or switch is dropped as it comes up. */
const generation = new Map<string, number>();

/** The order a second is baked in: higher first (see the top of this file); a second playing waits for goes before
 * all. */
function priority(name: string, s: number, at: number) {
  const wait = waiting();
  if (wait?.composition === name && wait.seconds.includes(s)) return 10000 - s;
  const d = s - Math.floor(at);
  const near = d >= 0 ? d : -2 * d;
  const heavy = slowSeconds().get(name)?.has(s);
  return (heavy ? (d >= 0 && d <= 5 ? 2000 : 1000) : 0) - near;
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
    // first, which seconds are too heavy to play live, before they play (probe), PROBE at a time, nearest first; the
    // lightest frame of any batch so far is what a frame costs the capture itself
    let lightest = Infinity;
    for (let from = 0; from < seconds; from += PROBE) {
      const batch = Array.from({ length: Math.min(PROBE, seconds - from) }, (_, k) => from + k);
      later({
        priority: () => (now() && !w.closed ? w.run(() => 5000 - Math.abs(from - Math.floor(playhead()))) : 1e9),
        run: async (signal) => {
          if (!now() || w.closed) return;
          const r = await op<{ probe?: Record<string, number> | null }>(
            'bake',
            { composition: name, theme, motion, scale, seconds: batch, probe: true },
            w,
            signal,
          );
          const heavy = heavySeconds(r.probe, tl.fps, lightest);
          lightest = Math.min(lightest, ...Object.values(r.probe ?? {}));
          if (heavy.length) w.run(() => markSlow(name, heavy));
        },
      });
    }
    for (let s = 0; s < seconds; s++)
      later({
        // one asked for before the latest edit goes first: it is dropped at once
        priority: () => (now() && !w.closed ? w.run(() => priority(name, s, playhead())) : 1e9),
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
