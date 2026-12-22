// A TSX composition (compositions/<name>.tsx) drawn by MOGA's own engine, moga-gpu, for still, look, preview and render
// (docs/decisions/gpu-engine.md, 1.0 item 1): the renderer of render.ts with its stills and videos of a TSX composition
// taken by the engine; any other target draws through Chromium as before. The engine draws the file as it is: no
// theme. A video's sound is the composition's `<Audio>` elements as the engine places them (moga_format::sounds,
// in `--summary`), mixed by the engine's mixer (ops/sound-mix.ts mixFilm) and encoded by the same encoder and muxer as
// the picture. A scale below 1 draws the frames at that size (`--size`): one draw and one encode, with no ffmpeg pass
// after. Stills are drawn by the project's engine kept running (ops/engine-session.ts), but for a composition with
// `<Html>` layers, drawn here.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { Effect } from 'effect';
import { holdCores, shareOf } from './cores.ts';
import { errorCode } from '../core/error-code.ts';
import { audioCodecOf, audioCodecRefusal, ENCODE_DEFAULTS } from './encode.ts';
import { ENGINE_MEMORY_UPGRADE, engineCommand, engineEncodeArgs, engineMemoryArgs, hasPages } from './engine-render.ts';
import { projectWorking } from './project-working.ts';
import { heardFor, type PlacedSound } from '../core/sound-track.ts';
import { soundReport, type SoundMaster } from '../core/sound-track.ts';
import { RATE, conformSound } from './sound-conform.ts';
import { holdFfmpegSoon, type FfmpegJob } from './ffmpeg.ts';
import { hasSound, mixFilm, muxFilmSound } from './sound-mix.ts';
import type { Target } from './project.ts';
import { RenderError, Renderer, type EngineView, type Still, type StillOptions, type Theme, type VideoOptions, type VideoResult } from './render.ts';
import { componentPixels } from './engine-page.ts';
import { sessionStills } from './engine-session.ts';
import type { Progress } from './render-jobs.ts';
import { tsxTarget } from './tsx-target.ts';
import { sourceFiles } from './engine-preview.ts';

type Ran = { code: number | null; out: string; err: string };
/** moga-gpu with these arguments; with `pages`, the build that draws the composition's `<Html>` layers with CEF,
 * keeping their frames in `project`'s out/baked/pages/. */
const gpu = (args: string[], pages = false, project?: string, signal?: AbortSignal): Promise<Ran> =>
  new Promise((resolve, reject) => {
    signal?.throwIfAborted();
    const run = engineCommand(pages, project);
    const p = spawn(run.bin, [...args, ...run.outside, ...(project ? engineMemoryArgs() : [])], { stdio: ['ignore', 'pipe', 'pipe'], env: run.env });
    const abort = () => {
      p.kill('SIGKILL');
    };
    signal?.addEventListener('abort', abort, { once: true });
    let out = '',
      err = '';
    p.stdout.on('data', (b: Buffer) => (out += b));
    p.stderr.on('data', (b: Buffer) => (err += b));
    p.on('error', (x) => reject(new Error(`moga-gpu (${run.bin}): ${x.message}`)));
    p.on('close', (code) => {
      signal?.removeEventListener('abort', abort);
      if (signal?.aborted) reject(signal.reason);
      else if (code && project && /unknown (argument|option).*--memory-budget/i.test(err)) reject(new Error(ENGINE_MEMORY_UPGRADE));
      else resolve({ code, out, err });
    });
  });
const lastLine = (r: Ran) => (r.err || r.out).trim().split('\n').at(-1) ?? `exit ${r.code}`;

type Format = { width: number; height: number; fps: number; frames: number; pages: boolean; sounds: PlacedSound[]; master: SoundMaster };

/** The file moga-gpu reads a composition from (`--source`): the project's own, or, where what the engine is to draw is
 * not what is on disk (a view of a public link in an older format, moved in memory: ops/engine-preview.ts sourceFiles),
 * a copy of those files in a folder outside the project, laid out as they are, so each import and the moga.json found
 * up from the entry read as they would in the project. Its pictures and sounds still come from the project (`--media`).
 * `done` removes the copy. */
