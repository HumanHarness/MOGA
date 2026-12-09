// Inside the web stage page (DP9): take a picture of the painted frame. The browser has no screenshot API, so the
// stage's DOM is serialised into an SVG foreignObject and drawn onto a canvas (snapdom does the serialising: shadow
// roots of components, fonts and images inlined). Exact pixels may differ from a Chromium screenshot in
// small ways; layout, colours and motion are the same document painted by the same runtime. Where the browser can paint
// an element into a canvas itself (HTML-in-Canvas, Chromium 157+), snapdom uses that instead of the SVG image.
import { snapdom } from '@zumer/snapdom';
import { MATTE } from '../../core/ground.ts';
import { textZoom, unzoomed } from '../../runtime/text-zoom.ts';

type W = Window & { mogaCapture(scale: number, alpha?: boolean): Promise<HTMLCanvasElement>; mogaSettled(): Promise<void>; mogaPrepare(gpu?: boolean): void };
const w = window as unknown as W;

// The animation frames the stage's code asked for and that have not run yet. A picture waits for frames only while
// there are any: the stage is a frame of another origin that draws nothing anyone sees, which Chromium runs at 30
// frames a second, so two frames waited for on every picture were two thirds of an export's time.
const raf = window.requestAnimationFrame.bind(window);
const pending = new Set<number>();
window.requestAnimationFrame = (cb: FrameRequestCallback) => {
  const id = raf((t) => {
    pending.delete(id);
    cb(t);
  });
  pending.add(id);
  return id;
};
const caf = window.cancelAnimationFrame.bind(window);
window.cancelAnimationFrame = (id: number) => {
  pending.delete(id);
  caf(id);
};
const frame = () => new Promise<void>((r) => raf(() => r()));

