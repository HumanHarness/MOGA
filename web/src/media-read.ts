// ops/media-read.ts in the browser: what ffprobe and ffmpeg read on the desktop, read with the browser's own decoders
// (mediabunny over WebCodecs, createImageBitmap for pictures) and answered in the same shapes. Probing is synchronous
// where MOGA asks (a reference's length while listing), so a file's facts are read ahead: before a request is handled,
// every picture, video and sound under media/ is read once (readAhead, from media.ts ready), and probeMedia answers
// from what was read. Stills, strips, samples and sound clips are asynchronous, as on the desktop.
import fs from 'node:fs';
import path from 'node:path';
import { follow } from './node/handles.ts';
import {
  ALL_FORMATS,
  AudioSampleSink,
  type AudioSample,
  BufferTarget,
  Conversion,
  CustomSource,
  Input,
  Mp4OutputFormat,
  Output,
  VideoSample,
  VideoSampleSink,
  canEncodeAudio,
  type InputVideoTrack,
} from 'mediabunny';
import { applyLook, cameraFrame, cameraLook } from './camera-look.ts';
import { resample, Resampler } from './resample.ts';
import type { Cube } from '../../core/grade.ts';
import { countPlanes, emptyCounts, SAMPLE_FRAMES, type CodeCounts } from '../../core/log-hint.ts';
import { footageFps } from '../../core/rate.ts';
import { ycbcr } from '../../runtime/engine-media.ts';
import type { Greys, MediaProbe, StillOptions } from '../../ops/media-read.ts';
import type { Look } from '../../ops/input-look.ts';

export type { Greys, MediaProbe, StillOptions };

/** As on the desktop: the file itself is unreadable, not merely unread so far. */
export class UnreadableMedia extends Error {}

/** Only the desktop referenceFrame builds an ffmpeg graph. The tab uses mediaStill instead. */
export function logLook(): never {
  throw new Error('ffmpeg filters are unavailable in a browser');
}

/** The browser reads files itself: always. */
export const readable = () => true;

const PICTURE = /\.(png|jpe?g|webp|gif|avif|bmp)$/i;
const inputs = new Map<string, { mtime: number; input: Input }>();

/** A file in the tab's file system as mediabunny reads it, kept open while it stays the same. */
export function inputOf(f: string): Input {
  const mtime = fs.statSync(f).mtimeMs;
  const hit = inputs.get(f);
  if (hit && hit.mtime === mtime) return hit.input;
  // read in place, a range at a time (mediabunny keeps a few MB of it): never a second copy of the whole file
  const input = new Input({ source: fileSource(f), formats: ALL_FORMATS });
  inputs.set(f, { mtime, input });
  return input;
}

/** A file in the tab's file system as mediabunny reads it: its size, then the byte ranges it asks for. */
export function fileSource(f: string) {
  return new CustomSource({
    getSize: () => fs.statSync(f).size,
    read: (start, end) => {
      const out = new Uint8Array(end - start);
      const fd = fs.openSync(f, 'r');
      try {
        fs.readSync(fd, out, 0, end - start, start);
      } finally {
        fs.closeSync(fd);
      }
      return out;
    },
    prefetchProfile: 'fileSystem',
  });
}

const probed = new Map<string, { mtime: number; probe: MediaProbe | null }>();

/** Reads one file's facts (a video the tab just exported, which readAhead never saw); null when it cannot be read. */
export async function readFacts(f: string): Promise<MediaProbe | null> {
  const mtime = fs.statSync(f).mtimeMs;
  const hit = probed.get(f);
  if (hit?.mtime === mtime) return hit.probe;
  let probe: MediaProbe | null;
  try {
    probe = PICTURE.test(f) ? await pictureFacts(f) : await streamFacts(f);
  } catch {
    probe = null;
  }
  probed.set(f, { mtime, probe });
  return probe;
}

async function pictureFacts(f: string): Promise<MediaProbe> {
  const pic = await createImageBitmap(new Blob([fs.readFileSync(f) as Uint8Array<ArrayBuffer>]));
  const out = { video: { width: pic.width, height: pic.height } };
  pic.close();
  return out;
}

