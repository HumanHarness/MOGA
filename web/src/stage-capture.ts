// Inside the web stage page (DP9): take a picture of the painted frame. The browser has no screenshot API, so the
// stage's DOM is serialised into an SVG foreignObject and drawn onto a canvas (snapdom does the serialising: shadow
// roots of components, fonts and images inlined). Exact pixels may differ from a Chromium screenshot in
// small ways; layout, colours and motion are the same document painted by the same runtime. Where the browser can paint
// an element into a canvas itself (HTML-in-Canvas, Chromium 157+), snapdom uses that instead of the SVG image.
import { snapdom } from '@zumer/snapdom';
import { MATTE } from '../../core/ground.ts';

type W = Window & { mogaCapture(scale: number, alpha?: boolean): Promise<HTMLCanvasElement>; mogaSettled(): Promise<void> };
const w = window as unknown as W;

const frame = () => new Promise<void>((r) => requestAnimationFrame(() => r()));

w.mogaSettled = async () => {
  await document.fonts.ready;
  const imgs = [...document.querySelectorAll<HTMLImageElement>('#stage img')];
  await Promise.all(imgs.map((i) => (i.complete ? i.decode().catch(() => {}) : new Promise((r) => i.addEventListener('load', r, { once: true })))));
  const videos = [...document.querySelectorAll<HTMLVideoElement>('#stage video')];
  await Promise.all(videos.map((v) => (v.seeking ? new Promise((r) => v.addEventListener('seeked', r, { once: true })) : null)));
  // custom elements update on a microtask or the next frame
  await frame();
  await frame();
};

/** Each code element's page (another origin, which neither snapdom nor the browser paints into a picture of this
 * page) shown by the picture it sent of itself (runtime/code.ts CodeConfig.pictures) until undone. */
function codePictures(stage: HTMLElement): () => void {
  const undo: (() => void)[] = [];
  for (const f of stage.querySelectorAll<HTMLIFrameElement>('iframe')) {
    const pic = (f.parentElement as { _code?: { picture: ImageBitmap | null } } | null)?._code?.picture;
    if (!pic) continue;
    const c = document.createElement('canvas');
    c.width = pic.width;
    c.height = pic.height;
    c.style.cssText = 'width:100%;height:100%;display:block';
    c.getContext('2d')!.drawImage(pic, 0, 0);
    const was = f.style.display;
    f.style.display = 'none';
    f.after(c);
    undo.push(() => {
      c.remove();
      f.style.display = was;
    });
  }
  return () => undo.forEach((u) => u());
}

w.mogaCapture = async (scale: number, alpha = false) => {
  const stage = document.getElementById('stage')!;
  const was = stage.style.transform;
  stage.style.transform = 'none';
  const restore = codePictures(stage);
  try {
    // dpr 1: the picture is the export's own size (snapdom multiplies by devicePixelRatio by default, which on a 3x
    // phone drew a 720p frame at 2160p, nine times the pixels, and ran Safari out of memory on a 1080p film).
    // html-in-canvas: where the browser has it (Chromium 157+), the browser paints the stage itself, about five times
    // faster than drawing it as an SVG image and the same pixels; elsewhere (Safari) snapdom draws the SVG as before
    const shot = await snapdom(stage, { scale, dpr: 1, embedFonts: true, cache: 'soft', engine: 'html-in-canvas' });
    const pic = await shot.toCanvas();
    // a transparent render keeps what is see-through as it is
    if (alpha) return pic;
    // what shows through a composition with no ground, or a scene that is fading (opacity < 1 in a transition), is
    // what the desktop's render puts behind the page: black, as an MP4 shows transparency (core/ground.ts)
    const out = document.createElement('canvas');
    out.width = pic.width;
    out.height = pic.height;
    const g = out.getContext('2d')!;
    g.fillStyle = MATTE;
    g.fillRect(0, 0, out.width, out.height);
    g.drawImage(pic, 0, 0);
    return out;
  } finally {
    restore();
    stage.style.transform = was;
  }
};