w.mogaSettled = async () => {
  await document.fonts.ready;
  const imgs = [...document.querySelectorAll<HTMLImageElement>('#stage img')];
  await Promise.all(
    imgs.map((i) =>
      i.complete
        ? i.decode().catch(() => {})
        : new Promise<void>((r) => {
            const done = () => r();
            i.addEventListener(
              'load',
              () =>
                void i
                  .decode()
                  .catch(() => {})
                  .finally(done),
              { once: true },
            );
            i.addEventListener('error', done, { once: true });
          }),
    ),
  );
  const videos = [...document.querySelectorAll<HTMLVideoElement>('#stage video')];
  await Promise.all(videos.map((v) => (v.seeking ? new Promise((r) => v.addEventListener('seeked', r, { once: true })) : null)));
  // custom elements update on a microtask or the next frame: a task lets every microtask run, then frames, while one
  // is asked for (a frame's callback may ask for the next)
  // drawn into its canvas (direct), the picture waits for the browser's next paint, which comes after every task queued
  // now: a task waited for here first cost 30-100 ms more a frame
  if (!direct) await new Promise((r) => setTimeout(r, 0));
  for (let i = 0; i < 2 && pending.size; i++) await frame();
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

// snapdom copies each element's computed font size into the picture, which the page's text zoom has already multiplied
// (runtime/text-zoom.ts), and the SVG it draws is zoomed again as it is painted. So every cloned element is given its
// original's computed size divided by the zoom (inline, over whatever snapdom kept of the element's own style), and so
// are the sizes in the classes snapdom wrote (pseudo-elements); its `text-size-adjust: 100%` is turned off too.
const FONT_SIZE = /font-size:\s*([0-9.]+)px/gi;
const unzoomCss = (css: string, z: number) => css.replace(FONT_SIZE, (_, n: string) => `font-size:${unzoomed(parseFloat(n), z)}`);
const NO_TEXT_ZOOM = {
  name: 'moga-no-text-zoom',
  pure: true,
  afterClone(ctx: { classCSS?: string; nodeMap?: unknown }) {
    const z = textZoom();
    let css = ctx.classCSS ?? '';
    if (z !== 1) {
      css = `${unzoomCss(css, z)}foreignObject>div{font-size:${unzoomed(16, z)};}`;
      for (const [clone, original] of ctx.nodeMap instanceof Map ? (ctx.nodeMap as Map<Node, Node>) : []) {
        if (!(original instanceof Element) || !(clone instanceof Element) || !('style' in clone)) continue;
        const px = parseFloat(getComputedStyle(original).fontSize);
        if (px) (clone as HTMLElement).style.setProperty('font-size', unzoomed(px, z));
      }
    }
    ctx.classCSS = `${css}foreignObject>div,foreignObject>div *{-webkit-text-size-adjust:none!important;text-size-adjust:none!important;}`;
  },
};

// not on Android: there (its web view, Chromium 158) a frame drawn from a picture the browser painted cannot be read
// back, so every export's encoder failed on its second frame ("Encoding error"), and the SVG image is the faster of the
// two anyway (4 s of 1080p60 on a POCO F6: 26 s against 35 s)
const ENGINE = /Android/i.test(navigator.userAgent) ? undefined : 'html-in-canvas';

// Where the browser has HTML-in-Canvas, the live stage is laid out inside a <canvas layoutsubtree> once, and each picture
// is the browser's own paint of it drawn at the picture's size: nothing is cloned. snapdom cloned the whole stage and
// inlined every computed style for each frame, then waited for a frame to paint the clone (a 20 s film baked in 141 s in
// the cloud's Chromium with it, 90 s without). The same pixels: the clone was painted by the same browser.
type PaintCanvas = HTMLCanvasElement & { requestPaint(): void; onpaint: (() => void) | null };
type Draws = CanvasRenderingContext2D & { drawElementImage(el: Element, x: number, y: number, w: number, h: number): void };
const DIRECT =
  ENGINE === 'html-in-canvas' &&
  typeof (HTMLCanvasElement.prototype as unknown as { requestPaint?: unknown }).requestPaint === 'function' &&
  typeof (CanvasRenderingContext2D.prototype as unknown as { drawElementImage?: unknown }).drawElementImage === 'function';
let direct: { canvas: PaintCanvas; holder: HTMLElement; g: Draws; gpu: boolean } | null = null;

/** Puts the stage inside its paint canvas, before a frame is painted (stage-bridge.ts): a node moved is connected again,
 * so a component reset by the move paints that frame anew. gpu: a canvas the encoder takes as it is (an encode in the
 * stage), not one the CPU reads back (pixels): a canvas made to be read is drawn by the CPU. */
w.mogaPrepare = (gpu = false) => {
  if (!DIRECT || direct?.gpu === gpu) return;
  const stage = document.getElementById('stage');
  const at = direct?.canvas ?? stage;
  if (!stage || !at?.parentNode) return;
  const canvas = document.createElement('canvas') as PaintCanvas;
  const g = canvas.getContext('2d', { willReadFrequently: !gpu }) as Draws | null;
  if (!g) return;
  canvas.setAttribute('layoutsubtree', '');
  canvas.setAttribute('content', 'drawable');
  canvas.style.cssText = 'position:absolute;left:0;top:0;width:100%;height:100%';
  at.parentNode.insertBefore(canvas, at);
  const holder = direct?.holder ?? document.createElement('div');
  if (!direct) {
    holder.setAttribute('drawable', '');
    holder.style.cssText = 'position:relative;width:100%;height:100%;overflow:hidden';
    holder.appendChild(stage);
  }
  canvas.appendChild(holder);
  direct?.canvas.remove();
  direct = { canvas, holder, g, gpu };
};

/** The stage at `scale`, drawn by the browser into its canvas at its next paint; null if it did not paint in time or
 * could not draw (snapdom then draws). */
function directShot(stage: HTMLElement, scale: number, alpha: boolean): Promise<HTMLCanvasElement | null> {
  const { canvas, holder, g } = direct!;
  const cw = stage.offsetWidth,
    ch = stage.offsetHeight;
  holder.style.width = `${cw}px`;
  holder.style.height = `${ch}px`;
  const W = Math.max(1, Math.round(cw * scale)),
    H = Math.max(1, Math.round(ch * scale));
  if (canvas.width !== W) canvas.width = W;
  if (canvas.height !== H) canvas.height = H;
  return new Promise((resolve) => {
    const late = setTimeout(() => {
      canvas.onpaint = null;
      resolve(null);
    }, 2000);
    canvas.onpaint = () => {
      canvas.onpaint = null;
      clearTimeout(late);
      try {
        g.reset();
        // what shows through is what the desktop's render puts behind the page (below)
        if (!alpha) {
          g.fillStyle = MATTE;
          g.fillRect(0, 0, W, H);
        }
        g.drawElementImage(holder, 0, 0, W, H);
        resolve(canvas);
      } catch (e) {
        console.warn(`html-in-canvas: ${(e as Error).message}; snapdom draws instead`);
        resolve(null);
      }
    };
    canvas.requestPaint();
  });
}

w.mogaCapture = async (scale: number, alpha = false) => {
  const stage = document.getElementById('stage')!;
  if (direct) {
    const was = stage.style.transform;
    stage.style.transform = 'none';
    const restore = codePictures(stage);
    try {
      const pic = await directShot(stage, scale, alpha);
      if (pic) return pic;
    } finally {
      restore();
      stage.style.transform = was;
    }
  }
  const was = stage.style.transform;
  stage.style.transform = 'none';
  const restore = codePictures(stage);
  try {
    // dpr 1: the picture is the export's own size (snapdom multiplies by devicePixelRatio by default, which on a 3x
    // phone drew a 720p frame at 2160p, nine times the pixels, and ran Safari out of memory on a 1080p film).
    // html-in-canvas: where the browser has it (Chromium 157+), the browser paints the stage itself, about five times
    // faster than drawing it as an SVG image and the same pixels; elsewhere (Safari, Android) snapdom draws the SVG
    const shot = await snapdom(stage, { scale, dpr: 1, embedFonts: true, cache: 'soft', engine: ENGINE, plugins: [NO_TEXT_ZOOM] });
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
