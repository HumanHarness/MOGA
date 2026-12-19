// Measuring a media file for the Marketplace (FR1.2): what it is (type, duration, size, frame rate), a waveform's peaks
// to draw without the file, and the previews the Hub keeps beside a package: a picture's or a video's cover, a video's
// strip of frames to scrub on hover, and a short sound to hear before importing. Read by ops/media-read.ts (ffmpeg on
// the desktop, the browser's own decoders on the web); nothing here is in a package's content hash.
import { lookOf } from './input-look.ts';
import { configSpaceOf } from '../core/colour-interpretations.ts';
import fs from 'node:fs';
import path from 'node:path';
import { describedRef, descriptionOf } from './descriptions.ts';
import { colourAt, givenOf, idOf } from './media-ids.ts';
import { probeMedia, samplesOf, soundClip, stillOf, stripOf } from './media-read.ts';
import { checkMediaInfo, encodePeaks, mediaTypeOf, PEAKS, type MediaInfo } from './media-meta.ts';
import { isMediaName, type ManifestItem } from './package-format.ts';
import type { Project } from './project.ts';

/** A preview's longest sound, in seconds: a sound effect whole, music's first half minute (or its loop). */
export const PREVIEW_SECONDS = 30;
/** How many frames a video's strip holds, side by side. */
export const SPRITE_FRAMES = 10;
const SPRITE_WIDTH = 192;
const COVER_WIDTH = 640;

/** What a media file is, measured: its type, and its duration, size and frame rate where it has them; a sound's peaks. */
export async function measureMedia(file: string): Promise<MediaInfo> {
  const type = mediaTypeOf(file);
  if (!type) throw new Error(`${path.basename(file)} is not a picture, video or sound`);
  if (type === 'image' && /\.svg$/i.test(file)) return { type };
  const probe = probeMedia(file);
  const out: MediaInfo = { type };
  if (type !== 'audio' && probe.video) Object.assign(out, { width: probe.video.width, height: probe.video.height });
  if (type === 'image') return out;
  if (probe.duration) out.duration = probe.duration;
  if (type === 'video') {
    if (probe.video?.fps) out.fps = probe.video.fps;
    return out;
  }
  const peaks = await peaksOf(file);
  if (peaks) out.peaks = peaks;
  return out;
}

/** A sound's waveform: PEAKS min/max pairs across it, from its samples mixed to one channel at 8 kHz. */
export async function peaksOf(file: string): Promise<string | undefined> {
  const pcm = await samplesOf(file, { rate: 8000, channels: 1 }).catch(() => undefined);
  if (!pcm?.length) return undefined;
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

/** The previews the Hub keeps for a media item, made from its file. A picture that cannot be read (an SVG) has none. */
export async function mediaPreviews(file: string, info: MediaInfo): Promise<MediaPreviews> {
  const made = <T>(p: Promise<T>) => p.catch(() => undefined);
  if (info.type === 'audio') {
    // music from its loop when it has one, so the preview is the part that repeats
    const from = info.use === 'music' && info.loop ? info.loop.start : 0;
    const audio = await made(soundClip(file, { from, seconds: PREVIEW_SECONDS }));
    return audio ? { audio } : {};
  }
  // a package carries only a camera interpretation (checkMediaInfo), whose look needs no project
  const look = await lookOf('', info.colour);
  if (info.type === 'image') {
    if (/\.svg$/i.test(file)) return {};
    const cover = await made(stillOf({ file }, { width: COVER_WIDTH, format: 'png', look }));
    return cover ? { cover } : {};
  }
  const d = info.duration ?? 1;
  const cover = await made(stillOf({ file }, { at: d / 3, width: COVER_WIDTH, format: 'png', look }));
  const sprite = await made(stripOf(file, { frames: SPRITE_FRAMES, width: SPRITE_WIDTH, duration: d, look }));
  return { ...(cover ? { cover } : {}), ...(sprite ? { sprite } : {}) };
}

/** What a media item says about itself: measured from the file, what a person said about it, its title and description. */
export async function mediaItem(p: Project, name: string): Promise<ManifestItem> {
  if (!isMediaName(name)) throw new Error(`${name} is not a media file's path under media/ (a picture, video or sound)`);
  const rel = `media/${name}`;
  const file = path.join(p.dir, 'media', ...name.split('/'));
  if (!fs.existsSync(file)) throw new Error(`${rel} is not in this project`);
  const id = idOf(p.dir, rel);
  const given = id ? givenOf(p.dir, id) : {};
  // a package carries a camera interpretation; a space of this project's colour configuration means nothing elsewhere
  const colour = configSpaceOf(colourAt(p.dir, rel)) === undefined ? colourAt(p.dir, rel) : undefined;
  const media = checkMediaInfo(name, { ...(await measureMedia(file)), ...given, ...(colour ? { colour } : {}) } satisfies MediaInfo);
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
