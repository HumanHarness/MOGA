// The stills drawn along video clips on the timeline (docs/decisions/timeline.md#stills, #2164). The Studio asks for
// times of a file on its ladder (core/clip-stills.ts); this makes each one once and keeps it.
// - Fast frames first. A key frame is decoded alone: the decoder skips every frame that is not one (skip_frame nokey)
//   and its loop filter, and the demuxer seeks straight to it. Where key frames lie too far apart for a slot (a
//   long-GOP camera file), the slot's grid point is decoded exactly later, as the Studio asks for it after the key frames.
// - The grid points decoded from one key frame are read in one pass from it, each frame kept as it goes by: decoding up
//   to a grid point costs the frames from its key frame, so three in one 2 s GOP of a 4K HEVC file took 4.0 s one by
//   one and 2.0 s together, byte for byte the same stills (#2920).
// - From the H.264 proxy where one is made (ops/proxy.ts anyProxy): a 720p H.264 file with a key frame every half
//   second, decoded exactly at the asked time in 40-55 ms, against 170-360 ms for a key frame of a 4K source (Mac mini,
//   M2 Pro, #2164). Its colour is read through the same look as the source's.
// - Otherwise an HEVC source's key frame is decoded in hardware, its frame back in memory and scaled on the CPU:
//   VideoToolbox on macOS (half the time, about 60 % less CPU with the system's decoder service counted), Direct3D 11
//   on Windows (a third less time; BEAR-PC, i5-12600KF, RTX 3090). Other codecs stay in software, where opening a
//   hardware decoder per still costs as much as or more than the frame (H.264 the same or 50 % slower, ProRes slower or
//   not decoded in hardware at all), and VideoToolbox's own scaler is slower than scaling the decoded frame on the CPU.
// - Decoded small: scaled to the lane's height in the decoder's process and handed back as raw pixels, so no full-size
//   picture is written or read.
// - Kept on disk as small WebPs in out/strips/ within its share of the cache disk (ops/disk-budget.ts stripBudget),
//   named by the file's fingerprint (its size and first and last megabyte, ops/media-ids.ts), its colour
//   interpretation, the height and the time: nothing is ever stale, and the same still serves every clip of the file at
//   any in-point, every composition and every window.
// - Taken from the account as `later` work (docs/decisions/resources.md#classes): each batch holds one place in the
//   heavy-job queue (ops/proxy-jobs.ts holdPlace), which runs it only with no other heavy work running and not while
//   playback is late, with its memory borrowed as `later` and given back (the batch stops) when something more pressing
//   needs it. Its decoder runs below the drawing thread (`background`).
import fs from 'node:fs';
import path from 'node:path';
import { BATCH, keyBefore, type Asked, type FileLadder } from '../core/clip-stills.ts';
import { log } from '../core/log.ts';
import { cacheFolder } from './cache-store.ts';
import { noteHeld, stripBudget, within } from './disk-budget.ts';
import { withFfmpegBudget, ffmpeg, runFfmpegBytes, streamFfmpeg } from './ffmpeg.ts';
import { lookOf, type Look } from './input-look.ts';
import { colourAt, fingerprint } from './media-ids.ts';
import { logLook, probeMedia } from './media-read.ts';
import { holdPlace } from './proxy-jobs.ts';
import { anyProxy } from './proxy.ts';
import { keyFramesAsync, referenceFile } from './references.ts';
import { readPng } from './png-work.ts';
import { encodeWebp } from './webp.ts';

/** A still's quality: at 72 px high its detail is gone long before libwebp's artefacts show. */
const QUALITY = 70;
/** How much memory one batch holds while it decodes: one decoder of a 4K long-GOP file at a time, with its reference
 * frames and the scaler (sched: later via memory, borrowed through holdPlace). */
// sched: later via jobs
const STILL_GIB = 0.25;
/** The most stills one batch makes before it gives its place back, so asked work behind it waits little. */
export { BATCH };

