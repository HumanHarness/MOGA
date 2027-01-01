// The document an `<Html>` page is drawn in where the browser draws pages itself (runtime/engine-pages.ts;
// docs/decisions/web.md, section 7a). The page runs in a frame with an origin of its own and draws its own picture:
// its body is laid out inside a canvas (`layoutsubtree`), painted there with `drawElementImage`, and only the finished
// bitmap leaves, over a private port. What the page loads is read for it beforehand (runtime/page-files.ts) and handed
// in with it; a project file it asks for later is asked for over the same port.
//
// `realm` runs in that frame before anything of the page's own. It is sent as text, so it names nothing of this module.

/** Where a page's own files are, as the page sees them: an address that is never loaded from. */
export const PROJECT = 'https://project.invalid/';

/** The shim's marker: a strip this many CSS pixels tall under the page, which the page's viewport is taller by. */
export const MARKER = 4;
export const FAILED = 0xffff,
  LATE = 0xfffe,
  LOST = 0xfffd;
/** The marker's cells, read back from a paint this wide at least. */
const CELLS = 64;
/** Paints asked for one frame before a marker that does not match means the page is not painted at all. */
const PAINTS = 3;

/** A page ready to run: its HTML and the files it names, each as `<token><number>;` where it is used. */
export type PageParts = {
  html: string;
  token: string;
  /** `of`: the project file a script is a copy of */
  files: { type: string; body: Blob | string; of?: string }[];
  /** the file at each address the page may use */
  addresses: Record<string, number>;
  /** the addresses that are modules, for the page's import map */
  modules: string[];
  /** its faces on the web, by the address each has here, asked for once a character of its range is shown */
  faces: Record<string, { family: string } & FontFaceDescriptors>;
  /** pictures, style sheets and other files its markup and CSS name that the project does not have */
  missing: string[];
};

/** One frame asked of a page. */
export type PageJob = {
  id: number;
  frame: number;
  fps: number;
  state: unknown;
  css: [number, number];
  width: number;
  height: number;
  /** not a picture: what the page draws in this part of it ([x, y, w, h], engine/src/outside/pick.js) */
  area?: [number, number, number, number];
};
/** What a page says: a picture, or what it draws in a place, why there is none, that it must be opened again to go back or because it lost its WebGL
 * context, or a file it needs. */
export type PageSays =
  | { id: number; frame: number; width: number; height: number; bitmap: ImageBitmap; live?: string | null }
  | { id: number; frame: number; parts: string }
  | { id: number; error: string }
  | { id: number; again: true }
  | { id: number; lost: true }
  | { ask: string };

const LOADS =
  "script-src 'unsafe-inline' 'unsafe-eval' blob: data:; style-src 'unsafe-inline' blob: data:; img-src blob: data:; font-src blob: data:; " +
  'media-src blob: data:; connect-src blob: data:; worker-src blob: data:';
const POLICY = `default-src 'none'; ${LOADS}; frame-src 'none'; object-src 'none'; form-action 'none'; base-uri https:`;

const inScript = (js: string) => js.replace(/<\/script/gi, '<\\/script').replace(/<!--/g, '<\\!--');
const inAttribute = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;');

/** `page` in a frame inside a frame: the outer one's policy holds for where the inner one may go, which a document's
 * own policy does not cover. The port sent to the outer one is passed to the inner once that has loaded. The inner one
 * is as large as the last `css` sent to the outer one, with the marker under it, at one device pixel to each of its own
 * whatever the scale of the screen and the zoom of the tab, so that a page is laid out and painted alike everywhere. A
 * frame of another process, as the outer one is, is rounded to whole pixels of the screen's own scale. */
