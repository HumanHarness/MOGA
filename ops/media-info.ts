// Measuring a media file for the Marketplace (FR1.2): what it is (type, duration, size, frame rate), a waveform's peaks
// to draw without the file, and the previews the Hub keeps beside a package: a picture's or a video's cover, a video's
// strip of frames to scrub on hover, and a short sound to hear before importing. Read with ffprobe and ffmpeg, which
// MOGA has for rendering; nothing here is in a package's content hash.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describedRef, descriptionOf } from './descriptions.ts';
import { footageFps } from '../core/rate.ts';
import { ffmpeg } from './ffmpeg.ts';
import { givenOf, idOf } from './media-ids.ts';
import { checkMediaInfo, encodePeaks, mediaTypeOf, PEAKS, type MediaInfo } from './media-meta.ts';
import { isMediaName, type ManifestItem } from './package-format.ts';
import type { Project } from './project.ts';

/** A preview's longest sound, in seconds: a sound effect whole, music's first half minute (or its loop). */
export const PREVIEW_SECONDS = 30;
/** How many frames a video's strip holds, side by side. */
export const SPRITE_FRAMES = 10;
const SPRITE_WIDTH = 192;
const COVER_WIDTH = 640;

type Stream = { codec_type?: string; width?: number; height?: number; avg_frame_rate?: string; r_frame_rate?: string; duration?: string };

/** What a media file is, measured: its type, and its duration, size and frame rate where it has them; a sound's peaks. */
export function measureMedia(file: string): MediaInfo {
  const type = mediaTypeOf(file);
  if (!type) throw new Error(`${path.basename(file)} is not a picture, video or sound`);
  ffmpeg();
  if (type === 'image' && /\.svg$/i.test(file)) return { type };
  const r = spawnSync('ffprobe', ['-v', 'error', '-print_format', 'json', '-show_streams', '-show_format', file], { encoding: 'utf8' });
  if (r.status) throw new Error(`${path.basename(file)}: ffprobe cannot read it (${r.stderr.trim().split('\n').at(-1)})`);
  const probe = JSON.parse(r.stdout) as { streams?: Stream[]; format?: { duration?: string } };
  const video = probe.streams?.find((s) => s.codec_type === 'video');
  const out: MediaInfo = { type };
  if (type !== 'audio' && video?.width && video.height) Object.assign(out, { width: video.width, height: video.height });
  if (type === 'image') return out;
  const duration = Number(probe.format?.duration ?? video?.duration);
  if (Number.isFinite(duration) && duration > 0) out.duration = Math.round(duration * 1000) / 1000;
  if (type === 'video') {
    // averaged from the frames' durations, snapped to the standard rate it is within 0.5 % of (core/rate.ts)
    const fps = footageFps(video?.avg_frame_rate || video?.r_frame_rate);
    if (fps) out.fps = fps;
    return out;
  }
  const peaks = peaksOf(file);
  if (peaks) out.peaks = peaks;
  return out;
}

/** A sound's waveform: PEAKS min/max pairs across it, from its samples mixed to one channel. */
export function peaksOf(file: string): string | undefined {
  const r = spawnSync(ffmpeg(), ['-v', 'error', '-i', file, '-vn', '-ac', '1', '-ar', '8000', '-f', 's16le', '-'], { maxBuffer: 1 << 30 });
  if (r.status || !r.stdout?.length) return undefined;
  const pcm = new Int16Array(r.stdout.buffer, r.stdout.byteOffset, Math.floor(r.stdout.length / 2));
  const n = Math.min(PEAKS, pcm.length);
  const pairs: [number, number][] = [];
  for (let k = 0; k < n; k++) {
    const [from, to] = [Math.floor((k * pcm.length) / n), Math.floor(((k + 1) * pcm.length) / n)];
    let lo = 0,
      hi = 0;
    for (let j = from; j < to; j++) {
      const v = pcm[j] / 32768;
      if (v < lo) lo = v;
      if (v > hi) hi = v;
    }
    pairs.push([lo, hi]);
  }
  return encodePeaks(pairs);
}

export type MediaPreviews = {
  /** a picture's or a video's cover, a PNG at most COVER_WIDTH wide */
  cover?: Uint8Array;
  /** a sound to hear: AAC in an .m4a, at most PREVIEW_SECONDS */
  audio?: Uint8Array;
  /** a video's SPRITE_FRAMES frames side by side, a JPEG */
  sprite?: Uint8Array;
};

/** The previews the Hub keeps for a media item, made from its file. A picture ffmpeg cannot read (an SVG) has none. */
export function mediaPreviews(file: string, info: MediaInfo): MediaPreviews {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-media-preview-'));
  const run = (args: string[], out: string) => {
    const r = spawnSync(ffmpeg(), ['-v', 'error', '-y', ...args, path.join(tmp, out)], { encoding: 'utf8' });
    return r.status ? undefined : new Uint8Array(fs.readFileSync(path.join(tmp, out)));
  };
  try {
    if (info.type === 'audio') {
      // music from its loop when it has one, so the preview is the part that repeats
      const from = info.use === 'music' && info.loop ? info.loop.start : 0;
      const audio = run(
        [
          '-ss',
          String(from),
          '-i',
          file,
          '-t',
          String(PREVIEW_SECONDS),
          '-vn',
          '-ac',
          '2',
          '-ar',
          '44100',
          '-c:a',
          'aac',
          '-b:a',
          '96k',
          '-movflags',
          '+faststart',
        ],
        'preview.m4a',
      );
      return audio ? { audio } : {};
    }
    if (info.type === 'image') {
      if (/\.svg$/i.test(file)) return {};
      const cover = run(['-i', file, '-frames:v', '1', '-vf', `scale='min(${COVER_WIDTH},iw)':-2`], 'cover.png');
      return cover ? { cover } : {};
    }
    const d = info.duration ?? 1;
    const cover = run(['-ss', String(d / 3), '-i', file, '-frames:v', '1', '-vf', `scale='min(${COVER_WIDTH},iw)':-2`], 'cover.png');
    // one frame from the middle of each tenth, side by side
    const sprite = run(
      ['-i', file, '-frames:v', '1', '-q:v', '5', '-vf', `fps=${SPRITE_FRAMES / d},scale=${SPRITE_WIDTH}:-2,tile=${SPRITE_FRAMES}x1`],
      'sprite.jpg',
    );
    return { ...(cover ? { cover } : {}), ...(sprite ? { sprite } : {}) };
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

/** What a media item says about itself: measured from the file, what a person said about it, its title and description. */
export function mediaItem(p: Project, name: string): ManifestItem {
  if (!isMediaName(name)) throw new Error(`${name} is not a media file's path under media/ (a picture, video or sound)`);
  const rel = `media/${name}`;
  const file = path.join(p.dir, 'media', ...name.split('/'));
  if (!fs.existsSync(file)) throw new Error(`${rel} is not in this project`);
  const id = idOf(p.dir, rel);
  const given = id ? givenOf(p.dir, id) : {};
  const media = checkMediaInfo(name, { ...measureMedia(file), ...given } satisfies MediaInfo);
  const d = id ? descriptionOf(p, describedRef(`media:${id}`, p.dir).ref) : undefined;
  return {
    kind: 'media',
    name,
    // its title on a card: the work's own, when its credit names it
    ...(media.credit?.title ? { title: media.credit.title } : {}),
    ...(d?.text && !d.stale ? { description: d.text.slice(0, 2000) } : {}),
    media,
  };
}
