// Where each media file of a project stands, in one place (FR1): whether it is in, still to come, on its way, or
// failed to arrive, and whether the preview can show it now. A project opened from the web opens before its large
// media (media-later.ts), so a file can be named by elements and listed in the library yet not be on disk: everything
// that asks "can I show this?" asks here (media_state) instead of reading the later list, the downloads and the disk
// on its own.
//   phase    ready        the file is in the project
//            coming       still to come (media-later.json), no download running; or, live sync, still going up to the
//                         Hub from another device (uploading: how far, and the device's name), or left in the cloud
//                         until played (the web version)
//            downloading  on its way: received of size bytes (downloads, keyed later:<path>; or live sync fetching it)
//            failed       its last download failed (error); still listed, so fetch_media tries again
//            missing      named by an element, not in the project and not coming
//   preview  plays        the preview draws it now
//            waits        it will once it arrives (the preview redraws then)
//            none         it cannot: failed or missing, or a format MOGA does not read
import fs from 'node:fs';
import path from 'node:path';
import { listDownloads } from './download.ts';
import { kindOf, laterKey, mediaLater } from './media-later.ts';
import { liveMedia } from './live-sync.ts';

export type MediaPhase = 'ready' | 'coming' | 'downloading' | 'failed' | 'missing';
export type MediaPreview = 'plays' | 'waits' | 'none';
export type MediaState = {
  path: string;
  kind: 'video' | 'audio' | 'image';
  phase: MediaPhase;
  /** bytes: the file's size, or what it will be (0 when not known) */
  size: number;
  /** while downloading, the bytes in so far */
  received?: number;
  /** coming from another device (live sync): its bytes up to the Hub so far, and that device's name */
  uploading?: { done: number; from?: string };
  /** left in the cloud by live sync until played (the web version): fetch_media with its path brings it */
  cloud?: true;
  error?: string;
  preview: MediaPreview;
};

/** The formats the preview and renders read: footage decoded by ffmpeg, sound and pictures by the stage. */
const READS = new Set('mp4 mov webm m4v mkv mp3 wav m4a aac ogg flac png jpg jpeg gif webp svg avif'.split(' '));
const reads = (rel: string) => READS.has(rel.split('.').pop()?.toLowerCase() ?? '');

const previewOf = (phase: MediaPhase, rel: string): MediaPreview =>
  phase === 'ready' ? (reads(rel) ? 'plays' : 'none') : phase === 'coming' || phase === 'downloading' ? 'waits' : 'none';

/** One file's state (rel: media/…, or /media/…). */
export function mediaStateOf(dir: string, rel: string): MediaState {
  return mediaStates(dir, [rel])[0]!;
}

/** The state of the files named (each media/… or /media/…), or with none, of every file still to come. */
export function mediaStates(dir: string, paths?: Iterable<string>): MediaState[] {
  const later = new Map(mediaLater(dir).map((x) => [x.path, x]));
  const want = paths ? [...new Set([...paths].map((p) => p.replace(/^\//, '')))] : [...later.keys()];
  const project = path.resolve(dir);
  const downloads = listDownloads(project);
  const live = liveMedia(dir);
  return want.map((rel) => {
    const kind = kindOf(rel);
    const f = path.join(dir, ...rel.split('/'));
    const coming = later.get(rel);
    // live sync: a file this copy is fetching, or one another device names and is still uploading
    const fetching = live.fetching?.[rel];
    if (fetching) return { path: rel, kind, phase: 'downloading', size: fetching.total, received: fetching.done, preview: previewOf('downloading', rel) };
    const up = live.incoming?.[rel];
    // left in the cloud by this copy (the web version), brought when the preview asks for it
    const away = live.away?.[rel];
    if (away !== undefined && !coming) return { path: rel, kind, phase: 'coming', size: away, cloud: true, preview: previewOf('coming', rel) };
    if (!coming) {
      const size = fileSize(f);
      if (size === null && up)
        return {
          path: rel,
          kind,
          phase: 'coming',
          size: up.total,
          uploading: { done: up.done, ...(up.name ? { from: up.name } : {}) },
          preview: previewOf('coming', rel),
        };
      const phase: MediaPhase = size === null ? 'missing' : 'ready';
      return { path: rel, kind, phase, size: size ?? 0, preview: previewOf(phase, rel) };
    }
    // the newest download of it says how it goes (a list keeps the running ones first, then the ended ones)
    const d = downloads.find((x) => x.url === laterKey(rel));
    const phase: MediaPhase =
      d && (d.status === 'downloading' || d.status === 'retrying' || d.status === 'checking') ? 'downloading' : d?.status === 'failed' ? 'failed' : 'coming';
    return {
      path: rel,
      kind,
      phase,
      size: coming.size,
      ...(phase === 'downloading' ? { received: Math.min(d!.received, coming.size) } : {}),
      ...(phase === 'failed' && d?.error ? { error: d.error } : {}),
      preview: previewOf(phase, rel),
    };
  });
}

function fileSize(f: string): number | null {
  try {
    const s = fs.statSync(f);
    return s.isFile() ? s.size : null;
  } catch {
    return null;
  }
}

/** What the preview of one composition or asset waits on: its media not in yet, with how far they have got. */
export function waitingOn(states: MediaState[]): { files: number; size: number; received: number; failed: number } {
  const open = states.filter((s) => s.phase !== 'ready');
  return {
    files: open.filter((s) => s.preview === 'waits').length,
    size: open.reduce((n, s) => n + s.size, 0),
    received: open.reduce((n, s) => n + (s.received ?? 0), 0),
    failed: open.filter((s) => s.phase === 'failed' || s.phase === 'missing').length,
  };
}
