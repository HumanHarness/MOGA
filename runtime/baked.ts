// Baked seconds of a film (docs/decisions/studio.md#baked-frames): seconds rendered ahead on this computer, frame-exact,
// kept as one video each (HEVC on a Mac, H.264 elsewhere) (ops/registry/bake.ts), which playing shows over the stage instead of painting the page.
// Paused or scrubbed, the page paints as ever: picking, selecting and editing never see them.
//
// out/baked/index.json: { version: 3, segments: [key] }, each out/baked/<key>.mp4, keyed by the keys of the frames it
// holds (core/bake-key.ts). A second counts only while its key is the second's key now, so after an edit the seconds
// it touched play live until baked again. Seconds are decoded by the platform's video decoder in the page
// (runtime/footage.ts, WebCodecs, the clip layers' own player): the second playing and the next, opened ahead, so the
// next one's first frame is out when the playhead gets there. A frame not decoded in time keeps the one before it on
// screen (never a live frame between two baked ones) for at most HOLD_MS; a second whose video is not open yet, or did
// not open or decode (the decoder busy or out of room while seconds are baked alongside), plays live, so a stuck decoder
// never holds the preview still.
import { bakeSegmentKeyer, bakeSeconds } from '../core/bake-key.ts';
import type { Compiled } from '../core/types.ts';
import { Footage, fetchFile, served } from './footage.ts';
import { canAsk } from './app-fetch.ts';
import { motionLevel } from './depth.ts';
import { bakeScaleOf } from '../core/bake-scale.ts';
import { bakedPlayed, bakedPlaying } from './frame-budget.ts';

type Index = { version: 3; segments: string[] };
// how often the stage looks again for seconds baked since (the Studio bakes while the preview is open)
const LOOK_MS = 1000;
/** How long a late baked frame may keep the one before it on screen before the page paints instead. */
const HOLD_MS = 120;

export function bakedPlayer(stage: HTMLElement, local: (src: string) => string, previewScale: () => number) {
  let bakeScale = 1;
  let fps = 30;
  /** each second's segment key when it is baked as the film is now, else null */
  let seconds: (string | null)[] = [];
  let compiled: { c: Compiled; theme: string } | null = null;
  /** each second's segment key as the film is now, worked out once per use() */
  let keys: string[] = [];
  let looked = 0;
  let gen = 0;
  const open = new Map<number, { key: string; f: Footage | null; ready: boolean }>();
  let canvas: HTMLCanvasElement | null = null;
  let inRun = false;
  let on = false;
  /** When a baked frame was last drawn. */
  let drawnAt = 0;
  /** Seconds whose video did not open or decode, for this document: they play live. */
  const broken = new Set<number>();

  function close(s: number) {
    open.get(s)?.f?.close();
    open.delete(s);
  }
  function closeAll() {
    for (const s of open.keys()) close(s);
  }
  /** Opens second s's video (once), and asks for its frame k so it is decoded by the time it shows. */
  function want(s: number, k = 0) {
    const key = seconds[s];
    if (!key || broken.has(s)) return null;
    let o = open.get(s);
    if (o && o.key !== key) {
      close(s);
      o = undefined;
    }
    if (!o) {
      const g = gen;
      const entry = { key, f: null as Footage | null, ready: false };
      open.set(s, entry);
      void Footage.open(`out/baked/${key}.mp4`, fps, { anyDecoder: true }).then(
        (f) => {
          if (g !== gen || open.get(s) !== entry) return f?.close();
          if (!f) return void broken.add(s);
          entry.f = f;
          entry.ready = true;
          f.frame(k);
        },
        () => {
          if (g === gen) broken.add(s);
        },
      );
      return null;
    }
    return o.ready ? o.f : null;
  }
  function hide() {
    if (inRun) bakedPlayed();
    inRun = false;
    if (canvas) canvas.style.display = 'none';
  }
  function draw(frame: VideoFrame) {
    if (!canvas) {
      canvas = document.createElement('canvas');
      canvas.className = 'baked';
      canvas.style.cssText = 'position:absolute;left:0;top:0;width:100%;height:100%;z-index:2147483646;pointer-events:none';
      stage.appendChild(canvas);
    }
    const w = frame.displayWidth,
      h = frame.displayHeight;
    if (canvas.width !== w || canvas.height !== h) [canvas.width, canvas.height] = [w, h];
    canvas.getContext('2d')!.drawImage(frame, 0, 0);
    canvas.style.display = '';
    drawnAt = performance.now();
  }
  async function look() {
    looked = Date.now();
    // the web version's preview asks the app (runtime/app-fetch.ts); a page that can do neither has nothing baked
    if (!served() && !canAsk()) return;
    const mine = gen;
    const ix = (await fetchFile(local('/baked/index.json'), { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null)) as Index | null;
    if (mine !== gen || !compiled) return;
    const have = new Set(ix?.version === 3 ? ix.segments : []);
    seconds = keys.map((k) => (have.has(k) ? k : null));
  }
  /** Looks at the index again at most once a LOOK_MS: the Studio bakes seconds while this stage is open. */
  function lookAgain() {
    if (on && compiled && Date.now() - looked > LOOK_MS) void look();
  }

  /** Picks the seconds baked from this document and theme as it is now; for the preview (live) only. */
  async function select(c: Compiled, theme: string, live: boolean) {
    gen++;
    closeAll();
    broken.clear();
    seconds = [];
    on = live;
    compiled = live ? { c, theme } : null;
    if (!live) return;
    fps = Math.round(c.meta.fps);
    const key = bakeSegmentKeyer(c, theme, motionLevel(), bakeScale, previewScale());
    keys = Array.from({ length: bakeSeconds(c) }, (_, s) => key(s));
    await look();
  }

  return {
    use(c: Compiled, theme: string, live = on) {
      hide();
      return select(c, theme, live);
    },
    setScale(scale: unknown) {
      const next = bakeScaleOf(scale);
      if (next === bakeScale) return;
      bakeScale = next;
      // Playing, leave its frame visible until the next frame paints from the new size or live.
      if (compiled) void select(compiled.c, compiled.theme, true);
    },
    /** Playing at t: draws the baked frame over the page and says so, or says the page must paint. */
    frame(t: number): boolean {
      lookAgain();
      if (!seconds.length) {
        if (inRun) hide();
        return false;
      }
      const n = Math.round(t * fps);
      const s = Math.floor(n / fps);
      // the next second opens now, so its decoder is going before the playhead reaches it
      want(s + 1);
      for (const k of open.keys()) if (k < s || k > s + 1) close(k);
      const f = want(s, n - s * fps);
      const got = f?.frame(n - s * fps);
      if (!got) {
        // between two baked frames a late one keeps the last on screen, briefly; anywhere else the page paints
        if (inRun && seconds[s] && !broken.has(s) && performance.now() - drawnAt < HOLD_MS) return true;
        hide();
        return false;
      }
      if (!inRun) {
        inRun = true;
        bakedPlaying();
      }
      draw(got.frame);
      return true;
    },
    /** Not playing: the page paints; the second at t is opened so playing on starts baked, and the index looked at again. */
    stop(t?: number) {
      hide();
      lookAgain();
      if (t === undefined || !seconds.length) return;
      const n = Math.round(t * fps),
        s = Math.floor(n / fps);
      for (const k of open.keys()) if (k !== s && k !== s + 1) close(k);
      want(s, n - s * fps);
    },
  };
}
