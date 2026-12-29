// Export in the browser with the engine (docs/decisions/web.md, section 10, row 8): each frame is drawn by the engine
// and converted on the GPU into the planes every export encodes (`planes`: Y′CbCr in the film's colour, limited range,
// NV12, or 10-bit P010 in HDR, the same pass as the desktop's, engine/src/encode/mod.rs `Convert`), then encoded by the
// browser's own encoder (WebCodecs) and written by Mediabunny into an MP4 (H.264 or H.265) or a WebM (VP9). A transparent
// film's frames come as the engine's pixels, their ground left out, and leave as VP9 with an alpha channel beside it. The frames read back wait for every clip frame and page
// they show, as `pixels` does (runtime/engine-serve.ts `exactly`), so frame n is always frame n. The film's sound is
// mixed by the engine (`openMix`, engine/src/mix.rs, the desktop's mixer) from the sounds this browser decoded
// (`FilmSamples`), a stretch at a time, and encoded as AAC in an MP4 (Opus where the browser has no AAC) and as Opus in a
// WebM: no more of it is held for a longer film. The picture is made in parts (`encodePicture`) and the sound in a file
// of its own (`encodeSound`), which are kept when the export is cut off (web/src/engine-draw.ts) and put together at the
// end with nothing encoded again (`joinFilm`).
import type { Input, Source } from 'mediabunny';
import { load } from './engine-media.ts';
import type { Answered, Ask, Rate } from './engine-serve.ts';
import { ceilingAt, type Mixed, type SoundMaster } from '../core/sound-track.ts';

export type FilmCodec = 'h264' | 'h265' | 'vp9';

/** The colour a film leaves in (ops/encode.ts `Colour`): BT.709 SDR, Display P3, or HDR (PQ or HLG on BT.2020, 10-bit). */
export type FilmColour = 'sdr' | 'p3' | 'pq' | 'hlg';

export type FilmPicture = {
  /** the colour the engine was told to hand the planes over in (`deliver`), which the film is tagged with: sdr unless set */
  colour?: FilmColour;
  /** H.264 unless set; H.265 and VP9 (which writes a WebM) only where this browser encodes them */
  codec?: FilmCodec;
  /** the film without its ground, transparent there: only VP9 keeps it */
  alpha?: boolean;
  /** the part of the frame written, in the pixels it is drawn at, all of them even (ops/encode.ts `cropAt`) */
  crop?: FilmPart;
  /** the film's frame rate, as `meta` answers it */
  rate: Rate;
  /** the film's first frame, from which its keyframes are counted */
  start: number;
  /** frames [from, to), `from` the film's first or one a keyframe falls on */
  from: number;
  to: number;
  /** asked before each keyframe: true ends the file there, for the next one to go on from */
  enough?: () => boolean;
  /** the stream the film's other parts are (`PictureMade.stream`), which this one has to be too */
  stream?: string;
  /** constant quality, as the desktop's `--crf` (18 for a final film): the encoder's quantizer where this browser
   * offers one, else the bitrate */
  crf?: number;
  /** bits a second: the rate when no `crf` is given or the browser has no quantizer; about 6 Mbps for 1080p30
   * (Mediabunny's high quality) unless set */
  bitrate?: number;
  /** seconds between keyframes, 2 unless set (the desktop's) */
  keyframe?: number;
  write: Write;
  /** the film's size when not the composition's (a render's scale), even sides: each frame drawn at it by the engine */
  size?: { width: number; height: number };
  signal?: AbortSignal;
  /** told after each frame, with the frames made here */
  onFrame?: (made: number) => void;
};

/** Takes a file's bytes as they are made, each at its place in the file: what is written last may lie before what was
 * written first. A promise is waited for, and the encoders with it. */
export type Write = (bytes: Uint8Array, at: number) => void | Promise<void>;

export type FilmPart = { x: number; y: number; w: number; h: number };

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

/** Each sound's samples, decoded and kept by the caller: stereo floats at 48 kHz, interleaved. */
export type FilmSamples = {
  /** how many frames `src` has: 0 for a video with no sound of its own */
  frames(src: string): number;
  /** `frames` frames of `src` from frame `from` on, all of which it has; read by the mixer as it goes, so at once */
  read(src: string, from: number, frames: number): Float32Array;
};

