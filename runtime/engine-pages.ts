// <Html> pages drawn by the browser itself, with HTML-in-Canvas (docs/decisions/web.md, section 7a): where there is no
// outside renderer (no CEF on the web), the page's thread opens each page in a frame of its own, with an origin of its
// own, running the same clock shim CEF runs (engine/src/outside/shim.js, before the page's own scripts). For each page a
// frame wants (engine/src/outside/handed.rs `Wanted`), the page is stepped to its frame (`__moga.goto`), and once it
// shows that frame it draws itself (runtime/page-document.ts) and hands the picture over as an ImageBitmap. What the page
// loads is read here and goes in with it (runtime/page-files.ts). Only the page's thread can do this: the engine worker
// asks it (runtime/engine-worker.ts).

import { FAILED, framed, LATE, LOST, MARKER, pageDocument, PROJECT, type PageParts } from './page-document.ts';
import { pageFiles, readPage } from './page-files.ts';
import type { MogaSheets } from './stage-fonts.ts';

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
  /** `missing`: files the page names that the project does not have, which it was drawn without */
  /** `live`: what the page does that its clock does not reach: it may draw this frame otherwise the next time */
  drawn: { key: string; frame: number; bitmap: ImageBitmap; folder?: string | null; missing?: string[]; live?: string }[];
  errors: { key: string; error: string }[];
};

type PaintCanvas = HTMLCanvasElement & { requestPaint(): void; onpaint: (() => void) | null };
type Draws = CanvasRenderingContext2D & { drawElementImage(el: Element, x: number, y: number, w: number, h: number): void };

