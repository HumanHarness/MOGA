// References (DP1.8): videos a person brings in to learn from: kept under the project's media/ folder, or linked where
// they already are on disk (moga.json "references", absolute paths; never copied). A reference opens
// like an asset, as one track of pixels: a person marks a stretch of it, and a part of its frame, as good or bad, and
// that mark lands in the library next to the marks on compositions, so an agent can ask "what here is worth copying,
// from when to when, and where on screen".
import { lookOf } from './input-look.ts';
import type { Media, MediaKind, Reference } from '../core/library.ts';
export type { MediaKind, Reference } from '../core/library.ts';
import { addedToClip, onClipGone, usedClip } from './footage-cache.ts';
import fs from 'node:fs';
import path from 'node:path';
import { halfCopy, relPath } from './rel.ts';
import { FfmpegMemoryError, ffmpeg, ffmpegBeside, ffmpegSync, runFfmpeg } from './ffmpeg.ts';
import { logLook, probeMedia, readAhead } from './media-read.ts';
import { colourAt } from './media-ids.ts';
import { fpsLabel, nearestFrame, rateArg } from '../core/rate.ts';
import { ladderOf, type FileLadder } from '../core/clip-stills.ts';

type Region = { x: number; y: number; w: number; h: number };

export const VIDEO = ['.mp4', '.mov', '.webm', '.m4v', '.mkv', '.mxf'];
export const IMAGE = ['.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg', '.avif'];
export const AUDIO = ['.mp3', '.wav', '.m4a', '.aac', '.ogg', '.flac'];
export const SUBTITLE = ['.srt', '.vtt', '.ass', '.ssa'];
/** A colour look (3D LUT) an adjustment element grades through, kept under media/luts/. */
export const LUT = ['.cube'];
export const mediaKind = (name: string): MediaKind | null => {
  const x = path.extname(name).toLowerCase();
  return VIDEO.includes(x)
    ? 'video'
    : IMAGE.includes(x)
      ? 'image'
      : AUDIO.includes(x)
        ? 'audio'
        : SUBTITLE.includes(x)
          ? 'subtitle'
          : LUT.includes(x)
            ? 'lut'
            : null;
};

/** What Windows keeps at the root of every drive: one cannot be read, the other holds what was deleted. */
export const DRIVE_OWN = ['$RECYCLE.BIN', 'System Volume Information'];

/** What a file under media/ is: by its extension, and a file kept as it is (a model, its textures) for any other. */
export const kindInMedia = (name: string): MediaKind => mediaKind(name) ?? 'file';

/** The images, sounds, subtitles, colour looks and other files under media/ (videos are listReferences'): path, kind and size in bytes. */
export function listMedia(dir: string): Media[] {
  const root = path.join(dir, 'media');
  const out: Media[] = [];
  const walk = (d: string) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const f = path.join(d, e.name);
      // a copy still being written, file or folder, is not one yet (halfCopy)
      if (halfCopy(e.name)) continue;
      if (e.isDirectory()) walk(f);
      else {
        // what MOGA does not read itself is kept as a file (a model, its textures)
        if (e.name.startsWith('.')) continue;
        const k = kindInMedia(e.name);
        if (k !== 'video') out.push({ path: relPath(dir, f), name: e.name, kind: k, bytes: fs.statSync(f).size });
      }
    }
  };
  if (fs.existsSync(root)) walk(root);
  return out.sort((a, b) => a.path.localeCompare(b.path));
}

const probed = new Map<string, { mtime: number; ref: Reference }>();

/** The file of a reference: a path inside the project, or an absolute path to a linked video. */
export function referenceFile(dir: string, ref: string): string {
  const f = path.resolve(dir, ref);
  if (!path.isAbsolute(ref) && !f.startsWith(path.resolve(dir) + path.sep))
    throw new Error(`reference "${ref}" is outside the project: link it by its absolute path`);
  if (!fs.existsSync(f)) throw new Error(`reference "${ref}" not found (put videos under media/, or link them with link_reference)`);
  if (!VIDEO.includes(path.extname(f).toLowerCase())) throw new Error(`reference "${ref}" is not a video (${VIDEO.join(' ')})`);
  return f;
}
/** How a reference is named: relative inside the project, absolute outside it. */
export const referenceName = (dir: string, f: string) => {
  const r = path.relative(dir, f);
  return r.startsWith('..') || path.isAbsolute(r) ? path.resolve(f) : r.split(path.sep).join('/');
};