/** A picture as it was made: frames [from, `to`) of the film. */
export type PictureMade = {
  to: number;
  width: number;
  height: number;
  codec: string;
  /** how the encoder was told to spend (`quantizer`, else `variable` at a bitrate), as it was configured */
  rate: string;
  /** what a decoder is set up with: pictures of one film are joined only where it is the same */
  stream: string;
};

/** The encoder writes another stream than the film's other parts are (another browser version, or another GPU). */
export class OtherStream extends Error {}

/** What the planes hold and the film is tagged with, as the desktop tags it (engine/src/colour.rs `h273`), limited range.
 * TypeScript's DOM types do not list the HDR names yet. */
const TAGS = {
  sdr: { primaries: 'bt709', transfer: 'bt709', matrix: 'bt709', fullRange: false },
  p3: { primaries: 'smpte432', transfer: 'bt709', matrix: 'bt709', fullRange: false },
  pq: { primaries: 'bt2020', transfer: 'pq', matrix: 'bt2020-ncl', fullRange: false },
  hlg: { primaries: 'bt2020', transfer: 'hlg', matrix: 'bt2020-ncl', fullRange: false },
} as unknown as Record<FilmColour, VideoColorSpaceInit>;

/** HEVC Main 10 at a film's size and rate, as WebCodecs names it: Mediabunny names 8-bit Main. */
export const main10 = (width: number, height: number, bitrate: number) => {
  // the level's most luma samples a picture and most bits a second at Main tier (H.265 table A.8, A.9)
  const levels = [
    [123, 2_228_224, 20_000_000],
    [150, 8_912_896, 25_000_000],
    [153, 8_912_896, 40_000_000],
  ] as const;
  const level = levels.find(([, picture, bits]) => width * height <= picture && bitrate <= bits)?.[0] ?? 183;
  return `hvc1.2.4.L${level}.B0`;
};

/** Whether an `hvcC` box (ISO/IEC 14496-15, 8.3.2.1) says its stream is HEVC Main 10 with 10-bit pictures. */
export const saysMain10 = (hvcC: Uint8Array) => hvcC.length > 18 && (hvcC[1]! & 0x1f) === 2 && (hvcC[17]! & 7) === 2 && (hvcC[18]! & 7) === 2;

/** Whether this browser really writes 10-bit H.265 at a size, found by encoding one frame. `isConfigSupported` does not
 * tell: WebKit says yes to Main 10, takes no 10-bit frame, and writes 8-bit Main from any other. */
export async function writesMain10(width: number, height: number): Promise<boolean> {
  const bitrate = 1_000_000;
  const config: VideoEncoderConfig = { codec: main10(width, height, bitrate), width, height, bitrate };
  let written: Uint8Array | undefined;
  let frame: VideoFrame | undefined;
  const encoder = new VideoEncoder({
    output: (_, meta) => {
      const d = meta?.decoderConfig?.description;
      if (d) written = ArrayBuffer.isView(d) ? new Uint8Array(d.buffer, d.byteOffset, d.byteLength) : new Uint8Array(d);
    },
    // `flush` rejects with it
    error: () => {},
  });
  try {
    encoder.configure(config);
    const planes = new Uint16Array(width * height + 2 * Math.ceil(width / 2) * Math.ceil(height / 2)).fill(512);
    frame = new VideoFrame(planes, { format: 'I420P10' as VideoPixelFormat, codedWidth: width, codedHeight: height, timestamp: 0, colorSpace: TAGS.pq });
    encoder.encode(frame, { keyFrame: true });
    await encoder.flush();
  } catch (e) {
    console.info(`no 10-bit H.265 here: ${e}`);
    return false;
  } finally {
    frame?.close();
    if (encoder.state !== 'closed') encoder.close();
  }
  return !!written && saysMain10(written);
}

/** 10-bit planes as the engine reads them back (P010: 16-bit words, the value in the top 10 bits, Cb and Cr
 * interleaved) as WebCodecs takes them: I420P10, the value in the low bits, each plane its own. */
export function i420p10(p010: Uint8Array, width: number, height: number): Uint8Array {
  const words = new Uint16Array(p010.buffer.slice(p010.byteOffset, p010.byteOffset + p010.byteLength));
  const out = new Uint16Array(words.length);
  const luma = width * height;
  const chroma = luma / 4;
  for (let i = 0; i < luma; i++) out[i] = words[i]! >> 6;
  for (let i = 0; i < chroma; i++) {
    out[luma + i] = words[luma + 2 * i]! >> 6;
    out[luma + chroma + i] = words[luma + 2 * i + 1]! >> 6;
  }
  return new Uint8Array(out.buffer);
}

