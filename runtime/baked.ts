// Baked stretches of a film (docs/decisions/studio.md, heavy windows): where drawing the page live is too heavy to keep
// up (a camera flying through depth of field), the stretch is rendered ahead of time, frame-exact, into a video, and
// playing shows that video over the stage instead of painting the page. Paused or scrubbed, the page paints as ever:
// picking, selecting and editing never see the video. A stretch counts only for the document, tokens and theme it was
// baked from (core/bake-key.ts), and is shown whole, never frame by frame among live ones (its pixels are the export's).
// The list is the project's baked/index.json: [{ key, from, to, src }], src relative to the project.
import { bakeKey } from '../core/bake-key.ts';
import type { Compiled } from '../core/types.ts';

export type BakedStretch = { key: string; from: number; to: number; src: string };

export function bakedPlayer(stage: HTMLElement, local: (src: string) => string) {
  let list: BakedStretch[] = [];
  let mine: { s: BakedStretch; v: HTMLVideoElement }[] = [];
  let shown: HTMLVideoElement | null = null;
  let index: Promise<BakedStretch[]> | null = null;

  function hide() {
    if (!shown) return;
    shown.pause();
    shown.style.display = 'none';
    shown = null;
  }
  return {
    /** Picks the stretches baked from this document and theme; their videos load ahead, out of sight. */
    async use(c: Compiled, theme: string) {
      hide();
      for (const m of mine) m.v.remove();
      mine = [];
      index ??= fetch(local('/baked/index.json'))
        .then((r) => (r.ok ? r.json() : []))
        .catch(() => []);
      list = await index;
      if (!list.length) return;
      const key = bakeKey(c, theme);
      mine = list
        .filter((s) => s.key === key)
        .map((s) => {
          const v = document.createElement('video');
          v.muted = true;
          v.playsInline = true;
          v.preload = 'auto';
          v.src = local('/' + s.src);
          v.className = 'baked';
          v.style.cssText = 'position:absolute;left:0;top:0;width:100%;height:100%;z-index:2147483646;display:none;pointer-events:none';
          stage.appendChild(v);
          return { s, v };
        });
    },
    /** Playing at t: shows the baked stretch over the page and says so, or hides it and says the page must paint. */
    frame(t: number, fps: number): boolean {
      const m = mine.find(({ s }) => t >= s.from - 1e-6 && t < s.to - 1e-6);
      if (!m || m.v.readyState < 2) {
        hide();
        return false;
      }
      const at = t - m.s.from;
      if (shown !== m.v) {
        hide();
        shown = m.v;
        m.v.currentTime = at;
        m.v.style.display = '';
        void m.v.play().catch(() => {});
      } else if (Math.abs(m.v.currentTime - at) > 1.5 / fps) m.v.currentTime = at;
      return true;
    },
    /** Not playing: the page paints. */
    stop: hide,
  };
}
