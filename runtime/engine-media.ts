// The engine worker's media driver (docs/decisions/web.md, section 4): on the web the engine opens nothing itself, it
// asks. After each frame it draws, the engine answers what it wants (engine/src/protocol.rs `wants`): a clip or
// picture it has not been handed (`open`), and the frames of each clip it will show. This driver opens each with
// mediabunny (demuxing a byte range at a time), says when a clip's frames are (`clip`), decodes the frames asked for
// with the browser's VideoDecoder (through mediabunny's VideoSampleSink) and hands each in (`frame`), and a picture
// decoded by the browser (`picture`), or an SVG or a grade's .cube table as it is (`file`, the web side of the files
// seam, crate::files). A frame goes in as the decoder's own Y′CbCr planes where the native backends would take it so
// (NV12 for 8-bit 4:2:0 in limited range, BT.709 or BT.601: untagged is BT.601, as ffmpeg's; a clip in camera Log,
// `interpret`, at its own depth, range and sampling), and the engine turns it into RGB in its shader as natively, so
// every browser shows the colours a render shows; anything else, or `planes: false`, as the browser's own conversion
// to RGBA. A clip decodes on one stream (one decoder) that each ask extends forward, so playing decodes each frame
// once from the key frame it started at; it seeks again only when the frame asked for is behind the frames it is
// decoding, or past a key frame they do not reach.
import type { Input, Source, VideoSampleSink } from 'mediabunny';
import { loadMediabunny } from './mediabunny-load.ts';

/** What the engine asks for, as `draw` and `pixels` answer it. */
export type Wanted = { src: string; reading?: string; preview?: string; frames: number[]; waited: boolean; open?: boolean };

/** One request to the engine (engine/src/protocol.rs), tagged by `op`, and its answer with any bytes. */
export type Ask = { op: string } & Record<string, unknown>;
export type Answered = { answer: any; bytes?: Uint8Array };

/** A project's files as the thread that has them reads them: a picture's or a table's bytes, and a clip as Mediabunny
 * reads it, a range at a time (a long video is never copied whole). */
export type ProjectFiles = { blob(src: string): Promise<Blob>; source(src: string): Source };

type Mb = typeof import('mediabunny');
let mb: Promise<Mb> | null = null;
let from: () => Promise<Mb> = loadMediabunny;
/** Where Mediabunny comes from, when it is not the build's own (a test's stand-in). */
export function mediabunnyFrom(load: () => Promise<Mb>) {
  from = load;
  mb = null;
}
/** Mediabunny, loaded the first time it is needed. */
export const load = () => (mb ??= from());

type Clip = {
  input: Input;
  sink: VideoSampleSink;
  times: number[];
  /** the frames (indices into `times`) a decoder can start at, ascending */
  keys: number[];
  tagged: VideoColorSpaceInit;
  turn: number;
  /** the frames being decoded, if any */
  stream: Stream | null;
};

/** One run of a clip's decoder: the frames asked of it in order, extended as asks come (see `pump`). */
type Stream = {
  /** asked for and not yet given to the decoder, ascending */
  pending: number[];
  /** given to the decoder and not yet come out, in the order given */
  flight: number[];
  /** the last frame given to the decoder */
  top: number;
  /** the frame the latest ask was drawn at: those before it that come out are no longer wanted */
  from: number;
  /** frames handed in (those since `from`, roughly) */
  out: Set<number>;
  /** the frame being handed in: a draw made before it lands still asks for it */
  handing: number | null;
  /** wakes the frames given to the decoder, waiting for an ask or for `from` to come out */
  wake: (() => void) | null;
  /** given its last frame (it finishes what it was given), or `stopped`: what it was given is no longer wanted */
  done: boolean;
  stopped: boolean;
  samples: AsyncGenerator<VideoSample | null, void, unknown>;
};

type VideoSample = import('mediabunny').VideoSample;

