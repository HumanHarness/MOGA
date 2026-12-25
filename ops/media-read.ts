// Reading a picture, video or sound file: what it is (probeMedia), a still of it (stillOf), a video's strip of frames
// (stripOf), its code values (codesOf), its sound as samples (samplesOf), and a stretch of its sound to hear (soundClip). On the desktop ffprobe
// and ffmpeg read it; in a browser tab, web/src/media-read.ts reads it with the browser's own decoders (mediabunny,
// WebCodecs) and answers the same, so nothing that uses a file's facts or pictures runs a program on the web.
import type { Look } from './input-look.ts';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { count, emptyCounts, SAMPLE_FRAMES, SAMPLE_WIDTH, type CodeCounts } from '../core/log-hint.ts';
import { footageFps } from '../core/rate.ts';
import { FfmpegError, FfmpegMemoryError, ffmpegSync, ffmpeg, runFfmpeg, runFfmpegBytes, streamFfmpeg } from './ffmpeg.ts';

/** Whether files can be read here at all: false on a desktop without ffmpeg (a file that fails then is not known to be
 * unreadable, and is read again once ffmpeg is installed). */
export function readable(): boolean {
  try {
    return !!ffmpeg();
  } catch {
    return false;
  }
}

/** What a file holds: its length, its first video stream (a picture is one frame of video), and whether it has sound. */
export type MediaProbe = {
  /** seconds; a picture has none */
  duration?: number;
  video?: {
    width: number;
    height: number;
    fps?: number;
    codec?: string;
    /** its Y′CbCr samples' layout (ffmpeg's pix_fmt: yuv420p10le, rgb48le…), and the matrix and range it is tagged with */
    format?: string;
    matrix?: string;
    fullRange?: boolean;
  };
  audio?: { codec?: string };
};

const PICTURE = /\.(png|jpe?g|webp|gif|avif|bmp)$/i;

type Stream = {
  codec_type?: string;
  codec_name?: string;
  width?: number;
  height?: number;
  avg_frame_rate?: string;
  r_frame_rate?: string;
  duration?: string;
  pix_fmt?: string;
  color_space?: string;
  color_range?: string;
};

const PROBE = (file: string) => ['-v', 'error', '-print_format', 'json', '-show_streams', '-show_format', file];

/** What was read of each file, kept until the file changes: opening a project asks for the same clip's facts from its
 * list of references, its placeholder and its timeline's rows. A file ffprobe cannot read is kept as the reason. */
const known = new Map<string, { stamp: string; facts: MediaProbe | Error }>();
const stampOf = (file: string) => {
  const st = fs.statSync(file, { throwIfNoEntry: false });
  return st && `${st.size}:${st.mtimeMs}`;
};
const kept = (file: string, stamp = stampOf(file)) => {
  const k = known.get(path.resolve(file));
  return k && k.stamp === stamp ? k.facts : undefined;
};
const keep = <T extends MediaProbe | Error>(file: string, stamp: string | undefined, facts: T): T => {
  if (stamp) known.set(path.resolve(file), { stamp, facts });
  return facts;
};
/** ffprobe looked at the file and could not read it: true until the file changes. Any other failure (no ffprobe, no
 * memory, one that was killed) says nothing about the file. */
export class UnreadableMedia extends Error {}
const unreadable = (file: string, said: string) => new UnreadableMedia(`${path.basename(file)}: ffprobe cannot read it (${said.trim().split('\n').at(-1)})`);

/** What the file holds, as ffprobe reads it: what was read already (readAhead), or read now, holding up this thread.
 * Throws when the file cannot be read. */
export function probeMedia(file: string): MediaProbe {
  const stamp = stampOf(file);
  let facts = kept(file, stamp);
  if (!facts) {
    const r = ffmpegSync('ffprobe', PROBE(file), { encoding: 'utf8' });
    if (r.error || r.status === null) throw new Error(`ffprobe: ${r.error?.message ?? `ended by ${r.signal}`}`);
    facts = keep(file, stamp, r.status ? unreadable(file, r.stderr) : factsOf(file, r.stdout));
  }
  if (facts instanceof Error) throw facts;
  return facts;
}

/** What readAhead read of the file, for a caller with many: undefined when it could not be read, now or at all. It never
 * holds up this thread, as probeMedia does for each file that is not read yet. */
export function knownMedia(file: string): MediaProbe | undefined {
  const facts = kept(file);
  return facts instanceof Error ? undefined : facts;
}

