// What a media item says about itself (FR1.2), on its own so the Hub checks it exactly as MOGA writes it: its type
// (picture, video, sound), what it is for (music, a sound effect, footage, a photo…), what was measured from the file
// (duration, size, frame rate, a waveform's peaks) and what a person gave it (loop points, tempo, key, who made it,
// what a camera Log file was recorded in).
// It travels in a package manifest's items, outside the content hash: a new waveform or credit line never makes the
// file a new version, and a MOGA that does not read it ignores it.
import { interpretation, INTERPRETATION_IDS } from '../core/colour-interpretations.ts';

export const MEDIA_FILE_TYPES = ['image', 'video', 'audio'] as const;
export type MediaFileType = (typeof MEDIA_FILE_TYPES)[number];

/** What each type of media is for, as the Marketplace files it: 音乐 and 音效 are both sound. */
export const MEDIA_USES = {
  audio: ['music', 'sfx', 'voice', 'ambience'],
  video: ['footage', 'loop', 'overlay'],
  image: ['photo', 'illustration', 'texture', 'icon', 'background'],
} as const satisfies Record<MediaFileType, readonly string[]>;
export type MediaUse = (typeof MEDIA_USES)[MediaFileType][number];

const VIDEO = ['mp4', 'webm', 'mov', 'm4v', 'mxf'];
const AUDIO = ['mp3', 'wav', 'm4a', 'aac', 'ogg', 'oga', 'flac', 'opus'];
const IMAGE = ['png', 'jpg', 'jpeg', 'webp', 'gif', 'avif', 'svg'];
/** Each type of media file's extensions, as the Hub reads a file's type from its name when a manifest does not say. */
export const MEDIA_EXTENSIONS: Record<MediaFileType, readonly string[]> = { video: VIDEO, audio: AUDIO, image: IMAGE };

/** A media file's type, from its extension; undefined for anything that is not media. */
export function mediaTypeOf(name: string): MediaFileType | undefined {
  const ext = /\.([^./]+)$/.exec(name)?.[1]?.toLowerCase() ?? '';
  return VIDEO.includes(ext) ? 'video' : AUDIO.includes(ext) ? 'audio' : IMAGE.includes(ext) ? 'image' : undefined;
}

/** Who made a media file and where it came from: the attribution a CC-BY licence asks for, kept with the file. */
export type MediaCredit = { author?: string; source?: string; title?: string; license?: string };

export type MediaInfo = {
  type: MediaFileType;
  use?: MediaUse;
  /** seconds (sound, video) */
  duration?: number;
  /** pixels (picture, video) */
  width?: number;
  height?: number;
  fps?: number;
  /** music: the part that repeats seamlessly, in seconds */
  loop?: { start: number; end: number };
  bpm?: number;
  key?: string;
  /** sound: PEAKS min/max pairs across the file, each a signed byte, base64; a waveform drawn without the file */
  peaks?: string;
  credit?: MediaCredit;
  /** picture, video: what it was recorded in when its tags do not say (a colour interpretation's id, interpret_media) */
  colour?: string;
};

/** How many min/max pairs a waveform's peaks hold. */
export const PEAKS = 256;
/** Media take these licences only: free to copy and change, with the credit a BY licence asks for kept beside them. */
export const MEDIA_LICENSES = ['CC0-1.0', 'CC-BY-4.0', 'CC-BY-SA-4.0'] as const;
/** The licences whose media must say who made them (credit.author and credit.source). */
export const needsCredit = (license: string) => license.startsWith('CC-BY');

const num = (v: unknown, lo: number, hi: number) => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;
const text = (v: unknown, max: number) => typeof v === 'string' && v.trim().length > 0 && v.length <= max;

/** A media item's info, checked and reduced to what is known: an error names the field that is wrong. The type must be
 * the file's own. */
