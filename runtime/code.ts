// Code layers: a layer whose picture is a page the author (usually a model) wrote: three.js, WebGL shaders, canvas,
// GSAP, Lottie, CSS animations, rAF loops, physics. It runs in a sandboxed iframe (scripts, no same origin: it cannot
// reach the project or the operations) and is driven one way of three, chosen by what the page offers (props.drive
// overrides):
//
//   seek     the page sets window.seek(t) (or window.renderAt(t)) and draws time t itself. Any frame, any order.
//   adapter  no seek, no clock of its own: the stage seeks what the page's libraries made (GSAP's global timeline,
//            Lottie, CSS and Web Animations) to t. Any frame, any order.
//   clock    anything else (requestAnimationFrame, timers, Date, performance.now): the page's clocks are virtual and
//            advance exactly 1/fps per step, so time t is reached by stepping from 0. Same frames every run; going
//            back in time reloads the page and steps again.
//
// Math.random is seeded (props.seed) and Date starts at a fixed instant in every mode, so a page gives the same
// frames on every machine. The element's "param:<name>" props, keyframed and eased like any prop, reach the page at
// each time as MOGA_CODE.params and seek's second argument: a move the page draws can keep MOGA's curves.
import * as diag from './diag.ts';

export type CodeDrive = 'seek' | 'adapter' | 'clock';
export type CodeConfig = {
  fps: number;
  width: number;
  height: number;
  /** The live preview's width and height multiplier, with dimensions otherwise kept at their logical size. */
  scale?: number;
  seed: number;
  drive: CodeDrive | 'auto';
  theme: 'light' | 'dark';
  colors: Record<string, string>;
  /** Send a picture of what the page drew with each reply: the web's stage cannot picture a frame of another origin. */
  pictures?: boolean;
};

