// Baked frames (DP4, docs/decisions/studio.md#baked-frames): the preview's own frames, made ahead in a headless stage
// page laid out exactly as the preview lays out its stage (the same width, device pixel ratio, load and frame path), so
// a baked frame is the frame the preview would paint, bit for bit (test/baked.test.ts). Kept compressed in the
// project's cache (WeftCut's format, runtime/baked-format.ts) under the frame's key (ops/frame-keys.ts): an edit gives
// the frames it changes new keys, and the rest stay baked. The stage asks which frames are baked and reads them through
// the stage server (/api/bake, /baked/<key>); the bake operation makes them. Oldest read first goes when the cache
// outgrows its budget.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import type { Project, Target } from './project.ts';
import type { Renderer } from './render.ts';
import { compositionKeys } from './frame-keys.ts';
import { packFrame } from '../runtime/baked-format.ts';
import type { Compiled } from '../core/types.ts';
import { isClear } from '../core/ground.ts';

/** How the preview shows its stage: the stage page's width in CSS pixels, its device pixel ratio, and the browser that
 * paints it (its brands and full versions, runtime/baked.ts): a frame is the same pixels only from the same build. */
export type View = { width: number; dpr: number; browser?: string };
export type Theme = 'light' | 'dark';

/** The keys' capture part: the preview's view, which decides the scale every element is drawn at. */
const viewKey = (v: View) => `bake:${v.width}@${v.dpr}:${v.browser ?? ''}`;
/** The stage's height for a view: the composition fitted to its width, as the stage page fits it (runtime/host.ts). */
export const viewHeight = (c: Compiled, v: View) => Math.ceil((c.meta.height * v.width) / c.meta.width);

const zstd = (b: Uint8Array) =>
  new Uint8Array(zlib.zstdCompressSync(b, { params: { [zlib.constants.ZSTD_c_compressionLevel]: 1, [zlib.constants.ZSTD_c_checksumFlag]: 1 } }));

/** The cache's budget: a tenth of the disk it is on, from 4 to 64 GiB (WeftCut's, ADR 0150); trimmed to 90 %. */
function budget(dir: string): number {
  const GiB = 2 ** 30;
  try {
    const s = fs.statfsSync(dir);
    return Math.min(64 * GiB, Math.max(4 * GiB, (s.blocks * s.bsize) / 10));
  } catch {
    return 4 * GiB;
  }
}

/** How long the bake page stays open with nothing to bake (ms), and how often at most the cache is trimmed. */
const KEEP_MS = 30_000;
const SWEEP_MS = 60_000;

export type BakeKeys = {
  fps: number;
  /** Each frame's key; null for a frame that is never baked. */
  keys: (string | null)[];
};

type Browser = Awaited<ReturnType<Renderer['browser']>>;
type BakePage = Awaited<ReturnType<Browser['newPage']>>;

/** A browser's brands and full versions, read as runtime/baked.ts reads the preview's (a page of the stage's origin:
 * the browser says them only to a secure one). */
async function brandsOf(b: Browser, base: string): Promise<string> {
  const page = await b.newPage();
  try {
    await page.goto(`${base}/runtime/stage.html`);
    return await page.evaluate(async () => {
      const ua = (navigator as { userAgentData?: { getHighEntropyValues(h: string[]): Promise<{ fullVersionList?: { brand: string; version: string }[] }> } })
        .userAgentData;
      const list = ua ? ((await ua.getHighEntropyValues(['fullVersionList'])).fullVersionList ?? []) : [];
      return list
        .filter((x) => !/not.?a.?brand/i.test(x.brand))
        .map((x) => `${x.brand}/${x.version}`)
        .sort()
        .join(',');
    });
  } finally {
    await page.close().catch(() => {});
  }
}

export class Baker {
  private memo = new WeakMap<Compiled, Map<string, BakeKeys>>();
  private project: Project;
  private renderer: Renderer;
  constructor(project: Project, renderer: Renderer) {
    this.project = project;
    this.renderer = renderer;
  }