/** Duration, frame rate and size of a video (cached until the file changes). */
export function probeReference(dir: string, ref: string): Reference {
  const f = referenceFile(dir, ref);
  const st = fs.statSync(f);
  const hit = probed.get(f);
  if (hit && hit.mtime === st.mtimeMs) return hit.ref;
  const p = probeMedia(f);
  const v = p.video;
  if (!v) throw new Error(`${ref} has no video`);
  const ref2: Reference = {
    path: referenceName(dir, f),
    name: path.basename(ref, path.extname(ref)),
    duration: p.duration ?? 0,
    fps: v.fps ?? 30,
    width: v.width,
    height: v.height,
    bytes: st.size,
  };
  probed.set(f, { mtime: st.mtimeMs, ref: ref2 });
  return ref2;
}

/** Every video under media/, then the linked ones (a missing linked file is left out). */
export function listReferences(dir: string, linked: string[] = []): Reference[] {
  const root = path.join(dir, 'media');
  const out: Reference[] = [];
  const walk = (d: string) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const f = path.join(d, e.name);
      if (e.isDirectory()) walk(f);
      else if (VIDEO.includes(path.extname(e.name).toLowerCase())) out.push(probeReference(dir, relPath(dir, f)));
    }
  };
  if (fs.existsSync(root)) walk(root);
  out.sort((a, b) => a.path.localeCompare(b.path));
  for (const l of linked) if (fs.existsSync(path.resolve(dir, l)) && !out.some((r) => r.path === path.resolve(dir, l))) out.push(probeReference(dir, l));
  return out;
}

/** listReferences, its videos read first without holding up the process. */
export async function readReferences(dir: string, linked: string[] = []): Promise<Reference[]> {
  const root = path.join(dir, 'media');
  const kept = fs.existsSync(root) ? fs.readdirSync(root, { recursive: true, withFileTypes: true }) : [];
  const files = [...kept.filter((e) => !e.isDirectory()).map((e) => path.join(e.parentPath, e.name)), ...linked.map((l) => path.resolve(dir, l))];
  await readAhead(files.filter((f) => VIDEO.includes(path.extname(f).toLowerCase()) && fs.existsSync(f)));
  return listReferences(dir, linked);
}

/** One frame of a reference as a PNG: the whole frame with the region boxed, or (crop) only the region. */
export async function referenceFrame(dir: string, ref: string, t: number, out: string, o: { region?: Region; crop?: boolean } = {}) {
  const f = referenceFile(dir, ref);
  const r = o.region;
  const crop = r && o.crop ? `crop=${Math.round(r.w)}:${Math.round(r.h)}:${Math.round(r.x)}:${Math.round(r.y)}` : 'null';
  const box = r && !o.crop ? `drawbox=x=${Math.round(r.x)}:y=${Math.round(r.y)}:w=${Math.round(r.w)}:h=${Math.round(r.h)}:color=0x6750A4@0.9:t=6` : '';
  // footage recorded in camera Log drawn as the engine draws it, the box drawn on after in its own colour
  const look = await lookOf(dir, colourAt(dir, ref));
  const vf = [look ? logLook(f, look, crop) : crop, ...(box ? [box] : [])].join(',');
  fs.mkdirSync(path.dirname(out), { recursive: true });
  const p = await ffmpegBeside(ffmpeg(), ['-v', 'error', '-y', '-ss', String(Math.max(0, t)), '-i', f, '-frames:v', '1', '-vf', vf, out]);
  if (p.status !== 0 || !fs.existsSync(out)) throw new Error('ffmpeg: ' + (p.stderr.trim() || p.error?.message || `ended by ${p.signal}`));
  return out;
}