/** A part of NV12 or P010 planes (`word` bytes a sample) with even sides at an even place. */
export function cutPlanes(planes: Uint8Array, width: number, height: number, part: FilmPart, word: 1 | 2): Uint8Array {
  const { x, y, w, h } = part;
  const out = new Uint8Array(((w * h * 3) / 2) * word);
  // the chroma rows follow the luma's, half as many and as wide: Cb and Cr side by side
  const rows = [...Array.from({ length: h }, (_, k) => y + k), ...Array.from({ length: h / 2 }, (_, k) => height + y / 2 + k)];
  rows.forEach((row, k) => out.set(planes.subarray((row * width + x) * word, (row * width + x + w) * word), k * w * word));
  return out;
}

/** A part (even sides) of the engine's pixels (RGBA, premultiplied) as VP9 with alpha is encoded from: I420A, BT.709
 * limited range as the planes of an opaque film, the colours no longer multiplied by the alpha, which is a plane of its
 * own. A block's chroma is its pixels' weighed by their alpha, so an edge does not take the colour of clear pixels. */
export function i420a(rgba: Uint8Array, width: number, part: FilmPart): Uint8Array {
  const { x, y, w, h } = part;
  const luma = w * h;
  const chroma = luma / 4;
  const out = new Uint8Array(luma * 2 + chroma * 2);
  out.fill(16, 0, luma);
  out.fill(128, luma, luma + chroma * 2);
  for (let by = 0; by < h; by += 2)
    for (let bx = 0; bx < w; bx += 2) {
      let [r, g, b, a] = [0, 0, 0, 0];
      for (let k = 0; k < 4; k++) {
        const [px, py] = [bx + (k & 1), by + (k >> 1)];
        const i = ((y + py) * width + x + px) * 4;
        const alpha = rgba[i + 3]!;
        if (!alpha) continue;
        const [pr, pg, pb] = [rgba[i]!, rgba[i + 1]!, rgba[i + 2]!];
        out[py * w + px] = 16.5 + (219 * Math.min(alpha, 0.2126 * pr + 0.7152 * pg + 0.0722 * pb)) / alpha;
        out[luma + chroma * 2 + py * w + px] = alpha;
        r += pr;
        g += pg;
        b += pb;
        a += alpha;
      }
      if (!a) continue;
      const light = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      const at = luma + (by / 2) * (w / 2) + bx / 2;
      out[at] = Math.max(16, Math.min(240, 128.5 + (224 * (b - light)) / 1.8556 / a));
      out[at + chroma] = Math.max(16, Math.min(240, 128.5 + (224 * (r - light)) / 1.5748 / a));
    }
  return out;
}

/** Mediabunny's high quality at this size and rate: 6 Mbps for 1080p30 in H.264, in proportion to the pixels a second;
 * H.265 and VP9 need 0.6 of it for the same picture. */
export const bitrateFor = (width: number, height: number, rate: Rate, codec: FilmCodec = 'h264') =>
  Math.round((codec === 'h264' ? 6_000_000 : 3_600_000) * ((width * height) / (1920 * 1080)) * (rate.num / rate.den / 30));

/** The codecs as Mediabunny names them, and as a person does. */
const TRACK = { h264: ['avc', 'H.264'], h265: ['hevc', 'H.265'], vp9: ['vp9', 'VP9'] } as const;

const hex = (d: AllowSharedBufferSource) =>
  Array.from(ArrayBuffer.isView(d) ? new Uint8Array(d.buffer, d.byteOffset, d.byteLength) : new Uint8Array(d), (b) => b.toString(16).padStart(2, '0')).join('');

/** Encodes frames of the loaded composition to a file of the picture alone, an MP4 (H.264 or H.265) or a WebM (VP9),
 * through `ask`: the engine's protocol, in its worker or on the page (runtime/engine-client.ts). Its times are from its
 * own first frame on. Throws where this browser cannot encode the codec at the film's size. */
