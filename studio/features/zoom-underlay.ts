// A picture of the whole frame under the preview while a pinch, a wheel or a pan moves it (preview-zoom.tsx): the stage
// is held then (its page draws only the part that shows, and drawing it again at each step holds the UI's thread on an
// iPad), so what it never drew, past its edges as the frame is zoomed out or moved, shows this picture instead of
// nothing, as a map shows coarse tiles until the sharp ones come. Made where the stage shares the UI's thread, once per
// frame, film and theme, as a still (ops: still) when the Studio is quiet (background.ts later), before baking.
import { untracked } from 'nsh';
import { later } from '../background';
import { op, outUrl } from '../api';
import { composition, mode, playhead, playing, timeline } from '../store';
import { here, scoped } from '../scope';
import { sharedThread } from './preview-quality';

/** The picture of a frame (its URL under out/) and the time it is of; shown only while that is the playhead's. */
export const underlay = scoped<{ t: number; url: string } | null>(null);

/** Stills made, by frame and theme, while the film is as it was (the same timeline). */
const made = { tl: null as unknown, stills: new Map<string, string>() };
const madeFor = (tl: unknown) => {
  if (made.tl !== tl) Object.assign(made, { tl, stills: new Map() });
  return made.stills;
};

/** Above baking a second ahead (bake-preview.ts: 5000 down), below what bake, then play waits for (10000 down). */
const PRIORITY = 7000;

/** The stage drew the frame at `t` (frame-owed.ts shown): its picture is made when the Studio is next quiet, unless it
 * was already. A time the playhead has left by then is dropped. */
export function drewAt(t: number) {
  if (!sharedThread) return;
  const name = untracked(composition);
  const tl = untracked(timeline);
  const theme = untracked(mode);
  if (!name || !tl || untracked(playing)) return;
  const key = `${name}@${t}:${theme}`;
  const have = madeFor(tl).get(key);
  if (have) return underlay.set({ t, url: have });
  const w = here();
  const now = () =>
    !w.closed &&
    w.run(() => untracked(composition) === name && untracked(playhead) === t && untracked(mode) === theme && untracked(timeline) === tl && !untracked(playing));
  later({
    priority: () => (now() ? PRIORITY : 1e9),
    run: async (signal) => {
      if (!now()) return;
      // perf: background (later: the queue, while the frame shown is still this one)
      const r = await op<{ file: string }[]>('still', { composition: name, theme, t: [t] }, w, signal).catch((e) => {
        // stopped by the UI: asked again later while it is still the frame shown
        if (signal.aborted && now()) throw e;
        return [];
      });
      const file = r[0]?.file;
      if (!file) return;
      const url = outUrl(file);
      madeFor(tl).set(key, url);
      if (now()) w.run(() => underlay.set({ t, url }));
    },
  });
}
