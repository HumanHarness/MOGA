// Export in the tab (DP9): every frame is painted by the stage (renderFrameIndex), pictured (stage-capture.ts) and
// encoded with WebCodecs through Mediabunny into an MP4 (H.264) or, where the browser cannot encode H.264, a WebM, with
// the audio elements (compiled into meta.sounds) mixed in Web Audio as the desktop mixes them with ffmpeg.
// Frame-exact like the desktop render: frame n is painted at n / fps, never at an accumulated time. The approach
// follows ClipCombo's export (Mediabunny, keyframes every 2 s, backpressure on add); each frame is the stage's RGBA pixels,
// encoded as they came (VideoSampleSource), with no canvas between.
import {
  AudioSample,
  AudioSampleSource,
  BufferTarget,
  EncodedPacket,
  EncodedVideoPacketSource,
  Mp4OutputFormat,
  Output,
  QUALITY_HIGH,
  QUALITY_MEDIUM,
  VideoSample,
  VideoSampleSource,
  WebMOutputFormat,
  getFirstEncodableAudioCodec,
  getFirstEncodableVideoCodec,
} from 'mediabunny';
import fs from 'node:fs';
import path from 'node:path';
import type { Sound } from '../../core/types.ts';
import { bakeSize } from '../../core/bake-scale.ts';
import { ENCODE_DEFAULTS, scaleCrop, type Crop, type Encode } from '../../ops/encode.ts';
import type { Project, Target } from '../../ops/project.ts';
import { StagePage, type Stage, type Theme } from './stage.ts';
import type { Encoded, Pixels } from './stage-doc.ts';
import { type bakePictures, exportFrames, exportMedia } from './export-frames.ts';
import { say } from './words.ts';
import { hasPage, page } from './page-link.ts';
import { mixParts, type Mix, type Part } from './audio-mix.ts';

export type ExportOptions = {
  theme?: Theme;
  height?: 1080 | 720;
  /** Pixel scale of the video (0.5: 960×540 for 1080p); wins over height. */
  scale?: number;
  /** draft: Mediabunny's medium quality (3 Mbps at 1080p H.264) instead of high (6 Mbps). */
  draft?: boolean;
  /** Advanced encoding (render's encode): a codec, a bitrate (or a CRF turned into one), keyframes, the sound's bitrate. */
  encode?: Encode;
  /** Keep transparency: a WebM in VP9 with its alpha (render's transparent). */
  alpha?: boolean;
  /** Only this part of the frame (composition pixels): render's alone. */
  crop?: Crop;
  /** Frames [fromFrame, toFrame) only; the whole composition by default. */
  range?: { fromFrame: number; toFrame: number };
  /** No sound track (a baked second of the preview: its sound plays live). */
  silent?: boolean;
  /** How motion blur is drawn (a baked second of the preview: as the preview draws it); full by default. */
  motion?: string;
  /** Stages already open with this target (a bake's, kept from one second to the next, several painting frames side by
   * side): used as they are and left open. */
  pages?: Stage[];
  reuseFrames?: boolean;
  bakePictures?: ReturnType<typeof bakePictures>;
  signal?: AbortSignal;
  onProgress?: (done: number, total: number) => void;
};
export type ExportResult = { blob: Blob; ext: 'mp4' | 'webm'; width: number; height: number; frames: number; cached: number; seconds: number };

/** WebCodecs encodes to a bitrate, not a constant quality: a set bitrate is used as it is; a CRF becomes one, about
 * 6 Mbps for 1080p30 at CRF 18 (Mediabunny's high quality), halving for every 6 more; without either, final's or
 * draft's Mediabunny quality. */
function bitrateOf(e: Encode, pixels: number, fps: number, draft: boolean) {
  if (e.bitrate) return e.bitrate * 1000;
  if (e.crf === undefined) return draft ? QUALITY_MEDIUM : QUALITY_HIGH;
  return Math.round(6_000_000 * (pixels / (1920 * 1080)) * (fps / 30) * Math.pow(2, (18 - e.crf) / 6));
}

/** WebKit's stage frame runs on the page's own thread (studio/features/preview-quality.ts sharedThread). */
const sharedThread = typeof navigator !== 'undefined' && /AppleWebKit/.test(navigator.userAgent) && !/Chrome\/|Chromium\/|Edg\//.test(navigator.userAgent);

