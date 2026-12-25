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
import { Effect } from 'effect';
import { holdCores, shareOf } from './cores.ts';
import { errorCode } from '../core/error-code.ts';
import { ALPHA_CODECS, audioCodecOf, audioCodecRefusal, ENCODE_DEFAULTS, videoExt, type Crop } from './encode.ts';
import { runEngine, type Ran } from './engine-run.ts';
import { ENGINE_MEMORY_UPGRADE, engineCommand, engineEncodeArgs, engineMemoryArgs, hasPages } from './engine-render.ts';
import { projectWorking } from './project-working.ts';
import { heardFor, type PlacedSound } from '../core/sound-track.ts';
import { soundReport, type SoundMaster } from '../core/sound-track.ts';
import { RATE, conformSound } from './sound-conform.ts';
import { holdFfmpegSoon, type FfmpegJob } from './ffmpeg.ts';
import { hasSound, mixFilm, muxFilmSound } from './sound-mix.ts';
import type { Target } from './project.ts';
import { RenderError, Renderer, type EngineView, type Still, type StillOptions, type Theme, type VideoOptions, type VideoResult } from './render.ts';
import { srcFile } from './media-ids.ts';
import { sessionStills } from './engine-session.ts';
import { drawnLang, tsxTarget } from './tsx-target.ts';
import { sourceFiles } from './engine-preview.ts';

/** moga-gpu with these arguments; with `pages`, the build that draws the composition's `<Html>` layers with CEF,
 * keeping their frames in `project`'s out/baked/pages/. */
const gpu = async (args: string[], pages = false, project?: string, signal?: AbortSignal, onFrame?: (done: number) => void): Promise<Ran> => {
  const run = engineCommand(pages, project);
  const r = await runEngine(run.bin, [...args, ...run.outside, ...(project ? engineMemoryArgs() : [])], run.env, signal, onFrame);
  if (r.code && project && /unknown (argument|option).*--memory-budget/i.test(r.err)) throw new Error(ENGINE_MEMORY_UPGRADE);
  return r;
};
const lastLine = (r: Ran) => (r.err || r.out).trim().split('\n').at(-1) ?? `exit ${r.code}`;

type Format = { width: number; height: number; fps: number; frames: number; pages: boolean; sounds: PlacedSound[]; master: SoundMaster };

/** The language a source's words are drawn in (moga-gpu `--lang`), or nothing for the one it is written in. */
const langArgs = (lang: string | undefined): string[] => (lang ? ['--lang', lang] : []);

/** The file moga-gpu reads a composition from (`--source`): the project's own, or, where what the engine is to draw is
 * not what is on disk (a view of a public link in an older format, moved in memory: ops/engine-preview.ts sourceFiles),
 * a copy of those files in a folder outside the project, laid out as they are, so each import and the moga.json found
 * up from the entry read as they would in the project. Its pictures and sounds still come from the project (`--media`).
 * `done` removes the copy. */
