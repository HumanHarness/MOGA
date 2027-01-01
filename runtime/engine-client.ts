// The page's side of the engine (docs/decisions/web.md, sections 1 and 2): opens the engine worker
// (runtime/engine-worker.ts) with the page's canvas handed over as an OffscreenCanvas, and speaks the engine protocol
// (engine/src/protocol.rs) to it. Where a web view cannot hand a canvas to a worker, the same engine runs on the page
// (runtime/engine-serve.ts), behind the same calls.
import { serveEngine, type Answered, type Ask, type At, type DrawPages, type EngineOptions, type EngineServer, type PlayEvent } from './engine-serve.ts';
import { inPage, type PageUnder, type Said } from '../core/page-parts.ts';
import { pageFolder } from './engine-page-frames.ts';
import { transfersPages, drawsPages, pageDrawer, pageUrl, type PageWanted } from './engine-pages.ts';
import { threeFiles } from './page-files.ts';
import { mogaSheets } from './stage-fonts.ts';
import { atRoot, stageRoot } from './stage-root.ts';

export type { At, Meta, PlayEvent, Rate } from './engine-serve.ts';

export type EngineClient = {
  /** One request of the protocol; an answer `{ error }` is thrown. */
  ask<T = unknown>(req: Ask, bytes?: Uint8Array): Promise<{ answer: T; bytes?: Uint8Array }>;
  play(from: number, follow: string[], playId?: number): void;
  /** Stops playing; answers the frame last drawn. */
  pause(): Promise<number>;
  /** Draw a Hub item's pages from `files` (path to base64) only, before it is imported. */
  marketPages?(files: Record<string, string>): void;
  /** What the page an `<Html>` element draws has in `area` (frame pixels; no size: a point) at `at`
   * (docs/decisions/html-pages.md#picking-what-a-page-draws); null where it draws none
   * or cannot be asked yet. `left` ends it once nobody waits for it. */
  parts(element: string, at: At, area: [number, number, number, number], left?: AbortSignal): Promise<ReturnType<typeof inPage>>;
  /** Where the engine runs: in its worker, or on this page. */
  where: 'worker' | 'page';
};

/** How long a page asked what it draws has to get to its frame. */
const PICK_MS = 30_000;
/** How long it stays open after the last ask, as on the desktop (server/pages.ts ASKED_IDLE_MS). */
const PICK_IDLE_MS = 300_000;

const failed = (a: Answered) => {
  const err = (a.answer as { error?: unknown } | null)?.error;
  if (typeof err === 'string') throw new Error(err);
  return a;
};