export async function exportVideo(project: Project, tg: Target, o: ExportOptions = {}): Promise<ExportResult> {
  const compiled = o.reuseFrames ? project.compiled(tg) : undefined;
  const media = compiled && exportMedia(compiled);
  const pages = o.pages?.length ? o.pages : [await StagePage.open(project, tg, o.theme, { motion: o.motion, fingerprintMedia: media })];
  const page = pages[0];
  const K = pages.length;
  const t0 = performance.now();
  try {
    const { width, height, fps, duration } = page.meta;
    const scale = o.scale ?? Math.min(1, (o.height ?? 1080) / height);
    const hashes = page.meta.mediaHashes ?? {};
    const cache =
      o.bakePictures ??
      (compiled && media && Object.keys(media).every((src) => hashes[src])
        ? exportFrames(compiled, project.dir, scale, !!o.alpha, hashes, o.theme)
        : undefined);
    // encoders want even sides
    const size = bakeSize(width, height, scale);
    const cut = o.crop ? scaleCrop(o.crop, scale, width, height) : { x: 0, y: 0, w: size.width, h: size.height };
    const W = cut.w;
    const H = cut.h;
    const e = o.encode ?? {};
    if (e.codec === 'prores') throw new Error(say('web.export_no_prores'));
    if (e.colour && e.colour !== 'sdr') throw new Error(say('web.export_no_colour'));
    // transparency: VP9 in a WebM, the one codec a browser encodes alpha in
    const mp4 = o.alpha ? null : await getFirstEncodableVideoCodec(e.codec === 'h265' ? ['hevc', 'avc'] : ['avc'], { width: W, height: H });
    const codec = mp4 ?? (await getFirstEncodableVideoCodec(o.alpha ? ['vp9'] : ['vp9', 'vp8', 'av1'], { width: W, height: H }));
    if (!codec) throw new Error(say('web.export_no_codec'));
    const output = new Output({ format: mp4 ? new Mp4OutputFormat({ fastStart: 'in-memory' }) : new WebMOutputFormat(), target: new BufferTarget() });
    const video = new VideoSampleSource({
      codec,
      bitrate: bitrateOf(e, W * H, fps, !!o.draft),
      keyFrameInterval: e.keyframe ?? ENCODE_DEFAULTS.final.keyframe,
      latencyMode: 'quality',
      ...(o.alpha ? { alpha: 'keep' as const } : {}),
    });
    output.addVideoTrack(video, { frameRate: fps });
    const first = o.range?.fromFrame ?? 0;
    const total = Math.max(1, (o.range?.toFrame ?? Math.round(duration * fps)) - first);
    // the sound track, mixed as the desktop mixes it (ops/render.ts mixSounds): every audio element over the range
    const sounds = o.silent ? [] : (((compiled ?? project.compiled(tg)).meta.sounds ?? []) as Sound[]);
    const mix = sounds.length ? await mixSounds(project.dir, sounds, first / fps, total / fps) : null;
    const audioCodec =
      mix && (await getFirstEncodableAudioCodec(mp4 ? ['aac', 'opus'] : ['opus', 'vorbis'], { numberOfChannels: 2, sampleRate: mix.sampleRate }));
    const audio =
      mix && audioCodec ? new AudioSampleSource({ codec: audioCodec, bitrate: (e.audio ?? ENCODE_DEFAULTS[o.draft ? 'draft' : 'final'].audio) * 1000 }) : null;
    if (audio) output.addAudioTrack(audio);
    await output.start();
    // the stage paints ahead while a frame goes to the encoder: the stage is a page of its own process and a picture
    // crosses the page to this worker, so with one asked for at a time the stage sat idle for each crossing (30 ms of
    // 80 a 1080p frame). Two are asked ahead; the stage paints them one after the other (stage-bridge.ts).
    const ask = (n: number) => {
      // frame by frame across the stages, each painting in its own process
      const paint = () => pages[(n - first) % K].pixels(n, scale, o.alpha);
      const p = cache ? cache.pixels(n, paint, () => pages.every((p) => !p.errors.length) && !o.signal?.aborted) : paint();
      p.catch(() => {}); // awaited below; one asked for ahead and left when the export fails is no unhandled rejection
      return p;
    };
    // where the stage shares the page's thread (WebKit: Safari, an iPad), one at a time: a frame asked ahead is drawn even
    // once the export is stopped, and there each held the UI (a bake stopped by a touch drew two more, about 1 s)
    const AHEAD = sharedThread ? 1 : 2 * K;
    const coming: ReturnType<typeof ask>[] = [];
    for (let k = 0; k < Math.min(AHEAD, total); k++) coming.push(ask(first + k));
    for (let k = 0; k < total; k++) {
      const n = first + k;
      if (o.signal?.aborted) {
        await output.cancel();
        throw new Error(say('web.export_cancelled'));
      }
      const shot = await coming.shift()!;
      if (k + AHEAD < total) coming.push(ask(n + AHEAD));
      // the stage's pixels are the frame: no canvas between, which drew them onto the GPU and read them back again
      const sample = new VideoSample(fitted(shot, cut), { timestamp: k / fps, duration: 1 / fps });
      try {
        await video.add(sample);
      } finally {
        sample.close();
      }
      o.onProgress?.(k + 1, total);
    }
    video.close();
    if (audio && mix) {
      const data = new Float32Array(mix.channels[0].length * 2);
      data.set(mix.channels[0], 0);
      data.set(mix.channels[1], mix.channels[0].length);
      await audio.add(new AudioSample({ data, format: 'f32-planar', numberOfChannels: 2, sampleRate: mix.sampleRate, timestamp: 0 }));
      audio.close();
    }
    await output.finalize();
    const buf = (output.target as BufferTarget).buffer!;
    const ext = mp4 ? 'mp4' : 'webm';
    return {
      blob: new Blob([buf], { type: `video/${ext}` }),
      ext,
      width: W,
      height: H,
      frames: total,
      cached: cache?.hits ?? 0,
      seconds: (performance.now() - t0) / 1000,
    };
  } finally {
    if (!o.pages?.length) await page.close();
  }
}