function drawnSource(dir: string, rel: string): { file: string; done: () => void } {
  const file = path.join(dir, rel);
  const { entry, files } = sourceFiles(file);
  const differs = Object.entries(files).some(([f, text]) => fs.readFileSync(f, 'utf8') !== text);
  if (!differs) return { file, done: () => {} };
  const keys = Object.keys(files).map((f) => path.resolve(f));
  let top = path.dirname(keys[0]!);
  while (keys.some((k) => path.relative(top, k).startsWith('..')) && path.dirname(top) !== top) top = path.dirname(top);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-source-'));
  for (const [f, text] of Object.entries(files)) {
    const to = path.join(tmp, path.relative(top, path.resolve(f)));
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.writeFileSync(to, text);
  }
  return { file: path.join(tmp, path.relative(top, path.resolve(entry))), done: () => fs.rmSync(tmp, { recursive: true, force: true }) };
}

/** `fn` with the file moga-gpu reads the composition from (drawnSource), its copy removed after. */
async function fromSource<T>(dir: string, rel: string, fn: (file: string) => Promise<T>): Promise<T> {
  const src = drawnSource(dir, rel);
  try {
    return await fn(src.file);
  } finally {
    src.done();
  }
}

/** The composition's format, as the engine compiles it; an error names what does not compile. */
async function formatOf(file: string, signal?: AbortSignal): Promise<Format> {
  const r = await gpu(['--source', file, '--summary'], false, undefined, signal);
  type Said = {
    composition: {
      width: number;
      height: number;
      fps: number;
      duration: number;
      elements?: { kind?: string }[];
      sounds?: PlacedSound[];
      master?: SoundMaster;
    } | null;
    diagnostics: { message: string }[];
  };
  let said: Said;
  try {
    said = JSON.parse(r.out) as Said;
  } catch {
    throw new Error(`moga-gpu --summary: ${lastLine(r)}`);
  }
  const c = said.composition;
  if (!c) throw new Error(`the engine cannot draw it: ${said.diagnostics.map((d) => d.message).join('; ') || lastLine(r)}`);
  return {
    width: c.width,
    height: c.height,
    fps: c.fps,
    frames: Math.round(c.duration * c.fps),
    pages: hasPages(c.elements),
    sounds: c.sounds ?? [],
    master: c.master ?? {},
  };
}

/** The frames as runs the engine draws in one go: from, to (both in) and the step between them. */
function runsOf(frames: number[]): { from: number; to: number; step: number }[] {
  const sorted = [...new Set(frames)].sort((a, b) => a - b);
  const step = sorted.length > 1 ? sorted[1]! - sorted[0]! : 1;
  if (sorted.every((f, k) => f === sorted[0]! + k * step)) return [{ from: sorted[0]!, to: sorted.at(-1)!, step }];
  return sorted.map((f) => ({ from: f, to: f, step: 1 }));
}

/** PNGs of these frames of a TSX composition, named as the renderer names stills (f00012.png). */
/** The project's working space for moga-gpu (`--working`, ops/project-colour.ts), or nothing for BT.709's. */
function workingArgs(dir: string): string[] {
  const m = projectWorking(dir);
  return m ? ['--working', m.flat().join(',')] : [];
}

/** The display and view the finished frame is drawn through (moga-gpu `--view`), or nothing for MOGA's own output. */
function viewArgs(v: EngineView | undefined): string[] {
  return v ? ['--view', JSON.stringify({ config: v.config, from: v.from, display: v.display, view: v.view })] : [];
}

export function engineStills(
  dir: string,
  rel: string,
  frames: number[],
  o: { theme?: Theme; outDir: string; transparent?: boolean; view?: EngineView },
  signal?: AbortSignal,
): Promise<Still[]> {
  return fromSource(dir, rel, (file) => stillsFrom(file, dir, frames, o, signal));
}