// Footage: a video shown inside a composition (a "video" layer). The stage page paints it one frame at a time, so the
// clip is decoded into stills at the composition's frame rate (out/footage/<name>-<size>-<mtime>@<fps>/) and a
// frame is a file. Renders stay frame-exact and need no video codec in the browser. The stills stay within a disk
// budget (ops/footage-cache.ts): a clip not used for longest goes first, and is made again when asked for.
const extracting = new Map<string, string[]>();
// a clip whose stills the disk budget took is made again as it is asked for
onClipGone((out) => extracting.delete(out));
/** The still for frame n (0-based, at fps) of a video under media/ or a linked one; past the end it holds the last frame. */
export function footageFrame(dir: string, src: string, fps: number, n: number): string {
  const { out, frames } = footageStills(dir, src, fps);
  usedClip(out);
  return path.join(out, frames[Math.max(0, Math.min(frames.length - 1, Math.floor(n)))]);
}
/** Where a clip's cached files go in out/footage, without a rate: named by the file's name, size and time, so a clip
 * that changes is a new one. Its stills at a rate are `<this>@<fps>`, its packets `<this>.probe.json`, its proxy
 * `<this>.proxy` (ops/proxy.ts). */
export function clipFolder(dir: string, src: string): string {
  const f = referenceFile(dir, src);
  const st = fs.statSync(f);
  return path.join(dir, 'out', 'footage', `${path.basename(f).replace(/[^A-Za-z0-9_.-]/g, '_')}-${st.size}-${Math.round(st.mtimeMs)}`);
}
function stillsDir(dir: string, src: string, fps: number) {
  return { f: referenceFile(dir, src), out: `${clipFolder(dir, src)}@${fpsLabel(fps)}` };
}
// stills no wider than 4096 px (DCI 4K), so a layer that zooms into part of a screen recording stays sharp; the layer scales them to its box
const stillsArgs = (f: string, out: string, fps: number) => [
  '-v',
  'error',
  '-y',
  '-i',
  f,
  '-vf',
  `fps=${rateArg(fps)},scale='min(4096,iw)':-2`,
  '-q:v',
  '3',
  path.join(out, '%06d.jpg'),
];
function listStills(src: string, out: string) {
  const frames = fs
    .readdirSync(out)
    .filter((x) => x.endsWith('.jpg'))
    .sort();
  if (!frames.length) throw new Error(`${src} has no frames`);
  extracting.set(out, frames);
  return frames;
}
function footageStills(dir: string, src: string, fps: number): { out: string; frames: string[] } {
  const { f, out } = stillsDir(dir, src, fps);
  let frames = extracting.get(out);
  if (!frames) {
    if (!fs.existsSync(path.join(out, 'done'))) {
      // made aside and moved in, so stills a server is making or sending meanwhile stay where they are
      fs.mkdirSync(out, { recursive: true });
      const tmp = fs.mkdtempSync(path.join(out, '.part-'));
      let bytes = 0;
      try {
        const p = ffmpegSync(ffmpeg(), stillsArgs(f, tmp, fps));
        if (p.status) throw new Error('ffmpeg: ' + p.stderr.toString().trim());
        for (const x of fs.readdirSync(tmp)) {
          bytes += fs.statSync(path.join(tmp, x)).size;
          fs.renameSync(path.join(tmp, x), path.join(out, x));
        }
      } finally {
        fs.rmSync(tmp, { recursive: true, force: true });
      }
      fs.writeFileSync(path.join(out, 'done'), '');
      addedToClip(out, bytes);
    }
    frames = listStills(src, out);
  }
  return { out, frames };
}