/**
 * Frames [fromFrame, toFrame) as H.264 in an MP4 with no sound, each stage painting and encoding a stretch of them in
 * its own process (stage-bridge.ts encode): no picture is read back and moved here, which with painting was most of a
 * frame's time (a 1080p frame's 8 MB read back, 22-30 ms of 100 on a MacBook Air). Each stretch starts on a key frame.
 * Fails (and the caller exports as before) where a stage cannot encode, or the stretches' encoders differ.
 */
export async function encodeInStages(
  pages: Stage[],
  o: {
    range: { fromFrame: number; toFrame: number };
    scale: number;
    cache?: ReturnType<typeof bakePictures>;
    signal?: AbortSignal;
    onProgress?: (done: number, total: number) => void;
  },
): Promise<ExportResult> {
  const t0 = performance.now();
  const { width, height, fps } = pages[0].meta;
  const { width: W, height: H } = bakeSize(width, height, o.scale);
  const first = o.range.fromFrame;
  const total = Math.max(1, o.range.toFrame - first);
  // the rate control Mediabunny's high quality gives exportVideo: a quantizer where the encoder takes one, else a bitrate
  const rc = (
    QUALITY_HIGH as unknown as { _toVideoRateControl(c: string, w: number, h: number): { quantizer: number | null; bitrate: number } }
  )._toVideoRateControl('avc', W, H);
  // contiguous stretches, one a stage, so each is one run of frames for its encoder
  // Use stable GOP boundaries for incremental bakes even as more stage pages finish opening.
  const K = Math.min(o.cache ? 2 : pages.length, total);
  let done = 0;
  const parts = await Promise.all(
    Array.from({ length: K }, async (_, k): Promise<Encoded> => {
      const from = first + Math.floor((total * k) / K);
      const to = first + Math.floor((total * (k + 1)) / K);
      const page = pages[k % pages.length];
      const pictures = o.cache && !page.errors.length ? Array.from({ length: to - from }, (_, i) => o.cache!.png(from + i) ?? null) : undefined;
      const e = await page.encode!(
        { pictures, from, to, first, fps, scale: o.scale, width: W, height: H, bitrate: rc.bitrate, quantizer: rc.quantizer },
        o.signal,
      );
      done += to - from;
      o.onProgress?.(done, total);
      return e;
    }),
  );
  if (o.signal?.aborted) throw new Error(say('web.export_cancelled'));
  const description = parts[0].description;
  if (!description || parts.some((p) => !p.description || !same(p.description, description))) throw new Error('the stages encoded differently');
  const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target: new BufferTarget() });
  const video = new EncodedVideoPacketSource('avc');
  output.addVideoTrack(video, { frameRate: fps });
  await output.start();
  let meta: EncodedVideoChunkMetadata | undefined = { decoderConfig: { codec: avcCodec(description), codedWidth: W, codedHeight: H, description } };
  for (const p of parts.flatMap((e) => e.packets)) {
    await video.add(new EncodedPacket(new Uint8Array(p.data), p.key ? 'key' : 'delta', p.t / 1e6, p.d / 1e6), meta);
    meta = undefined;
  }
  video.close();
  await output.finalize();
  const buf = (output.target as BufferTarget).buffer!;
  if (o.cache && !o.signal?.aborted && pages.every((p) => !p.errors.length)) {
    for (const part of parts) for (const { n, blob } of part.pictures ?? []) o.cache.savePng(n, W, H, blob);
  }
  return { blob: new Blob([buf], { type: 'video/mp4' }), ext: 'mp4', width: W, height: H, frames: total, cached: 0, seconds: (performance.now() - t0) / 1000 };
}