async function streamFacts(f: string): Promise<MediaProbe> {
  const input = inputOf(f);
  const v = await input.getPrimaryVideoTrack();
  const a = await input.getPrimaryAudioTrack();
  const d = await input.computeDuration();
  // the frames' average rate, snapped to the standard rate it is within 0.5 % of, as ffprobe's avg_frame_rate is
  const rate = v ? (await v.computePacketStats(120)).averagePacketRate : 0;
  const fps = footageFps(`${Math.round(rate * 1000)}/1000`);
  return {
    ...(Number.isFinite(d) && d > 0 ? { duration: +d.toFixed(3) } : {}),
    ...(v ? { video: { width: v.displayWidth, height: v.displayHeight, ...(fps ? { fps } : {}), ...(v.codec ? { codec: v.codec } : {}) } } : {}),
    ...(a ? { audio: a.codec ? { codec: a.codec } : {} } : {}),
  };
}

/** Reads every file of these not read yet (media.ts ready: what is under media/). */
export const readAhead = (files: string[]) => Promise.all(files.map(readFacts));

/** What the file holds, from what the tab read ahead. Throws when it was not read or cannot be read. */
export function probeMedia(file: string): MediaProbe {
  const f = follow(path.resolve(file));
  const hit = probed.get(f);
  if (!hit || hit.mtime !== fs.statSync(f).mtimeMs) throw new Error(`${path.basename(f)} has not been read in this tab`);
  if (!hit.probe) throw new UnreadableMedia(`${path.basename(f)}: this browser cannot read it`);
  return hit.probe;
}

/** What the tab read of the file ahead; undefined when it was not read or cannot be. */
export function knownMedia(file: string): MediaProbe | undefined {
  try {
    return probeMedia(file);
  } catch {
    return undefined;
  }
}

/** The size a still is drawn at: its own, made smaller to fit the width or the box asked for (never bigger). */
function fitted(w: number, h: number, o: StillOptions): [number, number] {
  if (o.box) {
    const k = Math.min(1, o.box / w, o.box / h);
    return [Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k))];
  }
  if (o.width && w > o.width) return [o.width, even((h * o.width) / w)];
  return [w, h];
}
/** A height ffmpeg's scale=…:-2 gives: the nearest even number. */
const even = (x: number) => Math.max(2, Math.round(x / 2) * 2);

async function encode(c: OffscreenCanvas, format: 'png' | 'jpeg', quality = 0.85): Promise<Uint8Array> {
  const blob = await c.convertToBlob(format === 'png' ? { type: 'image/png' } : { type: 'image/jpeg', quality });
  return new Uint8Array(await blob.arrayBuffer());
}

/** A picture to draw: its size, and how to draw it into a box. */
export type Shown = {
  width: number;
  height: number;
  draw(g: OffscreenCanvasRenderingContext2D, x: number, y: number, w: number, h: number): void;
  close(): void;
};

/** A decoded picture (createImageBitmap) to draw. */
function pictureShown(pic: ImageBitmap): Shown {
  return { width: pic.width, height: pic.height, draw: (g, x, y, w, h) => g.drawImage(pic, x, y, w, h), close: () => pic.close() };
}

/** Whether a video's frames are BT.601 though the browser would draw them as BT.709: the file tags no matrix, and
 * ffmpeg and the engine take such a frame as BT.601 (runtime/engine-media.ts). */
export const untagged = async (v: InputVideoTrack) => !(await v.getColorSpace()).matrix;

/** A decoded frame to draw, turned as the file says; an untagged one tagged BT.601 first (untagged). The frame stays
 * the caller's to close. */
export async function frameShown(sample: VideoSample, bt601: boolean): Promise<Shown> {
  let shown = sample;
  if (bt601) {
    const f = sample.toVideoFrame();
    try {
      // its visible pixels only, which is what a frame made from bytes holds
      const rect = f.visibleRect!;
      const bytes = new Uint8Array(f.allocationSize({ rect }));
      const layout = await f.copyTo(bytes, { rect });
      const retagged = new VideoFrame(bytes, {
        format: f.format!,
        codedWidth: rect.width,
        codedHeight: rect.height,
        displayWidth: f.displayWidth,
        displayHeight: f.displayHeight,
        timestamp: f.timestamp,
        layout,
        colorSpace: { ...f.colorSpace.toJSON(), matrix: 'smpte170m' },
      });
      shown = new VideoSample(retagged, { rotation: sample.rotation });
    } finally {
      f.close();
    }
  }
  return {
    width: shown.displayWidth,
    height: shown.displayHeight,
    draw: (g, x, y, w, h) => shown.draw(g, x, y, w, h),
    close: () => shown !== sample && shown.close(),
  };
}

