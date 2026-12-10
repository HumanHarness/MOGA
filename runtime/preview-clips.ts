// Source video layers used by the live fallback. Published preview segments have their own decoder in baked.ts.
import { clipPainter } from './clip-video.ts';
import { Footage, served, clipSrc, drawFrame } from './footage.ts';
import * as diag from './diag.ts';

/** A video layer's still: the one asked for last, whether one is on its way, and who waits for one to show. */
type Still = { want: string; busy: boolean; waiters: { src: string; done: () => void }[] };
type LayerEl = HTMLDivElement & { _still?: Still };

export function previewClips(o: {
  sources(): string[];
  playing(): boolean;
  scrubbing(): boolean;
  late(): void;
  wait(p: Promise<void>): void;
  repaint(): void;
}) {
  const paintClip = clipPainter(o.wait);
  const stillsOnly = new Set<string>();
  const decoded = new Map<string, Footage>();
  const opening = new Map<string, Promise<Footage | null>>();
  let clipsReady: Promise<void> | undefined;
  function prepare() {
    return (clipsReady ??= Promise.all(
      [...new Set(o.sources())].map(async (key) => {
        const at = key.lastIndexOf('@');
        const open = Footage.open(key.slice(0, at), Number(key.slice(at + 1))).catch(() => null);
        opening.set(key, open);
        const f = await open;
        if (opening.get(key) !== open) return f?.close();
        if (f) {
          decoded.set(key, f);
          f.onFrame = o.repaint;
        } else stillsOnly.add(key);
        o.repaint();
      }),
    ).then(() => {}));
  }
  function paint(e: LayerEl, p: Record<string, any>, lt: number, fps: number) {
    const t = (Number(p.in) || 0) + Math.max(0, lt - (Number(p.start) || 0)) * (p.rate === undefined ? 1 : Number(p.rate));
    // a clip handed in with the document (the web version's preview, which has no stage server) plays in a video element
    if (/^(data|blob):/.test(String(p.src)) || !served()) return paintClip(e, p, t, fps);
    const img = e.firstElementChild as HTMLImageElement;
    const clip = clipSrc(String(p.src));
    const n = Math.floor(t * fps + 1e-6);
    img.style.objectFit = String(p.fit || 'cover');
    let cv = e.querySelector<HTMLCanvasElement>('canvas.footage');
    // playing: the frame decoded in the page, never a wrong one (a frame not ready yet keeps the picture as it is)
    const key = clip + '@' + fps;
    const dec = o.playing() || o.scrubbing() ? decoded.get(key) : undefined;
    // scrubbing, a clip whose decoder is still opening waits for it rather than asking for a still it will not need
    if (!dec && o.scrubbing() && opening.has(key) && !stillsOnly.has(key)) return;
    if (dec) {
      if (!cv) {
        cv = document.createElement('canvas');
        cv.className = 'footage';
        e.appendChild(cv);
      }
      cv.style.objectFit = img.style.objectFit;
      const got = diag.span('footage.frame', () => dec.frame(n));
      // a layer whose frame is late keeps the latest one decoded before it, and says how late it is
      const painted = !!got && cv.dataset.n !== String(got.n);
      if (got && painted) {
        const f = got.frame;
        // drawn no larger than the layer needs (cover fills the box, so the larger of the two ratios)
        const k = Math.min(1, Math.max(e.offsetWidth / f.displayWidth, e.offsetHeight / f.displayHeight) || 1);
        const w = Math.max(1, Math.round(f.displayWidth * k)),
          h = Math.max(1, Math.round(f.displayHeight * k));
        diag.span('footage.draw', () => drawFrame(cv!, f, w, h));
        cv.dataset.n = String(got.n);
        cv.style.display = '';
        img.style.display = 'none';
      }
      if (got?.n !== n) o.late();
      e.dispatchEvent(new CustomEvent('moga:frame', { bubbles: true, detail: { n: Number(cv.dataset.n ?? -1), target: n, painted } }));
      return;
    }
    // relative to runtime/stage.html, so it reaches the project the Studio serves under /p/<id>/ too
    const src = '../footage?src=' + encodeURIComponent(clip) + '&fps=' + fps + '&n=' + n;
    const st = (e._still ??= { want: img.getAttribute('src') ?? '', busy: false, waiters: [] });
    if (st.want !== src) {
      st.want = src;
      o.wait(new Promise((done) => st.waiters.push({ src, done })));
      if (!st.busy) showStills(e, st);
    } else if (!st.busy && cv && cv.style.display !== 'none' && !o.playing() && img.complete) [cv.style.display, img.style.display] = ['none', ''];
  }

  // A still is loaded aside and put in when it has arrived, one at a time, the latest asked for next: while the
  // playhead is dragged the layer keeps showing the last still that arrived (a new src on every move would cancel
  // each load before it lands, and nothing would show until the pointer stops). A wait for a still the playhead
  // has already left ends when the one after it shows.
  async function showStills(e: LayerEl, st: Still) {
    st.busy = true;
    for (;;) {
      const want = st.want;
      const next = new Image();
      next.src = (await (window as { mogaFetchUrl?: (u: string) => Promise<string> }).mogaFetchUrl?.(want).catch(() => want)) ?? want;
      const ok = await next.decode().then(
        () => true,
        () => false,
      );
      const img = e.firstElementChild as HTMLImageElement;
      if (ok) {
        next.style.cssText = img.style.cssText;
        e.replaceChild(next, img);
        // after playing, the decoded picture stays up until the still for this frame is there
        const cv = e.querySelector<HTMLCanvasElement>('canvas.footage');
        if (cv && cv.style.display !== 'none') {
          if (o.playing() || st.want !== want) next.style.display = 'none';
          else [cv.style.display, next.style.display] = ['none', ''];
        }
      }
      st.waiters = st.waiters.filter((w) => (w.src === st.want && st.want !== want ? true : (w.done(), false)));
      if (st.want === want) break;
    }
    st.busy = false;
  }

  return {
    paint,
    prepare,
    isReady: (key: string) => decoded.has(key) || stillsOnly.has(key),
    usesStills: (key: string) => stillsOnly.has(key),
    release() {
      for (const f of decoded.values()) f.close();
      decoded.clear();
      clipsReady = undefined;
      opening.clear();
      stillsOnly.clear();
    },
  };
}