export function framed(page: string): string {
  const relay = `const f = document.createElement('iframe');
  addEventListener('message', (e) => {
    if (e.source !== parent || !e.data?.css) return;
    f.style.width = e.data.css[0] + 'px';
    f.style.height = e.data.css[1] + ${MARKER} + 'px';
  });
  (function fit() {
    f.style.zoom = 1 / devicePixelRatio;
    matchMedia('(resolution: ' + devicePixelRatio + 'dppx)').addEventListener('change', fit, { once: true });
  })();
  addEventListener('message', function take(e) {
    if (e.source !== parent || e.ports.length !== 1) return;
    removeEventListener('message', take);
    f.setAttribute('sandbox', 'allow-scripts');
    f.onload = () => { f.onload = null; f.contentWindow.postMessage(e.data, '*', e.ports); };
    f.srcdoc = document.querySelector('template').content.textContent;
    document.body.append(f);
  });`;
  return (
    `<!doctype html><meta http-equiv="Content-Security-Policy" content="${POLICY}">` +
    '<style>html,body{margin:0;height:100%;overflow:hidden}iframe{border:0;display:block}</style>' +
    `<body><template>${page.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</template><script>${relay}</script>`
  );
}

/** The document a page starts from: it waits for the page's parts, then becomes the page. */
export function pageDocument(): string {
  const k = JSON.stringify({ PROJECT, MARKER, FAILED, LATE, LOST, CELLS, PAINTS, BODY });
  return (
    `<!doctype html><meta http-equiv="Content-Security-Policy" content="${inAttribute(POLICY)}">` + `<script>(${inScript(realm.toString())})(${k})</script>`
  );
}

/** The name the page's first script in its body calls, to be laid out in the canvas before anything of it is parsed. */
const BODY = '__mogaBody';
export const bodyScript = `<script>${BODY}();document.currentScript.remove()</script>`;
export const headScript = (shim: string, base: string) => `<base href="${inAttribute(base)}"><script>${inScript(shim)}</script>`;

type Shim = {
  goto(n: number, fps: number, state: unknown): void;
  shown(): number;
  frame(): number;
  live(): string | null;
  whole(): boolean;
  parts?(area: number[]): unknown;
};
type Kit = { PROJECT: string; MARKER: number; FAILED: number; LATE: number; LOST: number; CELLS: number; PAINTS: number; BODY: string };

