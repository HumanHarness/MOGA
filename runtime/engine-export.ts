// Export in the browser with the engine (docs/decisions/web.md, section 10, row 8): each frame is drawn by the engine
// and converted on the GPU into the planes every export encodes (`planes`: BT.709 Y′CbCr, limited range, NV12, the
// same pass as the desktop's, engine/src/encode/mod.rs `Convert`), then encoded by the browser's own encoder
// (WebCodecs, H.264 or H.265) and written into an MP4 by Mediabunny. The frames read back wait for every clip frame and page
// they show, as `pixels` does (runtime/engine-serve.ts `exactly`), so frame n is always frame n. The film's sound is
// mixed by the engine (`mix`, engine/src/mix.rs, the desktop's mixer) from the sounds this browser decodes
// (`decodeSound`, handed in with `sound`), and encoded as AAC (Opus where the browser has no AAC) beside the picture.
import { load } from './engine-media.ts';
import type { Answered, Ask, Rate } from './engine-serve.ts';
import { ceilingAt, type Loudness, type Mixed, type SoundMaster } from '../core/sound-track.ts';

export type FilmCodec = 'h264' | 'h265';

export type FilmExport = {
  /** H.264 unless set; H.265 only where this browser encodes it */
  codec?: FilmCodec;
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
  /** the film's size when not the composition's (a render's scale), even sides: each frame drawn at it by the engine */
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

/** Mediabunny's high quality at this size and rate: 6 Mbps for 1080p30 in H.264, in proportion to the pixels a second;
 * H.265 needs 0.6 of it for the same picture. */
export const bitrateFor = (width: number, height: number, rate: Rate, codec: FilmCodec = 'h264') =>
  Math.round((codec === 'h265' ? 3_600_000 : 6_000_000) * ((width * height) / (1920 * 1080)) * (rate.num / rate.den / 30));

/** Exports frames [from, to) of the loaded composition to an MP4 (H.264 or H.265) through `ask`: the engine's protocol, in its
 * worker or on the page (runtime/engine-client.ts). Throws where this browser cannot encode the codec at the film's size. */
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
    // drawn at the film's size by the engine (one draw, on the GPU), not drawn whole and resized here
    const a = await ask({ op: 'planes', at: { frame, rate: o.rate }, ...(o.size && { size: [o.size.width, o.size.height] }) });
    const answer = a.answer as {
      width: number;
      height: number;
      layout: string;
      error?: string;
    };
    if (answer.error) throw new Error(answer.error);
    if (!a.bytes || answer.layout !== 'nv12') throw new Error(`frame ${frame}: no planes read back`);
    if (o.size && (o.size.width !== answer.width || o.size.height !== answer.height))
      throw new Error(`frame ${frame} came ${answer.width}×${answer.height}, not ${o.size.width}×${o.size.height}`);
    return { width: answer.width, height: answer.height, bytes: a.bytes };
  };
  const first = await read(o.from);
  const { width, height } = first;
  const film = o.codec ?? 'h264';
  const track = film === 'h265' ? ('hevc' as const) : ('avc' as const);
  const bitrate = o.bitrate ?? bitrateFor(width, height, o.rate, film);
  if (!(await canEncodeVideo(track, { width, height, bitrate })))
    throw new Error(`this browser cannot encode ${film === 'h265' ? 'H.265' : 'H.264'} at ${width}×${height}: export from the desktop app`);
  const target = new BufferTarget();
  const output = new Output({
    format: new Mp4OutputFormat({ fastStart: 'in-memory' }),
    target,
  });
  let codec = '';
  let rate = '';
  const source = new VideoSampleSource({
    codec: track,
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