// The same for a server, made a stretch at a time as frames are asked for: a clip of an hour previews and renders
// at once, and only the stretches a composition shows take disk. A stretch is decoded from a little before it (ffmpeg
// seeks to the key frame before that and decodes up to it) with its timestamps kept, so the fps filter picks the
// same frame for each still as one run over the whole clip does (test/references.test.ts compares the two).
// Each stretch is written aside and moved in, so a still that is there is whole. Other requests are answered
// meanwhile (the Studio's whole server, the clip's bytes for the page's own decoder), and two asks share one run.
const SPAN = 1; // seconds of stills a stretch holds
const stretches = new Map<string, Promise<void>>();
/** A run on its way that makes still i, if there is one. */
function onTheWay(out: string, i: number) {
  for (const [key, p] of stretches) {
    const [dir, range] = [key.slice(0, key.lastIndexOf('#')), key.slice(key.lastIndexOf('#') + 1)];
    const [from, to] = range.split('-').map(Number);
    if (dir === out && i >= from && i < to) return p;
  }
}
const run = (cmd: string, args: string[]) => runFfmpeg(cmd, args);
// a few runs at a time; a scrub asks for many stretches, and the latest ask goes first
const RUNS = 3;
let running = 0;
const waiting: (() => void)[] = [];
async function slot<T>(job: () => Promise<T>): Promise<T> {
  if (running >= RUNS) await new Promise<void>((go) => waiting.push(go));
  running++;
  try {
    return await job();
  } finally {
    running--;
    waiting.pop()?.();
  }
}
const still = (out: string, i: number) => path.join(out, String(i + 1).padStart(6, '0') + '.jpg');
/** Makes stills [from, to) (0-based) that are not there yet, decoding from `seek` seconds (none: the clip's start). */
function stretch(f: string, out: string, fps: number, plan: Plan, from: number, to: number, seek: boolean): Promise<void> {
  const key = `${out}#${from}-${to}`;
  let p = stretches.get(key);
  if (p) return p;
  p = (async () => {
    const tmp = fs.mkdtempSync(path.join(out, '.part-'));
    try {
      // the still numbered k by its time at fps (k = i + first); from a second before, so a frame before `from` is decoded
      const ss = seek ? Math.max(0, (from + plan.first) / fps - 1) : 0;
      const args = stillsArgs(f, tmp, fps);
      // only the stretch's stills are encoded (trim, half a still before the first), named by time × fps
      const vf = args.indexOf('-vf') + 1;
      args[vf] = args[vf].replace(`fps=${rateArg(fps)},`, `fps=${rateArg(fps)},trim=start=${(from + plan.first - 0.5) / fps},`);
      // (trim can let one still before through, so two to spare)
      args.splice(-1, 1, '-frame_pts', '1', '-frames:v', String(to - from + 2), path.join(tmp, '%d.jpg'));
      args.splice(args.indexOf('-i'), 0, '-copyts', '-start_at_zero', ...(ss ? ['-ss', String(ss)] : []));
      await slot(() => run(ffmpeg(), args));
      let bytes = 0;
      for (const x of fs.readdirSync(tmp)) {
        const i = Number(x.slice(0, -4)) - plan.first;
        if (i >= from && i < to && !fs.existsSync(still(out, i))) {
          bytes += fs.statSync(path.join(tmp, x)).size;
          fs.renameSync(path.join(tmp, x), still(out, i));
        }
      }
      // over the disk budget, the clips used longest ago go (ops/footage-cache.ts)
      if (bytes) addedToClip(out, bytes);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
      stretches.delete(key);
    }
  })();
  stretches.set(key, p);
  return p;
}
/** footageFrame, made as it is asked for and without holding up the process: the stretch around it, then the next. */
export async function footageFrameAsync(dir: string, src: string, fps: number, n: number): Promise<string> {
  const { f, out } = stillsDir(dir, src, fps);
  fs.mkdirSync(out, { recursive: true });
  usedClip(out);
  // a clip decoded whole (before stills were made a stretch at a time) is used as it is
  const whole = extracting.get(out) ?? (fs.existsSync(path.join(out, 'done')) ? listStills(src, out) : null);
  if (whole) return path.join(out, whole[Math.max(0, Math.min(whole.length - 1, Math.floor(n)))]);
  fs.mkdirSync(out, { recursive: true });
  const plan = await planOf(f, out, fps);
  const i = Math.max(0, Math.min(plan.count - 1, Math.floor(n)));
  const at = still(out, i);
  if (fs.existsSync(at)) return at;
  const span = Math.max(1, Math.round(fps * SPAN));
  const make = (a: number, b: number) => stretch(f, out, fps, plan, a, Math.min(plan.count, b), true);
  const onWay = onTheWay(out, i);
  if (onWay) await onWay;
  else if (i > 0 && fs.existsSync(still(out, i - 1))) {
    // the one after a still that is there: playing or rendering, which ask frame after frame; a stretch, and the
    // next made ahead unless a scrub keeps every run busy
    await make(i, i + span);
    if (i + span < plan.count && running < RUNS && !waiting.length) make(i + span, i + 2 * span).catch(() => {});
  }
  // anywhere else (a jump, a drag) the still alone, about twice as fast as its stretch
  else await make(i, i + 1);
  // a seek that landed past the still (a clip whose times ffmpeg reads differently) is made from the start instead
  if (!fs.existsSync(at)) await stretch(f, out, fps, plan, i, i + 1, false);
  if (!fs.existsSync(at)) throw new Error(`${src} has no frame ${i} at ${fps} fps`);
  return at;
}