/** Files being read, so two that ask for one share its run; and how many are read at once. */
const reading = new Map<string, Promise<boolean>>();
const AT_ONCE = 4;

/** Reads what these files hold without holding up this thread, so probeMedia answers for them at once. One that is not
 * read is left for probeMedia to say why. With no memory for one there is none for the next: the round ends there, or
 * each file would wait as long again (#2408). */
export async function readAhead(files: string[]): Promise<void> {
  const left = files.filter((f) => !kept(f));
  const next = async () => {
    for (let f = left.shift(); f !== undefined; f = left.shift()) if (!(await readOne(f))) left.length = 0;
  };
  await Promise.all(Array.from({ length: Math.min(AT_ONCE, left.length) }, next));
}

/** Whether there was memory to read it with. */
function readOne(file: string): Promise<boolean> {
  const stamp = stampOf(file);
  if (!stamp || kept(file, stamp)) return Promise.resolve(true);
  const key = `${path.resolve(file)}\n${stamp}`;
  let run = reading.get(key);
  if (!run) {
    run = runFfmpeg('ffprobe', PROBE(file), { waitMs: 5000 })
      .then((out) => Boolean(keep(file, stamp, factsOf(file, out))))
      .catch((e) => {
        // ffprobe's own word on the file is kept. Anything else is not: it may be missing now and installed later
        if (e instanceof FfmpegError && e.exit !== undefined) keep(file, stamp, unreadable(file, e.message));
        return !(e instanceof FfmpegMemoryError);
      })
      .finally(() => reading.delete(key));
    reading.set(key, run);
  }
  return run;
}

function factsOf(file: string, json: string): MediaProbe {
  const j = JSON.parse(json) as { streams?: Stream[]; format?: { duration?: string } };
  const v = j.streams?.find((s) => s.codec_type === 'video');
  const a = j.streams?.find((s) => s.codec_type === 'audio');
  const d = Number(j.format?.duration ?? v?.duration ?? a?.duration);
  // averaged from the frames' durations, snapped to the standard rate it is within 0.5 % of (core/rate.ts); a stream
  // whose average is unknown (0/0) takes its nominal rate
  // a picture is one frame, with no length or rate (ffprobe gives it 25 fps and a frame's duration)
  const picture = PICTURE.test(file);
  const fps = v && !picture && (footageFps(v.avg_frame_rate) ?? footageFps(v.r_frame_rate));
  return {
    ...(Number.isFinite(d) && d > 0 && !picture ? { duration: +d.toFixed(3) } : {}),
    ...(v?.width && v.height
      ? {
          video: {
            width: v.width,
            height: v.height,
            ...(fps ? { fps } : {}),
            ...(v.codec_name ? { codec: v.codec_name } : {}),
            ...(v.pix_fmt ? { format: v.pix_fmt } : {}),
            ...(v.color_space && v.color_space !== 'unknown' ? { matrix: v.color_space } : {}),
            ...(v.color_range === 'pc' || v.pix_fmt?.startsWith('yuvj') ? { fullRange: true } : {}),
          },
        }
      : {}),
    ...(a ? { audio: a.codec_name ? { codec: a.codec_name } : {} } : {}),
  };
}

export type StillOptions = {
  /** a video's frame shown at this second (0: its first) */
  at?: number;
  /** at most this wide, its own shape kept (never made bigger) */
  width?: number;
  /** within a square this big, its own shape kept (never made bigger) */
  box?: number;
  format: 'png' | 'jpeg';
  /** what the file was recorded in when its tags do not say, as its stills are drawn (ops/input-look.ts lookOf) */
  look?: Look;
};

/** Kr and Kb of the Y′CbCr matrices a file is tagged with (ffmpeg's names); an untagged one is BT.709's, as the engine
 * reads it. */
const LUMA: Record<string, [number, number]> = {
  bt709: [0.2126, 0.0722],
  bt2020nc: [0.2627, 0.0593],
  smpte170m: [0.299, 0.114],
  bt470bg: [0.299, 0.114],
};

/** A path as a filter's option value: escaped for the option, then for the graph (ffmpeg-filters, "Notes on filtergraph
 * escaping"), so a Windows drive's colon or a quote in a folder's name is read as part of it. */