/** The script that runs in the layer's page before the author's code. Self-contained: it is sent as source. */
function shim(cfg: CodeConfig) {
  const W = window as any;
  const parentWin = window.parent;
  const EPOCH = Date.UTC(2026, 0, 1);
  let now = 0; // virtual ms since the layer's time 0
  // CSS cubic-bezier(x1, y1, x2, y2) at progress u: the speed curve a keyframe takes (core.ts bezier), for the page's own moves
  const bezier = (u: number, p: number[]) => {
    if (!(u > 0)) return 0;
    if (u >= 1) return 1;
    const [x1 = 0, y1 = 0, x2 = 1, y2 = 1] = p;
    const bx = (s: number) => 3 * (1 - s) * (1 - s) * s * x1 + 3 * (1 - s) * s * s * x2 + s * s * s;
    let lo = 0,
      hi = 1;
    for (let i = 0; i < 40; i++) {
      const m = (lo + hi) / 2;
      if (bx(m) < u) lo = m;
      else hi = m;
    }
    const s = (lo + hi) / 2;
    return 3 * (1 - s) * (1 - s) * s * y1 + 3 * (1 - s) * s * s * y2 + s * s * s;
  };
  const previewScale = cfg.scale ?? 1;
  const pixels = (size: number) => Math.max(1, Math.floor(size * previewScale));
  W.MOGA_CODE = {
    fps: cfg.fps,
    width: previewScale === 1 ? cfg.width : pixels(cfg.width),
    height: previewScale === 1 ? cfg.height : pixels(cfg.height),
    logicalWidth: cfg.width,
    logicalHeight: cfg.height,
    previewScale,
    seed: cfg.seed,
    theme: cfg.theme,
    colors: cfg.colors,
    t: 0,
    params: {},
    bezier,
  };

  // seeded random (mulberry32)
  let rs = cfg.seed >>> 0 || 1;
  Math.random = () => {
    rs = (rs + 0x6d2b79f5) | 0;
    let x = Math.imul(rs ^ (rs >>> 15), 1 | rs);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };

  // virtual clocks
  const RealDate = Date;
  class VDate extends RealDate {
    constructor(...a: any[]) {
      if (a.length) super(...(a as [number]));
      else super(EPOCH + now);
    }
    static now() {
      return EPOCH + now;
    }
  }
  W.Date = VDate;
  Object.defineProperty(performance, 'now', { value: () => now, configurable: true });
  type Timer = { at: number; fn: unknown; args: unknown[]; every: number; id: number };
  let nextId = 1;
  const timers = new Map<number, Timer>();
  let frames = new Map<number, (t: number) => void>();
  W.setTimeout = (fn: unknown, ms = 0, ...args: unknown[]) => {
    const id = nextId++;
    timers.set(id, { at: now + Math.max(0, Number(ms) || 0), fn, args, every: 0, id });
    return id;
  };
  W.setInterval = (fn: unknown, ms = 0, ...args: unknown[]) => {
    const id = nextId++;
    const every = Math.max(1, Number(ms) || 0);
    timers.set(id, { at: now + every, fn, args, every, id });
    return id;
  };
  W.clearTimeout = W.clearInterval = (id: number) => void timers.delete(id);
  W.requestAnimationFrame = (fn: (t: number) => void) => {
    const id = nextId++;
    frames.set(id, fn);
    return id;
  };
  W.cancelAnimationFrame = (id: number) => void frames.delete(id);

  const errors: string[] = [];
  const fail = (e: unknown) => errors.push(String((e as Error)?.stack || e).slice(0, 400));
  W.addEventListener('error', (e: ErrorEvent) => fail(e.error || e.message));
  W.addEventListener('unhandledrejection', (e: PromiseRejectionEvent) => fail(e.reason));

  function runTimers(until: number) {
    for (let guard = 0; guard < 100000; guard++) {
      let next: Timer | null = null;
      for (const tm of timers.values()) if (tm.at <= until && (!next || tm.at < next.at || (tm.at === next.at && tm.id < next.id))) next = tm;
      if (!next) return;
      now = next.at;
      if (next.every) next.at += next.every;
      else timers.delete(next.id);
      try {
        if (typeof next.fn === 'function') next.fn(...next.args);
      } catch (e) {
        fail(e);
      }
    }
  }
  // CSS and Web Animations follow virtual time: each is paused and set to how long it has run since it first appeared
  const born = new WeakMap<Animation, number>();
  function syncAnimations(t: number, fromZero: boolean) {
    for (const a of document.getAnimations()) {
      if (!born.has(a)) born.set(a, fromZero ? 0 : t);
      if (a.playState !== 'paused') a.pause();
      a.currentTime = Math.max(0, t - born.get(a)!);
    }
  }
  function tick(to: number) {
    runTimers(to);
    now = to;
    const cbs = frames;
    frames = new Map();
    for (const fn of cbs.values())
      try {
        fn(now);
      } catch (e) {
        fail(e);
      }
    syncAnimations(now, false);
  }

  // what drives the page: its own seek, its libraries, or its clock
  let mode: CodeDrive | null = null;
  // the libraries' own loops: stopped when the stage seeks what they made, running (on the virtual clock) otherwise
  function libraries(run: boolean) {
    if (W.gsap?.ticker) W.gsap.ticker[run ? 'wake' : 'sleep']?.();
    if (W.lottie) W.lottie[run ? 'unfreeze' : 'freeze']?.();
  }
  function decide(): CodeDrive {
    // keep finished tweens on GSAP's timeline, so seeking back still finds them
    if (W.gsap?.globalTimeline) W.gsap.globalTimeline.autoRemoveChildren = false;
    let m: CodeDrive = cfg.drive === 'auto' ? 'clock' : cfg.drive;
    if (cfg.drive === 'auto') {
      libraries(false);
      // a page that still wants a clock with its libraries stopped has one of its own
      if (typeof W.seek === 'function' || typeof W.renderAt === 'function') m = 'seek';
      else if ((W.gsap || W.lottie || document.getAnimations().length) && !frames.size && !timers.size) m = 'adapter';
    }
    libraries(m === 'clock');
    return m;
  }
  let started = false;
  async function seek(ms: number) {
    W.MOGA_CODE.t = ms / 1000;
    if (!mode) mode = decide();
    if (mode === 'seek') {
      now = ms;
      await (W.seek || W.renderAt)(ms / 1000, W.MOGA_CODE.params);
      syncAnimations(ms, true);
    } else if (mode === 'adapter') {
      now = ms;
      if (W.gsap?.globalTimeline) {
        W.gsap.ticker?.sleep?.();
        W.gsap.globalTimeline.pause();
        W.gsap.globalTimeline.totalTime(ms / 1000);
      }
      if (W.lottie?.goToAndStop) W.lottie.goToAndStop(ms, false);
      syncAnimations(ms, true);
    } else {
      // step 1/fps at a time from where the page is (the host reloads it to go back)
      const step = 1000 / cfg.fps;
      if (!started) tick(0);
      let k = Math.round(now / step);
      const target = Math.round(ms / step);
      while (k < target) tick(++k * step);
    }
    started = true;
  }

  W.addEventListener('message', async (e: MessageEvent) => {
    const m = e.data;
    if (e.source !== parentWin || !m || m.moga !== 'seek') return;
    errors.length = 0;
    try {
      W.MOGA_CODE.params = m.params && typeof m.params === 'object' ? m.params : {};
      await seek(Number(m.ms) || 0);
    } catch (err) {
      fail(err);
    }
    // what the page draws lands in the next frame the stage captures; where the stage cannot see into this page (the
    // web's), its canvases are pictured now, in the task that drew them, while a WebGL canvas still holds its drawing
    const picture = cfg.pictures ? snap() : null;
    parentWin.postMessage({ moga: 'code', seq: m.seq, mode, errors: errors.slice(0, 5), picture }, '*', picture ? [picture] : []);
  });
  function snap(): ImageBitmap | null {
    const all = [...document.querySelectorAll('canvas')].filter((c) => c.width && c.height);
    if (!all.length) return null;
    const out = new OffscreenCanvas(pixels(innerWidth), pixels(innerHeight));
    const g = out.getContext('2d')!;
    g.scale(out.width / Math.max(1, innerWidth), out.height / Math.max(1, innerHeight));
    for (const c of all) {
      const r = c.getBoundingClientRect();
      try {
        g.drawImage(c, r.left, r.top, r.width, r.height);
      } catch (err) {
        fail(err);
      }
    }
    return out.transferToImageBitmap();
  }
}