/** Opens the engine drawing into `canvas`; `onPlay` hears what the engine says unasked (each frame playing draws, a clip it cannot decode). Throws where there is no WebGPU. */
export async function openEngine(
  canvas: HTMLCanvasElement,
  onPlay: (e: PlayEvent) => void,
  opts: { page?: boolean } & EngineOptions = {},
): Promise<EngineClient> {
  const { page: _page, ...engineOpts } = { root: stageRoot(), ...opts };
  // a page that hands its canvas over (canvas-v1) needs no HTML-in-Canvas
  engineOpts.marketBitmap =
    engineOpts.pages === 'canvas' &&
    typeof OffscreenCanvas !== 'undefined' &&
    'transferToImageBitmap' in OffscreenCanvas.prototype &&
    typeof MessageChannel !== 'undefined';
  if (engineOpts.pages === 'canvas' && !drawsPages() && !transfersPages()) engineOpts.pages = 'none';
  let drawer: ReturnType<typeof pageDrawer> | null = null;
  let background: ReturnType<typeof pageDrawer> | null = null;
  let market: Record<string, string> | undefined;
  // the pages asked what they draw are open apart from those drawn, and only while a person points at them
  let picker: ReturnType<typeof pageDrawer> | null = null;
  let scripts: Promise<string> | null = null;
  let quiet: ReturnType<typeof setTimeout> | undefined;
  const unpick = () => {
    clearTimeout(quiet);
    picker?.dispose();
    picker = null;
  };
  type Asking = (req: Ask) => Promise<{ answer: unknown }>;
  const partsBy =
    (ask: Asking): EngineClient['parts'] =>
    async (element, at, area, left) => {
      const under = (await ask({ op: 'page', id: element, at, area })).answer as PageUnder<PageWanted> | null;
      if (!under || engineOpts.pages === 'none') return null;
      let said: Said;
      if (engineOpts.pages === 'canvas') {
        const picking = await (scripts ??= ask({ op: 'pageScripts' }).then(({ answer }) => {
          const { shim, pick } = answer as { shim: string; pick: string };
          return `${shim}\n${pick}\n//# sourceURL=moga:pick\n`;
        }));
        picker ??= pageDrawer(pageUrl(engineOpts.pageBase), picking, undefined, { ...(market ? { ...shipped(), files: market } : own()), picks: true });
        clearTimeout(quiet);
        try {
          said = JSON.parse(await picker.parts({ ...under.wanted, area: under.area }, PICK_MS, left));
        } finally {
          clearTimeout(quiet);
          quiet = setTimeout(unpick, PICK_IDLE_MS);
        }
      } else {
        const r = await fetch(atRoot('/api/pages', engineOpts.root!), {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ pages: [under.wanted], parts: under.area }),
          signal: left,
        });
        said = await r.json();
      }
      return inPage(element, under, said);
    };
  const cancel = () => {
    background?.dispose();
    background = null;
  };
  const marketPages = (files: Record<string, string>) => {
    cancel();
    unpick();
    drawer?.dispose();
    drawer = null;
    market = files;
  };
  const folder = (src: string) => (/^https?:/i.test(src) ? Promise.resolve(null) : pageFolder(src, engineOpts.root, true));
  const sheets = mogaSheets(new URL('./stage.html', document.baseURI).href);
  const shipped = () => ({ three: threeFiles(document.baseURI), sheets });
  const own = () => ({ folder, ...shipped() });
  const drawPages: DrawPages = async (pages, budget, shim, signal) => {
    if (!signal) {
      cancel();
      return (drawer ??= pageDrawer(pageUrl(engineOpts.pageBase), shim, undefined, market ? { ...shipped(), files: market } : own())).draw(pages, budget);
    }
    if (signal.aborted || market) return { drawn: [], errors: [] };
    signal.addEventListener('abort', cancel, { once: true });
    try {
      return await (background ??= pageDrawer(pageUrl(engineOpts.pageBase), shim, undefined, own())).draw(pages, budget);
    } finally {
      signal.removeEventListener('abort', cancel);
    }
  };
  const forDocument = (req: Ask) => {
    if (req.op !== 'load' && req.op !== 'tune' && req.op !== 'shown') return req;
    cancel();
    if (req.op !== 'shown') unpick();
    drawer?.dispose();
    drawer = null;
    return market ? { ...req, market: true } : req;
  };
  let shim = '';
  if (!opts.page && typeof Worker === 'function' && 'transferControlToOffscreen' in canvas) {
    const worker = new Worker(new URL('./engine-worker.ts', import.meta.url), {
      type: 'module',
    });
    const offscreen = canvas.transferControlToOffscreen();
    const waiting = new Map<number, (a: Answered) => void>();
    // Worker pause answers are FIFO. A second pause may be sent before the first answer arrives.
    const paused: ((frame: number) => void)[] = [];
    const jobs = new Map<number, AbortController>();
    let next = 0;
    const opened = new Promise<void>((resolve, reject) => {
      worker.onerror = (e) => reject(new Error(e.message || 'the engine worker did not start'));
      worker.onmessage = (e: MessageEvent) => {
        const m = e.data as {
          moga?: string;
          id?: number;
          error?: string;
          frame?: number;
        } & Answered;
        if (m.moga === 'opened') return resolve();
        if (m.moga === 'failed') return reject(new Error(m.error));
        if (m.moga === 'paused') return paused.shift()?.(m.frame!);
        if (m.moga === 'cancel-pages') return jobs.get(m.id!)?.abort();
        if (m.moga === 'draw-pages') {
          const d = m as unknown as { id: number; pages: PageWanted[]; budget: number; shim?: string; background?: boolean };
          shim ||= d.shim ?? '';
          const job = d.background ? new AbortController() : undefined;
          if (job) jobs.set(d.id, job);
          const pending = drawPages(d.pages, d.budget, shim, job?.signal);
          if (job) void pending.finally(() => jobs.delete(d.id)).catch(() => {});
          const owner = drawer;
          const failed = () =>
            worker.postMessage({ moga: 'pages-drawn', id: d.id, drawn: [], errors: d.pages.map(({ key }) => ({ key, error: 'page unavailable' })) });
          return void pending.then((r) => {
            if (owner === drawer) {
              try {
                worker.postMessage(
                  { moga: 'pages-drawn', id: d.id, ...r },
                  r.drawn.map((p) => p.bitmap),
                );
                return;
              } catch {
                // A failed transfer leaves ownership on this thread.
              }
            }
            for (const d of r.drawn) d.bitmap.close();
            failed();
          }, failed);
        }
        if (m.moga === 'time' || m.moga === 'ended' || m.moga === 'unplayable' || m.moga === 'playable' || m.moga === 'lost')
          return onPlay(m as unknown as PlayEvent);
        if (typeof m.id === 'number') {
          waiting.get(m.id)?.(m);
          waiting.delete(m.id);
        }
      };
    });
    worker.postMessage({ moga: 'open', canvas: offscreen, opts: engineOpts }, [offscreen]);
    try {
      await opened;
    } catch (err) {
      worker.terminate();
      throw err;
    }
    const ask = (req: Ask, bytes?: Uint8Array) =>
      new Promise<Answered>((resolve) => {
        const id = next++;
        waiting.set(id, resolve);
        worker.postMessage({ id, ask: forDocument(req), bytes }, bytes ? [bytes.buffer as ArrayBuffer] : []);
      }).then(failed) as Promise<{ answer: never; bytes?: Uint8Array }>;
    return {
      marketPages,
      where: 'worker',
      ask,
      parts: partsBy(ask),
      play: (from, follow, playId) => worker.postMessage({ moga: 'play', from, follow, playId }),
      pause: () =>
        new Promise<number>((resolve) => {
          paused.push(resolve);
          worker.postMessage({ moga: 'pause' });
        }),
    };
  }
  const s: EngineServer = await serveEngine(canvas, onPlay, engineOpts, drawPages);
  return {
    marketPages,
    where: 'page',
    parts: partsBy((req) => s.ask(req).then(failed)),
    ask: (req, bytes) =>
      s.ask(forDocument(req), bytes).then(failed) as Promise<{
        answer: never;
        bytes?: Uint8Array;
      }>,
    play: s.play,
    pause: async () => s.pause(),
  };
}

/** The frame whose span holds `t` seconds, at `rate` (a hair of slack, so a time written as a frame's lands on it). */
export const frameOf = (t: number, rate: { num: number; den: number }) => Math.max(0, Math.floor((t * rate.num) / rate.den + 1e-6));
/** When frame `frame` starts, in seconds. */
export const secondsOf = (frame: number, rate: { num: number; den: number }) => (frame * rate.den) / rate.num;