/**
 * How many stills a clip makes at fps, and the number (time × fps) of the first, from its packets' times alone, as
 * the fps filter counts them: from the first frame's time to the end of the last, both rounded to the output rate.
 */
type Plan = { count: number; first: number };
type Packet = { pts: number; pos: string; size: string; flags: string; duration?: number };
const packetsOf = new Map<string, Promise<{ s: Stream | undefined; packets: Packet[] }>>();
// kept beside the clip's stills, so a clip opened again (another day, another composition) needs no probe
const probeFile = (out: string) => out.replace(/@[^@]*$/, '') + '.probe.json';
function probedAsync(f: string, cache: string, signal?: AbortSignal) {
  const st = fs.statSync(f);
  // what is read of the stream is part of the key: a cache from before it read more is probed again
  const key = JSON.stringify([f, st.size, st.mtimeMs, st.ctimeMs, STREAM[1]]);
  let p = signal ? undefined : packetsOf.get(key);
  if (!p) {
    p = (async () => {
      try {
        const j = JSON.parse(await fs.promises.readFile(cache, { encoding: 'utf8', signal }));
        if (j.key !== key) throw new Error('Stale probe');
        return { s: j.s, packets: j.p.map(([pts, pos, size, flags, duration]: any[]) => ({ pts, pos, size, flags, duration })) };
      } catch {}
      const probe = async (args: string[]) => JSON.parse(await runFfmpeg('ffprobe', probeArgs(f, args), { signal, background: !!signal }));
      const s = (await probe(STREAM)).streams?.[0];
      const packets = (await probe(PACKETS)).packets ?? [];
      signal?.throwIfAborted();
      await fs.promises.mkdir(path.dirname(cache), { recursive: true });
      const tmp = `${cache}.${process.pid}.${crypto.randomUUID()}`;
      try {
        await fs.promises.writeFile(tmp, JSON.stringify({ key, s, p: packets.map((x: Packet) => [x.pts, x.pos, x.size, x.flags, x.duration]) }), { signal });
        signal?.throwIfAborted();
        await fs.promises.rename(tmp, cache);
      } catch (e) {
        await fs.promises.rm(tmp, { force: true });
        throw e;
      }
      return { s, packets };
    })();
    if (!signal) {
      p.catch(() => packetsOf.delete(key));
      packetsOf.set(key, p);
    }
  }
  return p;
}
async function planOf(f: string, out: string, fps: number): Promise<Plan> {
  const { s, packets } = await probedAsync(f, probeFile(out));
  return planFrom(s, packets, fps);
}
function planFrom(s: Stream | undefined, packets: Packet[], fps: number): Plan {
  const { units, endUnits, tb } = timesOf(s, packets);
  if (!units.length) throw new Error('no video frames');
  const first = nearestFrame(units[0], tb, fps);
  return { count: Math.max(1, nearestFrame(endUnits, tb, fps) - first), first };
}
/** Frame times in presentation order and when the last one ends, in whole units of the stream's time base (`tb`) from
 * its start: rounding them to a frame is then exact. */
function timesOf(s: Stream | undefined, packets: Packet[]) {
  const [num, den] = String(s?.time_base ?? '1/1')
    .split('/')
    .map(Number);
  const tb = { num, den };
  const start = Math.round(Number(s?.start_time || 0) * (den / num));
  const ts = packets.map((p) => ({ u: p.pts - start, d: Number(p.duration) || 0 })).sort((a, b) => a.u - b.u);
  const units = ts.map((x) => x.u);
  const last = ts.at(-1);
  // a last packet without a length lasts as long as the frame before it
  const d = last && last.d > 0 ? last.d : units.length > 1 ? units.at(-1)! - units.at(-2)! : 0;
  return { units, endUnits: (last?.u ?? 0) + d, tb };
}

/**
 * What the stage needs to decode a clip itself (WebCodecs) and still show the frame a render shows: the codec and its
 * configuration, every sample (byte offset, size, key frame, presentation time) in decode order, and `frames`, the
 * sample (in presentation order) behind each still footageFrame makes at fps. That is the choice ffmpeg's fps filter
 * makes: a still k shows the last frame whose time, rounded to the nearest k, is at most k (the first frame before it).
 * Null for a codec the stage cannot decode (anything but H.264); the stage then paints stills.
 */