/** The three.js MOGA ships (package.json): a code layer imports "three" and "three/addons/…" with nothing to bring in. */
export const THREE_VERSION = '0.187.0';
/** Where a page finds three.js: beside the stage on the desktop (ops/stage-server.ts serves MOGA's copy); the web's
 * stage frame has no address of its own, so it loads the same version from a CDN. */
export function threeRoot(base: string): string {
  return /^https?:/.test(base) ? `${base}node_modules/three/` : `https://cdn.jsdelivr.net/npm/three@${THREE_VERSION}/`;
}

/** The page a code layer shows: the shim, then the author's markup. `base` is where its relative URLs resolve. */
export function codePage(html: string, cfg: CodeConfig, base: string): string {
  const three = threeRoot(base);
  const imports = { three: `${three}build/three.module.js`, 'three/addons/': `${three}examples/jsm/` };
  // a project file is "/media/x": served beside the stage page (a project the Studio switched to lives under /p/<id>/)
  const body = html.replace(/(["'(=]\s*)\/media\//g, `$1${base}media/`);
  return (
    '<!doctype html><html><head><meta charset="utf-8"><meta name="color-scheme" content="light dark">' +
    `<base href="${base}">` +
    // a page that brings its own map (an older project pointing "three" at /media/) keeps it: a page has only one
    (/<script[^>]+type=["']importmap["']/.test(body) ? '' : `<script type="importmap">${JSON.stringify({ imports })}</script>`) +
    `<script>(${shim.toString()})(${JSON.stringify(cfg)});</script>` +
    '<style>html,body{margin:0;width:100%;height:100%;overflow:hidden;background:transparent}</style>' +
    `</head><body>${body}</body></html>`
  );
}

type Reply = { mode: CodeDrive; errors: string[]; picture?: ImageBitmap | null };

// Configuration and color tokens can arrive through an unordered native dictionary.
function sameConfig(a: CodeConfig | undefined, b: CodeConfig): boolean {
  if (!a) return false;
  const fields = Object.keys(b) as (keyof CodeConfig)[];
  if (fields.length !== Object.keys(a).length || fields.some((k) => k !== 'colors' && a[k] !== b[k])) return false;
  const tokens = Object.keys(b.colors);
  return tokens.length === Object.keys(a.colors).length && tokens.every((k) => a.colors[k] === b.colors[k]);
}

/** One code layer's frame on the stage: it keeps the page, and asks it for one time at a time. */
export class CodeFrame {
  frame: HTMLIFrameElement;
  private html?: string;
  private base = '';
  private config?: CodeConfig;
  private loaded: Promise<void> = Promise.resolve();
  private at = ''; // the time (ms) and params the page shows
  private want = '';
  private mode: CodeDrive | null = null;
  private seq = 0;
  private replies = new Map<number, (r: Reply | null) => void>();
  private finishLoad?: () => void;
  private disposed = false;
  private running: Promise<void> | null = null;
  private generation = 0; // pages loaded so far: a reply from an earlier one is not waited for
  private page = '';
  errors: string[] = [];
  /** What the page drew at the time it shows, where the stage asks for pictures (CodeConfig.pictures). */
  picture: ImageBitmap | null = null;

  constructor(host: HTMLElement) {
    this.frame = document.createElement('iframe');
    this.frame.setAttribute('sandbox', 'allow-scripts');
    this.frame.setAttribute('scrolling', 'no');
    // the frame's colour scheme is the page's own (its meta says "light dark"): a frame and a page whose schemes differ
    // get an opaque backdrop from the browser, a grey box behind the drawing in a dark preview that the render, whose
    // browser prefers light, never shows
    this.frame.style.cssText = 'width:100%;height:100%;border:0;display:block;background:transparent;color-scheme:light dark';
    host.appendChild(this.frame);
    window.addEventListener('message', this.answer);
  }

  private answer = (e: MessageEvent) => {
    if (e.source !== this.frame.contentWindow || e.data?.moga !== 'code') return;
    const data = e.data as Reply & { seq: number };
    const picture = typeof ImageBitmap !== 'undefined' && data.picture instanceof ImageBitmap ? data.picture : null;
    const done = this.replies.get(data.seq);
    if (done) done({ ...data, picture });
    else picture?.close();
  };

  private reset() {
    this.generation++;
    this.finishLoad?.();
    for (const done of this.replies.values()) done(null);
    this.keep(null);
  }

  /** A retired view does not own a frame, a timer, or a bitmap. A late answer cannot paint it. */
  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    window.removeEventListener('message', this.answer);
    this.reset();
    this.frame.remove();
  }

  private reload() {
    this.at = '';
    this.mode = null;
    this.reset();
    this.loaded = new Promise<void>((ok) => {
      const f = this.frame;
      const on = () => {
        f.removeEventListener('load', on);
        this.finishLoad = undefined;
        ok();
      };
      this.finishLoad = on;
      f.addEventListener('load', on);
      f.srcdoc = this.page;
    });
  }

  private keep(picture: ImageBitmap | null) {
    if (picture !== this.picture) this.picture?.close();
    this.picture = picture;
  }

  /** Shows time ms of `html` with its params there; resolves when the page has drawn it. */
  show(html: string, cfg: CodeConfig, base: string, ms: number, params: Record<string, unknown> = {}): Promise<void> {
    if (this.disposed) return Promise.resolve();
    // the web's stage page asks for pictures (web/src/stage.ts); the desktop screenshots the frame itself
    if ((window as { mogaPictures?: boolean }).mogaPictures) cfg = { ...cfg, pictures: true };
    if (html !== this.html || base !== this.base || !sameConfig(this.config, cfg)) {
      this.html = html;
      this.base = base;
      this.config = { ...cfg, colors: { ...cfg.colors } };
      this.page = codePage(html, cfg, base);
      this.reload();
    }
    this.want = JSON.stringify([ms, params]);
    if (!this.running && this.want === this.at) return Promise.resolve();
    this.running ??= Promise.resolve().then(() => this.drive());
    const host = this.frame.parentElement;
    return diag.waited(host?.dataset.layer ?? host?.dataset.nested ?? '', this.running);
  }

  // the latest time asked for wins: a scrub that outruns the page skips the times in between
  private async drive() {
    try {
      while (!this.disposed && this.want !== this.at) {
        const want = this.want;
        const [ms, params] = JSON.parse(want) as [number, Record<string, unknown>];
        // a clock only runs forward: to go back, start the page over
        if (this.mode === 'clock' && this.at && ms < (JSON.parse(this.at) as [number])[0]) this.reload();
        const gen = this.generation;
        await this.loaded;
        if (gen !== this.generation) continue;
        const seq = ++this.seq;
        const reply = await new Promise<Reply | null>((ok) => {
          const done = (r: Reply | null) => {
            this.replies.delete(seq);
            clearTimeout(timer);
            ok(r);
          };
          const timer = setTimeout(() => done(null), 20000);
          this.replies.set(seq, done);
          this.frame.contentWindow?.postMessage({ moga: 'seek', ms, seq, params }, '*');
        });
        if (gen !== this.generation) {
          reply?.picture?.close();
          continue;
        }
        if (!reply) {
          this.errors = [`the code layer did not answer for ${(ms / 1000).toFixed(3)} s`];
          this.at = want;
          continue;
        }
        this.mode = reply.mode;
        this.keep(reply.picture ?? null);
        // which way the page is driven, for checks and people inspecting the stage
        this.frame.dataset.drive = reply.mode;
        this.errors = reply.errors;
        for (const e of reply.errors) console.error('[code layer]', e);
        this.at = want;
      }
    } finally {
      // Release the driver in the same turn that checked want. A later show must be able to start it again.
      this.running = null;
    }
  }
}
