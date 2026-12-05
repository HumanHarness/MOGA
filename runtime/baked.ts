// Baked stretches of a film (docs/decisions/studio.md, heavy windows): where drawing the page live is too heavy to keep
// up (a camera flying through depth of field), the stretch's frames are rendered ahead of time, frame-exact, and
// playing draws those pictures over the stage instead of painting the page. Paused or scrubbed, the page paints as
// ever: picking, selecting and editing never see them.
//
// baked/index.json (scripts/bake-heavy.ts): { version: 2, stretches: [{ from, to }] (frames), frames: [key] }, each
// frame a JPEG at baked/frames/<key>.jpg, keyed by what it shows (core/bake-key.ts). A frame counts only while its key
// is the frame's key now, so after an edit the frames it touched play live until baked again. A stretch plays baked
// only along runs of half a second or more of baked frames, entered once its first picture is in and left at its end,
// never baked and live frame by frame (a held picture stands in for one that is late).
//
// Read ahead as WeftCut's preview reads its proxies: the playhead's frame first, then the frames after it, in a ring
// sized for the device (runtime/frame-budget.ts); a frame behind the playhead is let go at once. Pictures are decoded
// off the page's thread (createImageBitmap) to the size the stage shows, never larger than the film.
import { bakeFrameKeyer } from '../core/bake-key.ts';
import type { Compiled } from '../core/types.ts';
import { frameBudget, bakedPlayed, bakedPlaying } from './frame-budget.ts';

type Index = { version: 2; stretches: { from: number; to: number }[]; frames: string[] };
type Run = { from: number; to: number; keys: string[] };

// a run shorter than this plays live: switching for a few frames costs more than it saves
const MIN_RUN_S = 0.5;
// read ahead of a run this long before it starts, so its first frames are in when the playhead gets there
const LEAD_S = 2;
const FETCHES = 3;

export function bakedPlayer(stage: HTMLElement, local: (src: string) => string) {
  let index: Promise<Index | null> | null = null;
  let runs: Run[] = [];
  let fps = 30;
  let size = { w: 0, h: 0 };
  let gen = 0;
  const ring = new Map<number, ImageBitmap | null>(); // null: on its way
  let inRun: Run | null = null;
  let canvas: HTMLCanvasElement | null = null;
  let drawn = -1;
  let on = false;

  const runAt = (n: number) => runs.find((r) => n >= r.from && n < r.to);
  const keyOf = (n: number) => {
    const r = runAt(n);
    return r?.keys[n - r.from];
  };
  function drop(n: number) {
    const b = ring.get(n);
    if (b) b.close();
    ring.delete(n);
  }
  function clear() {
    gen++;
    for (const n of ring.keys()) drop(n);
  }
  // the frames to hold from n on: the run n is in (or the next one within LEAD_S), from n, as many as the budget holds
  function wanted(n: number): number[] {
    const r = runs.find((x) => n < x.to && n >= x.from - LEAD_S * fps);
    if (!r) return [];
    const from = Math.max(n, r.from);
    const { frames } = frameBudget(size.w, size.h, fps);
    return Array.from({ length: Math.min(frames, r.to - from) }, (_, k) => from + k);
  }
  function pump(n: number) {
    const want = wanted(n);
    const keep = new Set(want);
    for (const k of ring.keys()) if (!keep.has(k) && k !== drawn) drop(k);
    let busy = [...ring.values()].filter((b) => b === null).length;
    const g = gen;
    for (const k of want) {
      if (busy >= FETCHES) break;
      if (ring.has(k)) continue;
      const key = keyOf(k);
      if (!key) continue;
      ring.set(k, null);
      busy++;
      void fetch(local(`/baked/frames/${key}.jpg`))
        .then((res) => (res.ok ? res.blob() : Promise.reject(new Error(String(res.status)))))
        .then((blob) => createImageBitmap(blob, { resizeWidth: size.w, resizeHeight: size.h, resizeQuality: 'high' }))
        .then(
          (b) => {
            if (g !== gen || !ring.has(k)) return b.close();
            ring.set(k, b);
            pump(n);
          },
          () => {
            if (g === gen) ring.delete(k);
          },
        );
    }
  }
  function hide() {
    if (inRun) bakedPlayed();
    inRun = null;
    drawn = -1;
    if (canvas) canvas.style.display = 'none';
  }
  function draw(n: number, b: ImageBitmap) {
    if (!canvas) {
      canvas = document.createElement('canvas');
      canvas.className = 'baked';
      canvas.style.cssText = 'position:absolute;left:0;top:0;width:100%;height:100%;z-index:2147483646;pointer-events:none';
      stage.appendChild(canvas);
    }
    if (canvas.width !== b.width || canvas.height !== b.height) [canvas.width, canvas.height] = [b.width, b.height];
    canvas.getContext('2d')!.drawImage(b, 0, 0);
    canvas.style.display = '';
    if (drawn >= 0 && drawn !== n) drop(drawn);
    drawn = n;
  }
  // the size pictures are decoded to: the stage's on the screen, in device pixels, up to the film's, within the budget
  function measure(c: Compiled) {
    const r = stage.getBoundingClientRect();
    const w = Math.min(c.meta.width, Math.round((r.width || c.meta.width) * (window.devicePixelRatio || 1)));
    const scale = frameBudget(w, Math.round((w * c.meta.height) / c.meta.width), fps).scale;
    size = { w: Math.max(2, Math.round(w * scale)), h: Math.max(2, Math.round((w * scale * c.meta.height) / c.meta.width)) };
  }

  return {
    /** Picks the runs of frames baked from this document and theme as it is now; for the preview (live) only. */
    async use(c: Compiled, theme: string, live = on) {
      hide();
      clear();
      runs = [];
      on = live;
      const mine = gen;
      if (!on) return;
      index ??= fetch(local('/baked/index.json'))
        .then((r) => (r.ok ? r.json() : null))
        .then((x: Index | null) => (x?.version === 2 ? x : null))
        .catch(() => null);
      const ix = await index;
      if (!ix || mine !== gen) return;
      fps = c.meta.fps;
      const have = new Set(ix.frames);
      const key = bakeFrameKeyer(c, theme);
      for (const s of ix.stretches) {
        let run = null as Run | null;
        for (let n = Math.max(0, s.from); n < Math.min(s.to, c.frames); n++) {
          const k = key(n);
          if (have.has(k)) {
            if (run?.to === n) {
              run.to++;
              run.keys.push(k);
            } else {
              run = { from: n, to: n + 1, keys: [k] };
              runs.push(run);
            }
          } else run = null;
        }
      }
      runs = runs.filter((r) => r.to - r.from >= MIN_RUN_S * fps);
      measure(c);
    },
    /** Playing at t: draws the baked frame over the page and says so, or says the page must paint. */
    frame(t: number): boolean {
      if (!runs.length) return false;
      const n = Math.round(t * fps);
      pump(n);
      const r = runAt(n);
      if (!r) {
        hide();
        return false;
      }
      const b = ring.get(n);
      if (inRun !== r) {
        // a run is entered on a frame whose picture is in; until then the page paints
        if (!b) return false;
        hide();
        inRun = r;
        bakedPlaying();
      }
      if (b) draw(n, b);
      return true;
    },
    /** Not playing: the page paints; near a run, its first frames are read so playing on enters it at once. */
    stop(t?: number) {
      hide();
      if (t !== undefined && runs.length) pump(Math.round(t * fps));
    },
  };
}