async function stillsFrom(
  file: string,
  dir: string,
  frames: number[],
  o: { theme?: Theme; outDir: string; transparent?: boolean; view?: EngineView },
  signal?: AbortSignal,
): Promise<Still[]> {
  const { fps, pages } = await formatOf(file, signal);
  fs.mkdirSync(o.outDir, { recursive: true });
  const tmp = fs.mkdtempSync(path.join(o.outDir, '.engine-'));
  // the characters a run of frames drew as boxes, said once for the run
  let noGlyph = '';
  const glyphs = new Map<number, string[]>();
  try {
    for (const run of runsOf(frames)) {
      const r = await gpu(
        [
          '--source',
          file,
          '--media',
          dir,
          '--from',
          String(run.from),
          '--to',
          String(run.to),
          '--step',
          String(run.step),
          '--out',
          tmp,
          ...(o.transparent ? ['--no-ground'] : []),
          ...workingArgs(dir),
          ...viewArgs(o.view),
        ],
        pages,
        dir,
        signal,
      );
      if (r.code) throw new Error(`moga-gpu could not draw frames ${run.from}–${run.to}: ${lastLine(r)}`);
      for (const [, frame, note] of r.err.matchAll(/^moga-gpu: frame (\d+): not drawn: (unsupported (?:CBDT|OpenType-SVG) glyph .+)$/gm)) {
        glyphs.set(Number(frame), [...(glyphs.get(Number(frame)) ?? []), note!]);
      }
      for (const ch of /^moga-gpu: no face has (.+): drawn as boxes$/m.exec(r.err)?.[1] ?? '') if (!noGlyph.includes(ch)) noGlyph += ch;
    }
    return frames.map((f) => {
      const drawn = path.join(tmp, `${String(f).padStart(5, '0')}.png`);
      if (!fs.existsSync(drawn)) throw new Error(`moga-gpu drew no frame ${f}`);
      const out = path.join(o.outDir, `f${String(f).padStart(5, '0')}${o.theme ? '-' + o.theme : ''}.png`);
      fs.copyFileSync(drawn, out);
      const unsupportedGlyphs = glyphs.get(f);
      return { frame: f, t: f / fps, file: out, ...(unsupportedGlyphs ? { unsupportedGlyphs } : {}), ...(noGlyph ? { noGlyph } : {}) };
    });
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

/** The bitrates Media Foundation's AAC encoder takes (engine/src/encode/windows.rs aac_bytes). */
const MF_AAC_KBPS = [96, 128, 160, 192];

/** Each sound as long as its file lets it play (a video's own sound, where its file has one). */
const heard = (dir: string, sounds: PlacedSound[]) =>
  heardFor(sounds, async (s) => {
    const file = path.resolve(dir, s.src.replace(/^\//, ''));
    if (!fs.existsSync(file)) throw new Error(`sound ${s.src} not found`);
    // a video's own sound: its file may have none
    if (s.video && !hasSound(file)) return 0;
    return (await conformSound(dir, file)).frames / RATE;
  });

/** A TSX composition's sound as the engine places it (its `<Audio>` elements and its videos' own sound, each heard
 * until its file ends), with its master and frame rate: what export_sound mixes by itself (ops/sound-export.ts). */
export async function engineSoundOf(dir: string, rel: string) {
  const f = await fromSource(dir, rel, (file) => formatOf(file));
  return { sounds: await heard(dir, f.sounds), master: f.master, fps: f.fps, frames: f.frames };
}

/** A video of a TSX composition's range, drawn and encoded by the engine (H.264 or H.265 MP4). */
export function engineVideoOf(dir: string, rel: string, o: VideoOptions, signal?: AbortSignal): Promise<VideoResult> {
  return fromSource(dir, rel, (file) => videoFrom(file, dir, o, signal));
}

async function videoFrom(file: string, dir: string, o: VideoOptions, signal?: AbortSignal): Promise<VideoResult> {
  const t0 = Date.now();
  const f = await formatOf(file, signal);
  const range = o.range ?? { fromFrame: 0, toFrame: f.frames };
  const d = ENCODE_DEFAULTS[o.fast ? 'draft' : 'final'];
  const e = o.encode ?? {};
  const codec = e.codec ?? d.codec;
  if (codec !== 'h264' && codec !== 'h265') throw new Error(`the engine writes H.264 or H.265: ${codec} is not one of them yet`);
  const refused = audioCodecRefusal(e.audioCodec, codec);
  if (refused) throw new Error(refused);
  if (path.extname(o.out).toLowerCase() !== '.mp4') throw new Error('the engine writes MP4: name out <name>.mp4');
  if (o.alpha || o.crop) throw new Error('transparency and crops are not drawn by the engine yet');
  // Drawn at the film's size, not drawn whole and resized after: one draw, one encode (moga-gpu --size). Even sides,
  // as 4:2:0 wants.
  const scale = o.scale ?? 1;
  const size =
    scale === 1
      ? { w: f.width, h: f.height }
      : { w: Math.max(2, Math.round((f.width * scale) / 2) * 2), h: Math.max(2, Math.round((f.height * scale) / 2) * 2) };
  // written beside its name and moved there once whole, as render.ts does
  const partial = path.join(path.dirname(o.out), `.${path.basename(o.out, '.mp4')}.${process.pid}.engine.mp4`);
  const total = range.toFrame - range.fromFrame;
  const kbps = e.audio ?? d.audio;
  fs.mkdirSync(path.dirname(o.out), { recursive: true });
  // The sound is mixed first and handed to the same encoder and muxer as the picture (moga-gpu --sound): AAC by
  // AVAssetWriter, Media Foundation's sink writer or ffmpeg, cut at the film's last frame. No pass after the encode.
  // A film asked for without sound (audioCodec none) gets no track.
  const sounds = audioCodecOf(codec, e) === 'none' ? [] : await heard(dir, f.sounds);
  const mix = sounds.length ? await mixFilm(dir, sounds, range.fromFrame / f.fps, total / f.fps, kbps, f.master) : undefined;
  // a software encoder runs on the export's share of the cores, not libx264's 1.5 a core (ops/cores.ts)
  const cores = holdCores(shareOf());
  // Media Foundation's AAC encoder takes 96, 128, 160 or 192 kbps only: any other rate is not snapped to one of them
  // but encoded by ffmpeg beside the hardware's picture (its video copied, not encoded again)
  const after = mix && process.platform === 'win32' && !MF_AAC_KBPS.includes(kbps);
  let muxer: FfmpegJob | undefined;
  try {
    // taken before the picture is drawn: refused then, it costs nothing, and refused after, the whole film
    if (after) muxer = await holdFfmpegSoon('ffmpeg', signal);
    const r = await gpu(
      [
        '--source',
        file,
        '--media',
        dir,
        '--from',
        String(range.fromFrame),
        '--to',
        String(range.toFrame - 1),
        '--encode',
        partial,
        '--encoder',
        'auto',
        '--threads',
        String(cores.n),
        ...(scale === 1 ? [] : ['--size', `${size.w}x${size.h}`]),
        ...(mix && !after ? ['--sound', mix.file, '--audio-bitrate', String(kbps)] : []),
        ...engineEncodeArgs(e, o.fast),
        ...workingArgs(dir),
        ...viewArgs(o.view),
      ],
      f.pages,
      dir,
      signal,
    );
    // "<out>: 120 frames of 1920×1080 with VideoToolbox H.264 (hardware) in …"
    const m = /: (\d+) frames of \S+ with (.+?) in /.exec(r.out);
    if (r.code || !m) throw new Error(`moga-gpu could not encode: ${lastLine(r)}`);
    if (Number(m[1]) !== total) throw new Error(`moga-gpu wrote ${m[1]} frames, not ${total}`);
    if (after) muxer!.run(() => muxFilmSound(partial, mix.file, kbps));
    const sound = soundReport(mix?.mixed);
    fs.renameSync(partial, o.out);
    o.onFrame?.(total, total);
    return {
      out: o.out,
      width: size.w,
      height: size.h,
      fromFrame: range.fromFrame,
      toFrame: range.toFrame,
      frames: total,
      rendered: total,
      cached: 0,
      seconds: +((Date.now() - t0) / 1000).toFixed(1),
      ...(sound && { sound }),
    };
  } finally {
    cores.release();
    muxer?.release();
    mix?.dispose();
    fs.rmSync(partial, { force: true });
  }
}

const attempt = <A>(f: (signal: AbortSignal) => Promise<A>) =>
  Effect.tryPromise({ try: f, catch: (e) => new RenderError({ ...errorCode(e), message: (e as Error)?.message ?? String(e) }) });

/** The renderer, with a TSX composition's stills and videos drawn by the engine. */
export class EngineRenderer extends Renderer {
  /** A TSX composition's stills drawn by the project's engine kept running (ops/engine-session.ts), at most `width`
   * wide; one with `<Html>` layers by the command line, whose process draws its pages, at its own size. */
  override stillsE(target: Target, frames: number[], o: StillOptions): Effect.Effect<Still[], RenderError> {
    const rel = tsxTarget(this.project.dir, target);
    if (!rel) return super.stillsE(target, frames, o);
    const dir = this.project.dir;
    if (o.componentPage) {
      if (o.view) return Effect.fail(new RenderError({ message: 'a component page is drawn without a display and view: ask for view none' }));
      const src = o.componentPage;
      return Effect.scoped(
        Effect.gen({ self: this }, function* () {
          const browser = yield* attempt(() => this.browser());
          const base = yield* attempt(() => this.stage());
          // The engine picks the page's pixel density after applying the composition's transforms.
          let draw: Awaited<ReturnType<typeof componentPixels>> | undefined;
          const files = yield* sessionStills(dir, rel, frames, o, (w) =>
            Effect.gen(function* () {
              if (!draw) {
                const page = yield* Effect.acquireRelease(
                  attempt(() => browser.newPage({ deviceScaleFactor: w.scale })),
                  (p) => Effect.promise(() => p.close().catch(() => {})),
                );
                draw = yield* attempt(() => componentPixels(page, base, dir, src));
              }
              const paint = draw;
              return yield* attempt(() => paint(w));
            }),
          ).pipe(Effect.mapError((e) => new RenderError({ message: e.message })));
          if (!files) return yield* Effect.fail(new RenderError({ message: 'could not draw component page' }));
          return files;
        }),
      );
    }
    // the kept engine draws MOGA's own output; a display and view is drawn by a run of its own until the engine
    // protocol carries the config (docs/decisions/colour.md#views)
    if (o.view) return attempt((signal) => engineStills(dir, rel, frames, o, signal));
    return sessionStills(dir, rel, frames, o).pipe(
      Effect.mapError((e) => new RenderError({ message: e.message })),
      Effect.flatMap((drawn) => (drawn ? Effect.succeed(drawn) : attempt((signal) => engineStills(dir, rel, frames, o, signal)))),
    );
  }
  override videoE(target: Target, o: VideoOptions): Effect.Effect<VideoResult, RenderError> {
    const rel = tsxTarget(this.project.dir, target);
    return rel ? attempt((signal) => engineVideoOf(this.project.dir, rel, o, signal)) : super.videoE(target, o);
  }
  override videosE(items: { target: Target; options: VideoOptions }[], onFrame?: Progress): Effect.Effect<VideoResult[], RenderError> {
    if (!items.some(({ target }) => tsxTarget(this.project.dir, target))) return super.videosE(items, onFrame);
    // every range is given for a TSX composition (its compiled form is not the renderer's to read)
    return Effect.forEach(items, ({ target, options }) => this.videoE(target, options), { concurrency: 1 });
  }
}
