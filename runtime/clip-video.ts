// A clip handed in with the document (the web version's preview, which has no stage server: a data: or blob: URL)
// plays in a video element, sought to each frame; the frame waits for it (push: the runtime's pending frame work).

export function clipPainter(push: (p: Promise<void>) => void) {
  const clips = new Map<string, Promise<string>>();
  // a clip that cannot play (a format the browser lacks, bytes that do not decode) fires `error` and never the event
  // waited for: the frame goes on without it rather than waiting forever
  const once = (v: HTMLVideoElement, ev: string) =>
    new Promise<void>((r) => {
      const done = () => {
        v.removeEventListener(ev, done);
        v.removeEventListener('error', done);
        r();
      };
      v.addEventListener(ev, done);
      v.addEventListener('error', done);
    });
  return function paintClip(e: HTMLElement, p: Record<string, any>, t: number, fps: number) {
    let v = e.firstElementChild as HTMLVideoElement;
    if (v.tagName !== 'VIDEO') {
      const nv = document.createElement('video');
      nv.muted = true;
      nv.playsInline = true;
      nv.preload = 'auto';
      nv.style.cssText = 'width:100%;height:100%;display:block;border-radius:inherit';
      e.replaceChild(nv, v);
      v = nv;
    }
    v.style.objectFit = String(p.fit || 'cover');
    const src = String(p.src);
    // a clip the web version could not hand in (its file is not in this tab): the page has no server to ask, and the
    // layer stays empty
    if (!/^(data|blob):/.test(src)) return;
    if (!clips.has(src)) clips.set(src, src.startsWith('blob:') ? Promise.resolve(src) : fetch(src).then(async (r) => URL.createObjectURL(await r.blob())));
    const el = v;
    push(
      (async () => {
        const url = await clips.get(src)!;
        if (el.dataset.src !== src) {
          el.dataset.src = src;
          el.src = url;
          await once(el, 'loadeddata');
        }
        const at = Math.min(t, Math.max(0, el.duration - 1e-3));
        // A flat export can reach this frame after a different previous request (a cache hit or range).
        // At fractional playback rates, holding the previous sample within half a frame makes that history visible.
        const tolerance = document.documentElement.classList.contains('flat') ? 0 : 0.5 / fps;
        if (Math.abs(el.currentTime - at) > tolerance) {
          el.currentTime = at;
          await once(el, 'seeked');
        }
      })().catch(() => {}),
    );
  };
}
