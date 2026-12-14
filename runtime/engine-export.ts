// Export in the browser with the engine (docs/decisions/web.md, section 10, row 8): each frame is drawn by the engine
// and converted on the GPU into the planes every export encodes (`planes`: BT.709 Y′CbCr, limited range, NV12, the
// same pass as the desktop's, engine/src/encode/mod.rs `Convert`), then encoded by the browser's own encoder
// (WebCodecs, H.264) and written into an MP4 by Mediabunny. The frames read back wait for every clip frame and page
// they show, as `pixels` does (runtime/engine-serve.ts `exactly`), so frame n is always frame n. The film's sound is
// not written yet (the mixer, row 9).
import { load } from './engine-media.ts';
import type { Answered, Ask, Rate } from './engine-serve.ts';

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
  signal?: AbortSignal;
  onProgress?: (done: number, total: number) => void;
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
export async function exportFilm(ask: (req: Ask) => Promise<Answered>, o: FilmExport): Promise<FilmExported> {
  const { BufferTarget, Mp4OutputFormat, Output, Quality, VideoSample, VideoSampleSource, canEncodeVideo } = await load();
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
    return { width: answer.width, height: answer.height, bytes: a.bytes };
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
  await output.start();
  const step = o.rate.den / o.rate.num;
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
  };
}