/** The frame a video shows at t (its first at 0, its last past its end). */
async function frameAt(v: InputVideoTrack, t: number, table?: Cube, camera = true): Promise<Shown> {
  const first = await v.getFirstTimestamp();
  const end = await v.computeDuration();
  const at = Math.min(Math.max(first, t), Math.max(first, end - 1e-3));
  const sample = await new VideoSampleSink(v).getSample(at);
  if (!sample) throw new Error(`no frame at ${t}s`);
  try {
    // a camera's codes from the decoder's own planes; anything else as the browser decodes it, the look laid on after
    if (table && camera) {
      const f = sample.toVideoFrame();
      try {
        const converted = await cameraFrame(f, await v.getColorSpace(), table);
        if (converted) {
          const shown = new VideoSample(converted, { rotation: sample.rotation });
          sample.close();
          return { width: shown.displayWidth, height: shown.displayHeight, draw: (g, x, y, w, h) => shown.draw(g, x, y, w, h), close: () => shown.close() };
        }
      } finally {
        f.close();
      }
    }
    const s = await frameShown(sample, await untagged(v));
    return {
      ...s,
      draw(g, x, y, w, h) {
        s.draw(g, x, y, w, h);
        if (table) paintLook(g, x, w, h, table);
      },
      close() {
        s.close();
        sample.close();
      },
    };
  } catch (e) {
    sample.close();
    throw e;
  }
}

function paintLook(g: OffscreenCanvasRenderingContext2D, x: number, w: number, h: number, table: Cube) {
  const image = g.getImageData(x, 0, w, h);
  applyLook(table, image);
  g.putImageData(image, x, 0);
}

/** One picture of a file (a picture's own, a video's frame at `at`), as a PNG or a JPEG. */
export async function stillOf(input: { file: string } | { bytes: Uint8Array }, o: StillOptions): Promise<Uint8Array> {
  const file = 'file' in input ? input.file : undefined;
  const v = file && !PICTURE.test(file) ? await inputOf(file).getPrimaryVideoTrack() : null;
  const table = o.look ? await cameraLook(o.look) : undefined;
  const src = v
    ? await frameAt(v, o.at ?? 0, table, o.look?.camera)
    : pictureShown(
        await createImageBitmap(new Blob([(file ? fs.readFileSync(file) : (input as { bytes: Uint8Array }).bytes) as Uint8Array<ArrayBuffer>]), {
          colorSpaceConversion: table ? 'none' : 'default',
        }),
      );
  try {
    const [w, h] = fitted(src.width, src.height, o);
    const c = new OffscreenCanvas(w, h);
    const g = c.getContext('2d')!;
    g.imageSmoothingQuality = 'high';
    src.draw(g, 0, 0, w, h);
    if (!v && table) paintLook(g, 0, w, h, table);
    return await encode(c, o.format);
  } finally {
    src.close();
  }
}

/** A picture in grey as ffmpeg's `gray` is: BT.601 luma, full range. */
function greyOf(src: Shown, o: Greys): Uint8Array {
  const [x, y, w, h] = o.region ?? [0, 0, 1, 1];
  const c = new OffscreenCanvas(o.width, o.height);
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.imageSmoothingQuality = 'high';
  // the whole frame drawn so large that the region fills the canvas
  src.draw(g, (-x / w) * o.width, (-y / h) * o.height, o.width / w, o.height / h);
  const px = g.getImageData(0, 0, o.width, o.height).data;
  return Uint8Array.from({ length: o.width * o.height }, (_, k) => Math.round(0.299 * px[k * 4]! + 0.587 * px[k * 4 + 1]! + 0.114 * px[k * 4 + 2]!));
}

/** As ops/media-read.ts pictureGrey. */
export async function pictureGrey(file: string, o: Greys): Promise<Uint8Array> {
  const pic = pictureShown(await createImageBitmap(new Blob([fs.readFileSync(file) as Uint8Array<ArrayBuffer>])));
  try {
    return greyOf(pic, o);
  } finally {
    pic.close();
  }
}

/** As ops/media-read.ts videoGreys: each the frame ffmpeg's fps filter picks, the last to start before the middle of
 * its interval. */
export async function videoGreys(file: string, o: Greys & { from: number; frames: number; fps: number }): Promise<Uint8Array[]> {
  const v = await inputOf(file).getPrimaryVideoTrack();
  if (!v) throw new Error(`${path.basename(file)} has no video`);
  const end = await v.computeDuration();
  const bt601 = await untagged(v);
  const times = Array.from({ length: o.frames }, (_, k) => o.from + (k + 0.5) / o.fps - 1e-3).filter((t) => t < end);
  const out: Uint8Array[] = [];
  for await (const sample of new VideoSampleSink(v).samplesAtTimestamps(times)) {
    if (!sample) continue;
    try {
      const shown = await frameShown(sample, bt601);
      out.push(greyOf(shown, o));
      shown.close();
    } finally {
      sample.close();
    }
  }
  return out;
}