export async function encodePicture(ask: (req: Ask, bytes?: Uint8Array) => Promise<Answered>, o: FilmPicture): Promise<PictureMade> {
  const { Mp4OutputFormat, Output, Quality, StreamTarget, VideoSample, VideoSampleSource, WebMOutputFormat, canEncodeVideo } = await load();
  const colour = o.colour ?? 'sdr';
  const hdr = colour === 'pq' || colour === 'hlg';
  const film = o.codec ?? 'h264';
  const [track, name] = TRACK[film];
  if (hdr && film !== 'h265') throw new Error(`HDR is 10-bit, which ${name} does not write: export it in H.265`);
  if (o.alpha && film !== 'vp9') throw new Error(`${name} keeps no transparency: export it in VP9 (WebM)`);
  if (o.alpha && colour !== 'sdr') throw new Error('a transparent film leaves in SDR');
  const read = async (frame: number) => {
    // drawn at the film's size by the engine (one draw, on the GPU), not drawn whole and resized here
    const how = o.alpha ? { op: 'pixels' as const, ground: false } : { op: 'planes' as const };
    const a = await ask({ ...how, at: { frame, rate: o.rate }, ...(o.size && { size: [o.size.width, o.size.height] }) });
    const answer = a.answer as {
      width: number;
      height: number;
      layout?: string;
      error?: string;
    };
    if (answer.error) throw new Error(answer.error);
    if (!a.bytes || (!o.alpha && answer.layout !== (hdr ? 'p010' : 'nv12'))) throw new Error(`frame ${frame}: no picture read back`);
    if (o.size && (o.size.width !== answer.width || o.size.height !== answer.height))
      throw new Error(`frame ${frame} came ${answer.width}×${answer.height}, not ${o.size.width}×${o.size.height}`);
    const whole = { x: 0, y: 0, w: answer.width, h: answer.height };
    const part = o.crop ?? whole;
    const { w: width, h: height } = part;
    if (o.alpha) return { width, height, bytes: i420a(a.bytes, answer.width, part) };
    const planes = o.crop ? cutPlanes(a.bytes, answer.width, answer.height, part, hdr ? 2 : 1) : a.bytes;
    return { width, height, bytes: hdr ? i420p10(planes, width, height) : planes };
  };
  const first = await read(o.from);
  const { width, height } = first;
  const bitrate = o.bitrate ?? bitrateFor(width, height, o.rate, film);
  const fullCodecString = hdr ? main10(width, height, bitrate) : undefined;
  if (!(await canEncodeVideo(track, { width, height, bitrate, fullCodecString })))
    throw new Error(`this browser cannot encode ${hdr ? '10-bit H.265' : name} at ${width}×${height}: export from the desktop app`);
  const output = new Output({ format: film === 'vp9' ? new WebMOutputFormat() : new Mp4OutputFormat(), target: new StreamTarget(fileStream(o.write)) });
  let codec = '';
  let rate = '';
  let stream: string | undefined;
  const source = new VideoSampleSource({
    codec: track,
    bitrate: o.crf === undefined ? bitrate : new Quality({ quantizer: o.crf, bitrate }),
    latencyMode: 'quality',
    ...(o.alpha && { alpha: 'keep' as const }),
    ...(fullCodecString && { fullCodecString }),
    onEncoderConfig: (c) => {
      codec = c.codec;
      rate = c.bitrateMode === 'quantizer' ? `quantizer ${o.crf}` : `${c.bitrateMode ?? 'variable'} ${c.bitrate} b/s`;
    },
    onEncodedPacket: (_, meta) => {
      const c = meta?.decoderConfig;
      if (c) stream ??= c.description ? `${c.codec} ${hex(c.description)}` : c.codec;
    },
  });
  output.addVideoTrack(source, { frameRate: o.rate.num / o.rate.den });
  const step = o.rate.den / o.rate.num;
  // the first frame of each stretch of `keyframe` seconds of the film, whichever file it is in
  const stretch = (frame: number) => Math.floor(((frame - o.start) * step) / (o.keyframe ?? 2) + 1e-6);
  const same = () => {
    if (o.stream !== undefined && stream !== undefined && stream !== o.stream) throw new OtherStream(`${name}: ${rate} (${codec})`);
  };
  let to = o.from;
  try {
    await output.start();
    for (; to < o.to; to++) {
      o.signal?.throwIfAborted();
      const keyFrame = to === o.from || stretch(to) !== stretch(to - 1);
      if (keyFrame && to > o.from && o.enough?.()) break;
      const f = to === o.from ? first : await read(to);
      if (f.width !== width || f.height !== height) throw new Error(`frame ${to} is ${f.width}×${f.height}, not ${width}×${height}`);
      const sample = new VideoSample(f.bytes, {
        format: o.alpha ? 'I420A' : hdr ? 'I420P10' : 'NV12',
        codedWidth: width,
        codedHeight: height,
        timestamp: (to - o.from) * step,
        duration: step,
        colorSpace: TAGS[colour],
      });
      try {
        await source.add(sample, { keyFrame });
      } finally {
        sample.close();
      }
      same();
      o.onFrame?.(to - o.from + 1);
    }
    await output.finalize();
    same();
  } catch (e) {
    // it says itself where it was cancelled or finalized already
    await output.cancel();
    throw e;
  }
  return { to, width, height, codec, rate, stream: stream! };
}