export function checkMediaInfo(name: string, v: unknown): MediaInfo {
  const fail = (what: string) => {
    throw new Error(`media ${name}: ${what}`);
  };
  if (!v || typeof v !== 'object' || Array.isArray(v)) fail('its media info is not an object');
  const i = v as Record<string, unknown>;
  const type = mediaTypeOf(name);
  if (!type) fail('is not a picture, video or sound');
  if (i.type !== type) fail(`its type is ${JSON.stringify(i.type)}, but the file is ${type}`);
  const out: MediaInfo = { type: type! };
  if (i.use !== undefined) {
    if (!(MEDIA_USES[type!] as readonly unknown[]).includes(i.use)) fail(`use is one of ${MEDIA_USES[type!].join(', ')} for ${type}`);
    out.use = i.use as MediaUse;
  }
  if (i.duration !== undefined) {
    if (type === 'image' || !num(i.duration, 0.001, 6 * 3600)) fail('duration is seconds, for a sound or a video');
    out.duration = Math.round((i.duration as number) * 1000) / 1000;
  }
  for (const k of ['width', 'height'] as const)
    if (i[k] !== undefined) {
      if (type === 'audio' || !Number.isInteger(i[k]) || !num(i[k], 1, 32768)) fail(`${k} is whole pixels, for a picture or a video`);
      out[k] = i[k] as number;
    }
  if (i.fps !== undefined) {
    if (type !== 'video' || !num(i.fps, 1, 240)) fail('fps is from 1 to 240, for a video');
    out.fps = i.fps as number;
  }
  if (i.loop !== undefined) {
    const l = i.loop as { start?: unknown; end?: unknown };
    const end = out.duration ?? Infinity;
    if (type === 'image' || !l || !num(l.start, 0, end) || !num(l.end, 0, end + 0.01) || (l.end as number) <= (l.start as number))
      fail('loop is { start, end } in seconds within the file, start before end');
    out.loop = { start: l.start as number, end: l.end as number };
  }
  if (i.bpm !== undefined) {
    if (type !== 'audio' || !num(i.bpm, 20, 400)) fail('bpm is from 20 to 400, for a sound');
    out.bpm = i.bpm as number;
  }
  if (i.key !== undefined) {
    if (type !== 'audio' || !text(i.key, 24)) fail('key is a short name such as "C minor", for a sound');
    out.key = (i.key as string).trim();
  }
  if (i.peaks !== undefined) {
    if (type !== 'audio' || typeof i.peaks !== 'string' || !/^[A-Za-z0-9+/]+={0,2}$/.test(i.peaks) || i.peaks.length > Math.ceil((PEAKS * 2) / 3) * 4)
      fail(`peaks is base64 of at most ${PEAKS} min/max byte pairs, for a sound`);
    out.peaks = i.peaks as string;
  }
  if (i.credit !== undefined) out.credit = checkCredit(name, i.credit);
  if (i.colour !== undefined) {
    if (type === 'audio' || typeof i.colour !== 'string' || !interpretation(i.colour))
      fail(`colour is a colour interpretation (${INTERPRETATION_IDS.join(', ')}), for a picture or a video`);
    out.colour = i.colour as string;
  }
  return out;
}

function checkCredit(name: string, v: unknown): MediaCredit {
  const fail = (what: string) => {
    throw new Error(`media ${name}: ${what}`);
  };
  if (!v || typeof v !== 'object' || Array.isArray(v)) fail('credit is { author, source, title, license }');
  const c = v as Record<string, unknown>;
  const out: MediaCredit = {};
  if (c.author !== undefined) {
    if (!text(c.author, 120)) fail('credit.author is a name of at most 120 characters');
    out.author = (c.author as string).trim();
  }
  if (c.source !== undefined) {
    if (!text(c.source, 500) || !/^https?:\/\/\S+$/.test(c.source as string)) fail('credit.source is the http(s) address it came from');
    out.source = c.source as string;
  }
  if (c.title !== undefined) {
    if (!text(c.title, 200)) fail('credit.title is at most 200 characters');
    out.title = (c.title as string).trim();
  }
  if (c.license !== undefined) {
    if (!(MEDIA_LICENSES as readonly unknown[]).includes(c.license)) fail(`credit.license is one of ${MEDIA_LICENSES.join(', ')}`);
    out.license = c.license as string;
  }
  return out;
}

/** A media package's licence and credits agree: an open media licence, and a BY one names who made each file. */
export function checkMediaLicence(license: string, items: { name: string; media?: MediaInfo }[]): void {
  if (!(MEDIA_LICENSES as readonly string[]).includes(license))
    throw new Error(
      `media are published under ${MEDIA_LICENSES.join(', ')} only (not ${license}): free to copy and change, with credit where the licence asks`,
    );
  if (!needsCredit(license)) return;
  const bare = items.filter((i) => !i.media?.credit?.author || !i.media.credit.source).map((i) => i.name);
  if (bare.length)
    throw new Error(`${license} asks for credit: give each file credit.author and credit.source (set_media_info); missing for ${bare.slice(0, 5).join(', ')}`);
}

/** min/max pairs (-1…1) as the peaks string: each a signed byte, base64. */
export function encodePeaks(pairs: [number, number][]): string {
  const b = new Int8Array(pairs.length * 2);
  pairs.forEach(([lo, hi], k) => {
    b[2 * k] = Math.max(-127, Math.min(127, Math.round(lo * 127)));
    b[2 * k + 1] = Math.max(-127, Math.min(127, Math.round(hi * 127)));
  });
  let s = '';
  for (const x of new Uint8Array(b.buffer)) s += String.fromCharCode(x);
  return btoa(s);
}

/** The peaks string as min/max pairs (-1…1), to draw. */
export function decodePeaks(peaks: string): [number, number][] {
  const raw = atob(peaks);
  const b = new Int8Array(raw.length);
  for (let k = 0; k < raw.length; k++) b[k] = (raw.charCodeAt(k) << 24) >> 24;
  const out: [number, number][] = [];
  for (let k = 0; k + 1 < b.length; k += 2) out.push([b[k] / 127, b[k + 1] / 127]);
  return out;
}
