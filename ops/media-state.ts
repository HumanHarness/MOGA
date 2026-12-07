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
//            elsewhere    only on the device that added it, which said why on its entry (only): the space was full
//                         (over-quota) or it is kept off the cloud (kept) (sync.md#media-quota)
//            missing      named by an element, not in the project and not coming, and nothing knows of its bytes
//            the phase is the pair of two tables (media-machine.ts): the cloud copy and this device's
//   preview  plays        the preview draws it now
//            waits        it will once it arrives (the preview redraws then)
//            none         it cannot: failed or missing, or a format MOGA does not read
import fs from 'node:fs';
import path from 'node:path';
import { listDownloads } from './download.ts';
import { kindOf, laterKey, mediaLater } from './media-later.ts';
import { liveMedia } from './media-away.ts';
import { entryAt } from './media-ids.ts';
import { shown, type CloudState, type DeviceState, type Elsewhere, type MediaPhase } from './media-machine.ts';

export type { MediaPhase } from './media-machine.ts';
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
  /** its bytes are only on another device, and why (its entry says so): elsewhere; or, on that device, why they
   * are not going up (ready, with the file here) */
  only?: { from: string; why: Elsewhere; need?: number };
  error?: string;
  preview: MediaPreview;
};

/** The formats the preview and renders read: footage decoded by ffmpeg, sound and pictures by the stage. */
const READS = new Set('mp4 mov webm m4v mkv mp3 wav m4a aac ogg flac png jpg jpeg gif webp svg avif'.split(' '));
const reads = (rel: string) => READS.has(rel.split('.').pop()?.toLowerCase() ?? '');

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
    const coming = later.get(rel);
    const fetching = live.fetching?.[rel];
    const up = live.incoming?.[rel];
    const away = live.away?.[rel];
    const entry = entryAt(dir, rel);
    const said = entry?.upload;
    const why: CloudState | null = said ? (said.state === 'kept' ? 'local' : 'over-quota') : null;
    const only = said
      ? { from: said.device, why: (said.state === 'kept' ? 'kept' : 'over-quota') as Elsewhere, ...(said.need ? { need: said.need } : {}) }
      : undefined;
    // the pair (media-machine.ts): the cloud copy as this copy knows it, and this device's
    let cloud: CloudState | null;
    let device: DeviceState;
    let size = 0;
    let received: number | undefined;
    let error: string | undefined;
    if (fetching) {
      [cloud, device, size, received] = ['in-cloud', 'downloading', fetching.total, fetching.done];
    } else if (away !== undefined && !coming) {
      [cloud, device, size] = ['in-cloud', 'none', away];
    } else if (!coming) {
      const here = fileSize(path.join(dir, ...rel.split('/')));
      if (here !== null) [cloud, device, size] = [why, 'ready', here];
      else if (up) [cloud, device, size] = ['uploading', 'none', up.total];
      else [cloud, device, size] = [why, 'none', entry?.bytes ?? 0];
    } else {
      // the newest download of it says how it goes (a list keeps the running ones first, then the ended ones)
      const d = downloads.find((x) => x.url === laterKey(rel));
      const running = d && (d.status === 'downloading' || d.status === 'retrying' || d.status === 'checking');
      [cloud, device, size] = ['in-cloud', running ? 'downloading' : d?.status === 'failed' ? 'failed' : 'none', coming.size];
      if (running) received = Math.min(d!.received, coming.size);
      if (d?.status === 'failed' && d.error) error = d.error;
    }
    const v = shown(cloud, device);
    // a format MOGA does not read never plays, whatever its state
    const preview: MediaPreview = v.preview === 'plays' && !reads(rel) ? 'none' : v.preview;
    return {
      path: rel,
      kind,
      phase: v.phase,
      size,
      ...(received !== undefined ? { received } : {}),
      ...(v.phase === 'coming' && up && !coming ? { uploading: { done: up.done, ...(up.name ? { from: up.name } : {}) } } : {}),
      ...(v.phase === 'coming' && away !== undefined && !coming ? { cloud: true as const } : {}),
      ...(only && (v.phase === 'elsewhere' || v.phase === 'ready') ? { only } : {}),
      ...(error ? { error } : {}),
      preview,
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
