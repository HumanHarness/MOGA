// Export in the browser with the engine (docs/decisions/web.md, section 10, row 8): each frame is drawn by the engine
// and converted on the GPU into the planes every export encodes (`planes`: BT.709 Y′CbCr, limited range, NV12, the
// same pass as the desktop's, engine/src/encode/mod.rs `Convert`), then encoded by the browser's own encoder
// (WebCodecs, H.264) and written into an MP4 by Mediabunny. The frames read back wait for every clip frame and page
// they show, as `pixels` does (runtime/engine-serve.ts `exactly`), so frame n is always frame n. The film's sound is
// mixed by the engine (`mix`, engine/src/mix.rs, the desktop's mixer) from the sounds this browser decodes
// (`decodeSound`, handed in with `sound`), and encoded as AAC (Opus where the browser has no AAC) beside the picture.
import { load } from './engine-media.ts';
import type { Answered, Ask, Rate } from './engine-serve.ts';
import { ceilingAt, type Loudness, type Mixed, type SoundMaster } from '../core/sound-track.ts';

export type FilmExport = {
  /** the film's frame rate, as `meta` answers it */
  rate: Rate;
  /** frames [from, to) */
  from: number;
  to: number;
  /** constant quality, as the desktop's `--crf` (18 for a final film): the encoder's quantizer where this browser
   * offers one, else the bitrate */
  crf?: number;
  /** bits a second: the rate when no `crf` is given or the browser has no quantizer; about 6 Mbps for 1080p30
   * (Mediabunny's high quality) unless set */
  bitrate?: number;
  /** seconds between keyframes, 2 unless set (the desktop's) */
  keyframe?: number;
  /** the film's sounds (core/types.ts `Sound`, compiled meta.sounds), mixed under it; none: a silent film */
  sounds?: FilmSound[];
  /** what the composition does to its sounds' mix as a whole (its gain and true-peak limiter, docs/decisions/media.md#loudness) */
  master?: SoundMaster;
  /** a sound's file decoded to stereo 32-bit floats at 48 kHz, interleaved (null: no sound track, as a video's may lack) */
  decodeSound?: (src: string) => Promise<Float32Array | null>;
  /** the film's size when not the composition's (a render's scale): each frame's planes resized to it, even sides */
  size?: { width: number; height: number };
  /** the sound's bits a second, 192 kbps (the desktop's) unless set */
  audioBitrate?: number;
  signal?: AbortSignal;
  onProgress?: (done: number, total: number) => void;
};

/** One sound of the film, as core/types.ts `Sound` and engine/src/mix.rs `Sound` say it (seconds). */
export type FilmSound = {
  src: string;
  video?: true;
  at?: number;
  in?: number;
  dur?: number;
  volume?: number;
  fadeIn?: number;
  fadeOut?: number;
  gain?: [number, number][];
};

/** `rate`: how the encoder was told to spend (`quantizer`, else `variable` at a bitrate), as it was configured. */
export type FilmExported = {
  bytes: ArrayBuffer;
  width: number;
  height: number;
  frames: number;
  codec: string;
  rate: string;
  seconds: number;
  /** the sound's loudness after the master, when it has sound */
  sound?: Mixed;
};

/** BT.709 SDR, limited range: what the planes hold and the film is tagged with, as the desktop tags it. */
const BT709: VideoColorSpaceInit = {
  primaries: 'bt709',
  transfer: 'bt709',
  matrix: 'bt709',
  fullRange: false,
};

/** Mediabunny's high quality for H.264 at this size and rate: 6 Mbps for 1080p30, in proportion to the pixels a second. */
export const bitrateFor = (width: number, height: number, rate: Rate) =>
  Math.round(6_000_000 * ((width * height) / (1920 * 1080)) * (rate.num / rate.den / 30));

/** Exports frames [from, to) of the loaded composition to an MP4 (H.264) through `ask`: the engine's protocol, in its
 * worker or on the page (runtime/engine-client.ts). Throws where this browser cannot encode H.264 at the film's size. */
