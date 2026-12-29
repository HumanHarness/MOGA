// The engine answering the engine protocol (engine/src/protocol.rs) in a browser: its Wasm build drawing over WebGPU
// to the canvas it is given (an OffscreenCanvas in the engine worker, runtime/engine-worker.ts; a page's canvas where
// a web view has no worker that can draw), one request at a time. On top of the protocol it keeps the one thing a
// host needs a clock for, playing: from a frame, drawing each frame as its time comes and saying which it drew. Clips
// and pictures the engine asks for are opened and decoded by runtime/engine-media.ts: a drawing that waited on a frame
// is drawn again when it comes, and `pixels` (what an export and a check read) waits until every frame it shows is
// there. docs/decisions/web.md, sections 1, 2 and 4.
import { mediaDriver, type Answered, type Ask, type ProjectFiles, type Wanted } from './engine-media.ts';
import { letGo, unfinished, unsupported, type PagesDrawn, type PageWanted } from './engine-pages.ts';
import { baker, type Quality } from './engine-bake.ts';
import { pageFrames } from './engine-page-frames.ts';
import { pageBaker } from './engine-page-bake.ts';
import { nextFrame } from './page-clock.ts';
import { atRoot, stageRoot } from './stage-root.ts';

export type { Answered, Ask, ProjectFiles };

/** Frames a second as a fraction: 29.97 is 30000/1001. */
export type Rate = { num: number; den: number };
/** Frame `frame` of a film at `rate`: how every time is said to the engine. */
export type At = { frame: number; rate: Rate };
/** What the engine says unasked: each frame playing drew (with the boxes of the elements followed), that it reached
 * the end, and a clip or picture this browser cannot open or decode, or an `<Html>` page it cannot draw (`html`), drawn
 * without it. */
export type PlayEvent =
  | { moga: 'time'; playId?: number; frame: number; boxes?: unknown; decodedSamples?: number; decodeLate?: number }
  | { moga: 'ended'; playId?: number; frame: number }
  /** The browser took the graphics device away: this engine draws nothing more, and another has to be opened. */
  | { moga: 'lost'; error: string }
  /** `missing`: an `<Html>` page drawn, but without these files, which the project does not have */
  | { moga: 'unplayable'; src: string; error: string; html?: boolean; failed?: boolean; missing?: string[] }
  /** What `unplayable` said of `src` is over: it is drawn after all, since a later load */
  | { moga: 'playable'; src: string };
/** The composition loaded, as `meta` answers it. */
export type Meta = {
  width: number;
  height: number;
  rate: Rate;
  frames: number;
  duration: number;
};

type Wasm = {
  default(input?: { module_or_path: ArrayBuffer }): Promise<unknown>;
  createEngine(
    target?: OffscreenCanvas | HTMLCanvasElement,
    lost?: (why: string) => void,
  ): Promise<{
    handle(request: string, bytes?: Uint8Array): Promise<{ json: string; bytes?: Uint8Array }>;
    resetPages?(preview: boolean): void;
    handPage(key: string, frame: number, bitmap: ImageBitmap): void;
  }>;
  pageShim(): string;
};

export type EngineServer = {
  ask(req: Ask, bytes?: Uint8Array): Promise<Answered>;
  /** Plays from frame `from`, following the elements named; each frame drawn is said through `emit`. */
  play(from: number, follow: string[], playId?: number): void;
  /** Stops playing; answers the frame last drawn. */
  pause(): number;
};

/** What the page server answers while the desktop app's Chromium is still downloading. */
const WAITING = 'waiting' as const;

/** Opens the engine on `target` (none: headless, frames only read back). Throws where there is no WebGPU. */
/** `browserRgb`: clips' frames in the browser's own conversion to RGB, not the engine's from their planes (the A/B of
 * web.md, section 4). `pages`: who draws `<Html>` pages: the desktop's page server (`server`, the default), this
 * browser with HTML-in-Canvas (`canvas`, web.md section 7a, through `drawPages`), or nobody (`none`: a browser without
 * it, which says so); `root`, the project's own address, ending in `/` (`/p/<id>/` of a server with several): its media,
 * pages and caches are read under it, the stage's root (runtime/stage-root.ts) when not said; `pageBase`, where the page's thread reads a page's src from (the stage's root by default).
 * `opfs`: the project's folder in OPFS, which clips, pictures and files are read from (the web version) rather than
 * the stage's routes. `files`, where the engine runs on the thread that has the project's files (the web version's
 * kernel worker, web/src/engine-draw.ts): each file as that thread reads it; never sent to a worker. */
