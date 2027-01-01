// A TSX composition (compositions/<name>.tsx) drawn by MOGA's own engine, moga-gpu, for still, look, preview and render
// (docs/decisions/gpu-engine.md, 1.0 item 1): the renderer of render.ts with its stills and videos of a TSX composition
// taken by the engine. The engine draws the file as it is: no
// theme. A video's sound is the composition's `<Audio>` elements as the engine places them (moga_format::sounds,
// in `--summary`), mixed by the engine's mixer and put beside the finished picture (ops/sound-mix.ts muxFilmSound), which
// is copied, not encoded again. A scale below 1 draws the frames at that size (`--size`): one draw and one encode. Stills are drawn by the project's engine kept running (ops/engine-session.ts), but for a composition with
// `<Html>` layers, drawn here.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Effect } from 'effect';
import { downloadsCef, ensureCef } from './cef.ts';
import { holdCores, shareOf } from './cores.ts';
import { errorCode } from '../core/error-code.ts';
import { log } from '../core/log.ts';
import { ALPHA_CODECS, audioCodecOf, audioCodecRefusal, cropAt, ENCODE_DEFAULTS, videoExt } from './encode.ts';
import { runEngine, type Heard, type Ran } from './engine-run.ts';
import { ENGINE_MEMORY_UPGRADE, engineBinary, engineCommand, engineEncodeArgs, engineMemoryArgs, hasPages } from './engine-render.ts';
import { projectWorking } from './project-working.ts';
import { heardFor, type PlacedSound } from '../core/sound-track.ts';
import { soundReport, type SoundMaster } from '../core/sound-track.ts';
import { RATE, conformSound } from './sound-conform.ts';
import { holdFfmpegSoon, type FfmpegJob } from './ffmpeg.ts';
import { encodeFilmSound, hasSound, joinFilm, mixFilm, SOUND_FILE } from './sound-mix.ts';
import {
  changed,
  concatList,
  dropExport,
  ExportRun,
  flush,
  freeAt,
  missing,
  restOf,
  runId,
  sourceDigest,
  stamp,
  unfinishedExports,
  type KeptSound,
  type Run,
} from './export-run.ts';
import { coloursOf, goesOn, mediaOf, noRoom, otherEncoder, sourcesOf } from './export-inputs.ts';
import { renameWhenFree } from './write-atomic.ts';
import type { Target } from './project.ts';
import { RenderError, Renderer, type EngineView, type Still, type StillOptions, type VideoOptions, type VideoResult } from './render.ts';
import { srcFile } from './media-ids.ts';
import { sessionStills } from './engine-session.ts';
import { drawnLang, needComposition } from './tsx-target.ts';

/** moga-gpu with these arguments; with `pages`, the build that draws the composition's `<Html>` layers with CEF,
 * keeping their frames in `project`'s out/baked/pages/. */
const gpu = async (args: string[], pages = false, project?: string, signal?: AbortSignal, on?: Heard): Promise<Ran> => {
  if (pages && downloadsCef()) await ensureCef();
  const run = engineCommand(pages, project);
  const r = await runEngine(run.bin, [...args, ...run.outside, ...(project ? engineMemoryArgs() : [])], run.env, signal, on);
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
  const { entry, files, root } = sourcesOf(dir, rel, lang);
  const differs = Object.entries(files).some(([f, text]) => !fs.existsSync(f) || fs.readFileSync(f, 'utf8') !== text);
  if (!differs) return { file: path.join(dir, rel), done: () => {} };
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-source-'));
  for (const [f, text] of Object.entries(files)) {
    const to = path.join(tmp, path.relative(root, path.resolve(f)));
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.writeFileSync(to, text);
  }
  return {
    file: path.join(tmp, path.relative(root, path.resolve(entry))),
    done: () => fs.rmSync(tmp, { recursive: true, force: true }),
  };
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
  o: { outDir: string; transparent?: boolean; view?: EngineView; lang?: string; sources?: string },
  signal?: AbortSignal,
): Promise<Still[]> {
  return fromSource(o.sources ?? dir, rel, o.lang, (file) => stillsFrom(file, dir, frames, o, signal));
}

