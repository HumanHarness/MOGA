// The web Studio opened in a real browser for the UI performance checks (scripts/ui-fuzz.ts, scripts/ui-budget.ts): a
// build of the web version served on this computer, a project copied from examples/ into the tab's storage (no network
// and no Marketplace), the Studio past its first-visit cards, and probes that say what the page costs while a person
// uses it: frame gaps and long work (studio/perf.ts's own probe, watched), memory (the JS heap after a collection on
// Chromium, the web content process's RSS on WebKit), the pixels every picture and canvas holds, and the operations the
// Studio asked MOGA for (`/api/ops/<name>`).
//   Chromium at a desktop's size, or WebKit at an iPad Pro 11's (`browser: 'ipad'`): Linux WebKit is never killed for
//   its memory as iOS kills a tab, so its memory is compared, not taken as the iPad's.
import { execSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { preview, type PreviewServer } from 'vite';
import { chromium, devices, webkit, type Browser, type BrowserContext, type BrowserContextOptions, type CDPSession, type Frame, type Page } from 'playwright';

export const REPO = path.resolve(import.meta.dirname, '../..');
export type Engine = 'chromium' | 'ipad';
/** bench/ui-perf.json: the ceilings, and the page errors a browser throws on main that are not this check's to judge */
export const UI_PERF = JSON.parse(fs.readFileSync(path.join(REPO, 'bench/ui-perf.json'), 'utf8')) as {
  ignoreErrors: Record<Engine, string[]>;
  expensiveOps: string[];
  backgroundOps: string[];
  fuzz: Record<Engine, Record<string, number | null>>;
  scenarios: Record<Engine, Record<string, Record<string, { max?: number; min?: number }>>>;
};

/** The Studio's own storage keys on the web (nsh keeps an app's storage under its id). */
const KEY = (k: string) => `nsh:app.moga.studio:${k}`;
/** Past the first visit: no analytics card, no appearance card or tour, no launcher, no "what's new". */
const STORAGE: Record<string, string> = {
  'moga.ask-analytics': 'off',
  'moga.settings': JSON.stringify({ ui: 'zh-CN' }),
  'moga.launcher': 'off',
  'moga.onboarded': '1',
  'moga.setup': 'done',
  'moga.seen-version': '9.9.9',
  'moga.tour': 'done',
};

export type Studio = {
  engine: Engine;
  page: Page;
  context: BrowserContext;
  /** the Studio's realm: the frame whose global has `__mogaPerf` */
  app: () => Promise<Frame>;
  /** the stage's page (the preview's frame) */
  stage: () => Frame | undefined;
  /** operations asked for since the last `takeOps()`, by name */
  takeOps: () => Record<string, number>;
  /** each operation asked for since the last `takeAsks()`, with what it was asked (its name and body), and how often */
  takeAsks: () => Map<string, number>;
  /** errors thrown in the page, and whether the tab crashed */
  errors: string[];
  crashed: () => boolean;
  /** Frees every garbage object in the page, its frames and its workers (Chromium), so a sample after it is what is held */
  collectAll: () => Promise<void>;
  sample: () => Promise<Sample>;
  /** Chromium's DevTools session on the page (null in WebKit) */
  cdp: CDPSession | null;
  close: () => Promise<void>;
};

/** What the page holds at one moment. */
export type Sample = {
  /** the JS heap in use after a garbage collection (Chromium), MB */
  heapMB: number | null;
  /** the resident memory of the browser's page processes (Chromium's renderers, WebKit's web content process), MB */
  rssMB: number | null;
  /** the desktop app's MOGA (`--desktop`): the resident memory of `moga serve` and every process it started (its
   * renderer's browser), MB; null on the web version, where MOGA runs in the tab */
  serverMB: number | null;
  /** DOM nodes in the Studio's page */
  nodes: number;
  /** pictures (<img>) on screen, and the pixels their decoded images hold, in megapixels */
  images: number;
  imageMP: number;
  /** the device pixels the pictures are laid out at, in megapixels (a picture laid out larger than the card that cuts it
   * still costs its whole box to draw and to keep on the GPU), and the largest one */
  drawnMP: number;
  biggestDrawnMP: number;
  biggestDrawn: string;
  /** canvases in the page and its frames, and their backing pixels in megapixels */
  canvases: number;
  canvasMP: number;
};

export async function serve(dist = path.join(REPO, 'web/dist')): Promise<{ base: string; server: PreviewServer }> {
  if (!fs.existsSync(path.join(dist, 'index.html'))) throw new Error(`no web build in ${dist}: run pnpm web:build`);
  const server = await preview({
    configFile: path.join(REPO, 'web/vite.config.ts'),
    logLevel: 'error',
    build: { outDir: dist },
    preview: { port: 0, host: '127.0.0.1' },
  });
  return { base: server.resolvedUrls!.local[0]!, server };
}

/** The desktop app's MOGA: `moga serve` on a copy of `project` in a temp folder, with a MOGA home of its own, serving
 * the Studio as the desktop app's window shows it (studio-web/, `pnpm studio:web`). Operations run in that process and
 * the browser it starts to render stills, not in the tab, so its memory is measured too (`serverMB`). */
export async function serveDesktop(project: string): Promise<{ base: string; close: () => Promise<void> }> {
  if (!fs.existsSync(path.join(REPO, 'studio-web', 'index.html'))) throw new Error('no Studio for moga serve in studio-web/: run pnpm studio:web');
  const root = path.isAbsolute(project) ? project : path.join(REPO, 'examples', project);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-ui-desktop-'));
  const dir = path.join(tmp, 'project');
  fs.cpSync(root, dir, { recursive: true, filter: (f) => !/[/\\](out|node_modules)$/.test(f) });
  const port = await new Promise<number>((ok) => {
    const t = net.createServer().listen(0, '127.0.0.1', () => {
      const p = (t.address() as net.AddressInfo).port;
      t.close(() => ok(p));
    });
  });
  const child = spawn(process.execPath, [path.join(REPO, 'cli/moga.ts'), 'serve', '--project', dir, '--port', String(port)], {
    cwd: REPO,
    env: { ...process.env, MOGA_HOME: path.join(tmp, 'home'), MOGA_FILE_MANAGER: 'off' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let said = '';
  child.stdout!.on('data', (b) => (said += b));
  child.stderr!.on('data', (b) => (said += b));
  const base = await new Promise<string>((ok, fail) => {
    const t = setTimeout(() => fail(new Error(`moga serve did not start in 60 s:\n${said}`)), 60_000);
    const look = () => {
      const m = /MOGA → (http:\/\/127\.0\.0\.1:\d+)\//.exec(said);
      if (m) {
        clearTimeout(t);
        ok(m[1]!);
      }
    };
    child.stdout!.on('data', look);
    child.on('exit', (c) => fail(new Error(`moga serve exited (${c}):\n${said}`)));
  });
  server = child.pid ?? null;
  return {
    base,
    close: async () => {
      const gone = new Promise((r) => child.once('exit', r));
      child.kill('SIGTERM');
      await Promise.race([gone, new Promise((r) => setTimeout(r, 5000))]);
      if (child.exitCode === null) child.kill('SIGKILL');
      server = null;
      fs.rmSync(tmp, { recursive: true, force: true });
    },
  };
}
/** `moga serve`'s process while one runs (serveDesktop): its tree is MOGA's, not the page's. */
let server: number | null = null;
/** Every process `pid` started, and it: their pids and RSS in KB, from one `ps`. */
function tree(pid: number, rows: [number, number, number][]): Map<number, number> {
  const out = new Map<number, number>();

  let grew = true;
  out.set(pid, rows.find((r) => r[0] === pid)?.[2] ?? 0);
  while (grew) {
    grew = false;
    for (const [p, pp, rss] of rows)
      if (out.has(pp) && !out.has(p)) {
        out.set(p, rss);
        grew = true;
      }
  }
  return out;
}
/** RSS (MB) of `moga serve` and what it started, while one runs. Linux and macOS (ps). */
export function serverRss(): number | null {
  if (server == null || os.platform() === 'win32') return null;
  const rows = execSync('ps -eo pid=,ppid=,rss=')
    .toString()
    .trim()
    .split('\n')
    .map((l) => l.trim().split(/\s+/).map(Number) as [number, number, number]);
  return Math.round([...tree(server, rows).values()].reduce((a, b) => a + b, 0) / 1024);
}

/** A browser to open Studios in. WebKit keeps OPFS only in a profile on disk (an ephemeral context fails to open it
 * "for an unknown transient reason"), so each WebKit context is a persistent one in a temp folder of its own. */
export type Launched = { newContext: (o: BrowserContextOptions) => Promise<BrowserContext>; close: () => Promise<void> };
export async function launch(engine: Engine): Promise<Launched> {
  if (engine === 'ipad') {
    const dirs: string[] = [];
    const open: BrowserContext[] = [];
    return {
      newContext: async (o) => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-ui-perf-'));
        dirs.push(dir);
        const c = await webkit.launchPersistentContext(dir, o);
        open.push(c);
        return c;
      },
      close: async () => {
        for (const c of open) await c.close().catch(() => {});
        for (const d of dirs) fs.rmSync(d, { recursive: true, force: true });
      },
    };
  }
  // CHROMIUM=<path> picks a browser Playwright did not install; WebGPU may draw in software, as the page starts the
  // Studio only where it has an adapter (web/src/boot.ts), which a machine with no GPU has only so (test/web-chromium.ts).
  // `gc` is for collectAll
  const b: Browser = await chromium.launch({
    ...(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {}),
    args: ['--enable-unsafe-webgpu', '--enable-unsafe-swiftshader', '--js-flags=--expose-gc'],
  });
  return { newContext: (o) => b.newContext(o), close: () => b.close() };
}

/** Every file of an example project, as paths in it and their bytes in base64. */
function projectFiles(project: string): [string, string][] {
  const root = path.isAbsolute(project) ? project : path.join(REPO, 'examples', project);
  if (!fs.existsSync(path.join(root, 'moga.json'))) throw new Error(`no project at ${root}`);
  const out: [string, string][] = [];
  const walk = (d: string) => {
    for (const n of fs.readdirSync(d)) {
      if (n === 'out' || n === 'node_modules' || n.startsWith('.')) continue;
      const p = path.join(d, n);
      if (fs.statSync(p).isDirectory()) walk(p);
      else out.push([path.relative(root, p).split(path.sep).join('/'), fs.readFileSync(p).toString('base64')]);
    }
  };
  walk(root);
  return out;
}

/** The Studio in a fresh browser profile with `project` (an example's name, or a folder) as its start project, open in
 * its window with `composition` in the preview. */
export async function openStudio(
  browser: Launched,
  base: string,
  opts: {
    engine: Engine;
    project: string;
    composition?: string;
    colorScheme?: 'light' | 'dark';
    storage?: Record<string, string>;
    /** `base` is the desktop app's MOGA (serveDesktop), already on the project: nothing to put in the tab */
    served?: boolean;
  },
): Promise<Studio> {
  const context = await browser.newContext({
    ...(opts.engine === 'ipad' ? devices['iPad Pro 11 landscape'] : { viewport: { width: 1440, height: 900 } }),
    locale: 'zh-CN',
    colorScheme: opts.colorScheme ?? 'light',
  });
  const storage = Object.fromEntries(Object.entries({ ...STORAGE, ...opts.storage }).map(([k, v]) => [KEY(k), v]));
  await context.addInitScript((s: Record<string, string>) => {
    // every frame runs it; the sandboxed ones (the stage, code layers) have no storage
    try {
      for (const [k, v] of Object.entries(s)) if (localStorage.getItem(k) === null) localStorage.setItem(k, v);
    } catch {}
  }, storage);
  const page = context.pages()[0] ?? (await context.newPage());
  const errors: string[] = [];
  let crashed = false;
  const ignored = (UI_PERF.ignoreErrors[opts.engine] ?? []).map((r) => new RegExp(r));
  page.on('pageerror', (e) => {
    if (!ignored.some((r) => r.test(e.message))) errors.push(e.message);
  });
  page.on('crash', () => (crashed = true));
  const ops: Record<string, number> = {};
  const asks = new Map<string, number>();
  const count = (url: string, body: string | null) => {
    const m = /\/api\/ops\/([a-z_]+)/.exec(url);
    if (!m) return;
    ops[m[1]!] = (ops[m[1]!] ?? 0) + 1;
    const k = `${m[1]} ${(body ?? '').slice(0, 300)}`;
    asks.set(k, (asks.get(k) ?? 0) + 1);
  };
  // the tab's own MOGA answers in a service worker: its fetches are seen on the context, the page's on the page
  context.on('request', (r) => count(r.url(), r.postData()));

  const started = () => page.waitForFunction(() => (globalThis as { mogaInPage?: boolean }).mogaInPage === true, null, { timeout: 120_000 });
  await page.goto(base);
  if (!opts.served) await seed();
  async function seed() {
    await started();
    // MOGA ends in this tab before its project is replaced: still running, it would mirror its own empty start project
    // over the one written here (moga.json merged from the two, issue #2413)
    await page.goto(new URL('version.json', base).href);
    // the project as the tab's start project (web/src/store.ts keeps it in OPFS at moga/project), read on the next load
    await page.evaluate(async (files: [string, string][]) => {
      const moga = await (await navigator.storage.getDirectory()).getDirectoryHandle('moga', { create: true });
      await moga.removeEntry('project', { recursive: true }).catch(() => {});
      const root = await moga.getDirectoryHandle('project', { create: true });
      for (const [rel, b64] of files) {
        let d = root;
        const parts = rel.split('/');
        const name = parts.pop()!;
        for (const p of parts) d = await d.getDirectoryHandle(p, { create: true });
        const w = await (await d.getFileHandle(name, { create: true })).createWritable();
        await w.write(Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)));
        await w.close();
      }
    }, projectFiles(opts.project));
    if (opts.composition) await page.evaluate((k: string[]) => localStorage.setItem(k[0]!, k[1]!), [KEY('moga.composition'), opts.composition]);
    await page.goto(base);
    await started();
  }
  // the start screen lists it first among the recent projects
  const name = JSON.parse(
    fs.readFileSync(path.join(path.isAbsolute(opts.project) ? opts.project : path.join(REPO, 'examples', opts.project), 'moga.json'), 'utf8'),
  ).name as string;
  // with the launcher off the Studio opens the start project itself; else the start screen lists it first
  const ready = page.locator('[data-testid="stage-ready"]');
  const listed = page.getByText(name, { exact: true }).first();
  await Promise.race([ready.waitFor({ state: 'attached', timeout: 120_000 }), listed.waitFor({ timeout: 120_000 })]);
  if (!(await ready.count())) await listed.click();
  await ready.waitFor({ state: 'attached', timeout: 120_000 });
  await dismiss(page);

  let cdp: CDPSession | null = null;
  if (opts.engine === 'chromium') {
    cdp = await context.newCDPSession(page);
    await cdp.send('HeapProfiler.enable');
  }
  const app = async () => {
    for (const f of page.frames()) if (await f.evaluate(() => !!(globalThis as { __mogaPerf?: unknown }).__mogaPerf).catch(() => false)) return f;
    return page.mainFrame();
  };
  const stage = () =>
    page
      .frames()
      .filter((f) => f.url() === 'about:srcdoc' || /stage\.html/.test(f.url()))
      .at(-1);

  // V8 collects in the page and in each worker when it chooses to: after a heavy project opens, up to 500 MB of garbage
  // goes in steps over some 12 s, and a reading falls on whichever step it meets (#2801). A last-resort collection in
  // all of them leaves what is held, at once.
  const collectAll = async () => {
    if (opts.engine !== 'chromium') return;
    const collect = () => (globalThis as unknown as { gc: (o: object) => void }).gc({ type: 'major', execution: 'sync', flavor: 'last-resort' });
    for (const worker of page.workers()) await worker.evaluate(collect);
    for (const frame of page.frames()) await frame.evaluate(collect);
  };

  const sample = async (): Promise<Sample> => {
    let heapMB: number | null = null;
    if (cdp) {
      await cdp.send('HeapProfiler.collectGarbage');
      const { usedSize } = (await cdp.send('Runtime.getHeapUsage')) as { usedSize: number };
      heapMB = +(usedSize / 2 ** 20).toFixed(1);
    }
    const dom = await page.evaluate(() => {
      const dpr = devicePixelRatio || 1;
      let images = 0;
      let imagePx = 0;
      let drawn = 0;
      let biggest = 0;
      let biggestDrawn = '';
      for (const img of document.querySelectorAll('img')) {
        if (!img.naturalWidth) continue;
        images++;
        imagePx += img.naturalWidth * img.naturalHeight;
        const r = img.getBoundingClientRect();
        const px = r.width * dpr * r.height * dpr;
        drawn += px;
        if (px > biggest) {
          biggest = px;
          const el = img.closest('[data-testid]') as HTMLElement | null;
          biggestDrawn = `${el?.dataset.testid ?? '?'}: ${img.naturalWidth}×${img.naturalHeight} laid out at ${Math.round(r.width)}×${Math.round(r.height)}`;
        }
      }
      return {
        nodes: document.getElementsByTagName('*').length,
        images,
        imageMP: +(imagePx / 1e6).toFixed(1),
        drawnMP: +(drawn / 1e6).toFixed(1),
        biggestMP: +(biggest / 1e6).toFixed(1),
        biggestDrawn,
      };
    });
    let canvases = 0;
    let canvasPx = 0;
    for (const f of page.frames()) {
      const c = await f
        .evaluate(() => [...document.querySelectorAll('canvas')].reduce((a, c) => [a[0]! + 1, a[1]! + c.width * c.height], [0, 0]))
        .catch(() => [0, 0]);
      canvases += c[0]!;
      canvasPx += c[1]!;
    }
    return {
      heapMB,
      rssMB: pageRss(opts.engine),
      serverMB: serverRss(),
      nodes: dom.nodes,
      images: dom.images,
      imageMP: dom.imageMP,
      drawnMP: dom.drawnMP,
      biggestDrawnMP: dom.biggestMP,
      biggestDrawn: dom.biggestDrawn,
      canvases,
      canvasMP: +(canvasPx / 1e6).toFixed(1),
    };
  };

  return {
    engine: opts.engine,
    page,
    context,
    app,
    stage,
    errors,
    crashed: () => crashed,
    takeAsks: () => {
      const out = new Map(asks);
      asks.clear();
      return out;
    },
    takeOps: () => {
      const out = { ...ops };
      for (const k of Object.keys(ops)) delete ops[k];
      return out;
    },
    collectAll,
    sample,
    cdp,
    close: () => context.close(),
  };
}

/** What MOGA's log says of converting the project to TSX as it opened (ops/registry.ts `project.open`). */
export async function conversionLog(s: Studio): Promise<string> {
  const answer = await s.page.evaluate(async () => {
    const r = await fetch('/api/ops/logs', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"level":"info","limit":1000}' });
    return (await r.json()) as { ok: boolean; error?: string; result?: { entries?: { ev: string; data?: { message?: string } }[] } };
  });
  if (!answer.ok) return `the log could not be read: ${answer.error}`;
  const said = (answer.result?.entries ?? []).filter((e) => e.ev === 'project.open').map((e) => e.data?.message);
  return said.join('; ') || 'the log has no project.open entry, so no conversion was tried';
}

/** Whatever card or notice stands over the Studio after it opens. */
export async function dismiss(page: Page) {
  for (let i = 0; i < 6; i++) {
    const b = page.getByText(/^(不用了|下一步|开始|完成|跳过|跳过引导|知道了|好的|开始使用)$/).first();
    if (!(await b.isVisible().catch(() => false))) break;
    await b.click({ timeout: 3000 }).catch(() => {});
    await page.waitForTimeout(400);
  }
  await page.keyboard.press('Escape');
}

/** Samples the page processes' RSS every 200 ms until the returned function is called, which gives the peak (MB). */
export function rssPeak(engine: Engine): () => number | null {
  let peak: number | null = pageRss(engine);
  const timer = setInterval(() => {
    const v = pageRss(engine);
    if (v != null) peak = Math.max(peak ?? 0, v);
  }, 200);
  return () => {
    clearInterval(timer);
    return peak;
  };
}

/** Linux renderer RSS in MB. Other checks may run browsers at the same time. */
function pageRss(engine: Engine): number | null {
  if (os.platform() !== 'linux') return null;
  return rendererRss(engine, process.pid, server, execSync('ps -eo pid=,ppid=,rss=,args=').toString());
}

export function rendererRss(engine: Engine, root: number, desktop: number | null, snapshot: string): number | null {
  const is =
    engine === 'ipad' ? (a: string) => /WebProcess/.test(a) && /webkit|WPE|WebKit/i.test(a) : (a: string) => /--type=renderer/.test(a) && /chrom/i.test(a);
  const rows: [number, number, number][] = [];
  const renderers: number[] = [];
  for (const line of snapshot.split('\n')) {
    const m = /^\s*(\d+)\s+(\d+)\s+(\d+)\s+(.*)$/.exec(line);
    if (!m) continue;
    const pid = Number(m[1]);
    rows.push([pid, Number(m[2]), Number(m[3])]);
    if (is(m[4]!)) renderers.push(pid);
  }
  const children = tree(root, rows);
  // The desktop's browser is charged to serverMB separately.
  const excluded = desktop === null ? undefined : tree(desktop, rows);
  let mb = 0;
  for (const pid of renderers) if (!excluded?.has(pid)) mb += (children.get(pid) ?? 0) / 1024;
  return mb ? Math.round(mb) : null;
}

/** studio/perf.ts's seconds while watched: frames, late frames, long work, UI updates and DOM changes per part. */
export type PerfSecond = {
  at: number;
  frames: number;
  late: number;
  veryLate: number;
  worstMs: number;
  long: number;
  longMs: number;
  ticks: Record<string, number>;
  dom: Record<string, number>;
};

/** Starts studio/perf.ts's frame and DOM watch for the rest of the run; returns a reader of the seconds since a time. */
export async function watchPerf(s: Studio): Promise<(since: number) => Promise<PerfSecond[]>> {
  const f = await s.app();
  await f.evaluate(() => {
    const p = (globalThis as { __mogaPerf?: { watch: () => () => void } }).__mogaPerf;
    (globalThis as { __uiPerfStop?: () => void }).__uiPerfStop = p?.watch();
  });
  return async (since: number) =>
    (await (
      await s.app()
    )
      .evaluate((t: number) => {
        const p = (globalThis as { __mogaPerf?: { seconds: () => { at: number }[]; current: () => object } }).__mogaPerf;
        return p ? [...p.seconds().filter((x) => x.at > t), { ...p.current(), at: Date.now() }] : [];
      }, since)
      .catch(() => [])) as PerfSecond[];
}

/** A frame loop in the Studio's page that keeps every gap between frames: the worst gap in any stretch, finer than
 * studio/perf.ts's seconds. */
export async function frameGaps(page: Page): Promise<{ mark: () => Promise<number>; since: (mark: number) => Promise<number[]> }> {
  await page.evaluate(() => {
    const w = globalThis as unknown as { __gaps: number[] };
    if (w.__gaps) return;
    w.__gaps = [];
    let last = performance.now();
    const tick = (n: number) => {
      w.__gaps.push(n - last);
      last = n;
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  return {
    mark: () => page.evaluate(() => (globalThis as unknown as { __gaps: number[] }).__gaps.length).catch(() => 0),
    since: (mark: number) => page.evaluate((m: number) => (globalThis as unknown as { __gaps: number[] }).__gaps.slice(m), mark).catch(() => []),
  };
}
