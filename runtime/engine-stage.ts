// The stage's messages (runtime/host.ts) answered by MOGA's own engine, run in its worker with this page's canvas handed
// to it (runtime/engine-client.ts; on this page where a web view cannot) and spoken to in the engine protocol, where
// every time is a frame at the composition's rate (engine/src/protocol.rs): `load` fetches the composition as the engine's
// source (/api/engine-source) and its faces, `frame` draws one time, `play` runs the clock and answers `time` each frame
// and `ended` at the end, and `unplayable` names a clip this browser cannot decode. What the engine cannot draw exactly comes back as an `error` naming why, so the Studio keeps
// the DOM stage for it. Picking and following answer from the engine's own boxes (`boxes`, `hit`): `follow`, `pick`,
// `hit` (a marquee or lasso), `drawn` and `near`, each in the DOM stage's words (runtime/host.ts); `solo` draws only
// the elements named, or leaves those hidden out.
//
// In the web version the page is a sandboxed frame of no origin (NSH's web view), which the tab's service worker never
// sees: every project file it reads (the source, the faces, clips and sounds) is asked of the Studio instead
// (runtime/app-fetch.ts, answered by studio/features/stage-asks.ts `answerAsk`), and the engine runs on this page, which
// cannot start a module worker. The tab also fetches the hashed engine build so new frames share its HTTP cache.
import type { Sound } from '../core/types.ts';
import type { SoundMaster } from '../core/sound-track.ts';
import { handSoundTo, setVolume } from './sound.ts';
import { comparisonSound } from './compare-sound.ts';
import { engineMixer } from './engine-sound.ts';
import { picks, type Box, type Outline } from './region.ts';
import { drawnBoxes, followedBoxes, type PreviewBox } from '../core/preview-boxes.ts';
import { nearestOver } from '../core/near.ts';
import { pickAnswer, pointUnder, type Under } from '../core/pick-under.ts';
import { tunedSource, type Editable } from './engine-tune.ts';
import { colourChanges, configChange, viewChange, workingChange, type ColourBundle } from './engine-colours.ts';
import { frameOf, openEngine, secondsOf, type At, type EngineClient, type Meta, type PlayEvent, type Rate } from './engine-client.ts';
import { answered, askVia, viaApp } from './app-fetch.ts';
import { stageStyles, sourceChars, coversSource } from './stage-fonts.ts';
import { stageEngine } from './stage-engine-wasm.ts';
import { reachedServer, served } from './footage.ts';

type Pick = { scene: string; layer: string };
type Msg = {
  type: string;
  /** a load's resolution, as a share of the composition's (studio/features/preview-quality.ts) */
  previewScale?: number;
  /** how its motion blur is drawn (preview-quality.ts `MotionLevel`): the engine draws it whole, or leaves it out */
  motion?: string;
  volume?: number;
  t?: number;
  to?: number;
  seq?: number;
  playId?: number;
  request?: number;
  composition?: string;
  package?: string;
  item?: string;
  /** a TSX composition of the project, by path (compositions/<name>.tsx), loaded as written */
  tsx?: string;
  /** a video of the project (or linked to it), drawn by the engine as a composition of its own */
  reference?: string;
  version?: string;
  branch?: string;
  theme?: string;
  /** the language to draw a composition's words in (`locales/<lang>.json`); none: as written */
  lang?: string;
  picks?: Pick[];
  x?: number;
  y?: number;
  hover?: boolean;
  region?: Box;
  path?: Outline;
  layers?: string[];
  /** a `pick`'s: the elements the Studio has picked, whose groups it answers (core/pick-under.ts `clicked`) */
  picked?: string[];
  layer?: string;
  hidden?: string[];
  heard?: string[];
  max?: number;
  tune?: Tune | null;
  wants?: { id: string; attr: string }[];
  /** a "view" message's frame, in a viewport of the size given (runtime/protocol.ts `PreviewFrame`) */
  width?: number;
  height?: number;
  viewportWidth?: number;
  viewportHeight?: number;
};
type Tune = Record<string, Record<string, unknown>>;
type PackageFonts = { css: string; files: Record<string, string> };
type Face = {
  family: string;
  weight: number | null;
  italic: boolean;
  ranges: [number, number][];
  url?: string;
  base64?: string;
};
type NshWindow = Window & { nsh?: { postMessage(data: string): void } };

const reply = (m: unknown) => {
  const s = JSON.stringify(m);
  const w = window as NshWindow;
  if (w.nsh) w.nsh.postMessage(s);
  else if (parent !== window) parent.postMessage(s, '*');
};