async function stillsFrom(
  file: string,
  dir: string,
  frames: number[],
  o: { outDir: string; transparent?: boolean; view?: EngineView; lang?: string },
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
      const out = path.join(o.outDir, `f${String(f).padStart(5, '0')}.png`);
      fs.copyFileSync(drawn, out);
      const unsupportedGlyphs = glyphs.get(f);
      return { frame: f, t: f / fps, file: out, ...(unsupportedGlyphs ? { unsupportedGlyphs } : {}), ...(noGlyph ? { noGlyph } : {}) };
    });
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

/** Each sound as long as its file lets it play (a video's own sound, where its file has one). */
const heard = (dir: string, sounds: PlacedSound[], signal?: AbortSignal) =>
  heardFor(sounds, async (s) => {
    const file = srcFile(dir, s.src);
    if (!fs.existsSync(file)) throw new Error(`sound ${s.src} not found`);
    // a video's own sound: its file may have none
    if (s.video && !(await hasSound(file))) return 0;
    return (await conformSound(dir, file, signal)).frames / RATE;
  });

/** A TSX composition's sound as the engine places it (its `<Audio>` elements and its videos' own sound, each heard
 * until its file ends), with its master and frame rate: what export_sound mixes by itself (ops/sound-export.ts). */
export async function engineSoundOf(dir: string, rel: string) {
  const f = await fromSource(dir, rel, undefined, (file) => formatOf(file));
  return { sounds: await heard(dir, f.sounds), master: f.master, fps: f.fps, frames: f.frames };
}

/** The engine that draws, as a run remembers it: another build may draw a frame another way. */
const engineIs = (bin: string) => {
  const { size, mtimeMs } = stamp(bin);
  return `${size}-${mtimeMs}`;
};

/** A video of a TSX composition's range, drawn and encoded by the engine: an H.264 or H.265 MP4, a VP9 WebM or a
 * ProRes .mov, the last two with the film's transparency when `alpha` asks for it. It is made in parts that are kept
 * when it is cut off (ops/export-run.ts); the same export asked for again (`kept`) makes only what is missing, from the
 * sources it began with. */
export async function engineVideoOf(dir: string, rel: string, o: VideoOptions & { lang?: string }, signal?: AbortSignal): Promise<VideoResult> {
  const codec = o.encode?.codec ?? ENCODE_DEFAULTS[o.fast ? 'draft' : 'final'].codec;
  const refused = audioCodecRefusal(o.encode?.audioCodec, codec);
  if (refused) throw new Error(refused);
  const ext = `.${videoExt(codec)}`;
  if (path.extname(o.out).toLowerCase() !== ext) throw new Error(`a ${codec} video is a ${ext} file: name out <name>${ext}`);
  if (o.alpha && !ALPHA_CODECS.includes(codec)) throw new Error(`${codec} keeps no transparency: use ${ALPHA_CODECS.join(' or ')}`);
  const { onFrame, kept, lang, ...options } = o;
  fs.mkdirSync(path.dirname(o.out), { recursive: true });
  const run = kept ? ExportRun.hold(runId(o.out, lang, kept.input), o.out) : ExportRun.own(o.out);
  try {
    const found = kept && kept.unfinished !== 'restart' && run.parts().length ? run.read() : undefined;
    const sources = sourcesOf(dir, rel, lang);
    const source = sourceDigest(sources);
    if (found)
      goesOn(found, {
        source,
        colours: coloursOf(
          dir,
          found.media.map((m) => m.file),
        ),
        asItWas: kept!.unfinished === 'continue',
        media: changed(found.media),
        engine: engineIs(engineBinary()),
      });
    let plan = found;
    if (!plan) {
      // the composition is compiled before anything of an earlier run is let go
      const files = await mediaOf(dir, rel, o);
      const media = files.map(stamp);
      const engine = engineIs(engineBinary());
      plan = run.begin(
        {
          project: dir,
          rel,
          ...(lang && { lang }),
          input: kept?.input,
          options,
          source,
          media,
          colours: coloursOf(dir, files),
          engine,
        },
        sources,
      );
    }
    return await makeVideo(run, plan, { onFrame, seconds: kept?.seconds }, signal);
  } catch (e) {
    const parts = kept ? run.parts() : [];
    if (!parts.length) run.clear();
    else if (!signal?.aborted && e instanceof Error && !errorCode(e)?.code) e.message += `. What is done is kept: render it again to go on from there`;
    throw e;
  } finally {
    run.release();
  }
}