export type EngineOptions = {
  wasm?: ArrayBuffer;
  browserRgb?: boolean;
  pages?: 'server' | 'canvas' | 'none';
  marketBitmap?: boolean;
  pageBase?: string;
  root?: string;
  opfs?: string;
  files?: ProjectFiles;
};
/** Draws pages on the page's thread (runtime/engine-pages.ts), given the engine's clock shim. */
export type DrawPages = (pages: PageWanted[], budget: number, shim: string, signal?: AbortSignal) => Promise<PagesDrawn>;

export async function serveEngine(
  target: OffscreenCanvas | HTMLCanvasElement | undefined,
  emit: (e: PlayEvent) => void,
  opts: EngineOptions = {},
  drawPages?: DrawPages,
): Promise<EngineServer> {
  if (!('gpu' in navigator)) throw new Error('this browser has no WebGPU');
  const pkg = (await import('/engine/pkg/moga_gpu.js' as string)) as Wasm;
  await pkg.default(opts.wasm ? { module_or_path: opts.wasm } : undefined);
  // An ask the device was lost under may never be answered (the Wasm stops where the GPU refuses it), so each is raced
  // with the loss.
  let gone: Error | null = null;
  let lose!: (e: Error) => void;
  const lost = new Promise<never>((_, reject) => (lose = reject));
  lost.catch(() => {});
  const engine = await pkg.createEngine(target, (why) => {
    gone = new Error(`the browser's graphics device was lost${why ? ` (${why})` : ''}`);
    lose(gone);
    emit({ moga: 'lost', error: gone.message });
  });
  const root = opts.root ?? stageRoot();
  /** Where a clip or picture of the composition is read from: the project's own routes (media/…). */
  const mediaUrl = (src: string) => (/^(https?|blob|data):/.test(src) ? src : atRoot(src, root));
  // one request at a time: the engine is borrowed for the whole of each, a read back included
  let queue: Promise<unknown> = Promise.resolve();
  let pageEpoch = 0;
  const ask = (req: Ask, bytes?: Uint8Array, current?: () => boolean): Promise<Answered> => {
    const run = queue.then(async () => {
      if (gone) throw gone;
      if (current && !current()) return { answer: { miss: 'superseded' } };
      if (req.op === 'load' || req.op === 'tune' || req.op === 'shown') engine.resetPages?.(!!target && opts.pages === 'canvas' && !req.market);
      const a = await Promise.race([engine.handle(JSON.stringify(req), bytes), lost]);
      return {
        answer: JSON.parse(a.json),
        ...(a.bytes ? { bytes: a.bytes } : {}),
      };
    });
    queue = run.catch(() => {});
    return run;
  };

  // <Html> pages: a drawn frame names the pages it wanted (`pages`); those still owed a frame are drawn (by the page
  // server, server/pages.ts, CEF in a process of its own; or by this browser, runtime/engine-pages.ts) and handed back
  // (`outside`, `handPage`). Never waited for: playing draws its next frame with what has come, and a still frame is
  // drawn again when its pages land. A read back (`pixels`) waits for them.
  let paging = false;
  let noPages = '';
  let waitingSaid = '';
  let lastAt: At | null = null;
  const pagesUrl = atRoot('/api/pages', root);
  /** The preview's picked quality: what is drawn to be shown or baked for it is drawn so. A read back asked by an
   * export or a check says nothing of it: every pixel, with motion blur. */
  let quality: Quality = {};
  // how the pages keep up while playing: frames drawn with pages, and those shown with every page at its time (at
  // some draw); the time to fetch pages and to hand them to the engine. Read as `mogaPages` in the engine's worker.
  const stats = { frames: 0, onTime: 0, asks: 0, fetchMs: 0, handMs: 0, bytes: 0 };
  (globalThis as { mogaPages?: typeof stats }).mogaPages = stats;
  let counted = -1;
  let onTimeAt = -1;
  // playing, a page is asked for the frame after: its answer lands while this one shows, in time for the next
  // (named by the engine only when it reaches that frame: its names are not this frame's)
  const ahead = (w: PageWanted) => ({ ...w, t: w.t + 1 / w.fps, frame: w.frame + 1, owed: true, names: [] });
  // pages this browser draws: their frames kept, as the desktop keeps them (runtime/engine-page-frames.ts)
  // (and by the page server's cache, --page-cache, on the desktop: these name its frames for the bake)
  const kept =
    (opts.pages === 'canvas' && drawPages) || (opts.pages ?? 'server') === 'server'
      ? pageFrames(ask, root, opts.pages === 'canvas', () => filesChanged(), !target)
      : null;
  /** The page server's frames for `list`, handed in; the pages that came. */
  const fromServer = async (list: PageWanted[], budget: number) => {
    const began = performance.now();
    const epoch = pageEpoch;
    const res = await fetch(pagesUrl, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ pages: list, budget }) });
    const buf = new Uint8Array(await res.arrayBuffer());
    const n = new DataView(buf.buffer).getUint32(0, true);
    const head = JSON.parse(new TextDecoder().decode(buf.subarray(4, 4 + n))) as {
      error?: string;
      waiting?: string;
      pages?: { key: string; frame: number; width: number; height: number; offset: number; len: number; live?: string | null }[];
      errors?: { key: string; error: string }[];
    };
    if (head.error) throw new Error(head.error);
    if (head.waiting) {
      if (waitingSaid !== head.waiting) console.info(`moga: ${(waitingSaid = head.waiting)}`);
      return WAITING;
    }
    const bytes = buf.subarray(8 + n);
    const fetched = performance.now();
    stats.asks++;
    stats.fetchMs += fetched - began;
    stats.bytes += bytes.length;
    for (const p of head.pages ?? []) pageLive(p.key.split('#')[0]!, p.live);
    for (const p of head.pages ?? [])
      await ask({ op: 'outside', key: p.key, frame: p.frame, width: p.width, height: p.height }, bytes.slice(p.offset, p.offset + p.len));
    stats.handMs += performance.now() - fetched;
    // a failure of a composition no longer shown is nobody's to hear
    if (epoch === pageEpoch) for (const e of head.errors ?? []) pageFailed(e.key.split('#')[0]!, e.error);
    return head.pages ?? [];
  };
  let shim = '';
  /** A page of the last frame asked for is still starting, or still at that frame: it goes on, and is asked again. */
  let going = false;
  /** This browser's frames for `list` (HTML-in-Canvas), handed in as they are, on the GPU. `whole`: for a read back,
   * where a page that cannot be drawn is an error every time, not a frame without it. */
  const fromCanvas = async (all: PageWanted[], budget: number, signal?: AbortSignal, whole = false) => {
    // an export's pages are those of its beginning: their folders are known before any of them is read
    if (kept && !target) await kept.tell(all.map((w) => w.src));
    const list = kept ? all.filter((w) => whole || !kept.refuses(w.src)).map(kept.placed) : all;
    if (!list.length) return [];
    const epoch = pageEpoch;
    const began = performance.now();
    // a frame kept is handed in from its file, not drawn
    const fromFile = kept ? await kept.fromKept(list) : [];
    if (signal?.aborted || epoch !== pageEpoch) return [];
    const rest = list.filter((w) => !fromFile.some((k) => k.key === w.key));
    const got = rest.length ? await drawPages!(rest, budget, (shim ||= pkg.pageShim()), signal) : { drawn: [], errors: [] };
    const drawn = performance.now();
    stats.asks++;
    stats.fetchMs += drawn - began;
    let handed = 0;
    try {
      for (const d of got.drawn) {
        const w = rest.find((x) => x.key === d.key);
        if (signal?.aborted || epoch !== pageEpoch || !w || d.frame !== w.frame || d.bitmap.width !== w.width || d.bitmap.height !== w.height) return [];
        if (kept && !(await kept.take(w, d.folder))) return [];
        if (signal?.aborted || epoch !== pageEpoch) return [];
        pageWithout(w.src, d.missing);
        // a frame without a file is not kept: read back, it would say nothing of it
        pageLive(w.src, d.live);
        // nor is one its page may draw otherwise the next time
        if (!got.errors.length && !d.missing && !d.live) kept?.keep(w, d.bitmap, d.folder);
        const run = queue.then(() => {
          if (!signal?.aborted && epoch === pageEpoch) {
            engine.handPage(d.key, d.frame, d.bitmap);
            handed++;
          }
        });
        queue = run.catch(() => {});
        await run;
        if (signal?.aborted || epoch !== pageEpoch) return [];
      }
    } finally {
      for (const d of got.drawn.slice(handed)) d.bitmap.close();
    }
    stats.handMs += performance.now() - drawn;
    // nobody waits for these any more: a page let go on the way is not one that could not be drawn
    if (signal?.aborted || epoch !== pageEpoch) return [];
    if (!whole) going = got.errors.some((e) => e.error === unfinished);
    for (const e of got.errors) {
      const w = rest.find((x) => x.key === e.key);
      if (w && e.error === unsupported) kept?.refuse(w);
      if (e.error !== unfinished && e.error !== letGo) pageFailed(e.key.split('#')[0]!, e.error);
      if (whole) throw new Error(e.error === unfinished ? `${w?.src}: frame ${w?.frame} did not show within ${budget / 1000} s` : `${w?.src}: ${e.error}`);
    }
    return [...fromFile, ...got.drawn.map(({ key, frame }) => ({ key, frame }))];
  };
  /** One page frame drawn exactly here and kept: by this browser, or by the desktop's page server. */
  const bakeOne = async (w: PageWanted, name: string, signal: AbortSignal): Promise<boolean> => {
    if (opts.pages === 'canvas') {
      const got = await drawPages!([w], 20_000, (shim ||= pkg.pageShim()), signal);
      const d = got.drawn[0];
      for (const e of got.errors) {
        if (e.error !== unfinished && e.error !== letGo) console.warn(`moga: html bake ${w.src}: ${e.error}`);
        if (!signal.aborted && e.error === unsupported) kept!.refuse(w);
      }
      if (d && !signal.aborted) pageLive(w.src, d.live);
      try {
        if (
          signal.aborted ||
          !d ||
          got.errors.length ||
          got.drawn.length !== 1 ||
          d.missing ||
          d.live ||
          d.key !== w.key ||
          d.frame !== w.frame ||
          d.bitmap.width !== w.width ||
          d.bitmap.height !== w.height
        )
          return false;
        return await kept!.bake(name, w, d.bitmap, d.folder, signal);
      } finally {
        for (const item of got.drawn) item.bitmap.close();
      }
    }
    const res = await fetch(pagesUrl, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ pages: [w], bake: true }) });
    const buf = new Uint8Array(await res.arrayBuffer());
    const n = new DataView(buf.buffer).getUint32(0, true);
    const head = JSON.parse(new TextDecoder().decode(buf.subarray(4, 4 + n))) as { baked?: string[]; errors?: { error: string; live?: string }[] };
    for (const e of head.errors ?? []) {
      if (e.live) pageLive(w.src, e.live);
      else console.warn(`moga: html bake ${w.src}: ${e.error}`);
    }
    return !!head.baked?.length;
  };
  /** Which of these frames are in the project's cache (out/baked/). */
  const keptOf = async (kind: 'engine' | 'pages', names: string[]): Promise<string[]> => {
    const res = await fetch(atRoot(`/api/baked-kept?kind=${kind}&names=${names.join(',')}`, root)).catch(() => null);
    return res?.ok ? (((await res.json()) as { kept?: string[] }).kept ?? []) : [];
  };
  // pages drawn here or by the page server: each baked whole while the preview rests (runtime/engine-page-bake.ts)
  const pageBake = kept
    ? pageBaker({
        ask,
        frames: { ...kept, refuses: (src: string) => unkept.has(src) || kept.refuses(src) },
        bake: bakeOne,
        preview: opts.pages === 'canvas',
        scale: () => quality.scale ?? 1,
        keptOf: (names) => keptOf('pages', names),
        busy: () => playingNow || paging,
      })
    : null;
  const refused = new Set<string>();
  /** A page that could not be drawn, or the page server itself (`src` empty), said to the Studio once (#1548) while
   * its composition is open: an edit loads it again, and does not say it again. The frames go on without it, and the
   * person is told why. */
  const failedSaid = new Set<string>();
  /** The load each page last failed in, or was drawn without a file in. One drawn whole in a later load is mended. */
  const failedIn = new Map<string, number>();
  let loads = 0;
  /** The composition loaded, by its file. */
  let entry: unknown;
  const pageFailed = (src: string, error: string) => {
    console.warn(`moga: html ${src || 'pages'}: ${error}`);
    failedIn.set(src, loads);
    if (failedSaid.has(src + '\n' + error)) return;
    failedSaid.add(src + '\n' + error);
    emit({ moga: 'unplayable', src, error, html: true, failed: true });
  };
  /** Pages no frame of which is kept, whole or its own, until their files change: one drawn without a file it names, so
   * the next opening of the composition draws it and says so again, and one that does what its clock does not reach
   * (docs/decisions/frame-supply.md#pages), so what it draws may be another picture the next time. */
  const unkept = new Set<string>();
  const pageLive = (src: string, what: string | null | undefined) => {
    if (!what || unkept.has(src)) return;
    unkept.add(src);
    console.warn(`moga: html ${src}: ${what}, so its frames are not kept and each is drawn when it is shown`);
  };
  /** A page drawn without files it names: said once while its composition is open, all of them together (the Studio
   * shows one notice at a time), and again with those it asks for later. */
  const pageWithout = (src: string, missing: string[] | undefined) => {
    if (!missing?.length) return;
    unkept.add(src);
    failedIn.set(src, loads);
    const fresh = missing.filter((file) => !failedSaid.has(`${src}\nwithout ${file}`));
    if (!fresh.length) return;
    for (const file of fresh) failedSaid.add(`${src}\nwithout ${file}`);
    const error = `not in the project: ${missing.join(', ')}. The page is drawn without`;
    console.warn(`moga: html ${src}: ${error}`);
    emit({ moga: 'unplayable', src, error, html: true, missing });
  };
  /** Pages drawn, those that failed in this load too: one that failed only before it is said to be drawn after all. */
  const mended = (srcs: Iterable<string>) => {
    for (const src of new Set(srcs)) {
      if ((failedIn.get(src) ?? loads) === loads) continue;
      failedIn.delete(src);
      for (const said of failedSaid) if (said.startsWith(src + '\n')) failedSaid.delete(said);
      emit({ moga: 'playable', src });
    }
  };
  /** The frames of the pages in `list` drawn and handed in, by whoever draws them here; the pages that came. */
  const bring = (list: PageWanted[], budget: number, signal?: AbortSignal, whole = false): Promise<{ key: string; frame: number }[] | typeof WAITING> => {
    if (opts.pages === 'canvas' && drawPages) return fromCanvas(list, budget, signal, whole);
    if (opts.pages === 'none' || opts.pages === 'canvas') {
      // a browser without HTML-in-Canvas draws no page: said once for each
      for (const w of list)
        if (!refused.has(w.src)) {
          refused.add(w.src);
          emit({ moga: 'unplayable', src: w.src, error: 'this browser cannot draw an <Html> page', html: true });
        }
      return Promise.resolve([]);
    }
    return fromServer(list, budget);
  };
  // Playing from a cached still should not start CEF just to ask ahead.
  let fromDisk: { key: string; frame: number }[] = [];
  let tries = 0;
  const askPages = async (pages: PageWanted[], at: At) => {
    // one found so by a bake while the preview rested has been said to nobody: said once a frame shown wants it
    for (const p of pages) if (p.owed && kept?.refuses(p.src)) pageFailed(p.src, unsupported);
    // a page this browser cannot draw is not waited for
    const waits = () => pages.some((p) => p.owed && !kept?.refuses(p.src));
    if (paging || noPages || (!playingNow && !waits())) return;
    paging = true;
    const epoch = pageEpoch;
    try {
      // A paused seek to a kept page need not wake the page server. Playback also asks
      // ahead for pages already on screen. The canvas painter checks its own cache.
      let owed = pages.filter((p) => p.owed);
      const server = (opts.pages ?? 'server') === 'server';
      // At open the engine has not yet learned the folder hashes. Lay out just this
      // frame once they arrive, so even the first paused frame can use an exact bake.
      const unnamed = owed.filter((p) => !p.names?.length && !/^https?:/i.test(p.src));
      if (server && kept && !playingNow && unnamed.length) {
        await kept.tell(unnamed.map((p) => p.src));
        if (lastAt !== at || market) return;
        const layout = await ask({ op: 'pageBake', at, count: 1, ...(quality.scale ? { scale: quality.scale } : {}) }).catch(() => null);
        if (lastAt !== at || market) return;
        const named = (layout?.answer as { pages?: PageWanted[] } | null)?.pages;
        if (named)
          owed = owed.map((p) => {
            const hit = named.find((w) => w.key === p.key && w.frame === p.frame && w.width === p.width && w.height === p.height);
            return !p.names?.length && hit ? { ...p, names: hit.names } : p;
          });
      }
      const fromFile = (playingNow || server) && kept ? await kept.fromKept(owed) : [];
      if (server && owed.length) fromDisk = fromFile;
      const wanted = !server ? pages : !playingNow ? owed : pages.filter((p) => p.owed || !fromDisk.some((k) => k.key === p.key && k.frame === p.frame));
      const rest = fromFile.length ? wanted.filter((p) => !fromFile.some((k) => k.key === p.key)) : wanted;
      const drawn = rest.length ? await bring(playingNow && server ? rest.map(ahead) : rest, server && playingNow ? 12 : 120) : [];
      // the desktop app's Chromium still downloading (server/pages.ts): asked again in a second, drawn without pages
      if (drawn === WAITING) {
        setTimeout(() => lastAt === at && void askPages(pages, at), 1000);
        return;
      }
      const came = [...fromFile, ...drawn];
      if (epoch === pageEpoch) mended(pages.filter((p) => came.some((c) => c.key === p.key)).map((p) => p.src));
      // the frame still shown is drawn again with its pages: a still one with whatever came, a playing one when a page
      // came at its time (an older picture waits for the next frame)
      if (lastAt === at && (isPlaying() ? came.some((p) => p.frame === at.frame) : came.length > 0)) await draw(at);
      // a still frame whose pages have not come yet asks again, a while; one still starting as long as it is given to
      // (`OPENING`, runtime/engine-pages.ts, which says so when that is over)
      if (!playingNow && lastAt === at && epoch === pageEpoch && waits() && !came.some((p) => p.frame === at.frame) && (going || tries < 100)) {
        if (!going) tries++;
        setTimeout(() => lastAt === at && epoch === pageEpoch && !playingNow && void askPages(pages, at), 30);
      }
    } catch (e) {
      noPages = e instanceof Error ? e.message : String(e);
      pageFailed('', noPages);
    } finally {
      paging = false;
      // A seek while the page was in flight could not ask for its own pages. Recheck only the
      // frame still on screen: draw asks for nothing if the answer already covered that frame.
      if (!market && !playingNow && !noPages && lastAt && (lastAt !== at || epoch !== pageEpoch)) void draw(lastAt);
    }
  };
  /** Reads `req` back once every clip frame and page it shows has come: what an export and a check do. */
  const exactly = async (req: Ask, signal?: AbortSignal): Promise<Answered> => {
    const epoch = pageEpoch;
    let required: PageWanted[] | undefined;
    for (let i = 0; ; i++) {
      signal?.throwIfAborted();
      const a = await media.exact(req);
      signal?.throwIfAborted();
      const pages = (a.answer as { pages?: PageWanted[] } | null)?.pages ?? [];
      if (epoch !== pageEpoch) throw new Error('page generation changed');
      if (opts.pages === 'canvas') {
        required ??= pages;
        if (
          pages.length !== required.length ||
          pages.some((p, i) => {
            const w = required![i]!;
            return typeof p.owed !== 'boolean' || p.frame !== w.frame || p.key !== w.key || p.width !== w.width || p.height !== w.height;
          })
        )
          throw new Error('page receipt changed');
      }
      const owed = pages.filter((p) => p.owed);
      if (!owed.length) return a;
      if (i >= 20) throw new Error('page capture did not settle');
      const came = await bring(owed, opts.pages === 'canvas' ? 60_000 : 20_000, signal, true);
      if (came === WAITING) {
        await new Promise((r) => setTimeout(r, 1000));
        continue;
      }
      if (
        !came.length ||
        (opts.pages === 'canvas' && (came.length !== owed.length || owed.some((w) => !came.some((d) => d.key === w.key && d.frame === w.frame))))
      )
        throw new Error('page capture incomplete');
    }
  };
  let playing = 0;
  let playingNow = false;
  const isPlaying = () => playingNow;
  let shown = 0;
  // frames came that a drawing waited for: draw it again, unless playing draws on anyway
  let market = false;
  let again = false;
  let decodedSamples = 0,
    decodeLate = 0;
  const media = mediaDriver(
    ask,
    mediaUrl,
    () => {
      if (playingNow || !lastAt || again) return;
      again = true;
      queueMicrotask(() => {
        again = false;
        if (lastAt) {
          if (market) void ask({ op: 'draw', at: lastAt, preview: true });
          else void draw(lastAt);
        }
      });
    },
    {
      planes: !opts.browserRgb,
      opfs: opts.opfs,
      files: opts.files,
      unplayable: (src, error) => emit({ moga: 'unplayable', src, error }),
      playable: (src) => emit({ moga: 'playable', src }),
    },
  );
  /** Draws a frame and takes up what it wants: clip frames to decode, pages to draw. */
  const draw = async (at: At) => {
    if (lastAt?.frame !== at.frame) tries = 0;
    lastAt = at;
    // A scrub draws on the same canvas as playback. Switching to the original on pause
    // would discard the preview reader and seek through the full-size file on every drag.
    // Pixel and plane readbacks go through exactly() and always use the original.
    const a = await ask({ op: 'draw', at, preview: !!target && !opts.opfs && !opts.files, ...quality });
    const answer = a.answer as { wants?: Wanted[]; pages?: PageWanted[] } | null;
    media.want(answer?.wants);
    if (playingNow)
      for (const w of answer?.wants ?? [])
        if (w.preview) {
          decodedSamples++;
          if (w.waited) decodeLate++;
        }
    const pages = answer?.pages;
    // The market clock waits for the whole frame. Never consult a project's page
    // cache or page server, or detach the failure from this load and frame request.
    if (market && pages) {
      const owed = pages.filter((p) => p.owed);
      if (!owed.length) return a;
      if (!(opts.marketBitmap ?? opts.pages === 'canvas') || !drawPages) throw new Error('market.preview.htmlUnsupported');
      try {
        const got = await drawPages(owed, 5000, (shim ||= pkg.pageShim()));
        if (got.errors.length || got.drawn.length !== owed.length || lastAt !== at) {
          for (const d of got.drawn) d.bitmap.close();
          throw new Error('page unavailable');
        }
        const hand = queue.then(() => {
          let handed = 0;
          try {
            if (lastAt === at)
              for (const d of got.drawn) {
                engine.handPage(d.key, d.frame, d.bitmap);
                handed++;
              }
          } finally {
            for (const d of got.drawn.slice(handed)) d.bitmap.close();
          }
        });
        queue = hand.catch(() => {});
        await hand;
        if (lastAt !== at) throw new Error('superseded');
        const painted = await ask({ op: 'draw', at, preview: true });
        if ((painted.answer as { pages?: PageWanted[] } | null)?.pages?.some((p) => p.owed)) throw new Error('page still missing');
        return painted;
      } catch {
        throw new Error('market.preview.htmlFailed');
      }
    }
    if (pages && playingNow) {
      if (counted !== at.frame) {
        counted = at.frame;
        stats.frames++;
      }
      if (onTimeAt !== at.frame && !pages.some((p) => p.owed)) {
        onTimeAt = at.frame;
        stats.onTime++;
      }
    }
    if (pages) {
      kept?.named(pages);
      void askPages(pages, at);
    }
    return a;
  };
  // the preview's own bake (runtime/engine-bake.ts): what it cannot play in time is baked while it rests
  const whole = kept && {
    ...kept,
    refuses: (src: string) => unkept.has(src) || kept.refuses(src),
    same: async (pages: Record<string, string>) => !Object.keys(pages).some((src) => unkept.has(src)) && kept.same(pages),
  };
  const bake =
    target && !opts.opfs && !opts.files
      ? baker(
          ask,
          exactly,
          root,
          opts.pages === 'canvas' || opts.pages === 'none' ? 'web-preview-v2:' : 'preview:',
          whole,
          () => quality,
          (names) => keptOf('engine', names),
        )
      : null;
  let restRate: Rate | null = null;
  /** A page shown here has other files now: nothing drawn from the old ones is shown or kept, and the frame on screen
   * is drawn again. */
  const filesChanged = () => {
    pageEpoch++;
    fromDisk = [];
    tries = 0;
    unkept.clear();
    bake?.renew();
    pageBake?.forget();
    if (market || playingNow) return;
    if (lastAt) void draw(lastAt);
    if (restRate) {
      bake?.rest(shown, restRate);
      pageBake?.from(shown, restRate);
    }
  };
  const play = (from: number, follow: string[], playId?: number) => {
    const run = ++playing;
    playingNow = true;
    bake?.stop();
    pageBake?.stop();
    // a page edited since it was baked must not be shown from its bake
    void Promise.all([ask({ op: 'meta' }), market ? null : kept?.refresh()]).then(([{ answer }]) => {
      const meta = answer as Meta | null;
      if (!meta || run !== playing) return;
      const { rate } = meta;
      const last = Math.max(0, meta.frames - 1);
      restRate = rate;
      const t0 = performance.now();
      let drawn = -1;
      const tick = async () => {
        if (run !== playing) return;
        const frame = Math.min(last, from + Math.floor(((performance.now() - t0) / 1000) * (rate.num / rate.den)));
        if (frame !== drawn) {
          const skipped = drawn < 0 ? 0 : Math.max(0, frame - drawn - 1);
          drawn = shown = frame;
          const at: At = { frame, rate };
          const hit = !market && (await bake?.show(at));
          if (run !== playing) return;
          if (!hit) {
            const a = await draw(at);
            if (run !== playing) return;
            const owed = ((a.answer as { pages?: PageWanted[] } | null)?.pages ?? []).some((p) => p.owed);
            bake?.played(frame, rate, skipped, owed);
          } else bake?.played(frame, rate, skipped, false);
          if (run !== playing) return;
          if (frame >= last) {
            playing++;
            playingNow = false;
            if (!market) {
              bake?.rest(frame, rate);
              pageBake?.from(frame, rate);
            }
            return emit({ moga: 'ended', playId, frame });
          }
          const boxes = follow.length ? (await ask({ op: 'boxes', at, ids: follow })).answer : undefined;
          if (run !== playing) return;
          emit({ moga: 'time', playId, frame, ...(boxes ? { boxes } : {}), decodedSamples, decodeLate });
        }
        nextFrame(() => void tick());
      };
      void tick();
    });
  };
  const pause = () => {
    playing++;
    playingNow = false;
    if (restRate && !market) {
      bake?.rest(shown, restRate);
      pageBake?.from(shown, restRate);
    }
    return shown;
  };
  return {
    ask: async (req, bytes) => {
      if (req.op === 'proxy-settings') {
        media.refreshProxy();
        return { answer: {} };
      }
      if (req.op === 'quality') {
        const share = typeof req.scale === 'number' && req.scale > 0 && req.scale < 1 ? req.scale : undefined;
        if (share !== quality.scale || !!req.still !== !!quality.still) {
          quality = { ...(share ? { scale: share } : {}), ...(req.still ? { still: true as const } : {}) };
          bake?.forget();
          pageBake?.forget();
        }
        return { answer: {} };
      }
      // a clip's colour interpretation: the driver hands its frames in as their own planes from then on, and what
      // was drawn from it before goes
      if (req.op === 'interpret') {
        bake?.forget(true);
        fromDisk = [];
        pageEpoch++;
        kept?.forget();
        pageBake?.forget();
        await media.interpret(String(req.src), typeof req.colour === 'string' ? req.colour : null);
        return { answer: {} };
      }
      if (req.op === 'colourConfig') {
        const a = await ask(req, bytes);
        media.recoloured();
        return a;
      }
      if (req.op === 'draw' && typeof (req.at as At | undefined)?.frame === 'number') {
        const at = req.at as At;
        shown = at.frame;
        // a still frame drawn (a scrub, a seek): a bake waits until the preview rests again
        market = req.market === true;
        if (!market) {
          bake?.rest(at.frame, (restRate = at.rate));
          pageBake?.from(at.frame, at.rate);
        }
        return draw(at);
      }
      // what frames draw changes: what the bake knew of them goes
      if (req.op === 'load' || req.op === 'tune' || req.op === 'shown') {
        const edited = req.op !== 'load' || (!market && !req.market && req.entry === entry);
        if (req.op === 'load') {
          playing++;
          playingNow = false;
          restRate = null;
          market = req.market === true;
          // read back (a still, an export), each load is a work of its own, which says all it lacks
          loads++;
          if (!target || req.entry !== entry) {
            failedSaid.clear();
            failedIn.clear();
          }
          entry = req.entry;
          unkept.clear();
        }
        lastAt = null;
        bake?.forget(edited);
        fromDisk = [];
        pageEpoch++;
        kept?.forget(req.op === 'load');
        pageBake?.forget();
      }
      if (req.op === 'pixels' || req.op === 'planes') return exactly(req);
      return ask(req, bytes);
    },
    play,
    pause,
  };
}