function drawnSource(dir: string, rel: string, lang?: string): { file: string; done: () => void } {
  const file = path.join(dir, rel);
  const { entry, files } = sourceFiles(file, undefined, lang);
  const differs = Object.entries(files).some(([f, text]) => !fs.existsSync(f) || fs.readFileSync(f, 'utf8') !== text);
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
async function fromSource<T>(dir: string, rel: string, lang: string | undefined, fn: (file: string) => Promise<T>): Promise<T> {
  const src = drawnSource(dir, rel, lang);
  try {
    return await fn(src.file);
  } finally {
    src.done();
  }
}

/** The composition's format, as the engine compiles it; an error names what does not compile. */
async function formatOf(file: string, signal?: AbortSignal, lang?: string): Promise<Format> {
  const r = await gpu(['--source', file, '--summary', ...langArgs(lang)], false, undefined, signal);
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

/** The project's working space for moga-gpu (`--working`, ops/project-colour.ts), or nothing for BT.709's. */
function workingArgs(dir: string): string[] {
  const m = projectWorking(dir);
  return m ? ['--working', m.flat().join(',')] : [];
}

/** The display and view the finished frame is drawn through (moga-gpu `--view`), or nothing for MOGA's own output. */
function viewArgs(v: EngineView | undefined): string[] {
  return v ? ['--view', JSON.stringify({ config: v.config, from: v.from, display: v.display, view: v.view })] : [];
}

/** PNGs of these frames of a TSX composition, named as the renderer names stills (f00012.png), drawn by one engine: with
 * `<Html>` layers, one start of CEF however the frames are spread. */
export function engineStills(
  dir: string,
  rel: string,
  frames: number[],
  o: { theme?: Theme; outDir: string; transparent?: boolean; view?: EngineView; lang?: string; sources?: string },
  signal?: AbortSignal,
): Promise<Still[]> {
  return fromSource(o.sources ?? dir, rel, o.lang, (file) => stillsFrom(file, dir, frames, o, signal));
}

async function stillsFrom(
  file: string,
  dir: string,
  frames: number[],
  o: { theme?: Theme; outDir: string; transparent?: boolean; view?: EngineView; lang?: string },
  signal?: AbortSignal,
): Promise<Still[]> {
  const { fps, pages } = await formatOf(file, signal, o.lang);
  if (!frames.length) return []; // nothing to draw, as a session answers it
  fs.mkdirSync(o.outDir, { recursive: true });
  const tmp = fs.mkdtempSync(path.join(o.outDir, '.engine-'));
  const glyphs = new Map<number, string[]>();
  try {
    const r = await gpu(
      [
        '--source',
        file,
        '--media',
        dir,
        '--at',
        frames.join(','),
        '--out',
        tmp,
        ...langArgs(o.lang),
        ...(o.transparent ? ['--no-ground'] : []),
        ...workingArgs(dir),
        ...viewArgs(o.view),
      ],
      pages,
      dir,
      signal,
    );
    if (r.code) throw new Error(`moga-gpu could not draw frames ${frames.join(', ')}: ${lastLine(r)}`);
    for (const [, frame, note] of r.err.matchAll(/^moga-gpu: frame (\d+): not drawn: (unsupported (?:CBDT|OpenType-SVG) glyph .+)$/gm)) {
      glyphs.set(Number(frame), [...(glyphs.get(Number(frame)) ?? []), note!]);
    }
    // the characters drawn as boxes, said once for the run
    const noGlyph = /^moga-gpu: no face has (.+): drawn as boxes$/m.exec(r.err)?.[1];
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

/** A part of the film in the pixels it is drawn at, grown to even ones: nothing of it is cut, and 4:2:0 keeps its
 * colours in place. */
function cropAt(c: Crop, scale: number, size: { w: number; h: number }): Crop {
  const down = (n: number, max: number) => Math.min(max - 2, Math.max(0, Math.floor((n * scale) / 2) * 2));
  const up = (n: number, max: number) => Math.min(max, Math.ceil((n * scale) / 2) * 2);
  const [x, y] = [down(c.x, size.w), down(c.y, size.h)];
  return { x, y, w: Math.max(2, up(c.x + c.w, size.w) - x), h: Math.max(2, up(c.y + c.h, size.h) - y) };
}

/** The bitrates Media Foundation's AAC encoder takes (engine/src/encode/windows.rs aac_bytes). */
const MF_AAC_KBPS = [96, 128, 160, 192];

/** Each sound as long as its file lets it play (a video's own sound, where its file has one). */
const heard = (dir: string, sounds: PlacedSound[], signal?: AbortSignal) =>
  heardFor(sounds, async (s) => {
    const file = srcFile(dir, s.src);
    if (!fs.existsSync(file)) throw new Error(`sound ${s.src} not found`);
    // a video's own sound: its file may have none
    if (s.video && !hasSound(file)) return 0;
    return (await conformSound(dir, file, signal)).frames / RATE;
  });

/** A TSX composition's sound as the engine places it (its `<Audio>` elements and its videos' own sound, each heard
 * until its file ends), with its master and frame rate: what export_sound mixes by itself (ops/sound-export.ts). */
export async function engineSoundOf(dir: string, rel: string) {
  const f = await fromSource(dir, rel, undefined, (file) => formatOf(file));
  return { sounds: await heard(dir, f.sounds), master: f.master, fps: f.fps, frames: f.frames };
}

/** A video of a TSX composition's range, drawn and encoded by the engine: an H.264 or H.265 MP4, a VP9 WebM or a
 * ProRes .mov, the last two with the film's transparency when `alpha` asks for it. */
export function engineVideoOf(dir: string, rel: string, o: VideoOptions & { lang?: string }, signal?: AbortSignal): Promise<VideoResult> {
  return fromSource(dir, rel, o.lang, (file) => videoFrom(file, dir, o, signal));
}

async function videoFrom(file: string, dir: string, o: VideoOptions & { lang?: string }, signal?: AbortSignal): Promise<VideoResult> {
  const t0 = Date.now();
  const f = await formatOf(file, signal, o.lang);
  const range = o.range ?? { fromFrame: 0, toFrame: f.frames };
  const d = ENCODE_DEFAULTS[o.fast ? 'draft' : 'final'];
  const e = o.encode ?? {};
  const codec = e.codec ?? d.codec;
  const refused = audioCodecRefusal(e.audioCodec, codec);
  if (refused) throw new Error(refused);
  const ext = `.${videoExt(codec)}`;
  if (path.extname(o.out).toLowerCase() !== ext) throw new Error(`a ${codec} video is a ${ext} file: name out <name>${ext}`);
  if (o.alpha && !ALPHA_CODECS.includes(codec)) throw new Error(`${codec} keeps no transparency: use ${ALPHA_CODECS.join(' or ')}`);
  // Drawn at the film's size, not drawn whole and resized after: one draw, one encode (moga-gpu --size). Even sides,
  // as 4:2:0 wants.
  const scale = o.scale ?? 1;
  const size =
    scale === 1
      ? { w: f.width, h: f.height }
      : { w: Math.max(2, Math.round((f.width * scale) / 2) * 2), h: Math.max(2, Math.round((f.height * scale) / 2) * 2) };
  const crop = o.crop && cropAt(o.crop, scale, size);
  // written beside its name and moved there once whole, as render.ts does
  const partial = path.join(path.dirname(o.out), `.${path.basename(o.out, ext)}.${process.pid}.engine${ext}`);
  const total = range.toFrame - range.fromFrame;
  const kbps = e.audio ?? d.audio;
  fs.mkdirSync(path.dirname(o.out), { recursive: true });
  // The sound is mixed first and handed to the same encoder and muxer as the picture (moga-gpu --sound): AAC by
  // AVAssetWriter, Media Foundation's sink writer or ffmpeg, cut at the film's last frame. No pass after the encode.
  // A film asked for without sound (audioCodec none) gets no track, nor does one element by itself.
  const audio = audioCodecOf(codec, e);
  const sounds = audio === 'none' || o.solo ? [] : await heard(dir, f.sounds, signal);
  const mix = sounds.length ? await mixFilm(dir, sounds, range.fromFrame / f.fps, total / f.fps, kbps, f.master) : undefined;
  // a software encoder runs on the export's share of the cores, not libx264's 1.5 a core (ops/cores.ts)
  const cores = holdCores(shareOf());
  // Media Foundation's AAC encoder takes 96, 128, 160 or 192 kbps only: any other rate is not snapped to one of them
  // but encoded by ffmpeg beside the hardware's picture (its video copied, not encoded again)
  const byMf = process.platform === 'win32' && (codec === 'h264' || codec === 'h265');
  // The engine's encoders write AAC beside ProRes: PCM is put there after, the picture copied
  const after = mix && (audio === 'pcm' || (byMf && !MF_AAC_KBPS.includes(kbps)));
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
        ...langArgs(o.lang),
        ...engineEncodeArgs(e, o.fast),
        ...(o.alpha ? ['--no-ground', '--alpha'] : []),
        ...(o.solo ? ['--solo', o.solo] : []),
        ...(crop ? ['--crop', [crop.x, crop.y, crop.w, crop.h].join(',')] : []),
        ...workingArgs(dir),
        ...viewArgs(o.view),
      ],
      f.pages,
      dir,
      signal,
      (done) => o.onFrame?.(done, total),
    );
    // "<out>: 120 frames of 1920×1080 with VideoToolbox H.264 (hardware) in …"
    const m = /: (\d+) frames of \S+ with (.+?) in /.exec(r.out);
    if (r.code || !m) throw new Error(`moga-gpu could not encode: ${lastLine(r)}`);
    if (Number(m[1]) !== total) throw new Error(`moga-gpu wrote ${m[1]} frames, not ${total}`);
    if (after) muxer!.run(() => muxFilmSound(partial, mix.file, kbps, total / f.fps, audio === 'pcm' ? 'pcm' : 'aac'));
    const sound = soundReport(mix?.mixed);
    fs.renameSync(partial, o.out);
    o.onFrame?.(total, total);
    return {
      out: o.out,
      width: crop?.w ?? size.w,
      height: crop?.h ?? size.h,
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

/** `f` as part of a job. Cancelled, it is over once `f` is: the engine it ran is gone and its unfinished file removed, so
 * the next render of that file, whose unfinished file has the same name, does not lose it to this one's clean-up. */
const attempt = <A>(f: (signal: AbortSignal) => Promise<A>) =>
  Effect.callback<A, RenderError>((resume, signal) => {
    const over = (async () => f(signal))().then(
      (a) => resume(Effect.succeed(a)),
      (e) => resume(Effect.fail(new RenderError({ ...errorCode(e), message: (e as Error)?.message ?? String(e) }))),
    );
    return Effect.promise(() => over);
  });

/** The renderer, with a TSX composition's stills and videos drawn by the engine. */
export class EngineRenderer extends Renderer {
  /** A TSX composition's stills drawn by the project's engine kept running (ops/engine-session.ts), at most `width`
   * wide; one with `<Html>` layers by the command line, whose process draws its pages, at its own size. */
  override stillsE(target: Target, frames: number[], o: StillOptions): Effect.Effect<Still[], RenderError> {
    const rel = tsxTarget(this.project.dir, target);
    if (!rel) return super.stillsE(target, frames, o);
    const dir = this.project.dir;
    let lang: string | undefined;
    try {
      lang = drawnLang(this.project, target.lang);
    } catch (e) {
      return Effect.fail(new RenderError({ message: (e as Error).message }));
    }
    const drawn = { ...o, lang };
    return sessionStills(dir, rel, frames, drawn).pipe(
      Effect.mapError((e) => new RenderError({ message: e.message })),
      Effect.flatMap((files) => (files ? Effect.succeed(files) : attempt((signal) => engineStills(dir, rel, frames, drawn, signal)))),
    );
  }
  override videoE(target: Target, o: VideoOptions): Effect.Effect<VideoResult, RenderError> {
    const rel = tsxTarget(this.project.dir, target);
    return rel
      ? attempt((signal) => engineVideoOf(this.project.dir, rel, { ...o, lang: drawnLang(this.project, target.lang) }, signal))
      : super.videoE(target, o);
  }
}