export async function exportFilm(ask: (req: Ask, bytes?: Uint8Array) => Promise<Answered>, o: FilmExport): Promise<FilmExported> {
  const {
    AudioSample,
    AudioSampleSource,
    BufferTarget,
    Mp4OutputFormat,
    Output,
    Quality,
    VideoSample,
    VideoSampleSource,
    canEncodeVideo,
    getFirstEncodableAudioCodec,
  } = await load();
  const began = performance.now();
  const total = Math.max(0, o.to - o.from);
  const read = async (frame: number) => {
    const a = await ask({ op: 'planes', at: { frame, rate: o.rate } });
    const answer = a.answer as {
      width: number;
      height: number;
      layout: string;
      error?: string;
    };
    if (answer.error) throw new Error(answer.error);
    if (!a.bytes || answer.layout !== 'nv12') throw new Error(`frame ${frame}: no planes read back`);
    const size = o.size;
    if (!size || (size.width === answer.width && size.height === answer.height)) return { width: answer.width, height: answer.height, bytes: a.bytes };
    return { ...size, bytes: resizeNv12(a.bytes, answer.width, answer.height, size.width, size.height) };
  };
  const first = await read(o.from);
  const { width, height } = first;
  const bitrate = o.bitrate ?? bitrateFor(width, height, o.rate);
  if (!(await canEncodeVideo('avc', { width, height, bitrate })))
    throw new Error(`this browser cannot encode H.264 at ${width}×${height}: export from the desktop app`);
  const target = new BufferTarget();
  const output = new Output({
    format: new Mp4OutputFormat({ fastStart: 'in-memory' }),
    target,
  });
  let codec = '';
  let rate = '';
  const source = new VideoSampleSource({
    codec: 'avc',
    bitrate: o.crf === undefined ? bitrate : new Quality({ quantizer: o.crf, bitrate }),
    keyFrameInterval: o.keyframe ?? 2,
    latencyMode: 'quality',
    onEncoderConfig: (c) => {
      codec = c.codec;
      rate = c.bitrateMode === 'quantizer' ? `quantizer ${o.crf}` : `${c.bitrateMode ?? 'variable'} ${c.bitrate} b/s`;
    },
  });
  output.addVideoTrack(source, { frameRate: o.rate.num / o.rate.den });
  const step = o.rate.den / o.rate.num;
  // the sound: each file decoded here and handed to the engine once, then mixed over the frames exported
  const audioBitrate = o.audioBitrate ?? 192_000;
  // lossy sound at a low rate peaks higher once decoded: the master's ceiling comes down a dB (ops/encode.ts ceilingAt)
  const master = o.master?.truePeak === undefined ? o.master : { ...o.master, truePeak: ceilingAt(o.master.truePeak, audioBitrate / 1000) };
  const heard = o.sounds?.length ? await mixSound(ask, o.sounds, o.decodeSound, o.from * step, total * step, master) : null;
  const mixed = heard?.pcm ?? null;
  // AAC as the desktop writes it; Opus (in the MP4) where the browser has no AAC encoder, as Chromium without its
  // proprietary codecs
  const audioCodec = mixed ? await getFirstEncodableAudioCodec(['aac', 'opus'], { numberOfChannels: 2, sampleRate: 48_000, bitrate: audioBitrate }) : null;
  if (mixed && !audioCodec) throw new Error('this browser can encode neither AAC nor Opus: export from the desktop app');
  const audio = mixed && audioCodec ? new AudioSampleSource({ codec: audioCodec, bitrate: audioBitrate }) : null;
  if (audio) output.addAudioTrack(audio);
  await output.start();
  if (audio && mixed) {
    await audio.add(new AudioSample({ data: mixed, format: 'f32', numberOfChannels: 2, sampleRate: 48_000, timestamp: 0 }));
    audio.close();
  }
  try {
    for (let i = 0; i < total; i++) {
      if (o.signal?.aborted) throw o.signal.reason ?? new Error('export stopped');
      const f = i === 0 ? first : await read(o.from + i);
      if (f.width !== width || f.height !== height) throw new Error(`frame ${o.from + i} is ${f.width}×${f.height}, not ${width}×${height}`);
      const sample = new VideoSample(f.bytes, {
        format: 'NV12',
        codedWidth: width,
        codedHeight: height,
        timestamp: i * step,
        duration: step,
        colorSpace: BT709,
      });
      try {
        await source.add(sample);
      } finally {
        sample.close();
      }
      o.onProgress?.(i + 1, total);
    }
    await output.finalize();
  } catch (e) {
    await output.cancel();
    throw e;
  }
  return {
    bytes: target.buffer!,
    width,
    height,
    frames: total,
    codec,
    rate,
    seconds: (performance.now() - began) / 1000,
    ...(heard?.loudness && { sound: { loudness: heard.loudness, limited: heard.limited ?? 0 } }),
  };
}