/** Whether this browser can draw a page into a canvas (Chrome and Edge today): a feature test, not the browser's name. */
export const drawsPages = () =>
  typeof CanvasRenderingContext2D !== 'undefined' &&
  typeof (CanvasRenderingContext2D.prototype as Draws).drawElementImage === 'function' &&
  typeof HTMLCanvasElement !== 'undefined' &&
  typeof (HTMLCanvasElement.prototype as PaintCanvas).requestPaint === 'function' &&
  typeof createImageBitmap === 'function';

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
            if (shown === ${LOST}) return port.postMessage({ lost: true });
            if (shown === 65535 || shown === 65534) return port.postMessage(null);
            if (shown !== frame + 1) return tick(check);
            try {
              const source = document.querySelector('device-3d canvas');
              const target = new OffscreenCanvas(width, height);
              const g = target.getContext('2d');
              g.globalAlpha = Number(getComputedStyle(source).opacity);
              g.drawImage(source, 0, 0, source.width, source.height * (innerHeight - ${MARKER}) / innerHeight, 0, 0, width, height);
              if (!window.__moga.whole()) return port.postMessage({ lost: true });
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
      if (e.source !== parent || e.origin !== 'null' || e.data !== '${nonce}' || e.ports.length !== 1) return;
      removeEventListener('message', connect);
      const port = e.ports[0];
      // the frame asked for last: asked again while it draws, or once it is drawn, it is not drawn anew
      let job;
      const lost = job => { job.over = true; port.postMessage({generation:job.data.generation,lost:true}); };
      const answer = (job) => {
        const {generation,frame,width,height} = job.data;
        const fail = error => { job.over = true; port.postMessage({generation,frame,error}); };
        try {
          if (presented !== frame) return fail('${unpresented}');
          if (!clock.whole()) return lost(job);
          if (!complete(surface)) return fail('${unsupported}');
          active = false;
          job.drawn = true;
          const target = new OffscreenCanvas(width,height);
          const g = target.getContext('2d');
          g.globalAlpha = Number(getComputedStyle(surface).opacity);
          g.drawImage(surface,0,0,surface.width,surface.height*(innerHeight-${MARKER})/innerHeight,0,0,width,height);
          if (!clock.whole()) return lost(job);
          const bitmap = target.transferToImageBitmap();
          try { port.postMessage({generation,frame,width,height,bitmap,live:clock.live()},[bitmap]); }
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
            if (shown === ${LOST}) return lost(mine);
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

/** How long a page may take to open before it is let go: loading files, starting, its first frame. */
const OPENING = 60_000;
/** The largest side of a picture taken from a page. */
const SIDE = 16_384;
/** The error of a frame nobody waits for any more: its page was let go (another document, an edit, a newer frame). */
export const letGo = 'closed';
/** The error of a page that lost its WebGL context, and again at the same frame once it was opened again. */
export const lostAgain = 'the page lost its WebGL context, and again once it was opened again (a page keeps 16 at most)';
/** The error of a page that has not shown the frame yet: it stays open, and goes on. */
export const unfinished = 'the page has not shown this frame yet';

/** Calls `late` once this document has been shown for `ms` on end: a hidden tab is not painted, so nothing in it is late. */
function shownFor(ms: number, late: () => void): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const start = () => {
    clearTimeout(timer);
    if (!document.hidden) timer = setTimeout(late, ms);
  };
  document.addEventListener('visibilitychange', start);
  start();
  return () => {
    clearTimeout(timer);
    document.removeEventListener('visibilitychange', start);
  };
}

export type DrawerOptions = {
  /** Where the three.js MOGA ships is. */
  three?: string;
  /** The style sheets MOGA ships (runtime/stage-fonts.ts mogaSheets). */
  sheets?: MogaSheets;
  /** Answers the hash of a page's folder now, for a caller that keeps frames: each frame drawn says the one its page
   * was read from, and a page read from another is read again. */
  folder?: (src: string) => Promise<string | null>;
  /** For an export: a page read once is that page to the end, wherever it is shown, though its files change. */
  fixed?: boolean;
  /** Hosts that are MOGA's own, beside this page's: a page's files never come from them as the web. */
  own?: string[];
  /** The web's fetch: another one in tests. */
  web?: typeof fetch;
};

/**
 * Draws pages on this page: `url` says where a page's src is read from, `shim` is the clock the engine gives
 * (`pageShim`). One page is drawn at a time, each in a frame with an origin of its own, where it draws itself
 * (runtime/page-document.ts) and hands its picture over a private port.
 */
export function pageDrawer(url: (src: string) => string, shim: string, device?: string | VerifiedPage, o: DrawerOptions = {}) {
  // On top of the stage, too faint to see and never pressed. Each page is laid out and painted whole, and shows one
  // pixel no other covers: Chromium paints a frame that is covered whole once a second, and a picture waits for a paint.
  const holder = document.createElement('div');
  holder.style.cssText = 'position:fixed;left:0;top:0;opacity:0.001;z-index:2147483647;pointer-events:none';
  document.body.appendChild(holder);
  let disposed = false,
    generation = 0;
  // a page that has not opened yet could not while the tab was hidden: it has as long again
  const shownAgain = () => {
    if (!document.hidden) for (const p of pages.values()) if (!p.shown) p.opened = performance.now();
  };
  document.addEventListener('visibilitychange', shownAgain);
  type Job = { key: string; id: number; picture: Promise<ImageBitmap>; end(bitmap?: ImageBitmap, error?: string): void };
  type Page = {
    src: string;
    iframe: HTMLIFrameElement;
    port: MessagePort;
    /** the parts of the page are with it: it can be asked for frames */
    ready: Promise<void>;
    opened: number;
    at: number;
    /** it only goes on in time: to go back it is opened again (a page that draws itself says so when asked) */
    onward: boolean;
    job?: Job;
    /** a frame came from it, so it has opened */
    shown: boolean;
    failed?: string;
    folder?: string | null;
    files?: ReturnType<typeof pageFiles>;
    missing: Set<string>;
    live?: string;
    release: () => void;
  };
  const pages = new Map<string, Page>();
  /** The pages opened again for a WebGL context they lost, each with the frame it was at, until they give one. */
  const lost = new Map<string, string>();
  type Read = { html: string; from: URL; files?: ReturnType<typeof pageFiles>; parts?: Promise<PageParts>; folder?: string | null };
  /** The pages an export has read (`fixed`), by src. */
  const kept = new Map<string, Promise<Read>>();
  const over = new AbortController();
  let chain: Promise<unknown> = Promise.resolve();

  const own = () => {
    const hosts = [location.href, document.baseURI, ...(location.ancestorOrigins ?? []), ...(o.own ?? [])];
    return hosts.flatMap((h) => {
      try {
        return [new URL(h).hostname];
      } catch {
        return [];
      }
    });
  };
  const local = (path: string) => fetch(url(path.split('/').map(encodeURIComponent).join('/')));

  const open = (w: PageWanted): Page => {
    const iframe = document.createElement('iframe');
    iframe.setAttribute('sandbox', 'allow-scripts');
    const pixel = document.createElement('div');
    pixel.style.cssText = 'position:relative;width:1px;height:1px;overflow:hidden';
    pixel.appendChild(iframe);
    const channel = new MessageChannel();
    const controller = new AbortController();
    const p: Page = {
      src: w.src,
      iframe,
      port: channel.port1,
      ready: Promise.resolve(),
      opened: performance.now(),
      at: -1,
      onward: typeof device === 'string',
      shown: false,
      missing: new Set(),
      release: () => {
        controller.abort();
        iframe.onload = null;
        channel.port2.close();
        channel.port1.close();
        pixel.remove();
      },
    };
    pages.set(w.key, p);
    /** Puts `doc` in the frame and gives it its port, with `hello` for it to know this page by. */
    const show = (doc: string, hello: unknown) => {
      iframe.srcdoc = doc;
      iframe.onload = () => {
        iframe.onload = null;
        try {
          iframe.contentWindow!.postMessage(hello, '*', [channel.port2]);
        } catch {
          p.failed = 'package page failed';
          p.job?.end(undefined, p.failed);
        }
      };
      holder.appendChild(pixel);
    };
    let files: ReturnType<typeof pageFiles> | undefined;
    p.port.onmessage = ({ data }) => {
      const job = p.job;
      if (typeof data?.ask === 'string' && files) {
        const answer = data.ask;
        void files.later(answer).then((blob) => {
          if (controller.signal.aborted) return;
          if (!blob && answer.startsWith(PROJECT)) p.missing.add(decodeURIComponent(new URL(answer).pathname.slice(1)));
          p.port.postMessage({ answer, blob });
        });
        return;
      }
      // the adapter of the published device page knows no job numbers: it answers one frame at a time
      const numbers = [data?.id, data?.generation].filter((n) => n !== undefined);
      const mine = !!job && (typeof device === 'string' || (numbers.length > 0 && numbers.every((n) => n === job.id)));
      if (!mine) return void (data?.bitmap instanceof ImageBitmap && data.bitmap.close());
      if (data?.again) return job.end(undefined, 'again');
      if (data?.lost) return job.end(undefined, 'lost');
      const [, , width, height, frame] = JSON.parse(job.key) as [number, unknown, number, number, number];
      const b: unknown = data?.bitmap;
      const said = typeof device === 'string' || (data?.width === width && data?.height === height);
      if (typeof data?.live === 'string') p.live ??= data.live.slice(0, 200);
      if (b instanceof ImageBitmap && said && data.frame === frame && b.width === width && b.height === height) return job.end(b);
      if (b instanceof ImageBitmap) b.close();
      job.end(
        undefined,
        typeof data?.error === 'string' ? data.error.slice(0, 2000) : typeof device === 'string' ? 'package page failed' : 'page capture failed',
      );
    };
    if (typeof device === 'string') {
      show(deviceDocument(w.src, device, shim), null);
      return p;
    }
    const read = async (signal: AbortSignal): Promise<Read> => {
      const at = /^https?:/i.test(w.src) ? new URL(w.src) : new URL(w.src.replace(/^\.?\//, ''), PROJECT);
      if (device) {
        if (typeof device === 'string' || device.src !== w.src || !device.html) throw new Error('page source denied');
        return { html: device.html, from: at };
      }
      // asked before the page is read: files changed since fail the check before a frame is kept (`same`), while a
      // hash asked after could name the page read before them
      const folder = await o.folder?.(w.src).catch(() => undefined);
      if (signal.aborted) throw new Error(letGo);
      const files = pageFiles({ page: at, read: local, three: o.three ?? '', sheets: o.sheets, own: own(), signal, web: o.web });
      const page = await files.file(at);
      if (!page) throw new Error(`${w.src}: 404`);
      return { html: await page.blob.text(), from: page.url, files, folder };
    };
    p.ready = (async () => {
      let reading = o.fixed ? kept.get(w.src) : undefined;
      if (!reading) {
        reading = read(o.fixed ? over.signal : controller.signal);
        if (o.fixed) kept.set(w.src, reading);
      }
      const r = await reading;
      p.folder = r.folder;
      files = p.files = r.files;
      if (controller.signal.aborted) throw new Error(letGo);
      if (r.html.startsWith(captureHeader)) {
        if (!transfersPages()) throw new Error(unsupported);
        const nonce = crypto.getRandomValues(new Uint32Array(4)).join('-');
        p.onward = true;
        show(framed(captureDocument(r.html, shim, nonce)), nonce);
        return;
      }
      if (device || !drawsPages()) throw new Error(unsupported);
      const parts = await (r.parts ??= readPage(r.html, r.from, shim, r.files!));
      if (controller.signal.aborted) throw new Error(letGo);
      for (const name of parts.missing) p.missing.add(name);
      p.port.postMessage({ parts });
      show(framed(pageDocument()), null);
    })();
    p.ready.catch((e) => {
      p.failed = e instanceof Error ? e.message : String(e);
      // one that did not load is read again only once its files are others
      p.folder ??= null;
    });
    return p;
  };
  const close = (key: string) => {
    const p = pages.get(key);
    pages.delete(key);
    if (!p) return;
    drop(p);
    p.release();
  };
  /** Lets go of the frame asked of `p`, and of its picture if that came after nobody waited for it. */
  const drop = (p: Page) => {
    const job = p.job;
    p.job = undefined;
    job?.end(undefined, letGo);
    job?.picture.then(
      (b) => b.close(),
      () => {},
    );
  };

  /** Asks `p` for a frame, unless it is on it already: a page that needs longer than one asking goes on with it. */
  const ask = (p: Page, w: PageWanted): Job => {
    const key = JSON.stringify([w.fps, w.css, w.width, w.height, w.frame, w.state ?? null]);
    if (p.job?.key === key) return p.job;
    drop(p);
    const id = ++generation;
    let resolve!: (b: ImageBitmap) => void, reject!: (e: Error) => void;
    const picture = new Promise<ImageBitmap>((a, b) => ([resolve, reject] = [a, b]));
    let taken = false;
    const job: Job = {
      key,
      id,
      picture,
      end(bitmap, error) {
        if (taken) return bitmap?.close();
        taken = true;
        if (bitmap) {
          p.shown = true;
          resolve(bitmap);
        } else {
          reject(new Error(error));
          if (p.job === job) p.job = undefined;
        }
      },
    };
    picture.catch(() => {});
    if (p.failed) {
      job.end(undefined, p.failed);
      return job;
    }
    p.job = job;
    p.ready.then(
      () => {
        if (p.job !== job) return;
        if (p.onward && w.frame < p.at) return job.end(undefined, 'again');
        p.at = w.frame;
        try {
          p.port.postMessage({ id, generation: id, frame: w.frame, fps: w.fps, state: w.state ?? null, css: w.css, width: w.width, height: w.height });
        } catch {
          job.end(undefined, typeof device === 'string' ? 'package page failed' : 'page capture failed');
        }
      },
      () => job.end(undefined, p.failed),
    );
    return job;
  };

  /** One page at its frame, as the browser paints it; an error (`unfinished`) if it did not come within `budget` ms. */
  const one = async (w: PageWanted, budget: number): Promise<ImageBitmap> => {
    if (disposed) throw new Error(letGo);
    if (typeof MessageChannel !== 'function') throw new Error(unsupported);
    if (
      typeof device !== 'string' &&
      (!Number.isSafeInteger(w.frame) ||
        w.frame < 0 ||
        w.frame + 1 >= LATE ||
        ![...w.css, w.width, w.height].every((n) => Number.isSafeInteger(n) && n > 0 && n <= SIDE) ||
        !Number.isFinite(w.fps) ||
        w.fps <= 0)
    )
      throw new Error('invalid page frame');
    let p = pages.get(w.key);
    // another page under the same key, or the same with other files: loaded again
    if (p && (p.src !== w.src || (w.folder && p.folder !== undefined && p.folder !== w.folder))) {
      close(w.key);
      p = undefined;
    }
    for (;;) {
      p ??= open(w);
      const [cw, ch] = w.css;
      const style = `border:0;display:block;position:absolute;left:0;top:0;width:${cw}px;height:${ch + MARKER}px`;
      if (p.iframe.style.cssText !== style) p.iframe.style.cssText = style;
      const page: Page = p;
      const job = ask(page, w);
      let stop = () => {};
      try {
        const bitmap = await Promise.race([
          job.picture,
          new Promise<never>((_, reject) => {
            stop = shownFor(budget, () => reject(new Error(unfinished)));
          }),
        ]);
        if (page.job === job) page.job = undefined;
        lost.delete(w.key);
        return bitmap;
      } catch (e) {
        const why = (e as Error).message;
        // nothing it draws is its picture any more: opened again it draws this frame anew, once
        if (why === 'lost' && lost.get(w.key) === job.key) throw new Error(lostAgain);
        if ((why === 'again' || why === 'lost') && pages.get(w.key) === page) {
          if (why === 'lost') lost.set(w.key, job.key);
          close(w.key);
          p = undefined;
          continue;
        }
        if (why === unfinished && !page.shown && !page.failed && performance.now() - page.opened > OPENING) {
          // let go, and not opened again until its files are others
          page.failed = `the page did not open within ${OPENING / 1000} s`;
          page.folder ??= null;
          page.release();
          throw new Error(page.failed);
        }
        throw e;
      } finally {
        stop();
      }
    }
  };

  /** The files the page was drawn without. */
  const without = (key: string) => {
    const p = pages.get(key);
    const live = p?.live ?? p?.files?.live();
    return { ...(p?.missing.size ? { missing: [...p.missing] } : {}), ...(live ? { live } : {}) };
  };

  /** Draws each page whose frame is owed, within `budget` ms each; pages no longer wanted are let go. */
  const draw = (wanted: PageWanted[], budget: number): Promise<PagesDrawn> => {
    const run = chain.then(async () => {
      const out: PagesDrawn = { drawn: [], errors: [] };
      for (const w of wanted) {
        if (!w.owed) continue;
        try {
          const bitmap = await one(w, budget);
          if (disposed) bitmap.close();
          else out.drawn.push({ key: w.key, frame: w.frame, bitmap, ...(o.folder ? { folder: pages.get(w.key)?.folder } : {}), ...without(w.key) });
        } catch (e) {
          const error = e instanceof Error ? e.message : String(e);
          // a frame that failed or came late leaves its page open for the next; one that did not load says so again
          // without being read again, until its files are others. A package's page is opened again: nobody waits for it
          if (device !== undefined || error === unsupported) close(w.key);
          out.errors.push({ key: w.key, error });
        }
      }
      const keep = new Set(wanted.map((w) => w.key));
      for (const key of pages.keys()) if (!keep.has(key)) close(key);
      for (const key of lost.keys()) if (!keep.has(key)) lost.delete(key);
      return out;
    });
    chain = run.catch(() => {});
    return run;
  };

  /** Lets every page go. */
  const dispose = () => {
    disposed = true;
    over.abort();
    document.removeEventListener('visibilitychange', shownAgain);
    kept.clear();
    for (const key of pages.keys()) close(key);
    holder.remove();
  };

  return { draw, dispose };
}