export type FootageIndex = {
  codec: string;
  description: string;
  width: number;
  height: number;
  samples: { o: number; s: number; k: boolean; t: number }[];
  frames: number[];
};
const indexes = new Map<string, FootageIndex | null>();
export function footageIndex(dir: string, src: string, fps: number): FootageIndex | null {
  const f = referenceFile(dir, src);
  const st = fs.statSync(f);
  const key = `${f}-${st.size}-${Math.round(st.mtimeMs)}@${fps}`;
  if (indexes.has(key)) return indexes.get(key)!;
  const probe = (args: string[]) => {
    const p = ffmpegSync('ffprobe', probeArgs(f, args), { maxBuffer: 1 << 28 });
    if (p.status) throw new Error('ffprobe: ' + p.stderr.toString().trim());
    return JSON.parse(p.stdout.toString());
  };
  const s = probe(STREAM).streams?.[0];
  const out = s && decodable(s) ? indexOf(s, probe(PACKETS).packets, fps) : null;
  indexes.set(key, out);
  return out;
}
/** footageIndex, without holding up the process: from the clip's packets alone, before any still is made. */
export async function footageIndexAsync(dir: string, src: string, fps: number): Promise<FootageIndex | null> {
  const f = referenceFile(dir, src);
  const st = fs.statSync(f);
  const key = `${f}-${st.size}-${Math.round(st.mtimeMs)}@${fps}`;
  if (indexes.has(key)) return indexes.get(key)!;
  const { s, packets } = await probedAsync(f, probeFile(stillsDir(dir, src, fps).out));
  const out = s && decodable(s) ? indexOf(s, packets, fps) : null;
  indexes.set(key, out);
  return out;
}
/** A video file's index from its packets (null: a codec the stage cannot decode), the sample behind each still at fps
 * whatever its codec, how many samples it has and its picture's height (0: no picture). `cache` keeps its packets. */
export async function clipIndexAsync(
  f: string,
  cache: string,
  fps: number,
): Promise<{ index: FootageIndex | null; frames: number[]; samples: number; height: number }> {
  const { s, packets } = await probedAsync(f, cache);
  if (!s || !packets.length) return { index: null, frames: [], samples: 0, height: 0 };
  const index = decodable(s) ? indexOf(s, packets, fps) : null;
  return { index, frames: index?.frames ?? framesOf(s, packets, fps), samples: packets.length, height: Number(s.height) || 0 };
}
/** Probe in the job's scope. The original may have B frames, the proxy must already be in presentation order. */
export async function proxyProbe(f: string, cache: string, signal: AbortSignal, original: boolean) {
  const { s, packets } = await probedAsync(f, cache, signal);
  if (!s || !packets.length) throw new Error('No video frames');
  const { units, endUnits, tb } = timesOf(s, packets);
  const start = Math.round((Number(s.start_time || 0) * tb.den) / tb.num);
  const seconds = (u: number) => (u * tb.num) / tb.den;
  const [w, h] = (s.sample_aspect_ratio ?? '1:1').split(':').map(Number);
  return {
    timeBase: `${tb.num}/${tb.den}`,
    times: original ? units.map(seconds) : packets.map((p) => seconds(p.pts - start)),
    end: seconds(endUnits),
    width: s.width,
    height: s.height,
    codec: s.codec_name ?? '',
    pixFmt: s.pix_fmt ?? '',
    fullRange: s.color_range === 'pc',
    tag: s.codec_tag_string,
    profile: s.profile,
    rotation: s.side_data_list?.find((d) => d.rotation)?.rotation,
    sar: w / h || 1,
    hasBFrames: s.has_b_frames,
    decodable: decodable(s),
    keyframes: original ? undefined : packets.filter((p) => p.flags.startsWith('K')).map((p) => seconds(p.pts - start)),
  };
}
/** A video's key frames from its container's index alone (no frame decoded), for the timeline's stills
 * (core/clip-stills.ts): each key frame's time in seconds from its first frame, its length, its picture's size, and
 * its frame rate when every frame is a key frame (an intra-only file). Shares the probe cache with stills and proxies. */
