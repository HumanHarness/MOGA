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

// A package never receives the stage origin. Only the pinned, self-contained device
// page is eligible. Send clock commands through a private port, without a URL resolver.
export function deviceDocument(src: string, html: string, shim: string) {
  if (!html || src !== 'packages/@moga/product-ui/pages/device-3d.html') throw new Error('unavailable package page');
  const policy = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'";
  // Chromium can report a successful paint while omitting an opaque-origin iframe.
  // This pinned page draws one WebGL canvas. Copy it inside its sandbox, including
  // the entrance opacity and excluding the clock marker, then transfer only pixels.
  const bridge = `(() => {
    const tick = requestAnimationFrame.bind(window);
    addEventListener('message', function connect(e) {
      if (e.source !== parent || !e.ports[0]) return;
      removeEventListener('message', connect);
      const port = e.ports[0];
      port.onmessage = ({ data: { frame, fps, state, width, height } }) => {
        try {
          window.__moga.goto(frame, fps, state);
          function check() {
            const shown = window.__moga.shown();
            if (shown === 65535 || shown === 65534) return port.postMessage(null);
            if (shown !== frame + 1) return tick(check);
            try {
              const source = document.querySelector('device-3d canvas');
              const target = new OffscreenCanvas(width, height);
              const g = target.getContext('2d');
              g.globalAlpha = Number(getComputedStyle(source).opacity);
              g.drawImage(source, 0, 0, source.width, source.height * (innerHeight - ${MARKER}) / innerHeight, 0, 0, width, height);
              const bitmap = target.transferToImageBitmap();
              try { port.postMessage({ frame, bitmap }, [bitmap]); }
              catch (error) { bitmap.close(); throw error; }
            } catch { port.postMessage(null); }
          }
          check();
        } catch { port.postMessage(null); }
      };
    });
  })();`;
  return html.replace(
    '<!doctype html>',
    () =>
      `<!doctype html><meta http-equiv="Content-Security-Policy" content="${policy}"><script>${bridge}</script><script>${shim.replace(/<\/script/gi, '<\\/script')}</script>`,
  );
}

const tick = () => new Promise<void>((r) => requestAnimationFrame(() => r()));

/**
 * Draws pages on this page: `url` says where a page's src is read from, `shim` is the clock the engine gives
 * (`pageShim`). One page is drawn at a time.
 */
export function pageDrawer(url: (src: string) => string, shim: string, device?: string) {
  const canvas = document.createElement('canvas') as PaintCanvas;
  canvas.setAttribute('layoutsubtree', '');
  canvas.setAttribute('content', 'drawable');
  // laid out and painted, but under the stage and never pressed
  canvas.style.cssText = 'position:fixed;left:0;top:0;z-index:-1;pointer-events:none';
  const g = canvas.getContext('2d') as Draws;
  document.body.appendChild(canvas);
  let disposed = false;
  type Page = { port?: MessagePort; release?: () => void; cancel?: () => void; src: string; iframe: HTMLIFrameElement; ready: Promise<void>; at: number };
  const pages = new Map<string, Page>();
  let chain: Promise<unknown> = Promise.resolve();

  const open = (w: PageWanted): Page => {
    const iframe = document.createElement('iframe');
    iframe.setAttribute('drawable', '');
    if (device !== undefined) {
      iframe.setAttribute('sandbox', 'allow-scripts');
      iframe.srcdoc = deviceDocument(w.src, device, shim);
      const channel = new MessageChannel();
      const p: Page = { src: w.src, iframe, at: -1, port: channel.port1, release: () => channel.port2.close(), ready: Promise.resolve() };
      iframe.onload = () => {
        iframe.onload = null;
        p.release = undefined;
        try {
          iframe.contentWindow!.postMessage(null, '*', [channel.port2]);
        } catch {
          channel.port2.close();
          p.cancel?.();
        }
      };
      pages.set(w.key, p);
      canvas.appendChild(iframe);
      return p;
    }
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
    const p = pages.get(key);
    p?.cancel?.();
    if (p?.port) {
      p.iframe.onload = null;
      p.port.close();
      p.release?.();
    }
    p?.iframe.remove();
    pages.delete(key);
  };

  /** One page at its frame, as the browser paints it; null if it did not show that frame within `budget` ms. */
  const one = async (w: PageWanted, budget: number): Promise<ImageBitmap | null> => {
    if (disposed) throw new Error('closed');
    let p = pages.get(w.key);
    // another page under the same key, or one that cannot go back in time (no `seek`): loaded again
    const win = () => p!.iframe.contentWindow as (Window & { __moga?: Shim; seek?: unknown }) | null;
    if (p && (p.src !== w.src || (w.frame < p.at && (p.port || typeof win()?.seek !== 'function')))) {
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
    if (disposed) throw new Error('closed');
    if (p.port) {
      const page = p,
        port = p.port;
      return new Promise<ImageBitmap>((resolve, reject) => {
        const finish = (bitmap?: ImageBitmap) => {
          clearTimeout(timer);
          // A transfer already queued when the budget ran out still owns its pixels.
          port.onmessage = ({ data }) => data?.bitmap?.close();
          page.cancel = undefined;
          if (bitmap) {
            page.at = w.frame;
            resolve(bitmap);
          } else reject(new Error('package page failed'));
        };
        const timer = setTimeout(() => finish(), budget);
        page.cancel = () => finish();
        port.onmessage = ({ data }) => {
          if (data?.frame === w.frame && data.bitmap?.width === w.width && data.bitmap.height === w.height) finish(data.bitmap);
          else {
            data?.bitmap?.close();
            finish();
          }
        };
        try {
          port.postMessage({ frame: w.frame, fps: w.fps, state: w.state ?? null, width: w.width, height: w.height });
        } catch {
          finish();
        }
      });
    } else {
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
    }
    if (disposed) throw new Error('closed');
    // the page's paint at that frame: the canvas's next paint has it
    const scale = w.width / cw;
    const W = w.width,
      H = Math.round((ch + MARKER) * scale);
    if (canvas.width !== W) canvas.width = W;
    if (canvas.height !== H) canvas.height = H;
    await new Promise<void>((resolve, reject) => {
      const page = p;
      const cancel = () => {
        clearTimeout(late);
        canvas.onpaint = null;
        page.cancel = undefined;
        reject(new Error('the page was not painted'));
      };
      const late = setTimeout(cancel, 2000);
      page.cancel = cancel;
      canvas.onpaint = () => {
        page.cancel = undefined;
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
      try {
        canvas.requestPaint();
      } catch {
        cancel();
      }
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
          if (disposed) bitmap?.close();
          else if (bitmap) out.drawn.push({ key: w.key, frame: w.frame, bitmap });
        } catch (e) {
          if (device !== undefined) close(w.key);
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
    disposed = true;
    for (const key of pages.keys()) close(key);
    canvas.remove();
  };

  return { draw, dispose };
}