/** Makes what an export is missing, joins it and puts the video in its place. */
async function makeVideo(
  run: ExportRun,
  plan: Run,
  { onFrame, seconds }: { onFrame?: VideoOptions['onFrame']; seconds?: number },
  signal?: AbortSignal,
): Promise<VideoResult> {
  const t0 = Date.now();
  const { project: dir, options: o, lang } = plan;
  const { fromFrame, toFrame } = o.range;
  const total = toFrame - fromFrame;
  const file = path.join(run.dir, plan.entry);
  const f = await formatOf(file, signal, lang);
  const d = ENCODE_DEFAULTS[o.fast ? 'draft' : 'final'];
  const e = o.encode ?? {};
  const codec = e.codec ?? d.codec;
  // Drawn at the film's size, not drawn whole and resized after: one draw, one encode (moga-gpu --size). Even sides,
  // as 4:2:0 wants.
  const scale = o.scale ?? 1;
  const size =
    scale === 1
      ? { w: f.width, h: f.height }
      : { w: Math.max(2, Math.round((f.width * scale) / 2) * 2), h: Math.max(2, Math.round((f.height * scale) / 2) * 2) };
  const crop = o.crop && cropAt(o.crop, scale, size);
  run.tidy();
  const before = run.parts();
  const had = before.reduce((n, p) => n + p.to - p.from, 0);
  const kbps = e.audio ?? d.audio;
  // The sound's samples are ready before a frame is drawn. A film asked for without sound (audioCodec none) gets no
  // track, nor does one element by itself.
  const audio = audioCodecOf(codec, e);
  let sound: KeptSound | undefined = audio === 'none' || o.solo || !f.sounds.length ? {} : run.sound();
  const mix = sound ? undefined : await mixFilm(dir, await heard(dir, f.sounds, signal), fromFrame / f.fps, total / f.fps, kbps, f.master);
  // a software encoder runs on the export's share of the cores, not libx264's 1.5 a core (ops/cores.ts)
  const cores = holdCores(shareOf());
  let ffmpegs: FfmpegJob | undefined;
  let encoder: string | undefined;
  // the picture and the sound are made beside each other: when one fails, or there is no room, the other stops
  const stop = new AbortController();
  const both = signal ? AbortSignal.any([signal, stop.signal]) : stop.signal;
  const stopping = <T>(work: Promise<T>) =>
    work.catch((x: unknown) => {
      stop.abort(x);
      throw x;
    });

  const draw = async () => {
    let done = had;
    let made = before[0]?.made;
    for (const [from, to] of missing(before, fromFrame, toFrame)) {
      const r = await gpu(
        [
          '--source',
          file,
          '--media',
          dir,
          '--settings',
          path.join(run.dir, plan.root),
          '--from',
          String(from),
          '--to',
          String(to - 1),
          '--segments',
          run.dir,
          ...(made ? ['--segments-by', made] : []),
          ...(seconds === undefined ? [] : ['--segment-seconds', String(seconds)]),
          '--encoder',
          'auto',
          '--threads',
          String(cores.n),
          ...(scale === 1 ? [] : ['--size', `${size.w}x${size.h}`]),
          ...langArgs(lang),
          ...engineEncodeArgs(e, o.fast),
          ...(o.alpha ? ['--no-ground', '--alpha'] : []),
          ...(o.solo ? ['--solo', o.solo] : []),
          ...(crop ? ['--crop', [crop.x, crop.y, crop.w, crop.h].join(',')] : []),
          ...workingArgs(path.join(run.dir, plan.root)),
          ...viewArgs(o.view),
        ],
        f.pages,
        dir,
        both,
        { frame: (n) => onFrame?.(done + n, total), segment: () => room() },
      );
      // "<dir>: 120 frames of 1920×1080 with VideoToolbox H.264 (hardware) in …"
      const m = /: (\d+) frames of \S+ with (.+?) in /.exec(r.out);
      if (r.code && /segments made by another encoder/.test(r.err)) throw otherEncoder(lastLine(r));
      if (r.code || !m) throw new Error(`moga-gpu could not encode: ${lastLine(r)}`);
      if (Number(m[1]) !== to - from) throw new Error(`moga-gpu wrote ${m[1]} frames, not ${to - from}`);
      encoder = m[2];
      // slower, and a larger file: what a person sees of it otherwise is only that
      const why = /^moga-gpu: (.+); encoding (?:in software|with ffmpeg)$/m.exec(r.err)?.[1];
      if (why) log('warn', 'export.encoder', { msg: "the GPU's encoder could not be had: the film was encoded on the processor", data: { encoder, why } });
      done += to - from;
      made ??= run.parts()[0]?.made;
    }
  };
  // known once a part is made: how large the film comes out, and so whether it fits
  const room = () => {
    const short = restOf(run.parts(), total) - (freeAt(run.dir) ?? Infinity);
    if (short > 0) stop.abort(noRoom(o.out, short));
  };
  const encodeSound = async (): Promise<KeptSound> => {
    if (!mix || audio === 'none') return run.keepSound(undefined);
    const tmp = path.join(run.dir, `sound-writing${SOUND_FILE[audio]}`);
    const written = await ffmpegs!.run(() => encodeFilmSound(mix, tmp, kbps, audio, both));
    return run.keepSound(written && tmp, written?.mixed);
  };
  try {
    room();
    stop.signal.throwIfAborted();
    // taken before the picture is drawn: refused then, it costs nothing
    if (mix) ffmpegs = await holdFfmpegSoon('ffmpeg', signal);
    if (had) onFrame?.(had, total);
    const works = await Promise.allSettled([stopping(draw()), sound ? undefined : stopping(encodeSound())]);
    // the reason of the first that failed, not of the one it stopped
    both.throwIfAborted();
    const heardIt = works[1];
    if (!sound && heardIt.status === 'fulfilled') sound = heardIt.value;

    const parts = run.parts();
    const lost = missing(parts, fromFrame, toFrame)[0];
    if (lost) throw new Error(`frames ${lost[0]} to ${lost[1] - 1} of the export are gone from ${run.dir}`);
    let film = parts[0]!.file;
    if (parts.length > 1 || sound?.file) {
      film = path.join(run.dir, `film.${videoExt(codec)}`);
      const list = path.join(run.dir, 'film.txt');
      fs.writeFileSync(list, concatList(parts, f.fps));
      ffmpegs ??= await holdFfmpegSoon('ffmpeg', signal);
      await ffmpegs.run(() => joinFilm(list, sound?.file, film, total, signal));
    }
    const lights = parts.flatMap((p) => p.light ?? []);
    if (lights.length) {
      const most = (k: 'max_cll' | 'max_fall') => String(Math.max(...lights.map((l) => l[k])));
      const r = await gpu(['--stamp-light', film, most('max_cll'), most('max_fall')], false, undefined, signal);
      if (r.code) throw new Error(`moga-gpu --stamp-light: ${lastLine(r)}`);
    }
    // the video is on the disk before the parts it could be made of again are let go
    flush(film);
    renameWhenFree(film, o.out);
    run.clear();
    onFrame?.(total, total);
    const report = soundReport(sound?.mixed);
    return {
      out: o.out,
      width: crop?.w ?? size.w,
      height: crop?.h ?? size.h,
      fromFrame,
      toFrame,
      frames: total,
      rendered: total - had,
      cached: had,
      seconds: +((Date.now() - t0) / 1000).toFixed(1),
      ...(encoder && { encoder }),
      ...(report && { sound: report }),
    };
  } finally {
    cores.release();
    ffmpegs?.release();
    mix?.dispose();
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
  override unfinished() {
    return unfinishedExports(this.project.dir);
  }
  override dropUnfinished(id: string) {
    dropExport(id);
  }
  /** A TSX composition's stills drawn by the project's engine kept running (ops/engine-session.ts), at most `width`
   * wide; one with `<Html>` layers by the command line, whose process draws its pages, at its own size. */
  override stillsE(target: Target, frames: number[], o: StillOptions): Effect.Effect<Still[], RenderError> {
    const dir = this.project.dir;
    let rel: string;
    let lang: string | undefined;
    try {
      rel = needComposition(dir, target.composition);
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
    const { project } = this;
    return attempt((signal) =>
      engineVideoOf(project.dir, needComposition(project.dir, target.composition), { ...o, lang: drawnLang(project, target.lang) }, signal),
    );
  }
}
