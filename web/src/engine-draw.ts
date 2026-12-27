// ops/engine-draw.ts in the tab (docs/decisions/web.md, section 10, row 13): every target's stills and videos drawn by MOGA's own engine, its Wasm build (engine/pkg, shipped in the site by web/vite.config.ts wasmPkg), in the
// kernel worker over WebGPU, as the desktop draws them with moga-gpu. Stills are the engine's pixels; a video is the
// engine's planes encoded by WebCodecs (runtime/engine-export.ts exportFilm). The engine reads the project's files where this thread has them (its file system, a long video
// a range at a time), with the stage's faces, the packs' (engine/library/<pack>/fonts.css) and the project's own
// (fonts/fonts.css), as moga-gpu finds them. As on the desktop the file is drawn as written, with no theme; a video's
// sound is its `<Audio>` elements as the engine places them (`sounds`), decoded here and mixed by the engine.
// `<Html>` layers are drawn by the page around this thread with HTML-in-Canvas (pages-host.ts, web.md section 7a), as the
// kernel has no document; where the browser cannot, a film with one is refused, saying so.
import fs from 'node:fs';
import path from 'node:path';
import { Buffer } from 'buffer';
import { fromBase64 } from '../../core/base64.ts';
import { colourTable } from '../../ops/media-ids.ts';
import { ALPHA_CODECS, ENCODE_DEFAULTS, colourRefusal, cropAt, videoExt } from '../../ops/encode.ts';
import { sourceFiles } from '../../ops/engine-preview.ts';
import type { DisplayView } from '../../core/project-colour.ts';
import type { Project, Target } from '../../ops/project.ts';
import { drawnLang, needComposition } from '../../ops/tsx-target.ts';
import { stageStyles, sourceChars, coversSource } from '../../runtime/stage-fonts.ts';
import { colourChanges, configChange, workingChange } from '../../runtime/engine-colours.ts';
import { projectColourBundle, projectWorking } from '../../ops/project-working.ts';
import { load as mediabunny } from '../../runtime/engine-media.ts';
import { exportFilm, mixSound, writesMain10, type FilmColour, type FilmSamples, type SoundMix } from '../../runtime/engine-export.ts';
import { engine as engineBuild } from './engine-build.ts';
import { serveEngine, type DrawPages, type EngineServer, type Meta, type PlayEvent, type ProjectFiles } from '../../runtime/engine-serve.ts';
import { transfersPages, drawsPages, type PagesDrawn } from '../../runtime/engine-pages.ts';
import { baseOf } from './site-base.ts';
import { hasPage, page } from './page-link.ts';
import { tabBehind } from './tab-behind.ts';
import { CANNOT_DRAW_PAGES, drawPagesHere, pagesDoneHere } from './pages-host.ts';
import { ceilingAt, heardFor, soundReport, type PlacedSound, type SoundMaster } from '../../core/sound-track.ts';
import { fileSource } from './media-read.ts';
import { soundSamples } from './denoise-job.ts';
import { exportFile } from './export-file.ts';
import { usedClip } from '../../ops/footage-cache.ts';
import { FRAME_BYTES, RATE, type Conformed } from '../../ops/sound-conform.ts';
import { say } from './words.ts';
import { Renderer, type Progress, type Still, type VideoResult, type Write } from './render.ts';

type VideoItem = Parameters<Renderer['videosE']>[0][number];
type Face = { family: string; weight: number | null; italic: boolean; ranges: [number, number][]; url?: string; base64?: string };