/** A video's `frames` frames side by side, each `width` wide, one from each equal stretch of it: a JPEG. Each is the
 * frame shown just before the middle of its stretch, the one ffmpeg's fps filter picks for it. */
export async function stripOf(file: string, o: { frames: number; width: number; duration: number; look?: Look }): Promise<Uint8Array> {
  const v = await inputOf(file).getPrimaryVideoTrack();
  if (!v) throw new Error(`${path.basename(file)} has no video`);
  const d = o.duration > 0 ? o.duration : 1;
  const h = even((v.displayHeight * o.width) / v.displayWidth);
  const table = o.look ? await cameraLook(o.look) : undefined;
  const strip = new OffscreenCanvas(o.width * o.frames, h);
  const g = strip.getContext('2d')!;
  g.imageSmoothingQuality = 'high';
  for (let k = 0; k < o.frames; k++) {
    const f = await frameAt(v, ((k + 0.5) * d) / o.frames - 1e-3, table, o.look?.camera);
    f.draw(g, k * o.width, 0, o.width, h);
    f.close();
  }
  // ffmpeg's -q:v 5 is about the browser's 0.75
  return encode(strip, 'jpeg', 0.75);
}

/** A video's code values, for whether it looks like Log (core/log-hint.ts), as the desktop's codesOf reads them: the
 * frame at the middle of each of SAMPLE_FRAMES equal stretches, its decoder's own planes (as the web engine reads a Log
 * clip, before the browser could expand their range), averaged down to about SAMPLE_WIDTH across. A frame whose planes
 * this browser does not hand over is left out. */
export async function codesOf(file: string): Promise<CodeCounts> {
  const counts = emptyCounts();
  const v = await inputOf(file).getPrimaryVideoTrack();
  if (!v) return counts;
  const duration = (await v.computeDuration()) - (await v.getFirstTimestamp());
  const tags = await v.getColorSpace();
  const sink = new VideoSampleSink(v);
  const first = await v.getFirstTimestamp();
  const keep = {};
  for (let k = 0; k < SAMPLE_FRAMES; k++) {
    const sample = await sink.getSample(first + (duration > 0 ? (duration * (k + 0.5)) / SAMPLE_FRAMES : 0));
    if (!sample) continue;
    const frame = sample.toVideoFrame();
    try {
      const planes = await ycbcr(frame, tags, true, keep);
      if (planes) countPlanes(counts, { ...planes, sixteen: planes.ycbcr.sixteen, sampling: planes.ycbcr.sampling });
    } finally {
      frame.close();
      sample.close();
    }
  }
  return counts;
}

/** The file's sound as 16-bit samples at `rate`, its channels mixed to `channels` (interleaved). */
export async function samplesOf(file: string, o: { rate: number; channels: number; from?: number; seconds?: number }): Promise<Int16Array> {
  return toInt16(await floatSamplesOf(file, o));
}

/** One decoded stretch's frames mixed to `channels`, interleaved, at its own rate: one channel the mean of all (ffmpeg's
 * -ac 1); more, each from its own, the last repeated. */
function mix(s: AudioSample, channels: number): Float32Array {
  const n = s.numberOfFrames;
  const ch = s.numberOfChannels;
  const planes = Array.from({ length: ch }, (_, i) => {
    const p = new Float32Array(n);
    s.copyTo(p, { planeIndex: i, format: 'f32-planar' });
    return p;
  });
  const mixed = new Float32Array(n * channels);
  for (let j = 0; j < n; j++)
    for (let c = 0; c < channels; c++) {
      if (channels === 1) {
        let sum = 0;
        for (let i = 0; i < ch; i++) sum += planes[i]![j]!;
        mixed[j] = sum / ch;
      } else mixed[j * channels + c] = planes[Math.min(c, ch - 1)]![j]!;
    }
  return mixed;
}

/** The whole of a file's sound as samplesOf reads it, a stretch at a time as it is decoded (ops/media-read.ts says why).
 * The reader sets the pace; `signal` stops it. */
export async function* sampleChunks(file: string, o: { rate: number; channels: number; signal?: AbortSignal }): AsyncGenerator<Int16Array> {
  for await (const y of floatChunks(file, o)) yield toInt16(y);
}