  dir(): string {
    return path.join(this.project.dir, 'out', 'cache', 'bake');
  }
  file(key: string): string {
    return path.join(this.dir(), key + '.wcf');
  }

  /** Every frame's key for a composition shown in a view; null where it is never baked (a video clip shows, or the
   * film has no ground: the preview shows its panel through it). */
  /** Every frame's key for a view, once it is known whether frames can be baked in that view's browser here (none
   * can for another engine or build than one this computer can start: they are all null then). */
  async keysFor(target: Target, theme: Theme | undefined, view: View): Promise<BakeKeys> {
    view = await this.named(view);
    const k = this.keys(target, theme, view);
    return (await this.browserFor(view)) ? k : { ...k, keys: k.keys.map(() => null) };
  }
  /** The view with its browser named: one that names none is MOGA's own Chromium's (the command line, the tests). */
  async named(view: View): Promise<View> {
    if (view.browser) return view;
    this.ownBrands ??= this.renderer.browser().then(async (b) => brandsOf(b, await this.renderer.stage()));
    return { ...view, browser: await this.ownBrands };
  }
  private ownBrands: Promise<string> | undefined;
  keys(target: Target, theme: Theme | undefined, view: View): BakeKeys {
    const c = this.project.compiled(target);
    const id = JSON.stringify([theme ?? null, viewKey(view)]);
    let m = this.memo.get(c);
    if (!m) this.memo.set(c, (m = new Map()));
    const kept = m.get(id);
    if (kept) return kept;
    const frames = Array.from({ length: c.frames }, (_, n) => n);
    const k = compositionKeys(c, frames, { theme, scale: view.dpr, quality: viewKey(view), dir: this.project.dir });
    // a film with no ground of its own shows the preview's panel through it, which a picture of the page does not have
    const clear = isClear(c.meta.background);
    const out = { fps: c.meta.fps, keys: k.keys.map((key, n) => (clear || k.clips[n] ? null : key)) };
    m.set(id, out);
    return out;
  }

  /** Which of these keys are baked. */
  baked(keys: (string | null)[]): boolean[] {
    let have: Set<string>;
    try {
      have = new Set(fs.readdirSync(this.dir()));
    } catch {
      have = new Set();
    }
    return keys.map((k) => !!k && have.has(k + '.wcf'));
  }

  /** A baked frame's bytes, marked as just read (the cache keeps what was read last). */
  read(key: string): Buffer | null {
    if (!/^[0-9a-f]{40}$/.test(key)) return null;
    const f = this.file(key);
    try {
      const b = fs.readFileSync(f);
      const now = new Date();
      fs.utimesSync(f, now, now);
      return b;
    } catch {
      return null;
    }
  }