const canvas = document.getElementById('stage') as HTMLCanvasElement;

/** Places the whole frame in this viewport (the Studio's canvas, preview-view.ts), or fits and centres it when not told. */
function applyView(m: Msg) {
  const { x = 0, y = 0, width: w = 0, height: h = 0, viewportWidth: vw = 0, viewportHeight: vh = 0 } = m;
  if (w > 0 && h > 0 && vw > 0 && vh > 0) {
    canvas.style.inset = 'auto';
    canvas.style.objectFit = 'fill';
    canvas.style.left = `${(x / vw) * 100}%`;
    canvas.style.top = `${(y / vh) * 100}%`;
    canvas.style.width = `${(w / vw) * 100}%`;
    canvas.style.height = `${(h / vh) * 100}%`;
  } else {
    // as engine-stage.html has it: the page filled, the frame whole inside it, larger than its own pixels too
    for (const k of ['inset', 'objectFit', 'left', 'top', 'width', 'height'] as const) canvas.style[k] = '';
  }
}

/** The project's root, where the page's ../ paths lead (the page is <root>/runtime/engine-stage.html). */
let cacheSeq: number | undefined;
const projectRoot = new URL('../', document.baseURI).href;
// A sandboxed srcdoc has no origin even with a local MOGA server drawing its HTML pages.
if (new URL(document.baseURI).searchParams.get('served') === '1') reachedServer();
/** The site's own files, fetched as they are even where the project is the site's root: the engine's build, the
 * shipped faces and the Studio's scripts. */
const SITE = /^\/(engine|assets|@[a-z]+|node_modules|runtime\/[^/]+\.ts)\b/;
/** Whether `url` names a file of the project, which a page that cannot reach MOGA asks the Studio for. */
const ofProject = (url: URL) => url.href.startsWith(projectRoot) && !SITE.test(url.pathname);

