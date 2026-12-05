// A video layer whose clip came with the document (data: or blob:, the web version's preview, which has no stage
// server to decode stills): it plays in a <video>, seeked to the frame shown. Split from runtime.ts.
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
/** Shows clip time t of a layer's clip handed in with the document; resolves once that frame is up. */
export function paintClip(e: HTMLElement, p: Record<string, any>, t: number, fps: number): Promise<void> {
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
  if (!clips.has(src)) clips.set(src, src.startsWith('blob:') ? Promise.resolve(src) : fetch(src).then(async (r) => URL.createObjectURL(await r.blob())));
  const el = v;
  return (async () => {
    const url = await clips.get(src)!;
    if (el.dataset.src !== src) {
      el.dataset.src = src;
      el.src = url;
      await once(el, 'loadeddata');
    }
    const at = Math.min(t, Math.max(0, el.duration - 1e-3));
    if (Math.abs(el.currentTime - at) > 0.5 / fps) {
      el.currentTime = at;
      await once(el, 'seeked');
    }
  })().catch(() => {});
}