const same = (a: ArrayBuffer, b: ArrayBuffer) => {
  if (a.byteLength !== b.byteLength) return false;
  const x = new Uint8Array(a);
  const y = new Uint8Array(b);
  return x.every((v, i) => v === y[i]);
};

/** The codec string an avcC names: avc1.<profile><constraints><level>. */
const avcCodec = (avcC: ArrayBuffer) => {
  const b = new Uint8Array(avcC);
  return `avc1.${[b[1], b[2], b[3]].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
};

/** The part `cut` of a picture as a frame. A picture a pixel short of the cut (a scale that rounds down) is padded
 * with see-through pixels, as drawing it on a canvas of the cut's size left them. */
export function fitted(p: Pixels, cut: { x: number; y: number; w: number; h: number }): VideoFrame {
  const init = { format: 'RGBA' as const, timestamp: 0 };
  if (cut.x + cut.w <= p.width && cut.y + cut.h <= p.height)
    return new VideoFrame(new Uint8Array(p.data), {
      ...init,
      codedWidth: p.width,
      codedHeight: p.height,
      visibleRect: { x: cut.x, y: cut.y, width: cut.w, height: cut.h },
    });
  const out = new Uint8Array(cut.w * cut.h * 4);
  const src = new Uint8Array(p.data);
  const w = Math.max(0, Math.min(cut.w, p.width - cut.x));
  for (let y = 0; y < Math.min(cut.h, p.height - cut.y); y++) {
    const at = ((cut.y + y) * p.width + cut.x) * 4;
    out.set(src.subarray(at, at + w * 4), y * cut.w * 4);
  }
  return new VideoFrame(out, { ...init, codedWidth: cut.w, codedHeight: cut.h });
}

/** The sound track (compiled meta.sounds) over [from, from + len) seconds as one stereo buffer: each sound trimmed (in, dur), faded, at its
 * volume and placed at its time, summed without normalising, the filter graph mixSounds gives ffmpeg on the desktop.
 * Web Audio is the page's: the engine worker sends it the sounds' bytes to mix (mixHandlers). */
async function mixSounds(dir: string, sounds: Sound[], from: number, len: number): Promise<Mix | null> {
  const parts: Part[] = [];
  for (const s of sounds) {
    const f = path.resolve(dir, s.src.replace(/^\//, ''));
    if (!fs.existsSync(f)) throw new Error(`sound ${s.src} not found`);
    const at = (s.at ?? 0) - from;
    const dur = Math.max(0, (s.dur ?? Infinity) - Math.max(0, -at));
    if (!(dur > 0) || at >= len) continue;
    parts.push({ s, bytes: (fs.readFileSync(f) as Uint8Array).slice() });
  }
  if (!parts.length) return null;
  if (typeof OfflineAudioContext === 'undefined' && hasPage())
    return page().call<Mix | null>(
      'audio.mix',
      [parts, from, len],
      parts.map((p) => p.bytes.buffer as ArrayBuffer),
    );
  return mixParts(parts, from, len);
}
