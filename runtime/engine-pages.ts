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
  /** the hash of the page's folder those names were made with (`pageFolders`) */
  folder?: string;
  owed: boolean;
};
/** The pages drawn, and those that could not be, with why. */
export type PagesDrawn = {
  /** `folder`: the hash of the page's folder when the page was read, where the drawer can ask for it */
  drawn: { key: string; frame: number; bitmap: ImageBitmap; folder?: string | null }[];
  errors: { key: string; error: string }[];
};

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
  typeof (CanvasRenderingContext2D.prototype as Draws).drawElementImage === 'function' &&
  typeof HTMLCanvasElement !== 'undefined' &&
  typeof (HTMLCanvasElement.prototype as PaintCanvas).requestPaint === 'function' &&
  typeof createImageBitmap === 'function';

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
    /^(https?|blob|data):/.test(src) ? src : new URL(src.replace(/^\.?\//, ''), new URL(base, document.baseURI)).href;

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

/** A caller that has already authorized and verified these bytes binds them to one source.
 * This is not a resolver and is never populated from page metadata. */
export type VerifiedPage = { readonly src: string; readonly html: string };
export const captureHeader = '<!doctype html><meta name="moga-capture" content="canvas-v1">';
export const transfersPages = () =>
  typeof OffscreenCanvas !== 'undefined' &&
  typeof OffscreenCanvas.prototype.transferToImageBitmap === 'function' &&
  typeof MessageChannel === 'function' &&
  typeof ImageBitmap === 'function';

/** The error of a page this browser cannot draw, at any frame: asking again before its files change is no use. */
export const unsupported = 'page capture unsupported';
/** The error of a frame the page drew without handing its picture over: the next one may come. */
export const unpresented = 'the page did not present this frame';
/** The marker's cells, read back from a paint this wide at least. */
const CELLS = 64;
/** Paints asked for one frame before a marker that does not match means the page is not painted at all. */
const PAINTS = 3;

// Installed before author code. The author supplies the complete surface on every frame.
// Restrict the visual tree to that surface and transparent wrappers. Never guess by selector.
function captureDocument(html: string, shim: string, nonce: string) {
  const policy = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'";
  const bridge = `(() => {
    const tick = requestAnimationFrame.bind(window);
    ${shim.replace(/<\/script/gi, '<\\/script')}
    const shadows = new WeakSet();
    const attach = Element.prototype.attachShadow;
    Element.prototype.attachShadow = function(init) { shadows.add(this); return attach.call(this,init); };
    const clock = window.__moga;
    let surface, presented;
    let active = false;
    window.moga.onFrame(() => { active = true; });
    window.moga.present = canvas => {
      if (active) { surface = canvas; presented = window.moga.frame; }
    };
    function complete(canvas) {
      if (!(canvas instanceof HTMLCanvasElement) || !canvas.isConnected || !canvas.width || !canvas.height) return false;
      const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
      if (gl ? gl.isContextLost() || !gl.getContextAttributes()?.preserveDrawingBuffer : !canvas.getContext('2d')) return false;
      for (let node = canvas; node; node = node.parentElement) {
        const s = getComputedStyle(node), r = node.getBoundingClientRect();
        if (r.x || r.y || r.width !== innerWidth || r.height !== innerHeight || shadows.has(node) || node.shadowRoot ||
            s.visibility !== 'visible' || s.contentVisibility === 'hidden' || s.backgroundColor !== 'rgba(0, 0, 0, 0)' ||
            s.backgroundImage !== 'none' || s.boxShadow !== 'none' || s.borderRadius !== '0px' ||
            s.clipPath !== 'none' || s.clip !== 'auto' || s.maskImage !== 'none' || s.filter !== 'none' ||
            s.transform !== 'none' || s.rotate !== 'none' || s.translate !== 'none' || s.scale !== 'none' ||
            s.mixBlendMode !== 'normal' || s.outlineStyle !== 'none' || s.objectFit !== 'fill' ||
            (node !== canvas && s.opacity !== '1') || node.offsetWidth !== node.clientWidth || node.offsetHeight !== node.clientHeight ||
            ['Top','Bottom','Left','Right'].some(side => s['padding'+side] !== '0px') ||
            ['::before','::after'].some(p => !['none','normal'].includes(getComputedStyle(node,p).content))) return false;
        for (const child of node.childNodes) {
          if (child.nodeType === 3 && child.data.trim()) return false;
          if (child.nodeType !== 1 || child.contains(canvas)) continue;
          if (node === document.documentElement && child.localName === 'moga-frame' && shadows.has(child) && child.getBoundingClientRect().top === innerHeight - ${MARKER}) continue;
          if (!['HEAD','SCRIPT','STYLE','META'].includes(child.tagName) || getComputedStyle(child).display !== 'none') return false;
        }
      }
      return true;
    }
    addEventListener('message', function connect(e) {
      if (e.source !== parent || e.origin !== ${JSON.stringify(window.origin)} || e.data !== '${nonce}' || e.ports.length !== 1) return;
      removeEventListener('message', connect);
      const port = e.ports[0];
      // the frame asked for last: asked again while it draws, or once it is drawn, it is not drawn anew
      let job;
      const answer = (job) => {
        const {generation,frame,width,height} = job.data;
        const fail = error => { job.over = true; port.postMessage({generation,frame,error}); };
        try {
          if (presented !== frame) return fail('${unpresented}');
          if (!complete(surface)) return fail('${unsupported}');
          active = false;
          job.drawn = true;
          const target = new OffscreenCanvas(width,height);
          const g = target.getContext('2d');
          g.globalAlpha = Number(getComputedStyle(surface).opacity);
          g.drawImage(surface,0,0,surface.width,surface.height*(innerHeight-${MARKER})/innerHeight,0,0,width,height);
          const bitmap = target.transferToImageBitmap();
          try { port.postMessage({generation,frame,width,height,bitmap},[bitmap]); }
          catch (error) { bitmap.close(); throw error; }
        } catch { fail('page capture failed'); }
      };
      port.onmessage = ({data}) => {
        const {frame,fps,state} = data;
        const key = JSON.stringify([frame,fps,state,innerWidth,innerHeight]);
        if (job && !job.over && job.key === key) {
          job.data = data;
          if (job.drawn) answer(job);
          return;
        }
        const mine = job = {key,data};
        const fail = error => { mine.over = true; port.postMessage({generation:mine.data.generation,frame,error}); };
        active = false;
        surface = presented = undefined;
        try { clock.goto(frame,fps,state); } catch { return fail('page clock failed'); }
        tick(function check() {
          if (job !== mine) return;
          try {
            const shown = clock.shown();
            if (shown === ${FAILED} || shown === ${LATE}) return fail('page clock failed');
            if (shown !== frame + 1 || clock.frame() !== frame) return tick(check);
          } catch { return fail('page capture failed'); }
          answer(mine);
        });
      };
    });
  })();`;
  return `<!doctype html><meta http-equiv="Content-Security-Policy" content="${policy}"><script>${bridge}</script>` + html.slice(captureHeader.length);
}

const tick = () => new Promise<void>((r) => requestAnimationFrame(() => r()));

/**
 * Draws pages on this page: `url` says where a page's src is read from, `shim` is the clock the engine gives
 * (`pageShim`). One page is drawn at a time. `folder` answers the hash of a page's folder now, for a caller that keeps
 * frames: each frame drawn says the one its page was read from, and a page read from another is read again.
 */
export function pageDrawer(url: (src: string) => string, shim: string, device?: string | VerifiedPage, folder?: (src: string) => Promise<string | null>) {
  const canvas = document.createElement('canvas') as PaintCanvas;
  canvas.setAttribute('layoutsubtree', '');
  canvas.setAttribute('content', 'drawable');
  // laid out and painted, but under the stage and never pressed
  canvas.style.cssText = 'position:fixed;left:0;top:0;z-index:-1;pointer-events:none';
  const g = canvas.getContext('2d') as Draws;
  document.body.appendChild(canvas);
  let disposed = false,
    generation = 0;
  type Page = {
    exact?: boolean;
    port?: MessagePort;
    release?: () => void;
    cancel?: () => void;
    src: string;
    iframe: HTMLIFrameElement;
    ready: Promise<void>;
    at: number;
    folder?: string | null;
  };
  const pages = new Map<string, Page>();
  let chain: Promise<unknown> = Promise.resolve();

  const open = (w: PageWanted): Page => {
    const iframe = document.createElement('iframe');
    iframe.setAttribute('drawable', '');
    const p: Page = { src: w.src, iframe, at: -1, ready: Promise.resolve() };
    pages.set(w.key, p);
    const isolated = (doc: string, nonce: string | null) => {
      iframe.setAttribute('sandbox', 'allow-scripts');
      iframe.srcdoc = doc;
      const channel = new MessageChannel();
      p.exact = nonce !== null;
      p.port = channel.port1;
      p.release = () => channel.port2.close();
      iframe.onload = () => {
        iframe.onload = null;
        p.release = undefined;
        try {
          iframe.contentWindow!.postMessage(nonce, '*', [channel.port2]);
        } catch {
          channel.port2.close();
          p.cancel?.();
        }
      };
      canvas.appendChild(iframe);
    };
    if (typeof device === 'string') {
      isolated(deviceDocument(w.src, device, shim), null);
      return p;
    }
    const controller = new AbortController();
    p.release = () => controller.abort();
    p.ready = (async () => {
      let html: string,
        href = '';
      if (device) {
        if (device.src !== w.src || !device.html) throw new Error('page source denied');
        html = device.html;
      } else {
        // asked before the page is read: files changed since fail the check before a frame is kept (`same`), while a
        // hash asked after could name the page read before them
        p.folder = await folder?.(w.src).catch(() => undefined);
        if (controller.signal.aborted) throw new Error('closed');
        href = new URL(url(w.src), location.href).href;
        const res = await fetch(href, { signal: controller.signal });
        if (!res.ok) throw new Error(`${w.src}: ${res.status}`);
        html = await res.text();
      }
      if (html.startsWith(captureHeader)) {
        if (!transfersPages()) throw new Error(unsupported);
        const nonce = crypto.getRandomValues(new Uint32Array(4)).join('-');
        isolated(captureDocument(html, shim, nonce), nonce);
        return;
      }
      if (device || !drawsPages()) throw new Error(unsupported);
      const loaded = new Promise<void>((resolve, reject) => {
        controller.signal.addEventListener('abort', () => reject(new Error('closed')), { once: true });
        iframe.addEventListener('load', () => resolve(), { once: true });
      });
      iframe.srcdoc = withShim(html, shim, href);
      canvas.appendChild(iframe);
      await loaded;
      // in a sandboxed stage every frame has an origin of its own: the page's clock is out of reach, so no frame of
      // it can be known to be the one asked for
      try {
        void (iframe.contentWindow as { __moga?: Shim }).__moga;
      } catch {
        iframe.remove();
        throw new Error(unsupported);
      }
    })();
    // one that did not load is read again only once its files are others
    p.ready.catch(() => (p.folder = null));
    return p;
  };
  const close = (key: string) => {
    const p = pages.get(key);
    p?.cancel?.();
    if (p?.port) {
      p.iframe.onload = null;
      p.port.close();
    }
    p?.release?.();
    p?.iframe.remove();
    pages.delete(key);
  };

  /** One page at its frame, as the browser paints it; null if it did not show that frame within `budget` ms. */
  const one = async (w: PageWanted, budget: number): Promise<ImageBitmap | null> => {
    if (disposed) throw new Error('closed');
    if (
      typeof device !== 'string' &&
      (!Number.isSafeInteger(w.frame) ||
        w.frame < 0 ||
        w.frame + 1 >= LATE ||
        ![...w.css, w.width, w.height].every((n) => Number.isSafeInteger(n) && n > 0) ||
        !Number.isFinite(w.fps) ||
        w.fps <= 0)
    )
      throw new Error('invalid page frame');
    let p = pages.get(w.key);
    // another page under the same key, or one that cannot go back in time (no `seek`): loaded again
    const win = () => p!.iframe.contentWindow as (Window & { __moga?: Shim; seek?: unknown }) | null;
    if (
      p &&
      (p.src !== w.src || (w.folder && p.folder !== undefined && p.folder !== w.folder) || (w.frame < p.at && (p.port || typeof win()?.seek !== 'function')))
    ) {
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
    let timeout: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        p.ready,
        new Promise<never>((_, reject) => {
          timeout = setTimeout(() => reject(new Error('page load timeout')), budget);
        }),
      ]);
    } finally {
      clearTimeout(timeout);
    }
    if (disposed) throw new Error('closed');
    if (p.port) {
      const page = p,
        port = p.port;
      return new Promise<ImageBitmap>((resolve, reject) => {
        const id = ++generation;
        const finish = (bitmap?: ImageBitmap, error = 'package page failed') => {
          clearTimeout(timer);
          // A transfer already queued when the budget ran out still owns its pixels.
          port.onmessage = ({ data }) => data?.bitmap?.close();
          page.cancel = undefined;
          if (bitmap) {
            page.at = w.frame;
            resolve(bitmap);
          } else reject(new Error(error));
        };
        const timer = setTimeout(() => finish(), budget);
        page.cancel = () => finish();
        port.onmessage = ({ data }) => {
          const valid = !page.exact || (data?.generation === id && data.width === w.width && data.height === w.height && data.bitmap instanceof ImageBitmap);
          if (valid && data?.frame === w.frame && data.bitmap?.width === w.width && data.bitmap.height === w.height) finish(data.bitmap);
          else {
            data?.bitmap?.close?.();
            if (page.exact && Number.isSafeInteger(data?.generation) && data.generation < id) return;
            finish(undefined, page.exact ? (data?.error === unsupported || data?.error === unpresented ? data.error : 'page capture failed') : undefined);
          }
        };
        try {
          port.postMessage({ generation: id, frame: w.frame, fps: w.fps, state: w.state ?? null, width: w.width, height: w.height });
        } catch {
          finish();
        }
      });
    } else {
      const shim = win()?.__moga;
      if (!shim) throw new Error(`${w.src}: the page has no clock (it did not load)`);
      shim.goto(w.frame, w.fps, w.state ?? null);
      if (p.at === w.frame) await tick();
      p.at = w.frame;
      for (;;) {
        const shown = shim.shown();
        if (shown === w.frame + 1 && shim.frame() === w.frame) break;
        if (shown === FAILED)
          throw new Error(p.iframe.contentDocument?.documentElement.dataset.mogaComponentError || `frame ${w.frame}: its seek or moga.onFrame failed`);
        if (shown === LATE) throw new Error(`frame ${w.frame}: moga.onFrame or a video did not settle`);
        if (performance.now() - start > budget) throw new Error('page clock timeout');
        await tick();
      }
    }
    if (disposed) throw new Error('closed');
    // the page's paint at that frame: the canvas's next paint has it
    const scale = w.width / cw;
    const W = w.width,
      H = Math.max(1, Math.round((ch + MARKER) * scale));
    // the marker is read from a paint of its own, wide enough for its cells however small the page is drawn
    const across = Math.max(W, CELLS),
      down = Math.max(H, MARKER);
    if (canvas.width !== across) canvas.width = across;
    if (canvas.height !== down) canvas.height = down;
    // a page narrower than the marker cuts its cells off: squeezed into the page's width, then painted back to size
    const strip = Math.min(cw, CELLS);
    const mark = p.iframe.contentDocument?.querySelector<HTMLElement>('moga-frame');
    if (strip < CELLS || (mark && mark.style.transform !== 'none')) {
      mark?.style.setProperty('transform-origin', '0 0', 'important');
      mark?.style.setProperty('transform', `scaleX(${strip / CELLS})`, 'important');
    }
    /** Whether this paint shows the frame asked for. */
    const painted = () => {
      g.reset();
      g.drawElementImage(p.iframe, 0, -ch, (cw * CELLS) / strip, ch + MARKER);
      const row = g.getImageData(0, 2, CELLS, 1).data;
      for (let bit = 0; bit < 16; bit++) {
        const i = (bit * 4 + 2) * 4;
        const on = !!((w.frame + 1) & (1 << (15 - bit)));
        // the frame is in the cells' green; their red is the ask it is of, which only CEF sends
        if (row[i + 3]! < 250 || row[i + 1]! > 127 !== on) return false;
      }
      return true;
    };
    let paints = 0;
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
        try {
          // A paint notification alone can accompany a blank iframe. Check the shim's
          // 16-bit marker in the same paint, even when every content pixel is transparent.
          const shown = painted();
          if (!shown && ++paints < PAINTS) return canvas.requestPaint();
          page.cancel = undefined;
          canvas.onpaint = null;
          clearTimeout(late);
          if (!shown) throw new Error(unsupported);
          g.reset();
          g.drawElementImage(p.iframe, 0, 0, W, H);
          resolve();
        } catch (e) {
          page.cancel = undefined;
          canvas.onpaint = null;
          clearTimeout(late);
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
          else if (bitmap) out.drawn.push({ key: w.key, frame: w.frame, bitmap, ...(folder ? { folder: pages.get(w.key)?.folder } : {}) });
        } catch (e) {
          const error = e instanceof Error ? e.message : String(e);
          // a frame that failed or came late leaves its page open for the next; loading it again would only cost more
          if (device !== undefined || error === unsupported) close(w.key);
          out.errors.push({ key: w.key, error });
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