/** The packs' faces (engine/library/<pack>/fonts.css) and the files they name, put in the site by the build. */
const packSheets = import.meta.glob('../../engine/library/*/fonts.css', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
const packFiles = import.meta.glob('../../engine/library/*/*.{woff2,ttf,otf}', { query: '?url', import: 'default', eager: true }) as Record<string, string>;

const URL_SRC = /^(https?|blob|data):/;
let dir = '';
/** A file the engine asks for, in the project it draws: a project path, or a URL as it is. */
const fileOf = (src: string) => path.join(dir, src.replace(/^\.?\//, ''));
const files: ProjectFiles = {
  blob: async (src) => {
    if (URL_SRC.test(src)) return (await fetch(src)).blob();
    return new Blob([new Uint8Array(fs.readFileSync(fileOf(src)) as Uint8Array)]);
  },
  source: (src) => fileSource(fileOf(src)),
};

/** What the engine could not draw in the work now: a clip or picture this browser cannot decode, or an `<Html>` page. */
let unplayable: Extract<PlayEvent, { moga: 'unplayable' }>[] = [];
/** The work now (a still or a video), whose `<Html>` pages the page draws; what went wrong drawing them. */
let work = '';
let pageErrors: string[] = [];
/** The files its pages name that the project does not have: it is drawn without them, and says so. */
const missing = new Set<string>();
const without = () => (missing.size ? { missing: [...missing].sort() } : {});
function heard(e: PlayEvent) {
  // the work it was on fails with the reason, and the next opens another
  if (e.moga === 'lost') {
    engine = null;
    facesAdded.clear();
  }
  if (e.moga !== 'unplayable') return;
  if (e.missing) for (const file of e.missing) missing.add(file);
  else unplayable.push(e);
}
/** Whether the tab is in the background, looked at while its pages are waited for. */
const behind = tabBehind(() => (hasPage() ? page().call<boolean>('pages.hidden') : document.hidden));
/** The page's pages, drawn for this work: by the page around this worker, or here when MOGA runs in the page itself. */
const drawPages: DrawPages = async (pages, budget, shim) => {
  const r = await behind.during(
    hasPage() ? page().call<PagesDrawn>('pages.draw', [work, pages, budget, shim, baseOf(dir)]) : drawPagesHere(work, pages, budget, shim, baseOf(dir)),
  );
  if (r.errors.some((e) => e.error === 'page capture unsupported')) {
    for (const d of r.drawn) d.bitmap.close();
    throw new Error(CANNOT_DRAW_PAGES);
  }
  for (const e of r.errors) pageErrors.push(`${pages.find((p) => p.key === e.key)?.src ?? e.key}: ${e.error}`);
  // a page owed a frame that did not show it in time would leave the frame without it
  for (const p of pages)
    if (p.owed && !r.drawn.some((d) => d.key === p.key) && !r.errors.some((e) => e.key === p.key))
      pageErrors.push(`${p.src}: frame ${p.frame} did not show within ${budget} ms`);
  return r;
};
/** The work's pages let go, once it is over. */
function pagesDone() {
  if (!work) return;
  if (hasPage())
    void page()
      .call('pages.done', [work])
      .catch(() => {});
  else pagesDoneHere(work);
}
/** Whether the page can draw `<Html>` pages here (HTML-in-Canvas). */
const pagesDrawable = () => (hasPage() ? page().call<boolean>('pages.can') : Promise.resolve(drawsPages() || transfersPages()));
let engine: Promise<EngineServer> | null = null;
/** The engine, opened the first time it is needed, headless: frames are only read back. */
function open(): Promise<EngineServer> {
  engine ??= (async () => {
    try {
      const pages = (await pagesDrawable().catch(() => false)) ? 'canvas' : 'none';
      return await serveEngine(undefined, heard, { pages, files, wasm: await engineBuild?.load() }, drawPages);
    } catch (e) {
      const why = (e as Error)?.message ?? String(e);
      if (/WebGPU/.test(why)) throw new Error('this browser cannot draw a TSX composition (it has no WebGPU): use Chrome or Edge, or the desktop app');
      if (/Failed to fetch|import/i.test(why)) throw new Error(`this build of MOGA has no engine to draw TSX with (${why})`);
      throw e;
    }
  })();
  engine.catch(() => (engine = null));
  return engine;
}

/** One work at a time: the engine holds one composition. `waits`: a job that waits for a tab in the background; other
 * work fails with the reason, also while it is behind such a job. */
let queue: Promise<unknown> = Promise.resolve();
function oneAtATime<A>(run: () => Promise<A>, waits = false): Promise<A> {
  let at: 'queued' | 'now' | 'over' = 'queued';
  const why = () => new Error(say('web.tab_behind'));
  const go = async () => {
    if (at === 'over') throw why();
    at = 'now';
    try {
      return await run();
    } finally {
      at = 'over';
      pagesDone();
    }
  };
  const next = queue.then(go, go);
  queue = next.catch(() => {});
  if (waits) return next;
  return behind.orEnd(next, () => {
    // its pages let go, so the frame it waits for ends and the next work has its turn
    if (at === 'now') pagesDone();
    at = 'over';
    return why();
  });
}

const facesAdded = new Set<string>();
/** Adds a sheet's faces that cover any of `chars` (a face with no range always), as moga-gpu's fonts::add_used. */
async function addSheet(e: EngineServer, key: string, css: string, chars: Set<number>, bytesOf: (f: Face) => Promise<Uint8Array | null>) {
  const faces = (await e.ask({ op: 'faces', css })).answer as Face[];
  for (const f of faces) {
    if (!coversSource(f.ranges, chars)) continue;
    const id = `${key}|${f.family}|${f.url ?? f.base64?.length}|${f.weight}|${f.italic}|${f.ranges.join()}`;
    if (facesAdded.has(id)) continue;
    const bytes = f.base64 ? fromBase64(f.base64) : await bytesOf(f);
    if (!bytes) continue;
    await e.ask({ op: 'font', family: f.family, ranges: f.ranges, weight: f.weight ?? undefined, italic: f.italic }, bytes);
    facesAdded.add(id);
  }
}

let stageSheets: Promise<{ href: string; css: string }[]> | null = null;
/** The stage page's stylesheets (runtime/stage.html, as the site serves it), each with its text. */
export function stageCss(): Promise<{ href: string; css: string }[]> {
  stageSheets ??= (async () => {
    const page = new URL('/stage.html', location.origin);
    const html = await (await fetch(page)).text();
    return Promise.all(stageStyles(html, page).map(async (href) => ({ href, css: await (await fetch(href)).text() })));
  })();
  stageSheets.catch(() => (stageSheets = null));
  return stageSheets;
}

const fetchBytes = async (url: string) => {
  const res = await fetch(url);
  return res.ok ? new Uint8Array(await res.arrayBuffer()) : null;
};

/** The faces a source can draw with, in moga-gpu's order: the stage's, the packs', the project's. */
async function addFonts(e: EngineServer, project: string, chars: Set<number>) {
  for (const s of await stageCss()) await addSheet(e, s.href, s.css, chars, (f) => fetchBytes(new URL(f.url!, s.href).href));
  for (const [sheet, css] of Object.entries(packSheets).sort(([a], [b]) => a.localeCompare(b))) {
    const at = path.dirname(sheet);
    await addSheet(e, sheet, css, chars, async (f) => {
      const url = packFiles[`${at}/${f.url!.replace(/^\.\//, '')}`];
      return url ? fetchBytes(url) : null;
    });
  }
  const own = path.join(project, 'fonts', 'fonts.css');
  if (fs.existsSync(own)) {
    const css = fs.readFileSync(own, 'utf8') as string;
    await addSheet(e, own + '@' + fs.statSync(own).mtimeMs, css, chars, async (f) => {
      const file = path.join(project, 'fonts', f.url!);
      return fs.existsSync(file) ? new Uint8Array(fs.readFileSync(file) as Uint8Array) : null;
    });
  }
}

/** What is drawn: the TSX file at `rel` of `sources` (the folder of the project in `project`, or an earlier version's
 * files) with the project's media; in `lang`, a language of the project, or as it is written. */
export type Drawn = { project: string; rel: string; lang?: string; sources?: string };
/** A target as the engine draws it: its TSX file. */
export function drawnOf(project: Project, tg: Target, sources?: string): Drawn {
  return { project: project.dir, rel: needComposition(project.dir, tg.composition), lang: drawnLang(project, tg.lang), sources };
}

/** What the frames leave in: a film's colour, the display and view they are drawn through (ops/colour-views.ts), and the
 * one element they show. */
type Leaves = { colour?: FilmColour; view?: DisplayView; solo?: string };

/** The engine with a composition loaded, its frames leaving as `leaves` says; its meta. */
async function loaded({ project, rel, lang, sources = project }: Drawn, leaves: Leaves = {}): Promise<{ e: EngineServer; meta: Meta }> {
  const e = await open();
  dir = project;
  unplayable = [];
  pageErrors = [];
  missing.clear();
  work = `${project}|${rel}|${Date.now()}`;
  const src = sourceFiles(path.join(sources, rel), undefined, lang);
  const chars = sourceChars(src.files);
  await addFonts(e, project, chars);
  // the config before the files that name its spaces (ocio:<space>), which the engine resolves through it
  const config = configChange(e, await projectColourBundle(project));
  if (config) await e.ask(config.req, config.bytes);
  for (const req of colourChanges(e, colourTable(project))) await e.ask(req);
  const working = workingChange(e, projectWorking(project));
  if (working) await e.ask(working);
  await e.ask({ op: 'deliver', colour: leaves.colour ?? 'sdr' });
  await e.ask({ op: 'view', display: leaves.view?.display ?? null, view: leaves.view?.view ?? null });
  const checked = (await e.ask({ op: 'load', entry: src.entry, files: src.files, ...(lang ? { lang } : {}) })).answer as {
    diagnostics: { severity: string; line: number; column: number; message: string }[];
  };
  const errors = checked.diagnostics.filter((d) => d.severity === 'error');
  if (errors.length) throw new Error(`the engine cannot draw ${rel}: ${errors.map((d) => `${d.line}:${d.column} ${d.message}`).join('; ')}`);
  // said for every work: the engine keeps what it shows from one to the next
  await e.ask({ op: 'shown', solo: leaves.solo ? [leaves.solo] : [], hidden: [] });
  const meta = (await e.ask({ op: 'meta' })).answer as Meta | null;
  if (!meta) throw new Error(`the engine cannot draw ${rel}`);
  return { e, meta };
}

/** Throws if anything the frames show could not be drawn here. */
function drewAll(rel: string) {
  if (pageErrors.length) throw new Error(`${rel}: an <Html> page could not be drawn: ${[...new Set(pageErrors)].join('; ')}`);
  if (!unplayable.length) return;
  const html = unplayable.filter((u) => u.html);
  if (html.length) throw new Error(CANNOT_DRAW_PAGES);
  throw new Error(`this browser cannot decode ${unplayable.map((u) => `${u.src} (${u.error})`).join(', ')}`);
}

/** A frame's pixels as the engine reads them back (RGBA, premultiplied) to a PNG. */
async function png(rgba: Uint8Array, width: number, height: number): Promise<Uint8Array> {
  const px = new Uint8ClampedArray(rgba);
  for (let i = 0; i < px.length; i += 4) {
    const a = px[i + 3]!;
    if (a === 255 || a === 0) continue;
    for (let c = 0; c < 3; c++) px[i + c] = Math.round((px[i + c]! * 255) / a);
  }
  const canvas = new OffscreenCanvas(width, height);
  canvas.getContext('2d')!.putImageData(new ImageData(px, width, height), 0, 0);
  return new Uint8Array(await (await canvas.convertToBlob({ type: 'image/png' })).arrayBuffer());
}

/** PNGs of these frames of a TSX composition, named as the renderer names stills (f00012.png): at its own size, or
 * at most `width` wide, shrunk on the GPU before it is read back (a cover). */
export function engineStills(
  what: Drawn,
  frames: number[],
  o: { outDir: string; width?: number; transparent?: boolean; view?: DisplayView },
): Promise<Still[]> {
  return oneAtATime(async () => {
    const { e, meta } = await loaded(what, { view: o.view });
    fs.mkdirSync(o.outDir, { recursive: true });
    const out: Still[] = [];
    for (const frame of frames) {
      const a = await e.ask({
        op: 'pixels',
        at: { frame, rate: meta.rate },
        ...(o.width ? { width: o.width } : {}),
        ...(o.transparent ? { ground: false } : {}),
      });
      const got = a.answer as { width: number; height: number; error?: string };
      if (got.error || !a.bytes) throw new Error(`the engine could not draw frame ${frame}: ${got.error ?? 'no pixels'}`);
      drewAll(what.rel);
      const file = path.join(o.outDir, `f${String(frame).padStart(5, '0')}.png`);
      fs.writeFileSync(file, Buffer.from(await png(a.bytes, got.width, got.height)));
      out.push({ frame, t: (frame * meta.rate.den) / meta.rate.num, file, ...without() });
    }
    return out;
  });
}

/** Even sides at `scale`, as 4:2:0 wants (the desktop's `--size`, ops/engine-draw.ts). */
const sized = (w: number, h: number, scale: number) =>
  scale === 1 ? { width: w, height: h } : { width: Math.max(2, Math.round((w * scale) / 2) * 2), height: Math.max(2, Math.round((h * scale) / 2) * 2) };

/** A TSX composition's sound as the engine places it, heard until its files end; its master; and its files' samples,
 * each decoded once to browser storage (ops/sound-conform.ts) and read from there as the mixer goes. What a film mixes
 * under its picture and export_sound writes by itself. `done` closes the files. */
async function filmSound(e: EngineServer) {
  const track = (await e.ask({ op: 'sounds' })).answer as { sounds: PlacedSound[]; master?: SoundMaster };
  // the file of each src: a sound whose first effect is a <Denoise> is mixed from its samples with the noise taken out
  // (denoise-job.ts), as the desktop's export mixes it, so each is named by the samples it reads
  const files = new Map<string, Conformed>();
  const placed: PlacedSound[] = [];
  for (const s of track.sounds) {
    const file = fileOf(s.src);
    if (!fs.existsSync(file)) throw new Error(`sound ${s.src} not found`);
    const c = await soundSamples(dir, file, s.effects);
    files.set(c.file, c);
    placed.push({ ...s, src: c.file });
  }
  const sounds = await heardFor(placed, async ({ src }) => files.get(src)!.frames / RATE);
  // opened when first read; said to be in use at every read, so that the disk budget lets go of none while the film goes
  const open = new Map<string, number>();
  const samples: FilmSamples = {
    frames: (src) => files.get(src)!.frames,
    read: (src, from, frames) => {
      usedClip(path.dirname(src));
      let fd = open.get(src);
      if (fd === undefined) open.set(src, (fd = fs.openSync(src, 'r')));
      const bytes = new Uint8Array(frames * FRAME_BYTES);
      const n = fs.readSync(fd, bytes, 0, bytes.length, from * FRAME_BYTES);
      if (n !== bytes.length) throw new Error(`its samples end at frame ${from + Math.floor(n / FRAME_BYTES)} of ${files.get(src)!.frames}`);
      return new Float32Array(bytes.buffer);
    },
  };
  return { sounds, master: track.master, samples, done: () => open.forEach((fd) => fs.closeSync(fd)) };
}

/** The sound of frames [fromFrame, toFrame) of a TSX composition mixed by the engine through its master, as a film
 * mixes it (export_sound, web/src/sound-export.ts): `write` is given the mix to read through (null when nothing sounds
 * there). `kbps`: a lossy file's bitrate, which lowers the master's ceiling as a film's does. */
export function engineSound<A>(
  what: Drawn,
  range: { fromFrame: number; toFrame: number },
  kbps: number | undefined,
  write: (mix: SoundMix | null, fps: number) => Promise<A>,
): Promise<A> {
  return oneAtATime(async () => {
    const { e, meta } = await loaded(what);
    const { sounds, master, samples, done } = await filmSound(e);
    const fps = meta.rate.num / meta.rate.den;
    const m = kbps === undefined || master?.truePeak === undefined ? master : { ...master, truePeak: ceilingAt(master.truePeak, kbps) };
    const mix = sounds.length ? await mixSound(sounds, samples, range.fromFrame / fps, (range.toFrame - range.fromFrame) / fps, m) : null;
    try {
      return await write(mix, fps);
    } finally {
      mix?.free();
      done();
    }
  }, true);
}

/** A video of a TSX composition's range, drawn by the engine and encoded by this browser (an MP4 in H.264 or H.265, or a
 * WebM in VP9, which can be transparent).
 * With `onFrame` somebody follows it: it waits for a tab in the background, and says so. */
export async function engineVideo(what: Drawn, o: VideoItem['options'], write: Write, signal?: AbortSignal, onFrame?: Progress): Promise<VideoResult> {
  let drawn = 0;
  const total = o.range.toFrame - o.range.fromFrame;
  let mine = false;
  const stop = behind.listen(() => onFrame?.(drawn, total, undefined, 'background'));
  // stopped while it waits for a page: the page is let go, as no frame comes from it
  const stopped = () => mine && pagesDone();
  signal?.addEventListener('abort', stopped, { once: true });
  try {
    return await oneAtATime(film, !!onFrame);
  } finally {
    stop();
    signal?.removeEventListener('abort', stopped);
  }
  async function film(): Promise<VideoResult> {
    mine = true;
    const t0 = performance.now();
    const d = ENCODE_DEFAULTS[o.fast ? 'draft' : 'final'];
    const e0 = o.encode ?? {};
    const codec = e0.codec ?? d.codec;
    if (codec === 'prores') throw new Error(say('web.export_no_prores'));
    const ext = `.${videoExt(codec)}`;
    if (path.extname(o.out).toLowerCase() !== ext) throw new Error(`a ${codec} video is a ${ext} file: name out <name>${ext}`);
    if (o.alpha && !ALPHA_CODECS.includes(codec)) throw new Error(`${codec} keeps no transparency: use vp9`);
    const colour = e0.colour ?? 'sdr';
    const refused = colourRefusal(colour, codec, !!o.alpha);
    if (refused) throw new Error(refused);
    const { e, meta } = await loaded(what, { colour, view: o.view, solo: o.solo });
    const range = o.range;
    const size = sized(meta.width, meta.height, o.scale ?? 1);
    const crop = o.crop && cropAt(o.crop, o.scale ?? 1, { w: size.width, h: size.height });
    const { canEncodeVideo } = await mediabunny();
    if (codec === 'vp9' && !(await canEncodeVideo('vp9', crop ? { width: crop.w, height: crop.h } : size))) throw new Error(say('web.export_no_vp9'));
    if (codec === 'h265' && !(await canEncodeVideo('hevc', size))) throw new Error(say('web.export_no_h265'));
    // HDR is 10-bit H.265, which few browsers write, and some say they do
    if ((colour === 'pq' || colour === 'hlg') && !(crop ? await writesMain10(crop.w, crop.h) : await writesMain10(size.width, size.height)))
      throw new Error(say('web.export_no_colour'));
    // a film asked for without sound (audioCodec none) gets no track, nor does one element by itself
    const track = e0.audioCodec === 'none' || o.solo ? null : await filmSound(e);
    const film = await exportFile(
      o.out,
      (put) =>
        exportFilm(e.ask, {
          write: put,
          codec,
          colour,
          alpha: o.alpha,
          crop,
          rate: meta.rate,
          from: range.fromFrame,
          to: range.toFrame,
          crf: e0.bitrate ? undefined : (e0.crf ?? d.crf),
          bitrate: e0.bitrate ? Math.round(e0.bitrate * 1000) : undefined,
          keyframe: e0.keyframe ?? d.keyframe,
          size,
          sounds: track?.sounds,
          master: track?.master,
          samples: track?.samples,
          audioBitrate: (e0.audio ?? d.audio) * 1000,
          signal,
          onProgress: (n, total) => {
            drewAll(what.rel);
            drawn = n;
            onFrame?.(n, total);
          },
        }),
      write,
    ).finally(() => track?.done());
    drewAll(what.rel);
    return {
      out: o.out,
      width: film.width,
      height: film.height,
      fromFrame: range.fromFrame,
      toFrame: range.toFrame,
      frames: film.frames,
      rendered: film.frames,
      cached: 0,
      seconds: +((performance.now() - t0) / 1000).toFixed(1),
      ...without(),
      ...(film.sound && { sound: soundReport(film.sound) }),
    };
  }
}

/** The tab's renderer: stills and videos drawn by the engine. */
export class EngineRenderer extends Renderer {
  override async stills(
    target: Target,
    frames: number[],
    o: { outDir: string; scale?: number; width?: number; transparent?: boolean; view?: DisplayView; sources?: string },
  ): Promise<Still[]> {
    return engineStills(drawnOf(this.project, target, o.sources), frames, o);
  }
  override async film(it: VideoItem, write: Write, signal?: AbortSignal, onFrame?: Progress): Promise<VideoResult> {
    return engineVideo(drawnOf(this.project, it.target), it.options, write, signal, onFrame);
  }
}