/** A file's ladder of times and its picture's size, as the Studio lays its clips' slots out. */
export type ClipStrip = { ladder: FileLadder; width: number; height: number };
/** A still made: the time it shows and its file. */
export type MadeStill = { t: number; file: string };

/** Draws a frame of a file in the tab (web/src/render.ts mediaStill), where no ffmpeg runs. */
export type TabStill = (file: string, out: string, o?: { look?: Look; t?: number }) => Promise<string>;

const strips = new Map<string, Promise<ClipStrip>>();
/** A file's ladder: its key frames from the container's index (no frame decoded), kept for the process. Where they
 * cannot be read (the web, which runs no ffprobe), a grid alone. */
export function clipStrip(dir: string, src: string): Promise<ClipStrip> {
  const f = referenceFile(dir, src);
  const st = fs.statSync(f);
  const key = JSON.stringify([f, st.size, st.mtimeMs]);
  let p = strips.get(key);
  if (!p) {
    p = keyFramesAsync(dir, src).catch(() => {
      const v = probeMedia(f);
      if (!v.video || !v.duration) throw new Error(`${src} has no video frames`);
      return {
        ladder: { duration: v.duration, keys: [], ...(v.video.fps ? { lastFrame: Math.max(0, v.duration - 1 / v.video.fps) } : {}) },
        width: v.video.width,
        height: v.video.height,
      };
    });
    p.catch(() => strips.delete(key));
    strips.set(key, p);
  }
  return p;
}

const prints = new Map<string, string>();
/** What a file's stills are named by: its fingerprint, the look it is drawn through, and the height. */
async function nameOf(dir: string, src: string, f: string, height: number): Promise<{ name: string; look: Look | undefined }> {
  const st = fs.statSync(f);
  const at = JSON.stringify([f, st.size, st.mtimeMs]);
  let hash = prints.get(at);
  if (!hash) prints.set(at, (hash = fingerprint(f).hash));
  const look = await lookOf(dir, colourAt(dir, src));
  return { name: `${hash}-${look ? look.key.replace(/[^A-Za-z0-9_.-]/g, '_') : 'tagged'}-h${height}`, look };
}

/** The folder a project's timeline stills are kept in. */
export const stripsDir = (outDir: string) => path.join(outDir, 'strips');
const storeOf = (outDir: string, projectDir: string) =>
  cacheFolder(
    stripsDir(outDir),
    () => within(outDir, 'strips', stripBudget(projectDir)),
    '.webp',
    (bytes) => noteHeld(outDir, 'strips', bytes),
  );

/** Stills on their way, by file: a second ask for one waits on the first. */
const making = new Map<string, Promise<void>>();

/** RGB rows (3 bytes a pixel) as RGBA. */
function rgba(rgb: Uint8Array, n: number): Uint8ClampedArray {
  const out = new Uint8ClampedArray(n * 4);
  for (let i = 0, j = 0; i < n; i++, j += 3) {
    out[i * 4] = rgb[j]!;
    out[i * 4 + 1] = rgb[j + 1]!;
    out[i * 4 + 2] = rgb[j + 2]!;
    out[i * 4 + 3] = 255;
  }
  return out;
}

/** Where a still is decoded from: the file, whether its time is decoded exactly (a proxy, whose key frames are not
 * the source's), and whether the platform's hardware decoder reads it. */
export type StillSource = { file: string; exact?: boolean; hw?: string };

/** The hardware decoder an HEVC file's still is read by, where it measured faster than software (#2164): VideoToolbox
 * on macOS, Direct3D 11 on Windows (any GPU's; NVIDIA's CUDA is faster still but only there). None on Linux, not yet
 * measured. */
const HEVC_HW: Partial<Record<NodeJS.Platform, string>> = { darwin: 'videotoolbox', win32: 'd3d11va' };