/** NV12 planes resized: Y′ at the new size and CbCr at half of it, each with a triangle filter as wide as the step
 * (bilinear going up, every pixel covered weighed in going down, as ffmpeg's and Pillow's area-aware filters do), in
 * the planes' own values, so the colours stay the engine's BT.709 exactly. */
export function resizeNv12(src: Uint8Array, sw: number, sh: number, dw: number, dh: number): Uint8Array {
  if (dw % 2 || dh % 2) throw new Error(`a film's sides are even: ${dw}×${dh}`);
  const out = new Uint8Array(dw * dh + dw * (dh / 2));
  resizePlane(src.subarray(0, sw * sh), sw, sh, 1, out.subarray(0, dw * dh), dw, dh);
  resizePlane(src.subarray(sw * sh), sw / 2, sh / 2, 2, out.subarray(dw * dh), dw / 2, dh / 2);
  return out;
}

/** Each output sample's taps along one axis: the input samples it weighs and how much. */
function taps(from: number, to: number): { first: Int32Array; count: Int32Array; weights: Float32Array; width: number } {
  const scale = from / to;
  const support = Math.max(1, scale);
  const width = Math.ceil(support) * 2 + 1;
  const first = new Int32Array(to);
  const count = new Int32Array(to);
  const weights = new Float32Array(to * width);
  for (let j = 0; j < to; j++) {
    const centre = (j + 0.5) * scale - 0.5;
    const lo = Math.max(0, Math.ceil(centre - support));
    const hi = Math.min(from - 1, Math.floor(centre + support));
    let sum = 0;
    let n = 0;
    for (let i = lo; i <= hi && n < width; i++, n++) {
      const w = Math.max(0, 1 - Math.abs(i - centre) / support);
      weights[j * width + n] = w;
      sum += w;
    }
    first[j] = lo;
    count[j] = n;
    for (let k = 0; k < n; k++) weights[j * width + k] /= sum || 1;
  }
  return { first, count, weights, width };
}

/** One plane of `channels` interleaved samples a pixel resized, rows then columns. */
function resizePlane(src: Uint8Array, sw: number, sh: number, channels: number, out: Uint8Array, dw: number, dh: number) {
  const x = taps(sw, dw);
  const y = taps(sh, dh);
  const rows = new Float32Array(dw * channels * sh);
  for (let r = 0; r < sh; r++)
    for (let j = 0; j < dw; j++)
      for (let c = 0; c < channels; c++) {
        let v = 0;
        for (let k = 0; k < x.count[j]!; k++) v += src[(r * sw + x.first[j]! + k) * channels + c]! * x.weights[j * x.width + k]!;
        rows[(r * dw + j) * channels + c] = v;
      }
  for (let r = 0; r < dh; r++)
    for (let j = 0; j < dw * channels; j++) {
      let v = 0;
      for (let k = 0; k < y.count[r]!; k++) v += rows[(y.first[r]! + k) * dw * channels + j]! * y.weights[r * y.width + k]!;
      out[r * dw * channels + j] = Math.max(0, Math.min(255, Math.round(v)));
    }
}

/** The engine's mix of `sounds` over the film's seconds [from, from + len), through `master`: stereo floats at 48 kHz,
 * interleaved, with its loudness; null when nothing plays there. */
export async function mixSound(
  ask: (req: Ask, bytes?: Uint8Array) => Promise<Answered>,
  sounds: FilmSound[],
  decode: FilmExport['decodeSound'],
  from: number,
  len: number,
  master: SoundMaster = {},
): Promise<{ pcm: Float32Array; loudness?: Loudness; limited?: number } | null> {
  if (!decode) throw new Error('a film with sound needs decodeSound');
  for (const src of new Set(sounds.map((s) => s.src))) {
    const samples = await decode(src);
    await ask({ op: 'sound', src }, samples ? new Uint8Array(samples.buffer, samples.byteOffset, samples.byteLength) : new Uint8Array());
  }
  const a = await ask({ op: 'mix', sounds, from, len, master, measure: true });
  const answer = a.answer as { frames: number; error?: string; loudness?: Loudness; limited?: number };
  if (answer.error) throw new Error(answer.error);
  if (!answer.frames || !a.bytes) return null;
  return {
    pcm: new Float32Array(a.bytes.buffer.slice(a.bytes.byteOffset, a.bytes.byteOffset + a.bytes.byteLength)),
    loudness: answer.loudness,
    limited: answer.limited,
  };
}