/** What a film's sound is encoded in: AAC in an MP4, as the desktop writes it; Opus there where the browser has no AAC
 * encoder, as Chromium without its proprietary codecs, and in a WebM, which carries no AAC. */
const soundCodec = async (film: FilmCodec, bitrate: number) => {
  const { getFirstEncodableAudioCodec } = await load();
  const kinds = film === 'vp9' ? (['opus'] as const) : (['aac', 'opus'] as const);
  const codec = await getFirstEncodableAudioCodec([...kinds], { numberOfChannels: 2, sampleRate: RATE, bitrate });
  if (!codec) throw new Error(`this browser cannot encode ${film === 'vp9' ? 'Opus' : 'AAC or Opus'}: export from the desktop app`);
  return codec;
};

/** Encodes a film's whole sound (`bitrate` bits a second, the desktop's 192 kbps unless set) to a file of its own of
 * the film's kind; its loudness after the master. */
export async function encodeSound(mix: SoundMix, o: { codec?: FilmCodec; bitrate?: number; write: Write; signal?: AbortSignal }): Promise<Mixed> {
  const { AudioSample, AudioSampleSource, Mp4OutputFormat, Output, StreamTarget, WebMOutputFormat } = await load();
  const film = o.codec ?? 'h264';
  const bitrate = o.bitrate ?? SOUND_BITRATE;
  const output = new Output({ format: film === 'vp9' ? new WebMOutputFormat() : new Mp4OutputFormat(), target: new StreamTarget(fileStream(o.write)) });
  const source = new AudioSampleSource({ codec: await soundCodec(film, bitrate), bitrate });
  output.addAudioTrack(source);
  try {
    await output.start();
    let sounded = 0;
    for (let pcm = mix.next(); pcm; pcm = mix.next()) {
      o.signal?.throwIfAborted();
      const sample = new AudioSample({ data: pcm, format: 'f32', numberOfChannels: 2, sampleRate: RATE, timestamp: sounded / RATE });
      try {
        await source.add(sample);
      } finally {
        sample.close();
      }
      sounded += pcm.length / 2;
    }
    await output.finalize();
  } catch (e) {
    await output.cancel();
    throw e;
  }
  return mix.finish();
}

/** A picture that is a part of a film: frames [from, to) of it. */
export type PicturePart = { from: number; to: number; file: Source };

/** Puts a film together from its pictures (encodePicture), one after the other, and its sound (encodeSound): nothing is
 * encoded again. */
