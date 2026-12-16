// <Html> pages drawn by the browser itself, with HTML-in-Canvas (docs/decisions/web.md, section 7a): where there is no
// outside renderer (no CEF on the web), the page's thread holds a canvas with each page laid out under it in an iframe,
// running the same clock shim CEF runs (engine/src/outside/shim.js, before the page's own scripts). For each page a
// frame wants (engine/src/outside/handed.rs `Wanted`), the page is stepped to its frame (`__moga.goto`), and once it
// shows that frame the browser's own paint of it is drawn into the canvas (`drawElementImage`) and handed to the
// engine as an ImageBitmap. The page is fetched and given as `srcdoc`, so it is this page's origin and the shim runs
// first. Only the page's thread can do this: the engine worker asks it (runtime/engine-worker.ts).

/** A page the engine wants drawn: engine/src/outside/handed.rs `Wanted`, as a draw answers it. */
export type PageWanted = {
  key: string;
  src: string;
  /** seconds into the element's own time, and that time as a frame at `fps` */
  t: number;
  frame: number;
  fps: number;
  css: [number, number];
  scale: number;
  width: number;
  height: number;
  /** what the page reads at the frame, as the shim's `__moga.goto(frame, fps, state)` takes it */
  state?: unknown;
  /** the names its frame may be kept under (out/baked/pages/, runtime/engine-page-frames.ts), in the order to look */
  names?: string[];
  owed: boolean;
};
/** The pages drawn, and those that could not be, with why. */
export type PagesDrawn = { drawn: { key: string; frame: number; bitmap: ImageBitmap }[]; errors: { key: string; error: string }[] };

type PaintCanvas = HTMLCanvasElement & { requestPaint(): void; onpaint: (() => void) | null };
type Draws = CanvasRenderingContext2D & { drawElementImage(el: Element, x: number, y: number, w: number, h: number): void };
type Shim = { goto(n: number, fps: number, state: unknown): void; shown(): number; frame(): number };

/** The shim's marker: a strip this many CSS pixels tall under the page, which the page's viewport is taller by. */
const MARKER = 4;
const FAILED = 0xffff,
  LATE = 0xfffe;

/** Whether this browser can draw a page into a canvas (Chrome and Edge today): a feature test, not the browser's name. */
export const drawsPages = () =>
  typeof CanvasRenderingContext2D !== 'undefined' &&
  'drawElementImage' in CanvasRenderingContext2D.prototype &&
  typeof HTMLCanvasElement !== 'undefined' &&
  'requestPaint' in HTMLCanvasElement.prototype;

/** The page's HTML with a base for its relative URLs and the shim before anything of its own. */
export function withShim(html: string, shim: string, href: string): string {
  const first = `<base href="${href.replace(/"/g, '&quot;')}"><script>${shim.replace(/<\/script/gi, '<\\/script')}</script>`;
  const at = /<head[^>]*>/i.exec(html) ?? /<html[^>]*>/i.exec(html) ?? /<!doctype[^>]*>/i.exec(html);
  return at ? html.slice(0, at.index + at[0].length) + first + html.slice(at.index + at[0].length) : first + html;
}