  /**
   * Bakes the frames [from, to) of a composition for a view that are not baked yet, at most `max` of them, nearest to
   * `near` first (the playhead). Stops between frames once `signal` aborts. Each frame is painted as the preview paints
   * it: the stage page loaded with the same message, the frame asked for at its time.
   */
  bake(
    target: Target,
    o: { from: number; to: number; theme?: Theme; view: View; max?: number; near?: number; signal?: AbortSignal },
  ): Promise<{ baked: number; already: number; never: number; ms: number }> {
    // one bake at a time: they share the page
    const run = this.queue.then(() => this.bakeNow(target, o));
    this.queue = run.catch(() => {});
    return run;
  }
  private queue: Promise<unknown> = Promise.resolve();
  private async bakeNow(
    target: Target,
    o: { from: number; to: number; theme?: Theme; view: View; max?: number; near?: number; signal?: AbortSignal },
  ): Promise<{ baked: number; already: number; never: number; ms: number }> {
    const t0 = Date.now();
    const c = this.project.compiled(target);
    o = { ...o, view: await this.named(o.view) };
    const { keys } = await this.keysFor(target, o.theme, o.view);
    const from = Math.max(0, Math.floor(o.from)),
      to = Math.min(keys.length, Math.ceil(o.to));
    const span = Array.from({ length: Math.max(0, to - from) }, (_, k) => from + k);
    const have = this.baked(span.map((n) => keys[n]));
    const near = o.near ?? from;
    const todo = span
      .filter((n, k) => keys[n] && !have[k])
      .sort((a, b) => Math.abs(a - near) - Math.abs(b - near) || a - b)
      // a key shown at several frames (a hold) is baked once
      .filter((n, k, all) => all.findIndex((m) => keys[m] === keys[n]) === k)
      .slice(0, o.max ?? Infinity);
    const result = { baked: 0, already: have.filter(Boolean).length, never: span.filter((n) => !keys[n]).length, ms: 0 };
    if (!todo.length || o.signal?.aborted) return { ...result, ms: Date.now() - t0 };
    fs.mkdirSync(this.dir(), { recursive: true });
    const page = await this.pageFor(target, c, o.theme, o.view);
    try {
      for (const n of todo) {
        if (o.signal?.aborted) break;
        const raw = decodePng(await paintFrame(page, n / c.meta.fps));
        const key = keys[n]!;
        const tmp = `${this.file(key)}.${process.pid}.tmp`;
        fs.writeFileSync(tmp, packFrame(raw.w, raw.h, raw.rgba, zstd));
        fs.renameSync(tmp, this.file(key));
        result.baked++;
      }
    } catch (e) {
      this.drop();
      throw e;
    } finally {
      this.release();
    }
    if (Date.now() - this.swept > SWEEP_MS) {
      this.swept = Date.now();
      this.sweep();
    }
    return { ...result, ms: Date.now() - t0 };
  }

  /** The page frames are baked in, kept for the next call (the Studio bakes a few frames a call) while it bakes the
   * same composition as it is now, for the same view and theme: loading the main film takes longer than a frame. */
  private kept: { id: string; compiled: Compiled; page: BakePage; timer?: ReturnType<typeof setTimeout> } | null = null;
  private swept = 0;
  private async pageFor(target: Target, c: Compiled, theme: Theme | undefined, view: View): Promise<BakePage> {
    const id = JSON.stringify([target.composition, target.lang ?? null, theme ?? null, viewKey(view)]);
    const k = this.kept;
    if (k) clearTimeout(k.timer);
    if (k && k.id === id && k.compiled === c && !k.page.isClosed()) return k.page;
    this.drop();
    const browser = (await this.browserFor(view))!;
    const page = await browser.newPage({ viewport: { width: view.width, height: viewHeight(c, view) }, deviceScaleFactor: view.dpr });
    // this page paints every frame live: it is where baked frames come from (runtime/host.ts); the stage's answers are
    // kept in the page, as the desktop app's web view hears them (window.nsh)
    await page.addInitScript(() => {
      const w = window as unknown as { MOGA_BAKING: boolean; said: { type: string }[]; nsh: { postMessage(s: string): void } };
      w.MOGA_BAKING = true;
      w.said = [];
      w.nsh = { postMessage: (s) => w.said.push(JSON.parse(s)) };
    });
    this.kept = { id, compiled: c, page };
    const base = await this.renderer.stage();
    await page.goto(`${base}/runtime/stage.html`);
    await page.evaluate(
      (m) =>
        new Promise<void>((done, fail) => {
          // loaded: the stage answered the load, its first frame painted
          const said = (window as unknown as { said: { type: string; message?: string }[] }).said;
          window.postMessage(JSON.stringify(m), '*');
          const end = Date.now() + 60_000;
          const tick = () => {
            const a = said.find((x) => x.type === 'loaded' || x.type === 'error');
            if (a) return a.type === 'loaded' ? done() : fail(new Error(a.message));
            if (Date.now() > end) return fail(new Error('the stage did not load'));
            setTimeout(tick, 20);
          };
          tick();
        }),
      { type: 'load', composition: target.composition, lang: target.lang, theme, seq: 1 },
    );
    return page;
  }
  /**
   * A browser that paints as the view's does: MOGA's own Chromium, else the computer's Chrome or Edge (the Windows app's
   * web view is Edge's), whichever is the very build the view names (`named`); null when none is.
   */
  browserFor(view: View): Promise<Browser | null> {
    const want = view.browser ?? '';
    let p = this.browsers.get(want);
    if (!p) {
      p = (async () => {
        const own = await this.renderer.browser();
        const candidates: (() => Promise<Browser | null>)[] = [
          async () => own,
          ...(['chrome', 'msedge'] as const).map((channel) => async () => {
            const { chromium } = await import('playwright');
            return chromium.launch({ channel }).catch(() => null);
          }),
        ];
        for (const make of candidates) {
          const b = await make();
          if (!b) continue;
          if ((await brandsOf(b, await this.renderer.stage())) === want) return b;
          if (b !== own) await b.close().catch(() => {});
        }
        return null;
      })();
      this.browsers.set(want, p);
    }
    return p;
  }
  private browsers = new Map<string, Promise<Browser | null>>();
  /** Done baking for now: the page stays for the next call, and closes once none comes for a while. */
  private release() {
    const k = this.kept;
    if (!k) return;
    clearTimeout(k.timer);
    k.timer = setTimeout(() => this.kept === k && this.drop(), KEEP_MS);
    k.timer.unref?.();
  }
  /** Closes the kept page. */
  drop() {
    const k = this.kept;
    this.kept = null;
    if (!k) return;
    clearTimeout(k.timer);
    void k.page.close().catch(() => {});
  }

