// Reading a picture, video or sound file: what it is (probeMedia), a still of it (stillOf), a video's strip of frames
// (stripOf), its sound as samples (samplesOf), and a stretch of its sound to hear (soundClip). On the desktop ffprobe
// and ffmpeg read it; in a browser tab, web/src/media-read.ts reads it with the browser's own decoders (mediabunny,
// WebCodecs) and answers the same, so nothing that uses a file's facts or pictures runs a program on the web.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { footageFps } from '../core/rate.ts';
import { ffmpeg } from './ffmpeg.ts';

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
  video?: { width: number; height: number; fps?: number; codec?: string };
  audio?: { codec?: string };
};

const PICTURE = /\.(png|jpe?g|webp|gif|avif|bmp)$/i;

type Stream = { codec_type?: string; codec_name?: string; width?: number; height?: number; avg_frame_rate?: string; r_frame_rate?: string; duration?: string };

/** What the file holds, read with ffprobe. Throws when the file cannot be read. */
export function probeMedia(file: string): MediaProbe {
  const r = spawnSync('ffprobe', ['-v', 'error', '-print_format', 'json', '-show_streams', '-show_format', file], { encoding: 'utf8' });
  if (r.error) throw new Error(`ffprobe: ${r.error.message}`);
  if (r.status) throw new Error(`${path.basename(file)}: ffprobe cannot read it (${r.stderr.trim().split('\n').at(-1)})`);
  const j = JSON.parse(r.stdout) as { streams?: Stream[]; format?: { duration?: string } };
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
    ...(v?.width && v.height ? { video: { width: v.width, height: v.height, ...(fps ? { fps } : {}), ...(v.codec_name ? { codec: v.codec_name } : {}) } } : {}),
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
};

const scale = (o: StillOptions) =>
  o.box ? `scale=w='min(${o.box},iw)':h='min(${o.box},ih)':force_original_aspect_ratio=decrease` : o.width ? `scale=w='min(${o.width},iw)':h=-2` : 'null';

function ffmpegOut(args: string[], input?: Uint8Array): Uint8Array {
  const r = spawnSync(ffmpeg(), ['-v', 'error', ...args], { input, maxBuffer: 1 << 30, timeout: 60_000 });
  if (r.error) throw r.error;
  if (r.status || !r.stdout?.length) throw new Error(`ffmpeg: ${r.stderr?.toString().trim() || 'read nothing'}`);
  return new Uint8Array(r.stdout.buffer, r.stdout.byteOffset, r.stdout.length);
}

/** One picture of a file (a picture's own, a video's frame at `at`), as a PNG or a JPEG. */
export async function stillOf(input: { file: string } | { bytes: Uint8Array }, o: StillOptions): Promise<Uint8Array> {
  return ffmpegOut(
    [
      ...(o.at ? ['-ss', String(seekTo(input, o.at))] : []),
      '-i',
      'file' in input ? input.file : 'pipe:0',
      '-frames:v',
      '1',
      '-vf',
      scale(o),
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

/** A video's `frames` frames side by side, each `width` wide, one from the middle of each equal stretch of it: a JPEG. */
export async function stripOf(file: string, o: { frames: number; width: number; duration: number }): Promise<Uint8Array> {
  const d = o.duration > 0 ? o.duration : 1;
  return ffmpegOut([
    '-i',
    file,
    '-frames:v',
    '1',
    '-q:v',
    '5',
    '-vf',
    `fps=${o.frames / d},scale=${o.width}:-2,tile=${o.frames}x1`,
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
  const b = ffmpegOut([...seek, '-i', file, ...duration, '-vn', '-ac', String(o.channels), '-ar', String(o.rate), '-f', 's16le', '-']);
  // copied: the buffer Node gives may start at an odd byte
  return new Int16Array(b.slice().buffer, 0, Math.floor(b.length / 2));
}

/** `seconds` of the file's sound from `from`, to hear: stereo AAC in an .m4a (Opus where AAC cannot be made). */
export async function soundClip(file: string, o: { from: number; seconds: number }): Promise<Uint8Array> {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-sound-clip-'));
  const out = path.join(tmp, 'clip.m4a');
  try {
    const r = spawnSync(
      ffmpeg(),
      // prettier-ignore
      ['-v', 'error', '-y', '-ss', String(o.from), '-i', file, '-t', String(o.seconds), '-vn', '-ac', '2', '-ar', '44100', '-c:a', 'aac', '-b:a', '96k', '-movflags', '+faststart', out],
      { encoding: 'utf8' },
    );
    if (r.status || !fs.existsSync(out)) throw new Error(`ffmpeg: ${r.stderr?.trim() || 'made no sound'}`);
    return new Uint8Array(fs.readFileSync(out));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}