/** The last of the ascending `xs` at or before `x` (else the first). */
const atOrBefore = (xs: number[], x: number) => {
  let lo = 0,
    hi = xs.length - 1,
    found = xs[0] ?? 0;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (xs[mid]! <= x) {
      found = xs[mid]!;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return found;
};

const PICTURE = /\.(png|jpe?g|webp|gif|avif|bmp)$/i;
/** Files the engine reads as they are (`file`): an SVG, drawn as shapes, and a grade's .cube table. */
const AS_IS = /\.(svg|cube)$/i;

/** A file of the project in OPFS (the web version's store, web.md section 6), read-only: `dir` is the project's folder
 * under the origin's root. The File is a snapshot the browser reads a range at a time, as mediabunny asks. */
async function opfsFile(dir: string, src: string): Promise<File> {
  let d = await navigator.storage.getDirectory();
  const parts = [...dir.split('/'), ...src.replace(/^\.?\//, '').split('/')].filter(Boolean);
  for (const p of parts.slice(0, -1)) d = await d.getDirectoryHandle(p);
  return (await d.getFileHandle(parts.at(-1)!)).getFile();
}

/** Pixels of anything the browser draws (a decoded sample, a picture), as RGBA row by row. */
function rgba(draw: (ctx: OffscreenCanvasRenderingContext2D) => void, w: number, h: number): Uint8Array {
  const canvas = new OffscreenCanvas(w, h);
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  draw(ctx);
  return new Uint8Array(ctx.getImageData(0, 0, w, h).data.buffer);
}

/** The buffers a clip's frames are copied through, one frame at a time: a frame's bytes are copied into the engine
 * before the next is decoded (`ask` resolves), so the same two serve every frame rather than two new ones for each. */
type Buffers = { src?: Uint8Array; out?: Uint8Array };
const sized = (b: Uint8Array | undefined, n: number) => (b?.length === n ? b : new Uint8Array(n));

/** How a frame's Y′CbCr planes are laid out, as the engine's `frame` takes them (engine/src/protocol.rs `Ycbcr`). */
type Ycbcr = { matrix: 'bt709' | 'bt601' | 'bt2020'; sixteen: boolean; fullRange: boolean; sampling: '420' | '422' | '444' };

/** The planar formats a frame's planes are copied from: bits a sample and chroma sampling (NV12 interleaves its chroma). */
const FORMATS: Record<string, { depth: number; sampling: Ycbcr['sampling'] }> = {
  I420: { depth: 8, sampling: '420' },
  NV12: { depth: 8, sampling: '420' },
  I420P10: { depth: 10, sampling: '420' },
  I420P12: { depth: 12, sampling: '420' },
  I422: { depth: 8, sampling: '422' },
  I422P10: { depth: 10, sampling: '422' },
  I422P12: { depth: 12, sampling: '422' },
  I444: { depth: 8, sampling: '444' },
  I444P10: { depth: 10, sampling: '444' },
  I444P12: { depth: 12, sampling: '444' },
};

/**
 * A frame's Y′CbCr planes (Y′ rows, then Cb and Cr interleaved, 8 bits a sample or 16 with the value in the top
 * bits), as the engine takes them where a native backend would take the decoder's own planes too:
 * - a clip in camera Log (`interpreted`) at its own depth, range and sampling, so its code values come in as recorded,
 *   none cut off or rounded to 8 bits (a browser's RGBA expands limited range and clips); the matrix as the file tags
 *   it, or BT.709 when untagged, as natively;
 * - any other clip as NV12 when it is 8-bit 4:2:0 in limited range, with its matrix as the file tags it (`tagged`: a
 *   browser fills in BT.709 for an untagged frame, where ffmpeg and the native backends take BT.601).
 * Null otherwise (the browser's RGBA then), or when the browser will not copy its planes.
 */
export async function ycbcr(
  frame: VideoFrame,
  tagged: VideoColorSpaceInit,
  interpreted: boolean,
  keep: Buffers,
): Promise<{ bytes: Uint8Array; w: number; h: number; ycbcr: Ycbcr } | null> {
  // wider than the DOM types say: mediabunny reads BT.2020 too, as the WebCodecs spec names it
  const m: string | null | undefined = tagged.matrix;
  const matrix =
    m === 'bt709'
      ? 'bt709'
      : m === 'smpte170m' || m === 'bt470bg'
        ? 'bt601'
        : m === 'bt2020-ncl' && interpreted
          ? 'bt2020'
          : m == null
            ? interpreted
              ? 'bt709'
              : 'bt601'
            : null;
  const format = FORMATS[frame.format ?? ''];
  const fullRange = !!frame.colorSpace.fullRange;
  const { width: w, height: h } = frame.visibleRect ?? { width: frame.displayWidth, height: frame.displayHeight };
  if (!matrix || !format || w % 2 || h % 2) return null;
  if (!interpreted && (format.depth > 8 || format.sampling !== '420' || fullRange)) return null;
  const { depth, sampling } = format;
  const cw = sampling === '444' ? w : w / 2,
    ch = sampling === '420' ? h / 2 : h;
  try {
    const src = (keep.src = sized(keep.src, frame.allocationSize()));
    const planes = await frame.copyTo(src);
    const size = depth > 8 ? 2 : 1;
    const out = (keep.out = sized(keep.out, (w * h + cw * ch * 2) * size));
    if (depth === 8) {
      const y = planes[0]!;
      for (let r = 0; r < h; r++) out.set(src.subarray(y.offset + r * y.stride, y.offset + r * y.stride + w), r * w);
      if (frame.format === 'NV12') {
        const uv = planes[1]!;
        for (let r = 0; r < ch; r++) out.set(src.subarray(uv.offset + r * uv.stride, uv.offset + r * uv.stride + cw * 2), w * h + r * cw * 2);
      } else {
        const u = planes[1]!,
          v = planes[2]!;
        for (let r = 0; r < ch; r++) {
          const row = w * h + r * cw * 2;
          for (let c = 0; c < cw; c++) {
            out[row + 2 * c] = src[u.offset + r * u.stride + c]!;
            out[row + 2 * c + 1] = src[v.offset + r * v.stride + c]!;
          }
        }
      }
    } else {
      // samples are 16-bit little-endian with the value in the low bits; the engine takes it in the top bits
      const shift = 16 - depth;
      const at = new DataView(src.buffer, src.byteOffset, src.byteLength);
      const o = new DataView(out.buffer, out.byteOffset, out.byteLength);
      const [y, u, v] = [planes[0]!, planes[1]!, planes[2]!];
      for (let r = 0; r < h; r++) for (let c = 0; c < w; c++) o.setUint16((r * w + c) * 2, at.getUint16(y.offset + r * y.stride + c * 2, true) << shift, true);
      for (let r = 0; r < ch; r++) {
        const row = w * h + r * cw * 2;
        for (let c = 0; c < cw; c++) {
          o.setUint16((row + 2 * c) * 2, at.getUint16(u.offset + r * u.stride + c * 2, true) << shift, true);
          o.setUint16((row + 2 * c + 1) * 2, at.getUint16(v.offset + r * v.stride + c * 2, true) << shift, true);
        }
      }
    }
    return { bytes: out, w, h, ycbcr: { matrix, sixteen: depth > 8, fullRange, sampling } };
  } catch {
    return null;
  }
}

/**
 * Feeds the engine: `ask` speaks to it (engine-serve.ts), `url` says where a src is read from (the stage's media
 * route, a blob in the web version), `changed` is told when frames came that a drawing waited for, so a preview draws
 * again; `opts.opfs`, the project's folder in OPFS to read from instead (the web version), and `opts.unplayable` once for each clip or picture that cannot be opened or decoded here (a codec this browser
 * has no decoder for), so the Studio can say so: it is drawn without it. `opts.playable` once one of those clips opens after all.
 */
export function mediaDriver(
  ask: (req: Ask, bytes?: Uint8Array) => Promise<Answered>,
  url: (src: string) => string,
  changed: () => void,
  opts: { planes?: boolean; opfs?: string; files?: ProjectFiles; unplayable?: (src: string, error: string) => void; playable?: (src: string) => void } = {},
) {
  const planes = opts.planes ?? true;
  const clips = new Map<string, Promise<Clip | null>>();
  const keyOf = ({ src, preview, reading }: Pick<Wanted, 'src' | 'preview' | 'reading'>) => JSON.stringify([src, preview, reading]);
  // A preview's clip, by the preview's draw its timing came in or the engine last asked for it: its decoder is let go
  // two of the preview's draws after, as the engine lets go of the clip (Media::next_frame). Neither counts a frame
  // read back (`exact`): a resting preview's bake reads hundreds, and counting them let go of the paused frame's clip
  // (#1578). The engine starts the count when the timing comes in (Media::feed_for), so a clip opening is kept.
  const previews = new Map<string, number>();
  const opening = new Map<string, Promise<Clip | null>>();
  let draw = 0;
  /** A file's bytes: as the thread with the project's files reads it, from the project's folder in OPFS, or its route. */
  const blob = async (src: string): Promise<Blob> => {
    if (opts.files) return opts.files.blob(src);
    if (opts.opfs) return opfsFile(opts.opfs, src);
    const res = await fetch(url(src));
    if (!res.ok) throw new Error(`${res.status}`);
    return res.blob();
  };
  /** Each clip's colour interpretation (colour::camera's ids) when its tags do not say what it was recorded in, by
   * file (`fileOf`): a film names the same file as media/x.mov or /media/x.mov, as the engine finds it (Media::interpret). */
  const interpretations = new Map<string, string>();
  const fileOf = (src: string) => src.replace(/^\/+/, '');
  const pictures = new Set<string>();
  // what could not be opened or decoded, and why: never waited for again
  const broken = new Map<string, string>();
  // the files `unplayable` named, until one opens
  const lost = new Set<string>();
  const fail = (src: string, e: unknown, key = src) => {
    const error = e instanceof Error ? e.message : String(e);
    console.error(`engine media: ${src}: ${error}`);
    if (broken.has(key)) return;
    broken.set(key, error);
    lost.add(src);
    opts.unplayable?.(src, error);
  };

  const open = (w: Wanted): Promise<Clip | null> => {
    const { src, preview, reading } = w;
    const key = keyOf(w);
    const start = async () => {
      const m = await load();
      const read = async (source: Source) => {
        const input = new m.Input({ source, formats: m.ALL_FORMATS });
        try {
          const track = await input.getPrimaryVideoTrack();
          if (!track) throw new Error('it has no video track');
          if (!(await track.canDecode())) throw new Error('this browser cannot decode ' + (await track.getCodecParameterString()));
          const times: number[] = [];
          const keyTimes: number[] = [];
          for await (const p of new m.EncodedPacketSink(track).packets(undefined, undefined, { metadataOnly: true })) {
            times.push(p.timestamp);
            if (p.type === 'key') keyTimes.push(p.timestamp);
          }
          times.sort((a, b) => a - b);
          // a key frame's place among the frames in presentation order
          const keys = keyTimes.map((t) => times.indexOf(t)).sort((a, b) => a - b);
          const end = Math.max(await track.computeDuration(), times.at(-1) ?? 0);
          const turn = Math.round(track.rotation / 90) & 3;
          return { input, sink: new m.VideoSampleSink(track), times, keys, end, tagged: await track.getColorSpace(), turn, stream: null };
        } catch (e) {
          input.dispose();
          throw e;
        }
      };
      const proxy = async () => {
        if (reading || !preview || opts.files || opts.opfs || /^(https?|blob|data):/.test(src)) return null;
        // Studio's sandboxed frame is about:srcdoc. Use the same project base as the original.
        const route = url('footage?proxy&src=' + encodeURIComponent(src));
        const response = await fetch(route + '&timing');
        if (!response.ok) return null;
        const timing = (await response.json()) as { times: number[]; end: number; variant?: string } | null;
        if (!timing) return null;
        const clip = await read(new m.UrlSource(route + '&bytes&variant=' + encodeURIComponent(timing.variant ?? '')));
        if (clip.times.length === timing.times.length) return { clip, timing };
        clip.input.dispose();
        return null;
      };
      // An evicted cache entry or unsupported proxy falls back to the source. The decoder
      // uses the chosen file's timestamps, but the engine always receives the original ones.
      const cached = await proxy().catch(() => null);
      const clip =
        cached?.clip ??
        (await read(opts.files ? opts.files.source(src) : opts.opfs ? new m.BlobSource(await opfsFile(opts.opfs, src)) : new m.UrlSource(url(src))));
      const { times, end } = cached?.timing ?? clip;
      if (clips.get(key) !== kept) {
        clip.input.dispose();
        return null;
      }
      await ask({ op: 'clip', src, preview, reading, times, end });
      if (preview && clips.get(key) === kept) previews.set(key, draw);
      if (lost.delete(src)) opts.playable?.(src);
      return clip;
    };
    const kept: Promise<Clip | null> = start()
      .catch((e: unknown) => {
        if (clips.get(key) === kept) fail(src, e, key);
        return null;
      })
      .finally(() => {
        if (opening.get(key) === kept) opening.delete(key);
      });
    clips.set(key, kept);
    opening.set(key, kept);
    return kept;
  };

  /** A file handed to the engine undecoded. */
  const file = async (src: string) => {
    pictures.add(src);
    try {
      await ask({ op: 'file', src }, new Uint8Array(await (await blob(src)).arrayBuffer()));
      changed();
    } catch (e) {
      fail(src, e);
    }
  };

  const picture = async (src: string) => {
    pictures.add(src);
    try {
      // its values as stored, not converted by the browser: the engine converts them from the colour its ICC profile
      // says (a phone's Display P3), as natively (media::decode_picture), into its working space with nothing clipped
      const file = await blob(src);
      const [bitmap, colour] = await Promise.all([
        createImageBitmap(file, { colorSpaceConversion: 'none' }),
        file.arrayBuffer().then((b) => ask({ op: 'colour' }, new Uint8Array(b)).then((a) => a.answer)),
      ]);
      const px = rgba((ctx) => ctx.drawImage(bitmap, 0, 0), bitmap.width, bitmap.height);
      await ask({ op: 'picture', src, width: bitmap.width, height: bitmap.height, colour }, px);
      bitmap.close();
      changed();
    } catch (e) {
      fail(src, e);
    }
  };

  /**
   * Decodes the clip's frames asked for. Each ask (the frame drawn, then those the film shows next) extends the clip's
   * stream: a decoder starts at a key frame and decodes every frame up to the one asked for, so restarting it for each
   * ask, as a preview asks at every frame drawn, would decode from the key frame again each time and never catch up
   * with the clock (#1495). The stream gives the decoder the frames asked for in order, and decodes on past them while
   * the frame drawn has not come out yet (a decoder holds back its last frames until more come in, mediabunny holds
   * its last one until the next comes out); once it has, it waits for the next ask. It starts again only when the frame
   * drawn is behind the frames in flight (a jump back) or past a key frame they do not reach (a jump ahead), as its
   * frames in flight are then of no use.
   */
  const pump = (clip: Clip, w: Wanted) => {
    const key = keyOf(w);
    const current = clips.get(key);
    const from = w.frames[0]!;
    const asked = [...new Set(w.frames)].sort((a, b) => a - b);
    // A stream that has given the clip's last frame still brings out the frames in flight: it takes the ask (a frame
    // it will bring out is not decoded again by a second stream). Once they are out, a new one takes the ask.
    let s = clip.stream && !clip.stream.stopped && (!clip.stream.done || clip.stream.flight.length) ? clip.stream : null;
    if (s) {
      // The engine asks only for frames it does not hold (Media::wants), so a frame asked again after it was handed in
      // was let go by the engine, which keeps only a few: it is no longer out. The frame drawn, given to this decoder
      // already and neither out nor in flight, is then a jump back: the stream decodes again from there.
      for (const i of asked) if (i !== s.handing) s.out.delete(i);
      const behind = from <= s.top && !s.flight.includes(from) && from !== s.handing;
      const past = s.flight.length > 0 && atOrBefore(clip.keys, from) > s.top;
      if (behind || past) {
        stop(s);
        s = clip.stream = null;
      }
    }
    if (s) {
      s.from = from;
      // the frames given come out anyway; what is asked past them is given next
      s.pending = asked.filter((i) => i > s!.top);
      for (const i of s.out) if (i < from - 64) s.out.delete(i);
      s.wake?.();
      return;
    }
    s = clip.stream = start(clip, w, current, key, asked, from);
  };

  const stop = (s: Stream) => {
    s.done = s.stopped = true;
    s.wake?.();
    void s.samples.return(undefined).catch(() => {});
  };

  const start = (clip: Clip, w: Wanted, current: Promise<Clip | null> | undefined, key: string, asked: number[], from: number): Stream => {
    const { src, preview, reading } = w;
    const last = clip.times.length - 1;
    const s = { pending: asked, flight: [], top: -1, from, out: new Set(), handing: null, wake: null, done: false, stopped: false } as unknown as Stream;
    const stamps: AsyncIterableIterator<number> = {
      [Symbol.asyncIterator]: () => stamps,
      next: async () => {
        for (;;) {
          if (s.done) return { done: true, value: undefined };
          let i = s.pending.shift();
          // the frame drawn is given but has not come out: decode on (at the clip's end, let the decoder finish)
          if (i === undefined && !s.out.has(s.from) && s.from <= s.top) {
            if (s.top >= last) {
              s.done = true;
              return { done: true, value: undefined };
            }
            i = s.top + 1;
          }
          if (i !== undefined && clip.times[i] !== undefined) {
            s.flight.push(i);
            s.top = i;
            return { done: false, value: clip.times[i]! };
          }
          if (i !== undefined) continue;
          await new Promise<void>((r) => (s.wake = r));
          s.wake = null;
        }
      },
      return: async () => {
        s.done = true;
        return { done: true, value: undefined };
      },
    };
    s.samples = clip.sink.samplesAtTimestamps(stamps) as AsyncGenerator<VideoSample | null, void, unknown>;
    const gone = () => current !== clips.get(key) || s.stopped;
    const buffers: Buffers = {};
    void (async () => {
      try {
        for await (const sample of s.samples) {
          const index = s.flight.shift()!;
          if (gone()) {
            sample?.close();
            return;
          }
          // a frame before the one drawn last is no longer wanted
          if (!sample || index < s.from) {
            if (!sample) s.out.add(index);
            sample?.close();
            s.wake?.();
            continue;
          }
          const frame = planes ? sample.toVideoFrame() : null;
          const yuv = frame ? await ycbcr(frame, clip.tagged, reading ? reading !== 'original' : interpretations.has(fileOf(src)), buffers) : null;
          frame?.close();
          if (gone()) {
            sample.close();
            return;
          }
          s.handing = index;
          if (yuv) {
            sample.close();
            await ask({ op: 'frame', src, preview, reading, index, width: yuv.w, height: yuv.h, ycbcr: yuv.ycbcr, turn: clip.turn }, yuv.bytes);
          } else {
            // as stored, not turned: the engine turns it
            const vf = sample.toVideoFrame();
            const w = vf.displayWidth,
              h = vf.displayHeight;
            const px = rgba((ctx) => ctx.drawImage(vf, 0, 0), w, h);
            vf.close();
            sample.close();
            await ask({ op: 'frame', src, preview, reading, index, width: w, height: h, turn: clip.turn }, px);
          }
          s.out.add(index);
          s.handing = null;
          if (index === s.from) changed();
          s.wake?.();
        }
      } catch (e) {
        if (!gone()) fail(src, e, key);
      } finally {
        if (clip.stream === s) clip.stream = null;
        s.done = true;
      }
    })();
    return s;
  };

  /** Takes what a drawing answered it wants; `readback`: a frame read back, not one the preview shows. */
  const want = (wants: Wanted[] | undefined, readback = false) => {
    if (!readback) draw++;
    // Expire before taking new requests, just like Media::next_frame. An element
    // returning on the expiry draw needs its timing handed in again.
    for (const [key, seen] of readback ? [] : previews) {
      if (seen + 2 >= draw || opening.has(key)) continue;
      void clips.get(key)?.then((c) => c?.input.dispose());
      previews.delete(key);
      clips.delete(key);
      broken.delete(key);
    }
    for (const w of wants ?? []) {
      const key = keyOf(w);
      if (w.preview) previews.set(key, draw);
      if (w.open) {
        if (AS_IS.test(w.src)) {
          if (!pictures.has(w.src)) void file(w.src);
        } else if (PICTURE.test(w.src)) {
          if (!pictures.has(w.src)) void picture(w.src);
        } else if (!clips.has(key)) void open(w).then(() => changed());
        continue;
      }
      void clips.get(key)?.then((clip) => {
        if (!clip || !w.frames.length || clips.get(key) === undefined) return;
        pump(clip, w);
      });
    }
  };

  /** Draws `req` (a draw or pixels) until no frame it shows is missing: what an export does. */
  const exact = async (req: Ask, tries = 200): Promise<Answered> => {
    for (let i = 0; ; i++) {
      const a = await ask(req);
      const wants = (a.answer as { wants?: Wanted[] } | null)?.wants;
      want(wants, true);
      const missing = wants?.filter((w) => w.waited);
      if (!missing?.length) return a;
      for (const w of missing) {
        const error = broken.get(keyOf(w)) ?? broken.get(w.src);
        if (error !== undefined || i >= tries) {
          const frame = (req.at as { frame?: number } | undefined)?.frame;
          throw new Error(`Cannot read frame ${frame ?? '?'} from ${w.src}: ${error ?? 'media still pending after ' + tries + ' retries'}`);
        }
      }
      // wait for what it asked for to come in
      await Promise.all(clips.values());
      await new Promise((r) => setTimeout(r, 15));
    }
  };

  // An explicit change takes effect at the next request, even if the engine
  // already knows the original timestamps and never requests a second open.
  function refreshProxy() {
    for (const key of previews.keys()) {
      const [src, preview, reading] = JSON.parse(key) as [string, string, string | null];
      if (reading) continue;
      const previous = clips.get(key);
      broken.delete(key);
      void open({ src, preview, frames: [], waited: false, open: true }).finally(() => {
        void previous?.then((c) => c?.input.dispose());
        changed();
      });
    }
  }
  /** Lets go of the pictures and clips of these files, as the engine has: it asks for each again when it next draws it. */
  function forget(hit: (src: string) => boolean) {
    for (const src of pictures) {
      if (!hit(src)) continue;
      pictures.delete(src);
      broken.delete(src);
    }
    for (const [key, clip] of clips) {
      if (!hit((JSON.parse(key) as [string, string?])[0])) continue;
      clips.delete(key);
      opening.delete(key);
      previews.delete(key);
      broken.delete(key);
      void clip.then((c) => {
        if (c?.stream) stop(c.stream);
        c?.input.dispose();
      });
    }
    changed();
  }
  /**
   * Says what `src` was recorded in when its tags do not say: a colour interpretation's id (such as
   * `slog3-sgamut3cine`), or null to go by its tags again. A clip's frames then come in as their own planes (`ycbcr`).
   */
  async function interpret(src: string, colour: string | null) {
    const f = fileOf(src);
    if ((interpretations.get(f) ?? null) === colour) return;
    if (colour) interpretations.set(f, colour);
    else interpretations.delete(f);
    await ask({ op: 'interpret', src, colour });
    forget((name) => fileOf(name) === f);
  }
  /** The project's colour configuration was told to the engine, which lets go of every picture and clip to read it again. */
  const recoloured = () => forget(() => true);
  return { want, exact, refreshProxy, interpret, recoloured };
}