export async function keyFramesAsync(dir: string, src: string): Promise<{ ladder: FileLadder; width: number; height: number }> {
  const { s, packets } = await probedAsync(referenceFile(dir, src), clipProbe(dir, src));
  if (!s || !packets.length) throw new Error(`${src} has no video frames`);
  const { units, endUnits, tb } = timesOf(s, packets);
  const seconds = (u: number) => (u * tb.num) / tb.den;
  const start = Math.round((Number(s.start_time || 0) * tb.den) / tb.num);
  const times = packets.map((p) => seconds(p.pts - start));
  const keyed = packets.map((p) => p.flags.startsWith('K'));
  const duration = seconds(endUnits);
  const fps = units.length > 1 ? (units.length - 1) / Math.max(1e-6, seconds(units.at(-1)! - units[0]!)) : undefined;
  const [w, h] = (s.sample_aspect_ratio ?? '1:1').split(':').map(Number);
  const turned = Math.abs(s.side_data_list?.find((d) => d.rotation)?.rotation ?? 0) % 180 === 90;
  const width = Math.round(s.width * (w! / h! || 1));
  return { ladder: ladderOf(times, keyed, duration, fps), width: turned ? s.height : width, height: turned ? width : s.height };
}
/** The probe cache of a clip at `src` (its packets, kept beside its stills). */
export const clipProbe = (dir: string, src: string) => `${clipFolder(dir, src)}.probe.json`;
const probeArgs = (f: string, args: string[]) => ['-v', 'error', '-select_streams', 'v:0', ...args, '-of', 'json', f];
const STREAM = [
  '-show_entries',
  'stream=codec_name,codec_tag_string,width,height,time_base,start_time,extradata,pix_fmt,color_range,profile,has_b_frames,sample_aspect_ratio:stream_side_data=rotation',
  '-show_data',
];
const PACKETS = ['-show_entries', 'packet=pts,pos,size,flags,duration'];
type Stream = {
  pix_fmt?: string;
  color_range?: string;
  profile?: string;
  has_b_frames?: number;
  sample_aspect_ratio?: string;
  side_data_list?: { rotation?: number }[];
  codec_name?: string;
  codec_tag_string?: string;
  width: number;
  height: number;
  time_base: string;
  start_time?: string;
  extradata?: string;
};
const extradata = (s: Stream | undefined) =>
  Buffer.from(
    String(s?.extradata ?? '')
      .split('\n')
      .map((l) => l.slice(10, 49).replace(/ /g, ''))
      .join(''),
    'hex',
  );
/** H.264 or HEVC with its parameter sets in the file's header (avc1, hvc1): what WebCodecs decodes from a description. */
const decodable = (s: Stream | undefined) => {
  const extra = extradata(s);
  if (s?.codec_name === 'h264') return s.codec_tag_string === 'avc1' && extra[0] === 1 && extra.length > 4;
  return s?.codec_name === 'hevc' && s.codec_tag_string === 'hvc1' && extra[0] === 1 && extra.length > 22;
};
const hex = (b: number) => b.toString(16).padStart(2, '0');
/** The codec string WebCodecs asks for (RFC 6381), from the avcC or hvcC record. */
export function codecOf(name: string, extra: Buffer): string {
  if (name === 'h264') return `avc1.${hex(extra[1])}${hex(extra[2])}${hex(extra[3])}`;
  // hvcC: profile space, tier and profile; 32 compatibility flags (written bit-reversed); 6 constraint bytes; level
  const space = ['', 'A', 'B', 'C'][extra[1] >> 6];
  const tier = extra[1] & 0x20 ? 'H' : 'L';
  let flags = extra.readUInt32BE(2),
    reversed = 0;
  for (let i = 0; i < 32; i++, flags >>>= 1) reversed = (reversed << 1) | (flags & 1);
  const constraints = [...extra.subarray(6, 12)];
  while (constraints.length && constraints.at(-1) === 0) constraints.pop();
  return [`hvc1.${space}${extra[1] & 0x1f}`, (reversed >>> 0).toString(16), `${tier}${extra[12]}`, ...constraints.map((b) => b.toString(16))].join('.');
}
function indexOf(s: Stream, packets: Packet[], fps: number): FootageIndex {
  const extra = extradata(s);
  const [num, den] = String(s.time_base).split('/').map(Number);
  const start = Math.round(Number(s.start_time || 0) * (den / num));
  const samples = packets.map((p) => ({
    o: Number(p.pos),
    s: Number(p.size),
    k: p.flags.startsWith('K'),
    t: ((p.pts - start) * num) / den,
  }));
  return {
    codec: codecOf(s.codec_name!, extra),
    description: extra.toString('base64'),
    width: s.width,
    height: s.height,
    samples,
    frames: framesOf(s, packets, fps),
  };
}
/** The sample (in presentation order) behind each still, as the fps filter picks them: frame times rounded to the
 * output rate (half away from zero). */