/** sampleChunks as 32-bit floats: what a sound is conformed to for the stage and the mixer (web/src/sound-conform.ts). */
export async function* floatChunks(file: string, o: { rate: number; channels: number; signal?: AbortSignal }): AsyncGenerator<Float32Array> {
  const a = await inputOf(file).getPrimaryAudioTrack();
  if (!a) throw new Error(`${path.basename(file)} has no sound`);
  let r: Resampler | undefined;
  for await (const s of new AudioSampleSink(a).samples()) {
    try {
      o.signal?.throwIfAborted();
      r ??= new Resampler(o.channels, s.sampleRate, o.rate);
      const y = r.push(mix(s, o.channels));
      if (y.length) yield y;
    } finally {
      s.close();
    }
  }
  const y = r?.end();
  if (y?.length) yield y;
}

/** A file's sound as 32-bit floats at `rate`, `channels` interleaved, as samplesOf reads it before it is made 16-bit:
 * what the engine's mixer takes (engine/src/mix.rs, at 48 kHz stereo). */
export async function floatSamplesOf(file: string, o: { rate: number; channels: number; from?: number; seconds?: number }): Promise<Float32Array> {
  const a = await inputOf(file).getPrimaryAudioTrack();
  if (!a) throw new Error(`${path.basename(file)} has no sound`);
  const parts: Float32Array[] = [];
  let srcRate = a.sampleRate;
  // each decoded stretch mixed to the channels asked for, at the track's own rate
  const from = o.from ?? 0,
    end = o.seconds === undefined ? undefined : from + o.seconds;
  for await (const s of new AudioSampleSink(a).samples(o.from, end)) {
    srcRate = s.sampleRate;
    const n = s.numberOfFrames;
    const mixed = mix(s, o.channels);
    const i = o.from === undefined ? 0 : Math.max(0, Math.round((from - s.timestamp) * srcRate));
    const last = end === undefined ? n : Math.min(n, Math.round((end - s.timestamp) * srcRate));
    if (last > i) parts.push(mixed.subarray(i * o.channels, last * o.channels));
    s.close();
  }
  const total = parts.reduce((n, p) => n + p.length, 0);
  const all = new Float32Array(total);
  let at = 0;
  for (const p of parts) {
    all.set(p, at);
    at += p.length;
  }
  return resample(all, o.channels, srcRate, o.rate);
}

/** Float samples as 16-bit ones, a loop: Int16Array.from with a map first makes an array of every sample. */
const toInt16 = (x: Float32Array) => {
  const y = new Int16Array(x.length);
  for (let i = 0; i < x.length; i++) y[i] = Math.max(-32768, Math.min(32767, Math.round(x[i]! * 32768)));
  return y;
};

/** `seconds` of the file's sound from `from`, to hear: stereo AAC in an .m4a (Opus where this browser cannot make AAC). */
export async function soundClip(file: string, o: { from: number; seconds: number }): Promise<Uint8Array> {
  const input = inputOf(file);
  const end = Math.min(await input.computeDuration(), o.from + o.seconds);
  const codec = (await canEncodeAudio('aac', { numberOfChannels: 2, sampleRate: 44100, bitrate: 96000 })) ? 'aac' : 'opus';
  const target = new BufferTarget();
  const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target });
  const conversion = await Conversion.init({
    input,
    output,
    video: { discard: true },
    // Opus is made at 48 kHz only
    audio: { numberOfChannels: 2, sampleRate: codec === 'aac' ? 44100 : 48000, codec, bitrate: 96000 },
    trim: { start: o.from, end },
    showWarnings: false,
  });
  if (!conversion.isValid) throw new Error(`${path.basename(file)}: this browser cannot make a sound clip of it`);
  await conversion.execute();
  return new Uint8Array(target.buffer!);
}

// for test/web-media-read.test.ts: the reader as the tab has it, to compare with the desktop's
/** sampleChunks joined, for the test: a stream cannot leave the tab. */
async function sampleStream(file: string, o: { rate: number; channels: number }): Promise<Int16Array> {
  const parts: Int16Array[] = [];
  for await (const c of sampleChunks(file, o)) parts.push(c);
  const all = new Int16Array(parts.reduce((n, p) => n + p.length, 0));
  parts.reduce((at, p) => (all.set(p, at), at + p.length), 0);
  return all;
}
(globalThis as { mogaMediaRead?: unknown }).mogaMediaRead = {
  readFacts,
  probeMedia,
  stillOf,
  stripOf,
  samplesOf,
  sampleStream,
  soundClip,
  pictureGrey,
  videoGreys,
};