  /** Takes the cache back under its budget: the frames read longest ago go first, down to 90 %. */
  sweep(limit = budget(this.dir())): void {
    let files: { f: string; size: number; at: number }[];
    try {
      files = fs.readdirSync(this.dir()).flatMap((name) => {
        const f = path.join(this.dir(), name);
        const s = fs.statSync(f, { throwIfNoEntry: false });
        return s?.isFile() ? [{ f, size: s.size, at: s.mtimeMs }] : [];
      });
    } catch {
      return;
    }
    let total = files.reduce((s, x) => s + x.size, 0);
    if (total <= limit) return;
    for (const x of files.sort((a, b) => a.at - b.at)) {
      if (total <= limit * 0.9) break;
      fs.rmSync(x.f, { force: true });
      total -= x.size;
    }
  }
}

/** Paints the frame at t as the preview does when its playhead lands there (runtime/host.ts `frame`), waits until
 * every picture, font and code element on it has landed, and takes the page as PNG (lossless). */
async function paintFrame(page: BakePage, t: number): Promise<Buffer> {
  await page.evaluate(async (t) => {
    const w = window as unknown as { renderFrame(t: number): Promise<void> | void };
    window.postMessage(JSON.stringify({ type: 'frame', t }), '*');
    const raf = () => new Promise((r) => requestAnimationFrame(r));
    await raf();
    // the frame message paints on the next animation frame; this waits for what that paint asked for
    await w.renderFrame(t);
    await document.fonts.ready;
    await Promise.all(
      [...document.querySelectorAll('img')].map((i) =>
        i.complete ? i.decode().catch(() => {}) : new Promise((r) => i.addEventListener('load', r, { once: true })),
      ),
    );
    await raf();
    await raf();
  }, t);
  return page.screenshot({ type: 'png' });
}