/** Where `src`'s stills come from: its proxy, else the file itself, through the hardware decoder when it is HEVC. */
export function stillSource(dir: string, src: string, f: string): StillSource {
  const proxy = anyProxy(dir, src);
  if (proxy && fs.existsSync(proxy)) return { file: proxy, exact: true };
  const hw = HEVC_HW[process.platform];
  return hw && probeMedia(f).video?.codec === 'hevc' ? { file: f, hw } : { file: f };
}

/** The ffmpeg arguments that decode one still of `s` at `a`, `w`×`h`, as raw RGB. */
export function stillArgs(s: StillSource | string, a: Asked, w: number, h: number, look: Look | undefined): string[] {
  const { file: f, exact, hw } = typeof s === 'string' ? { file: s } : s;
  const scale = `scale=${w}:${h}:flags=fast_bilinear`;
  return [
    '-v',
    'error',
    // one decoding thread: a still is one frame, and many stills run one after another
    '-threads',
    '1',
    '-skip_loop_filter',
    'all',
    // decoded in hardware, handed back in memory; a decoder that cannot open falls back to software
    ...(hw ? ['-hwaccel', hw] : []),
    ...(a.key && !exact
      ? // the key frame at or before t (named by its own time), nothing else decoded
        ['-skip_frame', 'nokey', '-noaccurate_seek', '-ss', String(a.t + 5e-4)]
      : ['-ss', String(a.t)]),
    '-i',
    f,
    '-frames:v',
    '1',
    '-an',
    '-vf',
    look ? logLook(f, look, scale) : `${scale},format=rgb24`,
    '-f',
    'rawvideo',
    '-pix_fmt',
    'rgb24',
    'pipe:1',
  ];
}

/** The ffmpeg arguments that decode the grid points `times` (ascending, all after one key frame) of `s` in one pass,
 * `w`×`h` raw RGB each, in order: each frame that is the first at or after one of the times, as `-ss` alone picks it.
 * One frame can be that of several times (a frame held past them, as in a screen recording's pause), so the log names
 * each frame's time (`showinfo`, read by framesOf). */
export function passArgs(s: StillSource, times: number[], w: number, h: number, look: Look | undefined): string[] {
  const scale = `scale=${w}:${h}:flags=fast_bilinear`;
  // A frame is kept when it is the first at or after one of the times. The first is the frame `-ss` keeps itself. For
  // the rest, each time is rounded to the file's clock as `-ss` rounds it (to the nearest tick), and frames are compared
  // in ticks, so a clock as coarse as 1/25 s keeps the frame a decode at that time alone keeps.
  const first = ['isnan(prev_pts)', ...times.slice(1).map((t) => `gte(pts\\,round(${t}/TB))*lt(prev_pts\\,round(${t}/TB))`)].join('+');
  return [
    '-v',
    'info',
    '-hide_banner',
    '-threads',
    '1',
    '-skip_loop_filter',
    'all',
    ...(s.hw ? ['-hwaccel', s.hw] : []),
    // from the first time on, the file's own times kept from its first frame, so the filter reads them as asked
    '-ss',
    String(times[0]!),
    '-copyts',
    '-start_at_zero',
    '-i',
    s.file,
    '-an',
    '-vf',
    `select='${first}',showinfo,${look ? logLook(s.file, look, scale) : `${scale},format=rgb24`}`,
    '-fps_mode',
    'passthrough',
    '-frames:v',
    String(times.length),
    '-f',
    'rawvideo',
    '-pix_fmt',
    'rgb24',
    'pipe:1',
  ];
}

