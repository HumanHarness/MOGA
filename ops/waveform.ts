// A sound's or a video's waveform kept per file (#2165, docs/decisions/timeline.md#clips): its pyramid of peaks
// (ops/peaks.ts), worked out once and kept beside the file's stills in out/footage/, named by the file's content
// (fingerprint), so the same file linked twice or renamed is worked out once. Its bytes count in the footage cache's
// share of the disk (ops/footage-cache.ts, ops/disk-budget.ts) and go with it, the folder used longest ago first; it is
// made again when asked for.
//
// Worked out as a job in the heavy-job queue (holdPlace, ops/proxy-jobs.ts): class `later` when a file is taken in
// (import_file, link_reference), `asked` when a clip is on screen without one or an agent looks for silence (a job
// waiting as `later` is asked again as `asked`).
import { reserveCache } from './volume-cache.ts';
import fs from 'node:fs';
import path from 'node:path';
import { log, logError } from '../core/log.ts';
import { fingerprint, onTakenIn } from './media-ids.ts';
import { mediaTypeOf } from './media-meta.ts';
import { addedToClip, usedClip } from './footage-cache.ts';
import { holdPlace } from './proxy-jobs.ts';
import { pyramidBytes, readPyramid, streamPyramid, VERSION, type Pyramid } from './peaks.ts';

/** GiB a job holds of the pool while it runs: ffmpeg decoding sound, and the finest level as it grows. */
// sched: later via memory
const JOB_GIB = 0.1;

/** Each file's fingerprint, until it changes (a fingerprint reads two megabytes). */
const prints = new Map<string, { size: number; mtime: number; name: string }>();
/** Where a file's pyramid is kept: out/footage/peaks-v<VERSION>-<content hash>-<bytes>/ under project `dir`. */
export function peaksFolder(dir: string, file: string): string {
  const st = fs.statSync(file);
  let p = prints.get(file);
  if (!p || p.size !== st.size || p.mtime !== st.mtimeMs) {
    const f = fingerprint(file);
    p = { size: st.size, mtime: st.mtimeMs, name: `peaks-v${VERSION}-${f.hash}-${f.bytes}` };
    prints.set(file, p);
  }
  return path.join(dir, 'out', 'footage', p.name);
}

/** Pyramids read lately, by folder: a timeline drawing asks for tiles of the same few files again and again. */
const loaded = new Map<string, Pyramid>();
/** How many pyramids stay read: an hour of sound's is 1.4 MB. */
const LOADED = 16;
function remember(folder: string, p: Pyramid) {
  loaded.delete(folder);
  loaded.set(folder, p);
  while (loaded.size > LOADED) loaded.delete(loaded.keys().next().value!);
}

/** The pyramid kept for a file, or null when none is (yet). */
export function keptPyramid(dir: string, file: string): Pyramid | null {
  const folder = peaksFolder(dir, file);
  const hit = loaded.get(folder);
  const f = path.join(folder, 'peaks.bin');
  if (hit && fs.existsSync(f)) {
    usedClip(folder);
    return hit;
  }
  if (!fs.existsSync(f)) return null;
  const p = readPyramid(new Uint8Array(fs.readFileSync(f)));
  if (!p) return null;
  remember(folder, p);
  usedClip(folder);
  return p;
}

export type PeaksClass = 'asked' | 'later';
type Making = { cls: PeaksClass; done: Promise<Pyramid | null>; requeue?: () => void };
/** Pyramids being made, by folder. */
const making = new Map<string, Making>();
/** Files found to have no sound, by folder: not read again in this process. */
const silent = new Set<string>();

/** Whether a file was found to have no sound (its pyramid is never made). */
export const silentPeaks = (dir: string, file: string) => silent.has(peaksFolder(dir, file));

/** A file's pyramid: the one kept, else made in the heavy-job queue as `cls` (an `asked` call for a file queued as
 * `later` moves it up). Null for a file with no sound. */
export function ensurePeaks(dir: string, file: string, cls: PeaksClass = 'asked'): Promise<Pyramid | null> {
  let folder: string;
  try {
    folder = peaksFolder(dir, file);
    const kept = keptPyramid(dir, file);
    if (kept) return Promise.resolve(kept);
  } catch (e) {
    return Promise.reject(e);
  }
  if (silent.has(folder)) return Promise.resolve(null);
  const m = making.get(folder);
  if (m) {
    if (cls === 'asked' && m.cls === 'later') m.requeue?.();
    return m.done;
  }
  const job: Making = { cls, done: Promise.resolve(null) };
  job.done = make(folder, file, job).finally(() => making.delete(folder));
  making.set(folder, job);
  return job.done;
}

/** Starts a file's pyramid as `later` work, on import; nothing waits for it. Not a picture, or not readable: nothing. */
export function preparePeaks(dir: string, file: string): void {
  const type = mediaTypeOf(file);
  if (type !== 'audio' && type !== 'video') return;
  ensurePeaks(dir, file, 'later').catch((e) => logError('peaks.prepare', e, { data: { file: path.basename(file) } }));
}

// a sound or a video taken into a project (import_file, link_reference) starts its waveform
onTakenIn.peaks = preparePeaks;

async function make(folder: string, file: string, job: Making): Promise<Pyramid | null> {
  // a place in the queue, waited for again as `asked` when a person or an agent asks while it waits as `later`
  let leave: () => void;
  for (;;) {
    const ask = new AbortController();
    job.requeue = () => {
      job.cls = 'asked';
      ask.abort();
    };
    try {
      // sched: later via jobs
      leave = await holdPlace({ gib: JOB_GIB, signal: ask.signal, class: job.cls });
      break;
    } catch (e) {
      if (!ask.signal.aborted) throw e;
    }
  }
  job.requeue = undefined;
  const t0 = performance.now();
  try {
    let p: Pyramid;
    try {
      p = await streamPyramid(file);
    } catch (e) {
      // a video with no sound, or a sound ffmpeg cannot read: no waveform, and not asked again in this process
      silent.add(folder);
      log('info', 'peaks.none', { data: { file: path.basename(file), why: e instanceof Error ? e.message : String(e) } });
      return null;
    }
    const bytes = pyramidBytes(p);
    fs.mkdirSync(folder, { recursive: true });
    const tmp = path.join(folder, `peaks.${process.pid}.bin.tmp`);
    const release = reserveCache(path.dirname(folder), tmp, bytes.length);
    try {
      fs.writeFileSync(tmp, bytes);
      release(() => fs.renameSync(tmp, path.join(folder, 'peaks.bin')));
    } finally {
      try {
        fs.rmSync(tmp, { force: true });
      } finally {
        release();
      }
    }
    remember(folder, p);
    addedToClip(folder, bytes.length);
    log('info', 'peaks.made', {
      data: { file: path.basename(file), seconds: +p.duration.toFixed(1), bytes: bytes.length, ms: Math.round(performance.now() - t0), class: job.cls },
    });
    return p;
  } finally {
    leave();
  }
}

/** Forgets the pyramids read and the files found silent (tests). */
export function forgetPeaks() {
  loaded.clear();
  silent.clear();
  prints.clear();
}