// A page that cannot reach MOGA (the web version's sandboxed frame) asks the Studio for the project's files. Every
// reader on this page fetches (the source and faces here, clips through mediabunny's UrlSource with ranges, sounds in
// engine-sound.ts, pages in engine-pages.ts), so they are routed where fetch is, rather than each reader taught to ask.
if (!served()) {
  askVia(reply);
  const own = globalThis.fetch.bind(globalThis);
  globalThis.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : String(input), document.baseURI);
    if (input instanceof URL && !init && url.pathname.endsWith('/moga_gpu_bg.wasm')) return stageEngine(url, own);
    // Page and composition caches use origin-relative URLs. Send them back through
    // this preview's project even when its base includes /p/<id>/.
    const cache = url.origin === new URL(projectRoot).origin && /^\/(?:baked\/|api\/(?:baked-stamp|page-folder|pages-kept)$)/.test(url.pathname);
    if (!cache && !ofProject(url)) return own(input, init);
    const relative = cache ? url.pathname.slice(1) + url.search : url.href.slice(projectRoot.length);
    const from = input instanceof Request ? input : undefined;
    return viaApp(relative, init?.method ?? from?.method ?? 'GET', shown?.package ? undefined : cacheSeq, {
      headers: init?.headers ?? from?.headers,
      body: init?.body,
    });
  };
}
if (!served() || window.origin === 'null') {
  // a frame of no origin may start no sound: its sounds go to the Studio, which heard the tap on play
  // (studio/features/stage-sound.ts), named by their paths in the project; the stage server's streams are this
  // page's, so the Studio decodes each file whole
  handSoundTo((m) =>
    reply({
      type: 'sound',
      ...('voices' in m ? { ...m, voices: m.voices.map((v) => ({ ...v, url: v.url.replace(/^\.\.\//, ''), stream: undefined })) } : m),
    }),
  );
}
let engine: Promise<EngineClient> | null = null;
let ready: EngineClient | null = null;
let duration = 0;
let rate: Rate = { num: 30, den: 1 };
let t = 0;
let running = false;
let playId: number | undefined;
// A pause or seek can overtake another pause without changing the host's playId.
let transport = 0;
let loadGen = 0;
/** Each element the Studio can pick, by id, with the group (scene) it is in (ops/engine-preview.ts `pickable`). */
let owners: Record<string, string> = {};
/** What is locked: a click or a region on the frame passes it. */
let locked: string[] = [];
let follow: Pick[] = [];
/** The Studio's solo and hide (runtime/host.ts `soloedOut`): what it leaves out is neither drawn nor picked. */
let solo: string[] = [];
let hidden: string[] = [];
/** The elements heard alone, as the engine was last told (none: the whole film's sound). */
let heard: string[] = [];
const shownHere = (id: string) => (!solo.length || solo.includes(id)) && !hidden.includes(id);
let width = 0;
let height = 0;

/** The frame that holds `seconds`, as the engine is asked for it. */
const at = (seconds: number): At => ({ frame: frameOf(seconds, rate), rate });

async function boxesAt(seconds: number, ids: string[]) {
  if (!ready || !ids.length) return [];
  return drawnBoxes((await ready.ask<PreviewBox[]>({ op: 'boxes', at: at(seconds), ids })).answer);
}
/** A later pick or load can replace the one whose boxes the engine is measuring. */
async function reportBoxes(command?: number) {
  const picks = follow;
  const seconds = t;
  const gen = loadGen;
  const boxes = await boxesAt(
    seconds,
    picks.map((p) => p.layer),
  );
  if ((command === undefined || command === transport) && follow === picks && t === seconds && gen === loadGen)
    reply({ type: 'boxes', t, boxes: followedBoxes(boxes, picks) });
}
/** Every pickable element drawn at `seconds`, with its group and box (runtime/host.ts `drawnNow`). */
const drawnAt = async (seconds: number) =>
  (await boxesAt(seconds, Object.keys(owners).filter(shownHere))).map(({ id, box }) => ({ element: id, scene: owners[id]!, box }));
/** The message's own time (`t`, or `t` to `to`, a note's stretch), else the frame shown. */
const timesOf = (m: Msg) => (typeof m.t !== 'number' ? [t] : typeof m.to === 'number' && m.to > m.t ? [m.t, m.to] : [m.t]);

// The stage page's window contract (runtime/protocol.ts) that the Studio's heavy check drives (scripts/ui-heavy.ts):
// a frame drawn exactly, the frames painted while playing, and the elements the frame shown drew.
const tally = { frames: 0 };
Object.assign(window, {
  renderFrameIndex: async (n: number) => {
    t = secondsOf(n, rate);
    if (ready) await draw(ready);
  },
  MOGA: { tally, drawn: async () => (await drawnAt(t)).map((d) => d.element) },
});

/** What the engine says unasked: each frame playing drew, then the end; and a clip or picture this browser cannot
 * decode (`unplayable`, drawn without it), which the Studio tells the user of. */
let reported = 0;
/** A composition was drawn on this page. */
let drew = false;
/** The device went before anything was drawn: the next load starts the page again for another. */
let bare = false;
/** The page is starting again: what it was asked is asked of the next. */
let leaving = false;
const startAgain = () => {
  leaving = true;
  location.reload();
};
function onPlay(e: PlayEvent) {
  // The device is gone and the canvas with it: this page starts again, says hello, and the Studio hands it what it
  // shows (preview-stage.ts and compare.tsx answer a new page's hello with a load). A page that never drew does not:
  // its load fails with the reason, or a composition that takes the device down would start the page over for good.
  if (e.moga === 'lost') return drew ? startAgain() : void (bare = true);
  if (e.moga === 'unplayable')
    return reply({
      type: 'unplayable',
      src: e.src,
      message: e.error,
      ...(e.html ? { html: true } : {}),
      ...(e.failed ? { failed: true } : {}),
      ...(e.missing ? { missing: e.missing } : {}),
    });
  if (!running || (e.playId !== undefined && e.playId !== playId)) return;
  if (e.moga === 'ended') {
    running = false;
    comparison.stop();
    t = duration;
    return reply({ type: 'ended', playId: e.playId });
  }
  t = secondsOf(e.frame, rate);
  tally.frames++;
  if (e.decodedSamples !== undefined && performance.now() - reported >= 1000) {
    reported = performance.now();
    reply({ type: 'perf', t, frames: e.frame, painted: 0, still: 0, layers: 0, decodedSamples: e.decodedSamples, decodeLate: e.decodeLate });
  }
  const boxes = e.boxes ? followedBoxes(drawnBoxes(e.boxes as PreviewBox[]), follow) : null;
  reply({ type: 'time', t, playId: e.playId, ...(boxes && follow.length ? { boxes } : {}) });
}

async function boot(): Promise<EngineClient> {
  engine ??= openEngine(canvas, onPlay, {
    // A sandboxed Studio frame has an opaque origin and cannot start a module worker.
    page: window.origin === 'null' || new URLSearchParams(location.search).has('page'),
    // where there is no MOGA to ask (the web version), there is no page server either: this browser draws the <Html>
    // pages itself, with HTML-in-Canvas, or says it cannot
    ...(served() ? {} : { pages: 'canvas' as const, pageBase: new URL('project/', projectRoot).href }),
  }).then((e) => (ready = e));
  engine.catch(() => (engine = null));
  return engine;
}

const draw = async (e: EngineClient) => {
  const gen = loadGen;
  try {
    return await e.ask({ op: 'draw', at: at(t), ...(shown?.package ? { market: true } : {}) });
  } catch (error) {
    if (shown?.package && gen === loadGen) e.marketPage?.('');
    throw error;
  }
};

/** Each sheet's text as last added: a sheet that changes (the project's, when a font is added to it) is added again. */
const sheetsAdded = new Map<string, string>();
let stageSheets: Promise<string[]> | undefined;
const shipped = new Map<string, Promise<Face[]>>();
const facesAdded = new Map<string, Promise<void>>();

async function readFaces(e: EngineClient, href: string, fonts?: PackageFonts) {
  const css = fonts?.css ?? (await (await fetch(href, { cache: 'no-store' })).text());
  if (sheetsAdded.get(href) === css) return [];
  const faces = (await e.ask<Face[]>({ op: 'faces', css })).answer;
  if (!shipped.has(href)) sheetsAdded.set(href, css);
  return faces;
}

async function addSheet(e: EngineClient, href: string, fonts?: PackageFonts, chars?: Set<number>) {
  let pending = chars && shipped.get(href);
  if (!pending) {
    pending = readFaces(e, href, fonts);
    if (chars) {
      shipped.set(href, pending);
      pending.catch(() => shipped.delete(href));
    }
  }
  const faces = await pending;
  await Promise.all(
    faces.map(async (f) => {
      if (chars && !coversSource(f.ranges, chars)) return;
      // a sheet added again (it changed) hands in only its new faces
      const key = `${href}|${f.family}|${f.url ?? f.base64?.length}|${f.weight}|${f.italic}|${f.ranges.join()}`;
      const loading = facesAdded.get(key);
      if (loading) return loading;
      const data = f.base64 ?? fonts?.files[f.url?.replace(/^\.\//, '') ?? ''];
      if (fonts && (!data || typeof data !== 'string')) return;
      const load = (async () => {
        const bytes = data
          ? Uint8Array.from(atob(data), (c) => c.charCodeAt(0))
          : new Uint8Array(await (await fetch(new URL(f.url!, new URL(href, document.baseURI)))).arrayBuffer());
        await e.ask(
          {
            op: 'font',
            family: f.family,
            ranges: f.ranges,
            weight: f.weight ?? undefined,
            italic: f.italic,
          },
          bytes,
        );
      })();
      facesAdded.set(key, load);
      try {
        await load;
      } catch (error) {
        facesAdded.delete(key);
        throw error;
      }
    }),
  );
}

/** The stage's faces (the stylesheets runtime/stage.html links) and the packs'. */
async function addFonts(e: EngineClient, sheets: string[], files: Record<string, string>) {
  if (!stageSheets) {
    const page = new URL('./stage.html', document.baseURI);
    stageSheets = fetch(page)
      .then((r) => r.text())
      .then((html) => stageStyles(html, page));
    stageSheets.catch(() => {
      stageSheets = undefined;
    });
  }
  const chars = served() ? undefined : sourceChars(files);
  for (const href of await stageSheets) await addSheet(e, href, undefined, chars).catch(() => {});
  // the packs' and the project's, each time: the project's changes as fonts are added to it
  for (const href of sheets) {
    // Vite gives each pack stylesheet a content address. The desktop serves the original path.
    const pack = !served() && /^\/engine\/library\/([^/]+)\/fonts\.css$/.exec(href);
    const url = pack ? new URL(`../engine/library/${pack[1]}/fonts.css`, import.meta.url).href : href;
    await addSheet(e, url).catch(() => {});
  }
}

/** What is loaded: the composition and theme, and the values tuned and not yet written (the load's, then each `tune`). */
let shown: {
  package?: string;
  item?: string;
  composition: string;
  tsx?: string;
  reference?: string;
  version?: string;
  branch?: string;
  theme?: string;
  lang?: string;
  tune: Tune | null;
} | null = null;
/** The source last loaded untuned, with the spans the engine can edit in it, by `id/prop` as tunes have asked for them
 * (`editable`, kept by the engine from that load): a tune of a placing number is set there. */
let untuned: {
  entry: string;
  files: Record<string, string>;
  lang?: string;
  spans: Map<string, Editable[]>;
} | null = null;

/** The engine's source for what `shown` names, loaded into the engine; false when a newer load or tune replaced it. */
async function source(
  e: EngineClient,
  gen: () => boolean,
  progress?: (phase: 'fonts' | 'compile') => void,
): Promise<{ pickable?: Record<string, string>; locked?: string[] } | false> {
  const s = shown!;
  if (s.branch !== undefined && (!s.branch || !s.tsx || !s.version || s.version === 'now')) throw new Error('branch version required');
  const q = new URLSearchParams({
    ...(s.package
      ? { package: s.package, item: s.item ?? '', theme: s.theme ?? 'light' }
      : s.reference !== undefined
        ? { reference: s.reference }
        : s.tsx
          ? { tsx: s.tsx, ...(s.theme ? { theme: s.theme } : {}) }
          : { composition: s.composition, ...(s.theme ? { theme: s.theme } : {}) }),
    ...(s.version !== undefined ? { version: s.version } : {}),
    ...(s.branch !== undefined ? { branch: s.branch } : {}),
    ...(s.lang && !s.package && s.reference === undefined ? { lang: s.lang } : {}),
    ...(s.tune ? { tune: JSON.stringify(s.tune) } : {}),
  });
  const got = (await (await fetch(`../api/engine-source?${q}`)).json()) as {
    version?: string;
    branch?: string;
    entry?: string;
    /** the language its words are drawn in, when not the one it is written in */
    lang?: string;
    files?: Record<string, string>;
    sheets?: string[];
    deviceHtml?: string;
    fonts?: PackageFonts;
    skipped?: string;
    error?: string;
    pickable?: Record<string, string>;
    locked?: string[];
    colours?: Record<string, string>;
    working?: number[][] | null;
    colourConfig?: ColourBundle | null;
    monitorView?: { display: string; view: string } | null;
  };
  if (!gen()) return false;
  if (!got.entry || !got.files) throw new Error(got.skipped ?? got.error ?? 'no engine source');
  // An older server can ignore the requested version and hand back the working file.
  if (s.version !== undefined && (got.version !== s.version || got.branch !== s.branch)) throw new Error('version not found: ' + s.version);
  if (s.package) e.marketPage?.(got.deviceHtml ?? '');
  progress?.('fonts');
  await addFonts(e, got.sheets ?? [], got.files);
  if (got.fonts) await addSheet(e, got.entry, got.fonts);
  // A later version can finish loading while this one still waits for its fonts.
  if (!gen()) return false;
  // the config before the files that name its spaces (ocio:<space>), which the engine resolves through it
  const config = configChange(e, got.colourConfig ?? null);
  if (config) await e.ask(config.req, config.bytes);
  for (const req of colourChanges(e, got.colours ?? {})) await e.ask(req);
  const working = workingChange(e, got.working ?? null);
  if (working) await e.ask(working);
  // this computer's monitor view, found in the config just told
  const view = viewChange(e, got.monitorView ?? null);
  if (view)
    await e.ask(view).catch((err: unknown) => {
      // a view the engine cannot find draws MOGA's own output; the Studio's view chip says the view is lost
      viewChange(e, null);
      console.warn('moga: display view', err);
    });
  if (!gen()) return false;
  // the spans the engine keeps are this load's from here on: a tune meanwhile loads again rather than set them
  untuned = null;
  progress?.('compile');
  await compile(e, got.entry, got.files, got.lang);
  if (!gen()) return false;
  untuned = s.tune ? null : { entry: got.entry, files: got.files, lang: got.lang, spans: new Map() };
  return got;
}

/** Compiles the files into the engine, or throws its errors. `tune`: the last load's source with values set in place,
 * whose spans the engine keeps as they were. */
async function compile(e: EngineClient, entry: string, files: Record<string, string>, lang?: string, tune = false): Promise<void> {
  const checked = (
    await e.ask<{
      diagnostics: {
        severity: string;
        line: number;
        column: number;
        message: string;
      }[];
    }>({ op: 'load', entry, files, ...(lang ? { lang } : {}), ...(tune ? { tune } : {}) })
  ).answer;
  const errors = checked.diagnostics.filter((d) => d.severity === 'error');
  if (errors.length) throw new Error(errors.map((d) => `${d.line}:${d.column} ${d.message}`).join('\n'));
}

const tunedProps = (over: Tune) => Object.entries(over).flatMap(([id, ps]) => Object.keys(ps).map((prop) => id + '/' + prop));

/** Ask only for spans this load has not supplied yet. */
async function askSpans(e: EngineClient, u: NonNullable<typeof untuned>, over: Tune) {
  const missing = tunedProps(over).filter((p) => !u.spans.has(p));
  if (!missing.length) return;
  // a prop is its id and its name, split at the last '/' (an id can hold '/', a prop cannot)
  const props = missing.map((p) => [p.slice(0, p.lastIndexOf('/')), p.slice(p.lastIndexOf('/') + 1)]);
  const got = (await e.ask<Editable[]>({ op: 'editable', props })).answer;
  for (const p of missing) u.spans.set(p, []);
  for (const span of got) {
    const p = missing.find((p) => span.path === p || span.path.startsWith(p + '/keys/'));
    if (p) u.spans.get(p)!.push(span);
  }
}

async function stop(e: EngineClient | null, command: number) {
  if (!running) return;
  running = false;
  comparison.stop();
  if (e) {
    const frame = await e.pause();
    if (command === transport) t = secondsOf(frame, rate);
  }
}

const comparison = comparisonSound(
  reply,
  engineMixer(
    () => ready,
    (src) => src.replace(/^\/?media\//, '../media/'),
    (src, d) => (/^\/?media\//.test(src) ? `../sound?src=${encodeURIComponent(src)}&denoise=${encodeURIComponent(d)}` : null),
  ),
);
/** What the composition loaded plays, or only what `shown` named to be heard. */
const soundTrack = async (e: EngineClient) => (await e.ask<{ sounds: Sound[]; master?: SoundMaster } | null>({ op: 'sounds' })).answer;
async function load(m: Msg) {
  cacheSeq = undefined;
  comparison.load();
  const gen = ++loadGen;
  tuning = true;
  untuned = null;
  shown = {
    package: m.package,
    item: m.item,
    composition: m.composition ?? '',
    tsx: m.tsx,
    reference: m.reference,
    version: m.version,
    branch: m.branch,
    theme: m.theme,
    lang: m.lang,
    tune: m.tune ?? null,
  };
  held = m.tune?.$look ? { $look: m.tune.$look } : null;
  const e = await boot();
  if (gen !== loadGen) return;
  await stop(e, ++transport);
  if (gen !== loadGen) return;
  if (m.package) e.marketPage?.('');
  await e.ask({ op: 'quality', scale: m.previewScale ?? 1, still: m.motion === 'off' });
  if (gen !== loadGen) return;
  const loading = shown;
  if (m.package) reply({ type: 'loading', seq: m.seq, phase: 'source' });
  const got = await source(e, () => gen === loadGen, m.package ? (phase) => reply({ type: 'loading', seq: m.seq, phase }) : undefined);
  if (!got) return;
  const meta = (await e.ask<Meta>({ op: 'meta' })).answer;
  // its sound track as the engine places it, what an export mixes (engine/format/src/sounds.rs)
  const track = await soundTrack(e);
  if (gen !== loadGen) return;
  width = meta.width;
  height = meta.height;
  rate = meta.rate;
  owners = got.pickable ?? {};
  locked = got.locked ?? [];
  duration = meta.duration;
  if (m.package) reply({ type: 'loading', seq: m.seq, phase: 'draw' });
  if (gen === loadGen && !m.package) cacheSeq = m.seq;
  const drawnTime = t;
  // A second drag may already be underway by the time the previous write loads.
  await drawLatest(e, gen, loading);
  // WebGPU submission can return before the browser presents anything. Give the first
  // frame a paint opportunity before the marketplace starts sending playback frames.
  if (m.package && gen === loadGen)
    await new Promise<void>((done) => {
      // A hidden detail may stop receiving animation frames while it waits to close.
      const timeout = setTimeout(done, 2000);
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          clearTimeout(timeout);
          done();
        }),
      );
    });
  if (gen !== loadGen) return;
  const fps = rate.num / rate.den;
  drew = true;
  reply({
    type: 'loaded',
    ...(m.package ? { t: drawnTime } : {}),
    engine: true,
    hasSound: comparison.load(track?.sounds, false, track?.master),
    version: m.version,
    branch: m.branch,
    duration,
    fps,
    width,
    height,
    componentTags: [],
    seq: m.seq,
  });
}

/** One tune in flight per load. While it draws, keep only the latest pointer position. */
let tuning = false;
/** The one step of a layer shown alone stays in effect until the next load. */
let held: Tune | null = null;

/** Set the compiled composition's params in memory, as the native stage does. A property the engine
 * cannot change in place still goes through the source editor or the converter. */
async function applyTune(e: EngineClient, gen: number, over: Tune | null) {
  const u = untuned;
  if (u) {
    if ((await e.ask<boolean>({ op: 'tune', over })).answer) return;
    if (gen !== loadGen || u !== untuned || shown?.tune !== over) return;
    if (over) await askSpans(e, u, over);
    if (gen !== loadGen || u !== untuned || shown?.tune !== over) return;
    const sourceText = u.files[u.entry]!;
    const fast = over
      ? tunedSource(
          sourceText,
          tunedProps(over).flatMap((p) => u.spans.get(p) ?? []),
          over,
          !!shown.tsx,
        )
      : sourceText;
    if (fast) return compile(e, u.entry, { ...u.files, [u.entry]: fast }, u.lang, !!over);
  }
  await source(e, () => gen === loadGen);
}

async function tune(tuned: Tune | null) {
  if (!shown || !ready || shown.version !== undefined) return;
  const e = ready;
  shown = { ...shown, tune: held ? { ...tuned, ...held } : tuned };
  if (tuning) return;
  tuning = true;
  await drawLatest(e, loadGen);
}

async function drawLatest(e: EngineClient, gen: number, loaded?: NonNullable<typeof shown>) {
  try {
    while (shown && gen === loadGen) {
      const current = shown;
      if (current !== loaded) await applyTune(e, gen, current.tune);
      if (gen !== loadGen) return;
      if (!running) {
        await draw(e);
        if (gen !== loadGen) return;
        // A load gets its own frame request after 'loaded', stamped with the new document revision.
        if (!loaded && current === shown && follow.length) await reportBoxes();
      }
      if (current === shown) return;
    }
  } finally {
    if (gen === loadGen) tuning = false;
  }
}

async function handle(m: Msg) {
  if (m.type === 'fetched') return answered(m as unknown as { id: number; status: number; data?: string; headers?: Record<string, string> });
  if (m.type === 'compare-sound') return comparison.sync(m);
  if (m.type === 'view') return applyView(m);
  if (m.type === 'volume' && typeof m.volume === 'number') return setVolume(m.volume);
  if (m.type === 'load') return bare ? startAgain() : load(m);
  if (m.type === 'proxy-settings') return ready?.ask({ op: 'proxy-settings' });
  if (m.type === 'frame' && typeof m.t === 'number') {
    const gen = loadGen;
    const command = ++transport;
    await stop(ready, command);
    if (command !== transport || gen !== loadGen) return;
    t = m.t;
    if (ready) await draw(ready);
    if (command !== transport || gen !== loadGen) return;
    if (follow.length) await reportBoxes(command);
    if (command !== transport || gen !== loadGen) return;
    return reply({ type: 'shown', t, request: m.request, seq: m.seq });
  }
  if (m.type === 'follow') {
    follow = Array.isArray(m.picks) ? m.picks.filter((p) => typeof p?.scene === 'string' && typeof p?.layer === 'string') : [];
    return reportBoxes();
  }
  const e = ready;
  if (!e) return;
  if (m.type === 'solo') {
    solo = Array.isArray(m.layers) ? m.layers : m.layer ? [m.layer] : [];
    hidden = Array.isArray(m.hidden) ? m.hidden : [];
    const gen = loadGen;
    const before = heard;
    heard = Array.isArray(m.heard) ? m.heard : [];
    await e.ask({ op: 'shown', solo, hidden, heard });
    // the same sounds asked again play on untouched
    if (heard.join('\n') !== before.join('\n')) {
      const track = await soundTrack(e);
      if (gen !== loadGen) return;
      comparison.load(track?.sounds, false, track?.master);
      if (running) await comparison.play(t);
    }
    if (!running) await draw(e);
    return;
  }
  if (m.type === 'pick' && typeof m.x === 'number' && typeof m.y === 'number') {
    // what is drawn under the point, each with the elements holding it, as far as the Studio can pick them
    const hit = (await e.ask<Under[]>({ op: 'hit', at: at(t), x: m.x, y: m.y })).answer;
    const picked = await pickAnswer(
      hit,
      (id) => id in owners && shownHere(id),
      (ids) => boxesAt(t, ids),
      owners,
      m.picked ?? [],
      locked,
    );
    return reply({ type: 'pick', hover: !!m.hover, seq: m.seq, ...picked });
  }
  if (m.type === 'point' && typeof m.x === 'number' && typeof m.y === 'number') {
    // where the scene under the point stands in the filming camera's space, by the hit a click picks by
    const hit = (await e.ask<Under[]>({ op: 'hit', at: at(typeof m.t === 'number' ? m.t : t), x: m.x, y: m.y })).answer;
    return reply({ type: 'point', seq: m.seq, point: pointUnder(hit) });
  }
  if (m.type === 'hit' && m.region) {
    const r = m.region;
    const path = Array.isArray(m.path) ? m.path : null;
    // the whole box, outside the frame too: a region drawn on the canvas around it picks what lies there
    const inRegion = async (seconds: number) => (await drawnAt(seconds)).filter(({ element, box }) => !locked.includes(element) && picks(box, r, path));
    if (typeof m.t === 'number' && typeof m.to === 'number' && m.to > m.t) {
      // a stretch: every frame of it
      const seen = new Set<string>();
      let first = '';
      for (let f = frameOf(m.t, rate); f <= frameOf(m.to, rate); f++)
        for (const d of await inRegion(secondsOf(f, rate))) {
          first ||= d.scene;
          seen.add(d.element);
        }
      return reply({
        type: 'hit',
        seq: m.seq,
        scene: first,
        layers: [...seen],
        boxes: {},
      });
    }
    const got = await inRegion(typeof m.t === 'number' ? m.t : t);
    return reply({
      type: 'hit',
      seq: m.seq,
      scene: got[0]?.scene ?? '',
      layers: got.map((d) => d.element),
      boxes: Object.fromEntries(got.map((d) => [d.element, d.box])),
    });
  }
  if (m.type === 'values') {
    const wants = m.wants ?? [];
    const got = (
      await e.ask<unknown[]>({
        op: 'values',
        at: at(typeof m.t === 'number' ? m.t : t),
        wants,
      })
    ).answer;
    const values = Object.fromEntries(wants.map(({ id, attr }, i) => [`${id}/${attr}`, got[i] ?? null]));
    return reply({ type: 'values', seq: m.seq, values });
  }
  if (m.type === 'drawn')
    return reply({
      type: 'drawn',
      seq: m.seq,
      drawn: await drawnAt(typeof m.t === 'number' ? m.t : t),
    });
  if (m.type === 'near') {
    const times = timesOf(m);
    const frames = await Promise.all(times.map(drawnAt));
    const near = nearestOver(frames, m.layers ?? [], { w: width, h: height }, m.max);
    return reply({
      type: 'near',
      seq: m.seq,
      near: near.map(({ frame, ...n }) => ({
        ...n,
        scene: frames[frame]!.find((d) => d.element === n.element)!.scene,
        ...(times.length > 1 ? { t: times[frame] } : {}),
      })),
    });
  }
  if (m.type === 'play' && typeof m.t === 'number') {
    const command = ++transport;
    running = true;
    playId = m.playId;
    if (!(await comparison.play(m.t)) || command !== transport || !running) return;
    return e.play(
      frameOf(m.t, rate),
      follow.map((p) => p.layer),
      m.playId,
    );
  }
  if (m.type === 'tune') return tune(m.tune ?? null);
  if (m.type === 'pause') {
    const command = ++transport;
    await stop(e, command);
    if (command === transport) return reply({ type: 'time', t, playId });
  }
}

addEventListener('message', (e) => {
  if (e.source && e.source !== parent) return;
  if (typeof e.data !== 'string' || !e.data.startsWith('{')) return;
  let m: Msg;
  try {
    m = JSON.parse(e.data);
  } catch {
    return;
  }
  handle(m).catch((err) => {
    if (leaving) return;
    reply({
      type: 'error',
      message: String(err?.message ?? err),
      ...(m.type === 'load' ? { seq: m.seq } : {}),
      ...(m.type === 'frame' ? { seq: m.seq, request: m.request } : {}),
    });
  });
});
// The engine starts now, not at the first load: its Wasm is fetched and compiled while the Studio still reads what it
// will ask for (a TSX tab's file is read in full before its load is sent). A start that fails is tried again, and its
// error said, by that load (boot).
void boot();
addEventListener('pagehide', () => {
  if (shown?.package) ready?.marketPage?.('');
});
reply({ type: 'hello', engine: true });