/** Reads passArgs' log: each frame it gives, by its place in the output, as its time in ticks of the file's clock. */
export function framesOf(): { at: (number | undefined)[]; tick: (t: number) => number; log: (line: string) => boolean } {
  const at: (number | undefined)[] = [];
  let tb: [number, number] | undefined; // a frame is read only once its clock is
  return {
    at,
    // a time in ticks, rounded as `-ss` rounds it (and passArgs' select)
    tick: (t) => (tb ? Math.round((t * tb[1]) / tb[0]) : NaN),
    log: (line) => {
      const config = /\bconfig in time_base: (\d+)\/(\d+)/.exec(line);
      if (config) tb = [Number(config[1]), Number(config[2])];
      // a frame's line, its prefix (the filter's name) possibly cut off by the progress lines written between
      const frame = config ? null : /(?:^|\] )n:\s*(\d+) pts:\s*(-?\d+)/.exec(line);
      if (frame && tb) at[Number(frame[1])] = Number(frame[2]);
      return !!config || !!frame || line.includes('[Parsed_showinfo');
    },
  };
}

/**
 * The stills of `src` at the asked times, `height` px high: those kept as they are, the rest made (at most BATCH,
 * in the order asked) once the account gives this work a place. Answers only the stills there are: a time it did not
 * get to (stopped, or past the batch) is asked again.
 */