const filterPath = (p: string) =>
  p
    .split(path.sep)
    .join('/')
    .replace(/[\\':]/g, '\\$&')
    .replace(/[\\'[\],;]/g, '\\$&');

/** Pictures, whose Y′CbCr (a JPEG's) their decoder reads by its own matrix, as the engine's does. */
const STILL = /\.(jpe?g|png|webp|gif|avif|bmp|tiff?|heic)$/i;

/**
 * The filters that draw a frame of a file the project says was recorded in a camera's Log or a colour configuration's
 * space as the engine draws it in an sRGB frame, after `before` (a scale or a crop): for a camera's encoding, its R′G′B′
 * made from its Y′CbCr as code values (Y′ code / 1023 whatever its range, chroma's span widened by as much, as
 * `Planes::codes` reads them; a conversion by the file's range would expand a limited-range clip and cut off what it
 * records over white, which is where a Log curve keeps its highlights), else as the file's range says; then the look
 * the engine bakes for it (ops/input-look.ts: core/colour-luts, written and checked by colour::camera's `cube`, or
 * moga_format's ocio::Input::cube).
 */
export function logLook(file: string, look: Look, before: string): string {
  const v = probeMedia(file).video;
  const lut = look.lut;
  if (!fs.existsSync(lut)) throw new Error(`no look for ${look.key}`);
  const yuv = !v?.format || !/^(rgb|bgr|gbr|argb|abgr|rgba|bgra|gray|ya|pal)/.test(v.format);
  const ycbcr = look.camera && yuv;
  const matrix = v?.matrix && LUMA[v.matrix] ? v.matrix : 'bt709';
  const [kr, kb] = LUMA[matrix]!;
  const kg = 1 - kr - kb;
  // read as full range: Y′ and chroma over 1023 (255); a limited-range clip's chroma then spans 224/219 less than the
  // engine widens it, which this brings back (R′G′B′ = Y′ + s·(R′G′B′ − Y′) with s = 219/224)
  const s = 219 / 224;
  const row = (own: number) => [kr, kg, kb].map((k, i) => +((i === own ? s : 0) + (1 - s) * k).toFixed(6));
  const widen =
    ycbcr && !v?.fullRange
      ? [
          `colorchannelmixer=rr=${row(0)[0]}:rg=${row(0)[1]}:rb=${row(0)[2]}`,
          `gr=${row(1)[0]}:gg=${row(1)[1]}:gb=${row(1)[2]}`,
          `br=${row(2)[0]}:bg=${row(2)[1]}:bb=${row(2)[2]}`,
        ].join(':')
      : '';
  const srgb = 'maxval*if(lte(val/maxval,0.0031308),12.92*val/maxval,1.055*pow(val/maxval,1/2.4)-0.055)';
  const relabel = ycbcr ? `setparams=range=pc:colorspace=${matrix}` : yuv && !STILL.test(file) ? `setparams=colorspace=${matrix}` : '';
  return [
    // a camera's codes read whole; a video by its own range, with the matrix the engine takes (BT.709 untagged); a
    // picture as its decoder reads it. The decoded format is pinned ahead of the relabel: format negotiation may
    // otherwise put the Y′CbCr-to-RGB conversion before it, where the range and matrix are still the file's; it does
    // whenever -ss seeks (ffmpeg 6.1), which read a video's frame at a time expanded by its range, and an untagged one
    // as BT.601
    ...(relabel ? [...(v?.format ? [`format=${v.format}`] : []), relabel] : []),
    before,
    'format=gbrpf32le',
    ...(widen ? [widen] : []),
    `lut3d=file=${filterPath(lut)}:interp=tetrahedral`,
    // The result is RGB. Carrying the source Y′CbCr matrix into swscale's float-to-integer
    // conversion can turn pure red into orange. Clip only here, after interpolation.
    'setparams=colorspace=gbr',
    'format=gbrp16le',
    `lutrgb=r='${srgb}':g='${srgb}':b='${srgb}'`,
    'format=rgb24',
  ].join(',');
}

const scale = (o: StillOptions) =>
  o.box ? `scale=w='min(${o.box},iw)':h='min(${o.box},ih)':force_original_aspect_ratio=decrease` : o.width ? `scale=w='min(${o.width},iw)':h=-2` : 'null';

async function ffmpegOut(args: string[], input?: Uint8Array): Promise<Uint8Array> {
  const out = await runFfmpegBytes('ffmpeg', ['-v', 'error', ...args], { input });
  if (!out.length) throw new Error('ffmpeg: read nothing');
  return new Uint8Array(out.buffer, out.byteOffset, out.length);
}

/** A file's path: a look for a colour interpretation reads how its samples are laid out. */
function fileOf(input: { file: string } | { bytes: Uint8Array }): string {
  if (!('file' in input)) throw new Error('a picture drawn in a colour interpretation is read from its file');
  return input.file;
}

/** One picture of a file (a picture's own, a video's frame at `at`), as a PNG or a JPEG. */
export async function stillOf(input: { file: string } | { bytes: Uint8Array }, o: StillOptions): Promise<Uint8Array> {
  // a video's frame rate, and how a camera Log file's samples are laid out
  if ('file' in input && (o.at || o.look)) await readAhead([input.file]);
  return ffmpegOut(
    [
      ...(o.at ? ['-ss', String(seekTo(input, o.at))] : []),
      '-i',
      'file' in input ? input.file : 'pipe:0',
      '-frames:v',
      '1',
      '-vf',
      o.look ? logLook(fileOf(input), o.look, scale(o)) : scale(o),
      ...encoded(o.format),
    ],
    'bytes' in input ? input.bytes : undefined,
  );
}

/** Where ffmpeg seeks for the frame shown at t. It gives the first frame at or after where it seeks, which is the next
 * frame when t falls inside one; seeking a frame's length less a millisecond before t gives the one shown at t (as the
 * stage and a render show it, and the browser's decoder gives it). */
function seekTo(input: { file: string } | { bytes: Uint8Array }, t: number): number {
  let fps: number | undefined;
  try {
    fps = 'file' in input ? probeMedia(input.file).video?.fps : undefined;
  } catch {
    // unreadable: ffmpeg says why
  }
  return fps ? Math.max(0, t - 1 / fps + 1e-3) : t;
}

const encoded = (format: 'png' | 'jpeg') => [
  ...(format === 'jpeg' ? ['-q:v', '3'] : []),
  '-f',
  'image2pipe',
  '-c:v',
  format === 'png' ? 'png' : 'mjpeg',
  'pipe:1',
];

/** Small grey pictures to measure (ops/compare.ts): their size, and the part of the frame they show, [x, y, w, h] as
 * fractions of it (all of it when left out). */
export type Greys = { width: number; height: number; region?: [number, number, number, number] };

function greyFilter(o: Greys): string {
  const [x, y, w, h] = o.region ?? [0, 0, 1, 1];
  return `${o.region ? `crop=iw*${w}:ih*${h}:iw*${x}:ih*${y},` : ''}scale=${o.width}:${o.height},format=gray`;
}

/** A picture in grey, a byte a pixel. */
export async function pictureGrey(file: string, o: Greys): Promise<Uint8Array> {
  return runFfmpegBytes(ffmpeg(), ['-v', 'error', '-i', file, '-vf', greyFilter(o), '-f', 'rawvideo', '-']);
}

/** `frames` frames of a video from `from` seconds, resampled to `fps`, each in grey: fewer where it ends sooner. */
export async function videoGreys(file: string, o: Greys & { from: number; frames: number; fps: number }): Promise<Uint8Array[]> {
  const vf = `fps=${o.fps},${greyFilter(o)}`;
  const args = ['-v', 'error', '-ss', String(o.from), '-i', file, '-vf', vf, '-frames:v', String(o.frames), '-f', 'rawvideo', '-'];
  const all = await runFfmpegBytes(ffmpeg(), args);
  const size = o.width * o.height;
  return Array.from({ length: Math.floor(all.length / size) }, (_, k) => all.subarray(k * size, (k + 1) * size));
}

/** A video's `frames` frames side by side, each `width` wide, one from the middle of each equal stretch of it: a JPEG. */
export async function stripOf(file: string, o: { frames: number; width: number; duration: number; look?: Look }): Promise<Uint8Array> {
  if (o.look) await readAhead([file]);
  const d = o.duration > 0 ? o.duration : 1;
  const tiles = `fps=${o.frames / d},scale=${o.width}:-2`;
  return ffmpegOut([
    '-i',
    file,
    '-frames:v',
    '1',
    '-q:v',
    '5',
    '-vf',
    `${o.look ? logLook(file, o.look, tiles) : tiles},tile=${o.frames}x1`,
    '-f',
    'image2pipe',
    '-c:v',
    'mjpeg',
    'pipe:1',
  ]);
}

/** The file's sound as 16-bit samples at `rate`, its channels mixed to `channels` (interleaved). */
export async function samplesOf(file: string, o: { rate: number; channels: number; from?: number; seconds?: number }): Promise<Int16Array> {
  const seek = o.from === undefined ? [] : ['-protocol_whitelist', 'file,pipe', '-format_whitelist', 'wav,mp3,aac,mov,ogg,flac,aiff', '-ss', String(o.from)];
  const duration = o.seconds === undefined ? [] : ['-t', String(o.seconds)];
  const b = await ffmpegOut([...seek, '-i', file, ...duration, '-vn', '-ac', String(o.channels), '-ar', String(o.rate), '-f', 's16le', '-']);
  // copied: the buffer Node gives may start at an odd byte
  return new Int16Array(b.slice().buffer, 0, Math.floor(b.length / 2));
}

/** The whole of a file's sound as samplesOf reads it, a stretch at a time as it is decoded: memory stays the same however
 * long the file is (a six-hour recording is 690 MB of 16 kHz samples). The reader sets the pace; `signal` stops it. */
export async function* sampleChunks(file: string, o: { rate: number; channels: number; signal?: AbortSignal }): AsyncGenerator<Int16Array> {
  const args = ['-v', 'error', '-i', file, '-vn', '-ac', String(o.channels), '-ar', String(o.rate), '-f', 's16le', '-'];
  let odd: number | undefined; // a sample split between two pipe reads: its first byte
  let read = 0;
  for await (const d of streamFfmpeg('ffmpeg', args, o.signal ? { signal: o.signal } : {})) {
    const bytes = odd === undefined ? d : Buffer.concat([Buffer.of(odd), d]);
    const n = bytes.length >> 1;
    odd = bytes.length & 1 ? bytes[bytes.length - 1] : undefined;
    if (!n) continue;
    // copied: the buffer Node gives may start at an odd byte
    const out = new Int16Array(n);
    new Uint8Array(out.buffer).set(bytes.subarray(0, n * 2));
    read += n;
    yield out;
  }
  if (!read) throw new Error('ffmpeg: read nothing');
}

/** `seconds` of the file's sound from `from`, to hear: stereo AAC in an .m4a (Opus where AAC cannot be made). */
export async function soundClip(file: string, o: { from: number; seconds: number }): Promise<Uint8Array> {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-sound-clip-'));
  const out = path.join(tmp, 'clip.m4a');
  try {
    // prettier-ignore
    await runFfmpeg('ffmpeg', ['-v', 'error', '-y', '-ss', String(o.from), '-i', file, '-t', String(o.seconds), '-vn', '-ac', '2', '-ar', '44100', '-c:a', 'aac', '-b:a', '96k', '-movflags', '+faststart', out]);
    if (!fs.existsSync(out)) throw new Error('ffmpeg: made no sound');
    return new Uint8Array(fs.readFileSync(out));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

/** A video's code values, for whether it looks like Log (core/log-hint.ts): SAMPLE_FRAMES frames, one from the middle
 * of each equal stretch (the key frame at or before it, so nothing is decoded but those), shrunk by averaging to
 * SAMPLE_WIDTH across and read as 16-bit Y′CbCr in the file's own range, so a sample over 65535 is its code over the
 * full scale (Y′ code / 1023 for 10 bits) as the engine reads a Log clip. */
export async function codesOf(file: string): Promise<CodeCounts> {
  await readAhead([file]);
  const counts = emptyCounts();
  const duration = probeMedia(file).duration ?? 0;
  for (let k = 0; k < SAMPLE_FRAMES; k++) {
    const at = duration > 0 ? (duration * (k + 0.5)) / SAMPLE_FRAMES : 0;
    // prettier-ignore
    const b = await ffmpegOut(['-skip_frame', 'nokey', '-noaccurate_seek', '-ss', String(at), '-i', file, '-fps_mode', 'passthrough', '-frames:v', '1', '-vf', `scale='min(${SAMPLE_WIDTH},iw)':-2:flags=area,format=yuv444p16le`, '-f', 'rawvideo', 'pipe:1']);
    // copied: the buffer Node gives may start at an odd byte
    const s = new Uint16Array(b.slice().buffer, 0, Math.floor(b.length / 2));
    const n = Math.floor(s.length / 3);
    for (let i = 0; i < n; i++) count(counts, s[i]! / 65535, s[n + i]! / 65535, s[2 * n + i]! / 65535);
  }
  return counts;
}