function realm(k: Kit) {
  const w = window as unknown as Record<string, any> & Window;
  const d = document;
  for (const name of ['RTCPeerConnection', 'webkitRTCPeerConnection', 'RTCDataChannel', 'WebTransport']) delete w[name];
  // taken before the page's clock and the page's own scripts replace them
  const raf = w.requestAnimationFrame.bind(w),
    later = w.setTimeout.bind(w),
    forget = w.clearTimeout.bind(w),
    bitmapOf = w.createImageBitmap.bind(w),
    realFetch = w.fetch.bind(w),
    RealURL = URL,
    urlOf = URL.createObjectURL.bind(URL),
    setAttribute = Element.prototype.setAttribute,
    styleOf = w.getComputedStyle.bind(w);
  const next = () => new Promise<void>((r) => raf(() => r()));

  let port: MessagePort;
  /** The blob: URL of the file at each address; null for one the project does not have. */
  const have = new Map<string, string | null>();
  const asked = new Map<string, { got: Promise<string | null>; done: (url: string | null) => void }>();
  /** What the page could not have: any of it means a picture that is not the page's. */
  const problems: string[] = [];
  const problem = (what: string) => void (problems.includes(what) || problems.push(what));
  let pending = 0,
    said = '';

  /** An address without what does not name another file. */
  const plain = (u: URL) => {
    u.hash = '';
    if (u.href.startsWith(k.PROJECT)) u.search = '';
    return u.href;
  };
  /** What to load for an address the page wrote: a URL now, or the address to ask for first. */
  const find = (raw: string): { url: string } | { ask: string; hash: string } => {
    let u: URL;
    try {
      u = new RealURL(raw, d.baseURI);
    } catch {
      return { url: raw };
    }
    if (!/^https?:/.test(u.protocol)) return { url: raw };
    const hash = u.hash,
      at = plain(u);
    const got = have.get(at);
    if (got) return { url: got + hash };
    return got === null || !at.startsWith(k.PROJECT) ? { url: raw } : { ask: at, hash };
  };
  const ask = (at: string): Promise<string | null> => {
    const was = asked.get(at);
    if (was) return was.got;
    let done!: (url: string | null) => void;
    const got = new Promise<string | null>((r) => (done = r));
    asked.set(at, { got, done });
    port.postMessage({ ask: at });
    return got;
  };
  /** Counts `work` as something the frame waits for. */
  const during = <T>(work: Promise<T>): Promise<T> => {
    pending++;
    const over = () => void pending--;
    work.then(over, over);
    return work;
  };

  // --- what the page sets while it runs -------------------------------------------------------------------------
  /** Elements whose address is being asked for, by the last one wanted: their failures until then are not theirs. */
  const waiting = new Map<Element, string>();
  const pictured = (el: Element) =>
    el instanceof HTMLImageElement &&
    el.loading !== 'lazy' &&
    during(
      new Promise<void>((r) => {
        el.addEventListener('load', () => r(), { once: true });
        el.addEventListener('error', () => r(), { once: true });
        later(r, 10_000);
      }),
    );
  /** Gives `el` the file its address `raw` names, now or once it has come. */
  const give = (el: Element, raw: string, set: (url: string) => void) => {
    const f = find(raw);
    if ('url' in f) {
      waiting.delete(el);
      set(f.url);
      if (f.url.startsWith('blob:')) void pictured(el);
      return;
    }
    waiting.set(el, raw);
    void during(
      ask(f.ask).then((url) => {
        if (waiting.get(el) !== raw) return;
        waiting.delete(el);
        set(url ? url + f.hash : raw);
        if (url) void pictured(el);
      }),
    );
  };
  const giveSet = (el: Element, raw: string, set: (v: string) => void) => {
    const parts = raw.split(/,\s+/).map((p) => p.trim().split(/\s+/));
    const found = parts.map(([u]) => find(u ?? ''));
    const text = (urls: string[]) => parts.map(([, ...size], i) => [urls[i], ...size].join(' ')).join(', ');
    if (found.every((f) => 'url' in f)) return set(text(found.map((f) => (f as { url: string }).url)));
    waiting.set(el, raw);
    void during(
      Promise.all(found.map((f, i) => ('url' in f ? f.url : ask(f.ask).then((u) => u ?? parts[i]![0]!)))).then((urls) => {
        if (waiting.get(el) !== raw) return;
        waiting.delete(el);
        set(text(urls));
      }),
    );
  };
  const URLS = /url\(\s*(?:"([^"]*)"|'([^']*)'|([^)'"\s]*))\s*\)/g;
  /** CSS set by a script: its files in place of their addresses, null when it names none. */
  const styled = (css: string, set: (css: string) => void) => {
    const all = [...css.matchAll(URLS)].map((m) => m[1] ?? m[2] ?? m[3] ?? '').filter((u) => !/^(blob:|data:|#|$)/.test(u));
    if (!all.length) return;
    const found = all.map(find);
    const put = (urls: string[]) => {
      let i = 0;
      const out = css.replace(URLS, (m, a, b, c) => (/^(blob:|data:|#|$)/.test(a ?? b ?? c ?? '') ? m : `url("${urls[i++]}")`));
      if (out !== css) set(out);
    };
    if (found.every((f) => 'url' in f)) return put(found.map((f) => (f as { url: string }).url));
    void during(Promise.all(found.map((f, i) => ('url' in f ? f.url : ask(f.ask).then((u) => u ?? all[i]!)))).then(put));
  };
  const SOURCES = 'img,source,video,audio,track,input,script,link,image,use,feImage';
  const attribute = (el: Element, name: string, value: string, set: (v: string) => void) =>
    name === 'srcset' ? giveSet(el, value, set) : /^(src|poster|href|xlink:href)$/.test(name) ? give(el, value, set) : set(value);
  Element.prototype.setAttribute = function (name: string, value: string) {
    const n = String(name).toLowerCase();
    if (!this.matches(SOURCES)) return setAttribute.call(this, name, value);
    attribute(this, n, String(value), (v) => setAttribute.call(this, name, v));
  };
  const setNS = Element.prototype.setAttributeNS;
  Element.prototype.setAttributeNS = function (ns: string | null, name: string, value: string) {
    if (!this.matches(SOURCES)) return setNS.call(this, ns, name, value);
    attribute(this, String(name).toLowerCase(), String(value), (v) => setNS.call(this, ns, name, v));
  };
  for (const [proto, name] of [
    [HTMLImageElement.prototype, 'src'],
    [HTMLImageElement.prototype, 'srcset'],
    [HTMLMediaElement.prototype, 'src'],
    [HTMLVideoElement.prototype, 'poster'],
    [HTMLSourceElement.prototype, 'src'],
    [HTMLSourceElement.prototype, 'srcset'],
    [HTMLTrackElement.prototype, 'src'],
    [HTMLScriptElement.prototype, 'src'],
    [HTMLLinkElement.prototype, 'href'],
  ] as [Element, string][]) {
    const own = Object.getOwnPropertyDescriptor(proto, name)!;
    Object.defineProperty(proto, name, {
      ...own,
      set(this: Element, v: string) {
        attribute(this, name, String(v), (u) => own.set!.call(this, u));
      },
    });
  }
  const complete = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'complete')!;
  Object.defineProperty(HTMLImageElement.prototype, 'complete', {
    ...complete,
    get(this: HTMLImageElement) {
      return !waiting.has(this) && complete.get!.call(this);
    },
  });
  const decode = HTMLImageElement.prototype.decode;
  HTMLImageElement.prototype.decode = async function () {
    while (waiting.has(this)) await next();
    return decode.call(this);
  };
  w.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const f = find(typeof input === 'string' ? input : input instanceof RealURL ? input.href : (input as Request).url);
    if ('url' in f) return realFetch(f.url.startsWith('blob:') ? f.url : (input as RequestInfo), f.url.startsWith('blob:') ? undefined : init);
    const url = await during(ask(f.ask));
    return url ? realFetch(url) : new Response(null, { status: 404, statusText: 'Not Found' });
  };
  const X = XMLHttpRequest.prototype;
  const open = X.open as (...a: unknown[]) => void,
    send = X.send;
  const later404 = new WeakMap<XMLHttpRequest, string>();
  X.open = function (this: XMLHttpRequest, method: string, url: string | URL, async = true, ...rest: unknown[]) {
    if (async === false) {
      problem(`it reads ${url} with a synchronous request, which it cannot do here: use fetch`);
      throw new DOMException('synchronous requests are not available', 'InvalidAccessError');
    }
    const f = find(String(url));
    later404.delete(this);
    if ('ask' in f) later404.set(this, f.ask);
    open.call(this, method, 'url' in f ? f.url : 'data:,', true, ...rest);
  } as typeof X.open;
  X.send = function (this: XMLHttpRequest, body?: XMLHttpRequestBodyInit | Document | null) {
    const at = later404.get(this);
    if (!at) return send.call(this, body as XMLHttpRequestBodyInit | null);
    void during(ask(at)).then((url) => {
      open.call(this, 'GET', url ?? at, true);
      send.call(this);
    });
  };
  if (w.Worker) {
    const Real = w.Worker;
    w.Worker = class extends Real {
      constructor(url: string | URL, o?: WorkerOptions) {
        const f = find(String(url));
        if ('ask' in f) problem(`it starts a worker from ${String(url)}, whose address is not written out in the page`);
        super('url' in f ? f.url : url, o);
      }
    };
  }
  const RealFace = w.FontFace;
  w.FontFace = class extends RealFace {
    constructor(family: string, source: string | BufferSource, o?: FontFaceDescriptors) {
      let text = source;
      if (typeof source === 'string')
        text = source.replace(URLS, (m, a, b, c) => {
          const f = find(a ?? b ?? c ?? '');
          if ('url' in f) return `url("${f.url}")`;
          problem(`it makes a font from ${a ?? b ?? c}, whose address is not written out in the page`);
          return m;
        });
      super(family, text, o);
    }
  };
  /** What a module imports by an address worked out while it runs. */
  w.__mogaModule = (spec: unknown, from: string) => {
    const s = String(spec);
    if (/^(blob|data):/.test(s)) return s;
    try {
      const at = plain(new RealURL(s, from));
      if (have.get(at)) return at;
    } catch {
      /* a bare name */
    }
    problem(`it imports "${s}", whose address is not written out in the page`);
    throw new TypeError(`cannot import "${s}": write its address out in the import`);
  };
  w.__mogaMeta = (url: string) => ({ url, resolve: (s: string) => new RealURL(s, url).href });
  /** The file each script the page runs is a copy of: the shim can name only the copy. */
  const copies = new Map<string, string>();
  const named = (text: string) => text.replace(/blob:[^\s:]+/g, (copy) => copies.get(copy) ?? copy);
  // for the picker, which says which of the page's lines drew something (engine/src/outside/pick.js)
  w.__mogaNamed = named;
  const error = console.error.bind(console);
  console.error = (...a: unknown[]) => {
    if (typeof a[0] === 'string' && a[0].startsWith('moga: ')) said = named(a[0].slice(6).split('\n')[0]!);
    error(...a);
  };

  /** The page's own canvases, in a shadow root or not. */
  const drawn = new Set<HTMLCanvasElement>();
  const contextOf = HTMLCanvasElement.prototype.getContext as (this: HTMLCanvasElement, ...a: unknown[]) => unknown;
  HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, ...a: unknown[]) {
    if (this !== canvas) drawn.add(this);
    return contextOf.apply(this, a);
  } as typeof HTMLCanvasElement.prototype.getContext;
  /** Chromium 160 paints a canvas inside a canvas from the page's corner, cut to the box it has: one that is anywhere
   * else shows a part of itself, or nothing. With paint containment it is painted in its place. */
  const inPlace = () => {
    for (const c of drawn) {
      if (!c.isConnected || c.style.contain) continue;
      const r = c.getBoundingClientRect();
      if ((r.left || r.top) && styleOf(c).contain === 'none') c.style.contain = 'paint';
    }
  };

  /** The faces whose file is asked for when a character of theirs is first shown. In its sheet each names a file that is
   * no font, which the browser reads just then: the face it says it could not load is given its file here. */
  const faces = new Map<string, [string, PageParts['faces'][string]]>();
  const faceKey = (f: FontFace) => [f.family.replace(/^["']|["']$/g, ''), f.weight, f.style, f.stretch, f.unicodeRange].join('|');
  const faced = (failed: FontFace) => {
    const key = faceKey(failed),
      found = faces.get(key);
    if (!found) return;
    faces.delete(key);
    const [at, { family, ...of }] = found;
    void during(
      ask(at).then(async (url) => {
        if (!url) return problem(`a font of its could not be read: ${decodeURIComponent(at.split('/.faces/')[1]!)}`);
        d.fonts.add(await new RealFace(family, `url("${url}")`, of).load());
      }),
    );
  };
  /** Whether the text shown has its faces: laid out, none is loading and none was asked for. */
  const lettered = async () => {
    void d.body.offsetWidth;
    if (d.fonts.status !== 'loading' && !pending) return true;
    await d.fonts.ready;
    // a face that failed says so in a task of its own
    await next();
    return false;
  };

  const watch = () => {
    d.fonts.addEventListener('loadingerror', (e) => (e as FontFaceSetLoadEvent).fontfaces.forEach(faced));
    d.addEventListener('securitypolicyviolation', (e) => {
      if (e.disposition !== 'enforce') return;
      const uri = e.blockedURI;
      // an address of the project's own is asked for and given another way (`give`), or is a file it does not have
      if (uri.startsWith(k.PROJECT)) return;
      if (/^https?:|^wss?:/.test(uri)) problem(`it asked for ${uri} while running: only addresses written out in the page are read for it`);
      else if (/^(frame|child|object)-src/.test(e.effectiveDirective)) problem('it shows another page inside it, which cannot be drawn here');
    });
    addEventListener(
      'error',
      (e) => {
        if (e.target instanceof Element && waiting.has(e.target)) e.stopImmediatePropagation();
      },
      true,
    );
    // markup a script writes (innerHTML), and CSS it sets
    new MutationObserver((records) => {
      const seen = new Set<Element>();
      for (const r of records) {
        if (r.type === 'attributes') seen.add(r.target as Element);
        for (const n of r.addedNodes)
          if (n instanceof Element) {
            seen.add(n);
            for (const c of n.querySelectorAll(SOURCES + ',[style],style')) seen.add(c);
          } else if (r.target instanceof HTMLStyleElement) seen.add(r.target);
      }
      for (const el of seen) {
        if (el instanceof HTMLStyleElement) styled(el.textContent ?? '', (css) => (el.textContent = css));
        const style = el.getAttribute('style');
        if (style?.includes('url(')) styled(style, (css) => setAttribute.call(el, 'style', css));
        if (!el.matches(SOURCES)) continue;
        for (const name of ['src', 'srcset', 'poster', 'href', 'xlink:href']) {
          const v = el.getAttribute(name);
          if (v && !waiting.has(el) && !/^(blob:|data:|#)/.test(v) && 'ask' in find(v.split(/\s/)[0]!))
            attribute(el, name, v, (u) => setAttribute.call(el, name, u));
        }
      }
    }).observe(d, { childList: true, subtree: true, attributes: true, attributeFilter: ['src', 'srcset', 'poster', 'href', 'xlink:href', 'style'] });
  };

  // --- the canvas the page is laid out in -----------------------------------------------------------------------
  let canvas: HTMLCanvasElement & { requestPaint(): void; onpaint: (() => void) | null };
  let root: HTMLElement, back: HTMLElement, box: HTMLElement;
  let sheet: CSSStyleSheet;
  /** The page's body, moved into a canvas nobody sees in the page: in a closed shadow root, so neither the page's
   * selectors nor its styles meet it. The body stays the page's own element, with what it inherits from the root. */
  w[k.BODY] = () => {
    delete w[k.BODY];
    const body = d.body;
    const host = d.createElement('moga-page');
    host.style.cssText = [
      'display:block',
      'position:fixed',
      'left:0',
      'top:0',
      'width:100vw',
      'height:100vh',
      'margin:0',
      'padding:0',
      'border:0',
      'box-sizing:border-box',
    ]
      .concat([
        'max-width:none',
        'max-height:none',
        'min-width:0',
        'min-height:0',
        'opacity:1',
        'transform:none',
        'filter:none',
        'visibility:visible',
        'animation:none',
      ])
      .map((s) => s + '!important')
      .join(';');
    const shadow = host.attachShadow({ mode: 'closed' });
    canvas = d.createElement('canvas') as typeof canvas;
    setAttribute.call(canvas, 'layoutsubtree', '');
    setAttribute.call(canvas, 'content', 'drawable');
    canvas.style.cssText = 'display:block;width:100vw;height:100vh';
    root = d.createElement('div');
    setAttribute.call(root, 'drawable', '');
    root.style.cssText = 'position:relative;width:100vw;height:100vh;overflow:hidden;isolation:isolate';
    back = d.createElement('div');
    back.style.cssText = 'position:absolute;inset:0;z-index:-2147483648';
    box = d.createElement('div');
    box.append(d.createElement('slot'));
    root.append(back, box);
    canvas.append(root);
    shadow.append(canvas);
    d.documentElement.append(host);
    host.append(body);
    Object.defineProperty(d, 'body', { configurable: true, get: () => body });
    sheet = new CSSStyleSheet();
    d.adoptedStyleSheets = [sheet];
  };

  const LAYOUT = (
    'display flex-direction flex-wrap align-items align-content justify-items justify-content row-gap column-gap grid-template-columns grid-template-rows ' +
    'grid-auto-flow padding-top padding-right padding-bottom padding-left opacity transform transform-origin filter clip-path mask-image'
  ).split(' ');
  const BACK =
    'background-color background-image background-position background-size background-repeat background-origin background-clip background-blend-mode'.split(
      ' ',
    );
  const write = (el: HTMLElement, name: string, value: string) => {
    if (el.style.getPropertyValue(name) !== value) el.style.setProperty(name, value);
  };
  let rules = '';
  /** What the browser does for a page's root on its own: the root's layout holds the body, and the root's background,
   * or the body's when the root has none, fills the whole viewport behind everything. */
  const asRoot = () => {
    const html = styleOf(d.documentElement),
      of = styleOf(d.body);
    for (const name of LAYOUT) write(box, name, html.getPropertyValue(name));
    write(box, 'box-sizing', 'border-box');
    // a root as tall as its content lets the body be as tall as its own
    const tall = d.documentElement.offsetHeight;
    write(box, 'height', tall ? `${tall}px` : 'auto');
    const none = (s: CSSStyleDeclaration) => s.backgroundImage === 'none' && /^(transparent|rgba\(\d+, \d+, \d+, 0\))$/.test(s.backgroundColor);
    const own = !none(html);
    const from = own ? html : of;
    for (const name of BACK) write(back, name, from.getPropertyValue(name));
    let clip = 'none';
    if (!own && !none(of)) {
      // the body paints its own box; a colour seen through is not laid under it twice, to the whole pixel a box ends at
      if (of.backgroundImage === 'none') {
        const r = d.body.getBoundingClientRect();
        const [x0, y0, x1, y1] = [r.left, r.top, r.right, r.bottom].map(Math.round);
        if (!of.backgroundColor.startsWith('rgb(')) clip = `path(evenodd, "M0 0H${innerWidth}V${innerHeight}H0ZM${x0} ${y0}H${x1}V${y1}H${x0}Z")`;
      } else if (of.backgroundSize === 'auto') write(back, 'background-size', `100% ${box.offsetHeight || innerHeight}px`);
    }
    write(back, 'clip-path', clip);
    const mine =
      (own ? '' : 'body{isolation:isolate}') + (html.overflowX === 'visible' && html.overflowY === 'visible' ? 'body{overflow:visible!important}' : '');
    if (mine !== rules) sheet.replaceSync((rules = mine));
    if (!d.adoptedStyleSheets.includes(sheet)) d.adoptedStyleSheets = [...d.adoptedStyleSheets, sheet];
  };

  /** The page's picture at the frame it shows, as the browser paints it. */
  const paint = async (m: PageJob): Promise<ImageBitmap> => {
    const [cw, ch] = m.css;
    const g = canvas.getContext('2d') as CanvasRenderingContext2D & { drawElementImage(el: Element, x: number, y: number, w: number, h: number): void };
    const W = m.width,
      H = Math.max(1, Math.round((ch + k.MARKER) * (m.width / cw)));
    // the marker is read from a paint of its own, wide enough for its cells however small the page is drawn
    const across = Math.max(W, k.CELLS),
      down = Math.max(H, k.MARKER);
    if (canvas.width !== across) canvas.width = across;
    if (canvas.height !== down) canvas.height = down;
    const mark = (d.documentElement.querySelector(':scope > moga-frame') ?? root.querySelector('moga-frame')) as HTMLElement | null;
    if (mark && mark.parentNode !== root) root.append(mark);
    // a page narrower than the marker cuts its cells off: squeezed into the page's width, then painted back to size
    const strip = Math.min(cw, k.CELLS);
    if (mark && (strip < k.CELLS || mark.style.transform !== 'none')) {
      mark.style.setProperty('transform-origin', '0 0', 'important');
      mark.style.setProperty('transform', `scaleX(${strip / k.CELLS})`, 'important');
    }
    /** Whether this paint shows the frame asked for. */
    const painted = () => {
      g.reset();
      g.drawElementImage(root, 0, -ch, (cw * k.CELLS) / strip, ch + k.MARKER);
      const row = g.getImageData(0, 2, k.CELLS, 1).data;
      for (let bit = 0; bit < 16; bit++) {
        const i = (bit * 4 + 2) * 4;
        if (row[i + 3]! < 250 || row[i + 1]! > 127 !== !!((m.frame + 1) & (1 << (15 - bit)))) return false;
      }
      return true;
    };
    let paints = 0;
    await new Promise<void>((resolve, reject) => {
      // counted while the tab is shown: a hidden one is not painted, and goes on when the person comes back
      let late: number | undefined;
      const wait = () => {
        forget(late);
        if (!d.hidden) late = later(() => over(new Error('the page was not painted')), 2000);
      };
      const over = (e?: unknown) => {
        forget(late);
        d.removeEventListener('visibilitychange', wait);
        canvas.onpaint = null;
        if (e) reject(e as Error);
        else resolve();
      };
      canvas.onpaint = () => {
        try {
          // a paint can come with nothing in it: the marker in the same paint says it is the page, at its frame
          if (!painted()) {
            if (++paints < k.PAINTS) return canvas.requestPaint();
            throw new Error('page capture unsupported');
          }
          g.reset();
          g.drawElementImage(root, 0, 0, W, H);
          over();
        } catch (e) {
          over(e);
        }
      };
      d.addEventListener('visibilitychange', wait);
      wait();
      canvas.requestPaint();
    });
    // the marker is not part of the page
    return bitmapOf(canvas, 0, 0, m.width, m.height);
  };

  // --- the frames asked for -------------------------------------------------------------------------------------
  let loaded: Promise<void>;
  let now = 0,
    at = -1;
  const draw = async (m: PageJob) => {
    now = m.id;
    const gone = () => now !== m.id;
    try {
      await loaded;
      const clock = w.__moga as Shim | undefined;
      if (!clock) throw new Error('the page has no clock (it did not load)');
      // its size may still be on its way from the frame around it
      while (!gone() && (pending || w.innerWidth !== m.css[0] || w.innerHeight !== m.css[1] + k.MARKER)) await next();
      if (gone()) return;
      if (m.frame < at && typeof w.seek !== 'function') return port.postMessage({ id: m.id, again: true });
      clock.goto(m.frame, m.fps, m.state);
      if (at === m.frame) await next();
      at = m.frame;
      for (;;) {
        if (gone()) return;
        const shown = clock.shown();
        if (shown === m.frame + 1 && clock.frame() === m.frame && !pending && (await lettered())) break;
        if (shown === k.LOST) return port.postMessage({ id: m.id, lost: true });
        if (shown === k.FAILED) throw new Error(d.documentElement.dataset.mogaComponentError || said || `frame ${m.frame}: its seek or moga.onFrame failed`);
        if (shown === k.LATE) throw new Error(`frame ${m.frame}: moga.onFrame or a video did not settle`);
        await next();
      }
      if (m.area) {
        const parts = JSON.stringify(clock.parts!(m.area));
        return port.postMessage({ id: m.id, frame: m.frame, parts });
      }
      asRoot();
      inPlace();
      const bitmap = await paint(m);
      // asked after the picture: a context can go just before it, and the page is told later
      if (!clock.whole()) {
        bitmap.close();
        if (!gone()) port.postMessage({ id: m.id, lost: true });
        return;
      }
      if (problems.length) {
        bitmap.close();
        throw new Error(problems.join('; '));
      }
      if (gone()) return bitmap.close();
      port.postMessage({ id: m.id, frame: m.frame, width: bitmap.width, height: bitmap.height, bitmap, live: clock.live() }, [bitmap]);
    } catch (e) {
      if (!gone()) port.postMessage({ id: m.id, error: e instanceof Error ? e.message : String(e) });
    }
  };

  const become = (parts: PageParts) => {
    const urls: string[] = [];
    const filled = (text: string) =>
      text.replaceAll(new RegExp(`${parts.token}(\\d+);`, 'g'), (_, i) => urls[+i]!).replaceAll(`${parts.token}map;`, () => JSON.stringify({ imports }));
    const imports: Record<string, string> = {};
    for (const f of parts.files)
      urls.push(urlOf(typeof f.body === 'string' ? new Blob([filled(f.body)], { type: f.type }) : f.body.slice(0, f.body.size, f.type)));
    for (const [i, f] of parts.files.entries()) if (f.of) copies.set(urls[i]!, f.of);
    for (const [address, i] of Object.entries(parts.addresses)) have.set(address, i < 0 ? null : urls[i]!);
    for (const address of parts.modules) imports[address] = have.get(address)!;
    for (const [at, face] of Object.entries(parts.faces)) {
      const { family, ...of } = face;
      faces.set(faceKey(new RealFace(family, 'url(data:,)', of)), [at, face]);
    }
    d.open();
    watch();
    loaded = new Promise((r) => addEventListener('load', () => r(), { once: true }));
    d.write(filled(parts.html));
    d.close();
  };

  addEventListener('message', function take(e: MessageEvent) {
    if (e.source !== parent || e.ports.length !== 1) return;
    removeEventListener('message', take);
    port = e.ports[0]!;
    port.onmessage = ({ data }: MessageEvent) => {
      if (data.parts) become(data.parts);
      else if (typeof data.answer === 'string') {
        const url = data.blob ? urlOf(data.blob) : null;
        have.set(data.answer, url);
        asked.get(data.answer)?.done(url);
      } else void draw(data as PageJob);
    };
  });
}