function framesOf(s: Stream, packets: Packet[], fps: number): number[] {
  const { units, tb } = timesOf(s, packets);
  const r = units.map((u) => nearestFrame(u, tb, fps));
  const frames: number[] = [];
  const { count } = planFrom(s, packets, fps);
  for (let k = r[0], i = 0; frames.length < count; k++) {
    while (i + 1 < r.length && r[i + 1] <= k) i++;
    frames.push(i);
  }
  return frames;
}

export type FoundMedia = { path: string; name: string; kind: MediaKind; bytes: number; modified: string; duration?: number; width?: number; height?: number };
/** Folders of programs, not of footage: a build's, and where macOS and Windows keep what apps store. */
const SKIP = new Set(['node_modules', 'Library', 'out', 'AppData', 'Application Data', ...DRIVE_OWN]);
/** The most files and folders one search looks at. */
const LOOKED_AT = 200_000;
/**
 * Media files under a folder on this computer: newest first, filtered by kind and by words in the name or folder
 * (every word must appear, any case). Videos and sounds carry their length, videos and images their size, read
 * with ffprobe for the first `probe` results only.
 */
export async function findMedia(
  root: string,
  o: { kind?: MediaKind; query?: string; limit?: number; depth?: number; probe?: number } = {},
): Promise<FoundMedia[]> {
  if (!path.isAbsolute(root)) throw new Error('give the folder as an absolute path');
  if (!fs.existsSync(root) || !fs.statSync(root).isDirectory()) throw new Error(`${root} is not a folder`);
  const words = (o.query ?? '').toLowerCase().split(/\s+/).filter(Boolean);
  const found: FoundMedia[] = [];
  // a level at a time, so one deep folder never uses up what is looked at before the Desktop beside it is reached; and
  // read beside this thread, which keeps serving while a home folder is gone through
  let seen = 0;
  let level = [root];
  for (let depth = 0; level.length && depth <= (o.depth ?? 6) && seen < LOOKED_AT; depth++) {
    const next: string[] = [];
    for (const d of level) {
      for (const e of await fs.promises.readdir(d, { withFileTypes: true }).catch(() => [])) {
        if (e.name.startsWith('.')) continue;
        if (++seen > LOOKED_AT) break;
        const f = path.join(d, e.name);
        if (e.isDirectory()) {
          if (!SKIP.has(e.name)) next.push(f);
          continue;
        }
        const kind = mediaKind(e.name);
        if (!kind || (o.kind && kind !== o.kind)) continue;
        const hay = path.relative(root, f).toLowerCase();
        if (!words.every((w) => hay.includes(w))) continue;
        const st = await fs.promises.stat(f).catch(() => undefined);
        if (st) found.push({ path: f, name: e.name, kind, bytes: st.size, modified: st.mtime.toISOString() });
      }
      if (seen > LOOKED_AT) break;
    }
    level = next;
  }
  found.sort((a, b) => b.modified.localeCompare(a.modified));
  const out = found.slice(0, o.limit ?? 50);
  for (const m of out.slice(0, o.probe ?? 20)) {
    if (m.kind === 'subtitle') continue;
    let p: Awaited<ReturnType<typeof ffmpegBeside>>;
    try {
      p = await ffmpegBeside('ffprobe', ['-v', 'error', '-show_entries', 'stream=width,height:format=duration', '-of', 'json', m.path], { waitMs: 2000 });
    } catch (e) {
      // no memory to read them now: the files are still listed, the rest without length and size
      if (e instanceof FfmpegMemoryError) break;
      throw e;
    }
    // no ffprobe on this machine (spawn error), or a file it cannot read: list it without duration and size
    if (p.status !== 0) continue;
    const j = JSON.parse(p.stdout.toString()) as { streams?: { width?: number; height?: number }[]; format?: { duration?: string } };
    const s = j.streams?.find((x) => x.width);
    if (m.kind !== 'image' && j.format?.duration && j.format.duration !== 'N/A') m.duration = +Number(j.format.duration).toFixed(2);
    if (s) Object.assign(m, { width: s.width, height: s.height });
  }
  return out;
}