/** A PNG's pixels as straight-alpha RGBA: 8-bit RGB or RGBA, not interlaced (what Chromium's screenshots are). */
export function decodePng(png: Buffer): { w: number; h: number; rgba: Uint8Array } {
  if (png.readUInt32BE(0) !== 0x89504e47) throw new Error('not a PNG');
  let at = 8,
    w = 0,
    h = 0,
    ch = 0;
  const idat: Buffer[] = [];
  while (at < png.length) {
    const len = png.readUInt32BE(at),
      type = png.toString('latin1', at + 4, at + 8),
      body = png.subarray(at + 8, at + 8 + len);
    if (type === 'IHDR') {
      w = body.readUInt32BE(0);
      h = body.readUInt32BE(4);
      const depth = body[8],
        color = body[9];
      ch = color === 6 ? 4 : color === 2 ? 3 : 0;
      if (depth !== 8 || !ch || body[12] !== 0) throw new Error('a PNG this does not read');
    } else if (type === 'IDAT') idat.push(body);
    else if (type === 'IEND') break;
    at += 12 + len;
  }
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const stride = w * ch;
  const out = new Uint8Array(w * h * 4);
  let prev = new Uint8Array(stride);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)];
    const line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    const cur = new Uint8Array(stride);
    for (let x = 0; x < stride; x++) {
      const a = x >= ch ? cur[x - ch] : 0,
        b = prev[x],
        c = x >= ch ? prev[x - ch] : 0;
      let v = line[x];
      if (f === 1) v += a;
      else if (f === 2) v += b;
      else if (f === 3) v += (a + b) >> 1;
      else if (f === 4) {
        const p = a + b - c,
          pa = Math.abs(p - a),
          pb = Math.abs(p - b),
          pc = Math.abs(p - c);
        v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      cur[x] = v;
    }
    for (let x = 0; x < w; x++) {
      const o = (y * w + x) * 4;
      out[o] = cur[x * ch];
      out[o + 1] = cur[x * ch + 1];
      out[o + 2] = cur[x * ch + 2];
      out[o + 3] = ch === 4 ? cur[x * ch + 3] : 255;
    }
    prev = cur;
  }
  return { w, h, rgba: out };
}

const bakers = new WeakMap<Project, Baker>();
/** The project's baker (one per project, as its renderer is). */
export function bakerOf(project: Project, renderer: Renderer): Baker {
  let b = bakers.get(project);
  if (!b) bakers.set(project, (b = new Baker(project, renderer)));
  return b;
}

const viewOf = (u: URL): View | null => {
  const width = Math.round(Number(u.searchParams.get('width'))),
    dpr = Number(u.searchParams.get('dpr'));
  const browser = u.searchParams.get('browser') ?? '';
  return width > 0 && width <= 8192 && dpr > 0 && dpr <= 8 && browser.length < 400 ? { width, dpr, browser } : null;
};

/**
 * What the stage page reads of the baked frames, beside /api/stage (the full HTTP surface mounts it):
 *   GET /api/bake?composition=x&width=960&dpr=2&browser=…[&theme=dark][&lang=en] → { fps, keys, baked } for that view
 *   GET /baked/<key>                                                      → the frame's bytes (runtime/baked-format.ts)
 * Returns true when it answered.
 */
export function serveBaked(baker: Baker, res: import('node:http').ServerResponse, u: URL): boolean {
  if (u.pathname === '/api/bake') {
    const view = viewOf(u);
    const composition = u.searchParams.get('composition');
    const th = u.searchParams.get('theme');
    const send = (code: number, v: unknown) => res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end(JSON.stringify(v));
    if (!view || !composition) return (send(400, { error: 'composition, width and dpr' }), true);
    baker
      .keysFor({ composition, lang: u.searchParams.get('lang') || undefined }, th === 'light' || th === 'dark' ? th : undefined, view)
      .then((k) => send(200, { ...k, baked: baker.baked(k.keys) }))
      .catch((e: Error) => send(500, { error: e.message }));
    return true;
  }
  if (u.pathname.startsWith('/baked/')) {
    const b = baker.read(u.pathname.slice(7));
    if (!b) res.writeHead(404).end('not baked');
    // a key names its pixels for ever: a frame read once is kept by the page's own cache
    else res.writeHead(200, { 'content-type': 'application/octet-stream', 'cache-control': 'private, max-age=31536000, immutable' }).end(b);
    return true;
  }
  return false;
}