/** Where a page's src is read from: an address as it is, else under `base` (the stage's root by default). */
export const pageUrl =
  (base = '/') =>
  (src: string) =>
    /^(https?|blob|data):/.test(src) ? src : new URL(src.replace(/^\.?\//, ''), new URL(base, location.href)).href;

const tick = () => new Promise<void>((r) => requestAnimationFrame(() => r()));

/**
 * Draws pages on this page: `url` says where a page's src is read from, `shim` is the clock the engine gives
 * (`pageShim`). One page is drawn at a time.
 */
export function pageDrawer(url: (src: string) => string, shim: string) {
  const canvas = document.createElement('canvas') as PaintCanvas;
  canvas.setAttribute('layoutsubtree', '');
  canvas.setAttribute('content', 'drawable');
  // laid out and painted, but under the stage and never pressed
  canvas.style.cssText = 'position:fixed;left:0;top:0;z-index:-1;pointer-events:none';
  const g = canvas.getContext('2d') as Draws;
  document.body.appendChild(canvas);
  type Page = { src: string; iframe: HTMLIFrameElement; ready: Promise<void>; at: number };
  const pages = new Map<string, Page>();
  let chain: Promise<unknown> = Promise.resolve();

  const open = (w: PageWanted): Page => {
    const iframe = document.createElement('iframe');
    iframe.setAttribute('drawable', '');
    const ready = (async () => {
      const href = new URL(url(w.src), location.href).href;
      const res = await fetch(href);
      if (!res.ok) throw new Error(`${w.src}: ${res.status}`);
      const loaded = new Promise((r) => iframe.addEventListener('load', r, { once: true }));
      iframe.srcdoc = withShim(await res.text(), shim, href);
      canvas.appendChild(iframe);
      await loaded;
    })();
    ready.catch(() => {});
    const p = { src: w.src, iframe, ready, at: -1 };
    pages.set(w.key, p);
    return p;
  };
  const close = (key: string) => {
    pages.get(key)?.iframe.remove();
    pages.delete(key);
  };

  /** One page at its frame, as the browser paints it; null if it did not show that frame within `budget` ms. */
  const one = async (w: PageWanted, budget: number): Promise<ImageBitmap | null> => {
    let p = pages.get(w.key);
    // another page under the same key, or one that cannot go back in time (no `seek`): loaded again
    const win = () => p!.iframe.contentWindow as (Window & { __moga?: Shim; seek?: unknown }) | null;
    if (p && (p.src !== w.src || (w.frame < p.at && typeof win()?.seek !== 'function'))) {
      close(w.key);
      p = undefined;
    }
    p ??= open(w);
    const [cw, ch] = w.css;
    const style = `border:0;display:block;position:absolute;left:0;top:0;width:${cw}px;height:${ch + MARKER}px`;
    if (p.iframe.style.cssText !== style) p.iframe.style.cssText = style;
    canvas.style.width = `${Math.max(cw, parseFloat(canvas.style.width) || 0)}px`;
    canvas.style.height = `${Math.max(ch + MARKER, parseFloat(canvas.style.height) || 0)}px`;
    const start = performance.now();
    await p.ready;
    const shim = win()?.__moga;
    if (!shim) throw new Error(`${w.src}: the page has no clock (it did not load)`);
    if (p.at !== w.frame) shim.goto(w.frame, w.fps, w.state ?? null);
    p.at = w.frame;
    for (;;) {
      const shown = shim.shown();
      if (shown === w.frame + 1) break;
      if (shown === FAILED)
        throw new Error(p.iframe.contentDocument?.documentElement.dataset.mogaComponentError || `frame ${w.frame}: its seek or moga.onFrame failed`);
      if (shown === LATE) throw new Error(`frame ${w.frame}: moga.onFrame or a video did not settle`);
      if (performance.now() - start > budget) return null;
      await tick();
    }
    // the page's paint at that frame: the canvas's next paint has it
    const scale = w.width / cw;
    const W = w.width,
      H = Math.round((ch + MARKER) * scale);
    if (canvas.width !== W) canvas.width = W;
    if (canvas.height !== H) canvas.height = H;
    await new Promise<void>((resolve, reject) => {
      const late = setTimeout(() => ((canvas.onpaint = null), reject(new Error('the page was not painted'))), 2000);
      canvas.onpaint = () => {
        canvas.onpaint = null;
        clearTimeout(late);
        try {
          g.reset();
          g.drawElementImage(p.iframe, 0, 0, W, H);
          resolve();
        } catch (e) {
          reject(e as Error);
        }
      };
      canvas.requestPaint();
    });
    // the marker is not part of the page
    return createImageBitmap(canvas, 0, 0, w.width, w.height);
  };

  /** Draws each page whose frame is owed, within `budget` ms each; pages no longer wanted are let go. */
  const draw = (wanted: PageWanted[], budget: number): Promise<PagesDrawn> => {
    const run = chain.then(async () => {
      const out: PagesDrawn = { drawn: [], errors: [] };
      for (const w of wanted) {
        if (!w.owed) continue;
        try {
          const bitmap = await one(w, budget);
          if (bitmap) out.drawn.push({ key: w.key, frame: w.frame, bitmap });
        } catch (e) {
          out.errors.push({ key: w.key, error: e instanceof Error ? e.message : String(e) });
        }
      }
      const keep = new Set(wanted.map((w) => w.key));
      for (const key of pages.keys()) if (!keep.has(key)) close(key);
      return out;
    });
    chain = run.catch(() => {});
    return run;
  };

  /** Lets every page go, and the canvas they were drawn on. */
  const dispose = () => {
    for (const key of pages.keys()) close(key);
    canvas.remove();
  };

  return { draw, dispose };
}