export async function joinFilm(o: { codec?: FilmCodec; rate: Rate; parts: PicturePart[]; sound?: Source; write: Write; signal?: AbortSignal }): Promise<void> {
  const m = await load();
  const film = o.codec ?? 'h264';
  const [track] = TRACK[film];
  const step = o.rate.den / o.rate.num;
  const start = o.parts[0]!.from;
  const total = o.parts.at(-1)!.to - start;
  // an MP4's index comes first, so that it plays while it downloads, as the desktop's does: room is left for it, as
  // much as this many packets could need, and it is written there last (docs/decisions/web.md#export-memory)
  const output = new m.Output({
    format: film === 'vp9' ? new m.WebMOutputFormat() : new m.Mp4OutputFormat({ fastStart: 'reserve' }),
    target: new m.StreamTarget(fileStream(o.write)),
  });
  const inputs: Input[] = [];
  const opened = (file: Source) => {
    const input = new m.Input({ formats: [m.MP4, m.WEBM], source: file });
    inputs.push(input);
    return input;
  };
  try {
    const sound = o.sound && (await opened(o.sound).getPrimaryAudioTrack());
    const picture = new m.EncodedVideoPacketSource(track);
    output.addVideoTrack(picture, { frameRate: 1 / step, maximumPacketCount: total });
    const heard = sound ? new m.EncodedAudioPacketSource((await sound.getCodec())!) : undefined;
    if (heard) output.addAudioTrack(heard, { maximumPacketCount: soundPackets(total * step) });
    await output.start();

    const packets = sound ? new m.EncodedPacketSink(sound).packets() : undefined;
    let next = await packets?.next();
    const soundMeta = sound ? { decoderConfig: (await sound.getDecoderConfig())! } : undefined;
    // the sound under the picture so far and a second more, so that neither waits long in the muxer for the other
    const under = async (until: number) => {
      while (heard && packets && next && !next.done && next.value.timestamp < until) {
        await heard.add(next.value, soundMeta);
        next = await packets.next();
      }
    };
    for (const part of o.parts) {
      const input = opened(part.file);
      const pictures = (await input.getPrimaryVideoTrack())!;
      const meta = { decoderConfig: (await pictures.getDecoderConfig())! };
      let n = 0;
      for await (const p of new m.EncodedPacketSink(pictures).packets()) {
        o.signal?.throwIfAborted();
        // its place in the film counted in frames, so that no file's own rounding of times moves it
        const at = (part.from - start + Math.round(p.timestamp / step)) * step;
        await under(at + 1);
        await picture.add(new m.EncodedPacket(p.data, p.type, at, step, undefined, undefined, p.sideData), meta);
        n++;
      }
      if (n !== part.to - part.from) throw new Error(`frames ${part.from} to ${part.to - 1} of the film hold ${n} pictures`);
      input.dispose();
    }
    await under(Infinity);
    await output.finalize();
  } catch (e) {
    await output.cancel();
    throw e;
  } finally {
    for (const i of inputs) i.dispose();
  }
}

/** A film's sound's bits a second unless set: the desktop's. */
const SOUND_BITRATE = 192_000;
/** A master for sound encoded at `bitrate`: lossy sound at a low rate peaks higher once decoded, so its ceiling comes down a
 * dB (ops/encode.ts ceilingAt). */
export const masterAt = (master: SoundMaster | undefined, bitrate = SOUND_BITRATE): SoundMaster | undefined =>
  master?.truePeak === undefined ? master : { ...master, truePeak: ceilingAt(master.truePeak, bitrate / 1000) };

/** Samples a second of every mix. */
const RATE = 48_000;

/** The most packets `seconds` of sound come to: an Opus packet holds 20 ms and an AAC one 21, with a few more for what
 * the encoder leads in and out with. */
export const soundPackets = (seconds: number) => Math.ceil(seconds * 50) + 16;

/** A file being written, as Mediabunny's StreamTarget takes one. */
export const fileStream = (write: Write) =>
  new WritableStream<{ data: Uint8Array; position: number }>({ write: ({ data, position }) => write(data, position) });

/** The engine's `FilmMix` (engine/src/web.rs). */
type FilmMix = { next(): Float32Array | undefined; finish(): string; free(): void };
type MixerWasm = {
  default(): Promise<unknown>;
  openMix(asked: string, read: (src: string, from: number, frames: number) => Float32Array): FilmMix | undefined;
};

/** A film's sound as it is mixed, a stretch at a time. */
export type SoundMix = {
  /** the next samples (stereo floats at 48 kHz, interleaved), 0.2 s or a little less; null once it is over */
  next(): Float32Array | null;
  /** its loudness, once it is over */
  finish(): Mixed;
  /** lets go of it, wherever it is */
  free(): void;
};

/** The engine's mix of `sounds` over the film's seconds [from, from + len), through `master`; null when nothing plays
 * there. The mixer needs no graphics device: it runs on this thread, beside an engine or without one. */
export async function mixSound(
  sounds: FilmSound[],
  samples: FilmSamples | undefined,
  from: number,
  len: number,
  master: SoundMaster = {},
): Promise<SoundMix | null> {
  if (!samples) throw new Error('a film with sound needs its samples');
  const pkg = (await import('/engine/pkg/moga_gpu.js' as string)) as MixerWasm;
  await pkg.default();
  const frames = Object.fromEntries(sounds.map((s) => [s.src, samples.frames(s.src)]));
  const mix = pkg.openMix(JSON.stringify({ sounds, frames, from, len, master }), (src, at, n) => samples.read(src, at, n));
  if (!mix) return null;
  let over = false;
  return {
    next: () => mix.next() ?? null,
    finish: () => {
      over = true;
      return JSON.parse(mix.finish()) as Mixed;
    },
    // finish has taken it already
    free: () => {
      if (!over) mix.free();
      over = true;
    },
  };
}