export async function clipStills(
  dir: string,
  outDir: string,
  src: string,
  asked: Asked[],
  height: number,
  o: { tab?: TabStill; signal?: AbortSignal } = {},
): Promise<MadeStill[]> {
  const f = referenceFile(dir, src);
  const strip = await clipStrip(dir, src);
  const w = Math.max(2, Math.round((height * strip.width) / Math.max(1, strip.height) / 2) * 2);
  const { name, look } = await nameOf(dir, src, f, height);
  const store = storeOf(outDir, dir);
  const keyOf = (a: Asked) => `${name}-t${a.t}`;
  const seen = new Set<string>();
  const wanted = asked.filter((a) => {
    const k = keyOf(a);
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  const missing = wanted.filter((a) => !store.has(keyOf(a))).slice(0, BATCH);
  if (missing.length && !o.signal?.aborted) {
    const stop = new AbortController();
    const abort = () => stop.abort(o.signal?.reason);
    o.signal?.addEventListener('abort', abort, { once: true });
    let leave: (() => void) | undefined;
    try {
      // sched: later via jobs
      leave = await holdPlace({ gib: STILL_GIB, signal: stop.signal, class: 'later', giveBack: () => stop.abort(new Error('memory asked back')) });
      const from = o.tab ? { file: f } : await withFfmpegBudget(async () => stillSource(dir, src, f));
      let made = 0;
      for (const group of passesOf(missing, from, strip.ladder, !!o.tab)) {
        if (stop.signal.aborted) break;
        const todo = group.filter((a) => !store.has(keyOf(a)));
        // those another ask is already making are waited on, the rest made here: in one pass when more than one
        const fresh = todo.filter((a) => !making.has(keyOf(a)));
        const put = (a: Asked) => (bytes: Buffer) => store.put(keyOf(a), bytes);
        const work =
          fresh.length > 1
            ? withFfmpegBudget(() => makePass(from, fresh, w, height, look, put, stop.signal))
            : fresh.length
              ? withFfmpegBudget(() => makeOne(from, fresh[0]!, w, height, look, put(fresh[0]!), stop.signal, o.tab, outDir))
              : Promise.resolve();
        const mine = work.finally(() => fresh.forEach((a) => making.delete(keyOf(a))));
        for (const a of fresh) making.set(keyOf(a), mine);
        const waited = todo.filter((a) => !fresh.includes(a)).map((a) => making.get(keyOf(a))!);
        await Promise.all([mine, ...waited]).then(
          () => (made += todo.length),
          (e) => !stop.signal.aborted && log('warn', 'clip_stills.still', { data: { src, t: todo[0]?.t, msg: (e as Error).message } }),
        );
      }
      if (made) await store.settle();
    } catch (e) {
      // a stop or a give-back while waiting: the Studio asks again later
      if (!stop.signal.aborted) throw e;
    } finally {
      leave?.();
      o.signal?.removeEventListener('abort', abort);
    }
  }
  return wanted.filter((a) => fs.existsSync(store.file(keyOf(a)))).map((a) => ({ t: a.t, file: store.file(keyOf(a)) }));
}

/** The stills to make, in the order asked, as one decoder's work each: a key frame, a still of a proxy or of the tab
 * alone (each decodes from close by); the grid points after one key frame of the file together, in one pass. */
function passesOf(missing: Asked[], from: StillSource, ladder: FileLadder, tab: boolean): Asked[][] {
  const together = !tab && !from.exact;
  const groups = new Map<string, Asked[]>();
  for (const a of missing) {
    const lead = a.key || !together ? -1 : keyBefore(ladder.keys, a.t);
    const k = lead < 0 ? `t${a.t}` : `k${lead}`;
    groups.set(k, [...(groups.get(k) ?? []), a]);
  }
  return [...groups.values()].map((g) => g.sort((x, y) => x.t - y.t));
}

/** Decodes the grid points `asked` (ascending, after one key frame) in one pass and hands each WebP to `put` as its
 * frame comes: a frame is the still of every time from just past the frame before it up to its own. A time no frame
 * was known to be for (the pass ended, or its frame's time was not read) is decoded on its own. */
async function makePass(
  from: StillSource,
  asked: Asked[],
  w: number,
  h: number,
  look: Look | undefined,
  put: (a: Asked) => (bytes: Buffer) => Promise<void>,
  signal: AbortSignal,
): Promise<void> {
  const size = w * h * 3;
  const frames = framesOf();
  let held: Buffer = Buffer.alloc(0);
  let n = 0; // frames handed on
  let next = 0; // the first time not yet given a frame
  const take = async () => {
    // a frame waits for its time, and those after it with it
    while (held.length >= size && frames.at[n] !== undefined) {
      const pts = frames.at[n++]!;
      const mine: Asked[] = [];
      while (next < asked.length && frames.tick(asked[next]!.t) <= pts) mine.push(asked[next++]!);
      if (mine.length) {
        const webp = Buffer.from(await encodeWebp(rgba(held.subarray(0, size), w * h), w, h, QUALITY));
        for (const a of mine) await put(a)(webp);
      }
      held = held.subarray(size);
    }
  };
  // sched: later via jobs
  for await (const d of streamFfmpeg(
    ffmpeg(),
    passArgs(
      from,
      asked.map((a) => a.t),
      w,
      h,
      look,
    ),
    { signal, background: true, log: frames.log },
  )) {
    held = held.length ? Buffer.concat([held, d]) : d;
    await take();
    if (next === asked.length) break;
  }
  await take();
  for (const a of asked.slice(next)) await makeOne(from, a, w, h, look, put(a), signal, undefined, '');
}

/** Decodes one still and hands its WebP to `put`. */
async function makeOne(
  from: StillSource,
  a: Asked,
  w: number,
  h: number,
  look: Look | undefined,
  put: (bytes: Buffer) => Promise<void>,
  signal: AbortSignal,
  tab: TabStill | undefined,
  outDir: string,
): Promise<void> {
  if (tab) {
    // the tab decodes the frame with the browser's own decoder; shrunk here
    const tmp = path.join(outDir, 'tmp', 'strips');
    fs.mkdirSync(tmp, { recursive: true });
    const out = await tab(from.file, path.join(tmp, `${process.pid}-${a.t}.png`), { t: a.t, ...(look ? { look } : {}) });
    const png = await readPng(fs.readFileSync(out), w);
    fs.rmSync(out, { force: true });
    return put(Buffer.from(await encodeWebp(new Uint8ClampedArray(png.data), png.width, png.height, QUALITY)));
  }
  // sched: later via jobs
  const rgb = await runFfmpegBytes(ffmpeg(), stillArgs(from, a, w, h, look), { signal, background: true });
  if (rgb.length < w * h * 3) throw new Error(`ffmpeg gave ${rgb.length} bytes for a ${w}x${h} still`);
  await put(Buffer.from(await encodeWebp(rgba(rgb, w * h), w, h, QUALITY)));
}
