// Source video layers used by the live fallback. Published preview segments have their own decoder in baked.ts.
import { clipPainter } from './clip-video.ts';
import { Footage, served, clipSrc, decodedStill, drawFrame } from './footage.ts';
import * as diag from './diag.ts';

/** A video layer's still: the one asked for last, whether one is on its way, and who waits for one to show. */
type Still = { want: string; busy: boolean; waiters: { src: string; done: () => void }[] };
type LayerEl = HTMLDivElement & { _still?: Still };

export function previewClips(o: { playing(): boolean; scrubbing(): boolean; late(): void; wait(p: Promise<void>): void; repaint(): void }) {
  const paintClip = clipPainter(o.wait);
  // The node identifies this occurrence even when a composition is nested twice.
  type Reader = { key: string; seen: number; footage?: Footage | null };
  let draw = 0;
  const limit = 16;
  const budget = 512 * 1024 * 1024;
  function close(e: LayerEl, r: Reader) {
    readers.delete(e);
    r.footage?.close();
  }
  function begin() {
    draw++;
    for (const [e, r] of readers) if (draw > r.seen + 2) close(e, r);
  }
  const readers = new Map<LayerEl, Reader>();
  function reader(e: LayerEl, src: string, fps: number) {
    const key = src + '@' + fps;
    const old = readers.get(e);
    if (old?.key === key) {
      old.seen = draw;
      return old.footage;
    }
    if (old) close(e, old);
    if (readers.size >= limit) {
      const idle = [...readers].find(([, r]) => r.seen < draw - 1);
      if (!idle) return null;
      close(...idle);
    }
    const current: Reader = { key, seen: draw };
    readers.set(e, current);
    void Footage.open(src, fps)
      .catch(() => null)
      .then((f) => {
        if (readers.get(e) !== current) return f?.close();
        current.footage = f;
        if (f) {
          f.onFrame = o.repaint;
          f.onError = () => {
            if (readers.get(e) !== current) return;
            f.close();
            current.footage = null;
            o.repaint();
          };
          const share = budget / readers.size;
          for (const r of readers.values()) r.footage?.limitBytes(share);
        }
        o.repaint();
      });
    return undefined;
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
    const dec = o.playing() || o.scrubbing() ? reader(e, clip, fps) : null;
    if (dec === undefined) {
      o.late();
      return;
    }
    if (dec) {
      if (!cv) {
        cv = document.createElement('canvas');
        cv.className = 'footage';
        e.appendChild(cv);
      }
      cv.style.objectFit = img.style.objectFit;
      const got = diag.span('footage.frame', () => dec.frame(n));
      // a layer whose frame is late keeps the latest one decoded before it, and says how late it is
      const painted = !!got && (cv.dataset.n !== String(got.n) || cv.dataset.src !== clip || cv.style.display === 'none');
      if (got && painted) {
        const f = got.frame;
        // drawn no larger than the layer needs (cover fills the box, so the larger of the two ratios)
        const k = Math.min(1, Math.max(e.offsetWidth / f.displayWidth, e.offsetHeight / f.displayHeight) || 1);
        const w = Math.max(1, Math.round(f.displayWidth * k)),
          h = Math.max(1, Math.round(f.displayHeight * k));
        diag.span('footage.draw', () => drawFrame(cv!, f, w, h));
        cv.dataset.n = String(got.n);
        cv.dataset.src = clip;
        cv.style.display = '';
        img.style.display = 'none';
      }
      if (o.playing()) {
        diag.tally.decodedSamples++;
        if (got?.n !== n) diag.tally.decodeLate++;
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
    } else if (!st.busy && cv && cv.style.display !== 'none' && img.complete) [cv.style.display, img.style.display] = ['none', ''];
  }

  // A still is loaded aside and put in when it has arrived, one at a time, the latest asked for next: while the
  // playhead is dragged the layer keeps showing the last still that arrived (a new src on every move would cancel
  // each load before it lands, and nothing would show until the pointer stops). A wait for a still the playhead
  // has already left ends when the one after it shows.
  async function showStills(e: LayerEl, st: Still) {
    st.busy = true;
    for (;;) {
      const want = st.want;
      const next = await decodedStill(want);
      const img = e.firstElementChild as HTMLImageElement;
      if (next) {
        next.style.cssText = img.style.cssText;
        e.replaceChild(next, img);
        // after playing, the decoded picture stays up until the still for this frame is there
        const cv = e.querySelector<HTMLCanvasElement>('canvas.footage');
        if (cv && cv.style.display !== 'none') {
          if ((o.playing() && readers.get(e)?.footage) || st.want !== want) next.style.display = 'none';
          else [cv.style.display, next.style.display] = ['none', ''];
        }
      }
      st.waiters = st.waiters.filter((w) => (w.src === st.want && st.want !== want ? true : (w.done(), false)));
      if (st.want === want) break;
    }
    st.busy = false;
  }

  return {
    begin,
    paint,
    isReady: () => [...readers.values()].every((r) => r.seen !== draw || r.footage !== undefined),
    usesStills: () => [...readers.values()].some((r) => r.seen === draw && r.footage === null),
    release() {
      for (const r of readers.values()) r.footage?.close();
      readers.clear();
    },
  };
}
