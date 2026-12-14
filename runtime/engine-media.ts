// The engine worker's media driver (docs/decisions/web.md, section 4): on the web the engine opens nothing itself, it
// asks. After each frame it draws, the engine answers what it wants (engine/src/protocol.rs `wants`): a clip or
// picture it has not been handed (`open`), and the frames of each clip it will show. This driver opens each with
// mediabunny (demuxing a byte range at a time), says when a clip's frames are (`clip`), decodes the frames asked for
// with the browser's VideoDecoder (through mediabunny's VideoSampleSink) and hands each in (`frame`), and a picture
// decoded by the browser (`picture`), or an SVG or a grade's .cube table as it is (`file`, the web side of the files
// seam, crate::files). A frame goes in as the decoder's own Y′CbCr planes (NV12) where the native
// backends would take it so (8-bit 4:2:0, limited range, BT.709 or BT.601: untagged is BT.601, as ffmpeg's), and the
// engine turns it into RGB in its shader as natively, so every browser shows the colours a render shows; anything
// else, or `planes: false`, as the browser's own conversion to RGBA. One clip decodes one run of frames at a time; a newer ask replaces the
// frames not yet started.
import type { Input, Source, VideoSampleSink } from 'mediabunny';

/** What the engine asks for, as `draw` and `pixels` answer it. */
export type Wanted = { src: string; preview?: string; frames: number[]; waited: boolean; open?: boolean };

/** One request to the engine (engine/src/protocol.rs), tagged by `op`, and its answer with any bytes. */
export type Ask = { op: string } & Record<string, unknown>;
export type Answered = { answer: any; bytes?: Uint8Array };

/** A project's files as the thread that has them reads them: a picture's or a table's bytes, and a clip as Mediabunny
 * reads it, a range at a time (a long video is never copied whole). */
export type ProjectFiles = { blob(src: string): Promise<Blob>; source(src: string): Source };

type Mb = typeof import('mediabunny');
const MEDIABUNNY = '/node_modules/mediabunny/dist/bundles/mediabunny.min.mjs';
let mb: Promise<Mb> | null = null;
let from = () => import(/* @vite-ignore */ MEDIABUNNY as string) as Promise<Mb>;
/** Where Mediabunny comes from: where the stage serves it, unless a bundle that has it says (the web version's kernel
 * worker, web/src/engine-draw.ts). */
export function mediabunnyFrom(load: () => Promise<Mb>) {
  from = load;
  mb = null;
}
/** Mediabunny, loaded the first time it is needed. */
export const load = () => (mb ??= from());

type Cursor = { index: number; samples: ReturnType<VideoSampleSink['samplesAtTimestamps']> };
type Clip = { input: Input; sink: VideoSampleSink; times: number[]; tagged: VideoColorSpaceInit; turn: number; next: number[]; busy: boolean; cursor?: Cursor };

function releaseCursor(clip: Clip) {
  void clip.cursor?.samples.return();
  clip.cursor = undefined;
}

function dispose(clip: Clip | null) {
  if (!clip) return;
  releaseCursor(clip);
  clip.input.dispose();
}

// After the initial read-ahead the engine usually asks for one new frame per draw.
// Let Mediabunny pull timestamps lazily so successive draws share its bounded decode queue.
function* forward(times: number[], index: number) {
  for (; index < times.length; index++) yield times[index]!;
}

async function* readRun(clip: Clip, run: number[], live: boolean) {
  const start = run[0]!;
  if (!live || !run.every((index, k) => index === start + k)) {
    releaseCursor(clip);
    yield* clip.sink.samplesAtTimestamps(run.map((i) => clip.times[i]!).filter((t) => t !== undefined));
    return;
  }
  if (clip.cursor?.index !== start) {
    releaseCursor(clip);
    clip.cursor = { index: start, samples: clip.sink.samplesAtTimestamps(forward(clip.times, start)) };
  }
  const cursor = clip.cursor;
  for (const _ of run) {
    const sample = await cursor.samples.next();
    if (sample.done) return;
    cursor.index++;
    yield sample.value;
  }
}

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

/** A frame's Y′CbCr planes as NV12 (Y′ rows, then Cb and Cr interleaved), with its matrix as the file tags it
 * (`tagged`: a browser fills in BT.709 for an untagged frame, where ffmpeg and the native backends take BT.601); null
 * when it is not 8-bit 4:2:0 in limited range with a matrix the engine knows, or the browser will not copy its planes. */
async function nv12(frame: VideoFrame, tagged: VideoColorSpaceInit): Promise<{ bytes: Uint8Array; w: number; h: number; matrix: 'bt709' | 'bt601' } | null> {
  const cs = frame.colorSpace;
  const m = tagged.matrix;
  const matrix = m === 'bt709' ? 'bt709' : m == null || m === 'smpte170m' || m === 'bt470bg' ? 'bt601' : null;
  const { width: w, height: h } = frame.visibleRect ?? { width: frame.displayWidth, height: frame.displayHeight };
  if (!matrix || cs.fullRange || (frame.format !== 'I420' && frame.format !== 'NV12') || w % 2 || h % 2) return null;
  try {
    const src = new Uint8Array(frame.allocationSize());
    const planes = await frame.copyTo(src);
    const cw = w / 2,
      ch = h / 2;
    const out = new Uint8Array(w * h + cw * 2 * ch);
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
    return { bytes: out, w, h, matrix };
  } catch {
    return null;
  }
}

/**
 * Feeds the engine: `ask` speaks to it (engine-serve.ts), `url` says where a src is read from (the stage's media
 * route, a blob in the web version), `changed` is told when frames came that a drawing waited for, so a preview draws
 * again; `opts.opfs`, the project's folder in OPFS to read from instead (the web version), and `opts.unplayable` once for each clip or picture that cannot be opened or decoded here (a codec this browser
 * has no decoder for), so the Studio can say so: it is drawn without it.
 */
export function mediaDriver(
  ask: (req: Ask, bytes?: Uint8Array) => Promise<Answered>,
  url: (src: string) => string,
  changed: () => void,
  opts: { planes?: boolean; opfs?: string; files?: ProjectFiles; playing?: () => boolean; unplayable?: (src: string, error: string) => void } = {},
) {
  const planes = opts.planes ?? true;
  const clips = new Map<string, Promise<Clip | null>>();
  const keyOf = ({ src, preview }: Pick<Wanted, 'src' | 'preview'>) => JSON.stringify([src, preview]);
  const previews = new Map<string, number>();
  let draw = 0;
  /** A file's bytes: as the thread with the project's files reads it, from the project's folder in OPFS, or its route. */
  const blob = async (src: string): Promise<Blob> => {
    if (opts.files) return opts.files.blob(src);
    if (opts.opfs) return opfsFile(opts.opfs, src);
    const res = await fetch(url(src));
    if (!res.ok) throw new Error(`${res.status}`);
    return res.blob();
  };
  const pictures = new Set<string>();
  // what could not be opened or decoded, and why: never waited for again
  const broken = new Map<string, string>();
  const fail = (src: string, e: unknown, key = src) => {
    const error = e instanceof Error ? e.message : String(e);
    console.error(`engine media: ${src}: ${error}`);
    if (broken.has(key)) return;
    broken.set(key, error);
    opts.unplayable?.(src, error);
  };

  const open = (w: Wanted): Promise<Clip | null> => {
    const { src, preview } = w;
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
          for await (const p of new m.EncodedPacketSink(track).packets(undefined, undefined, { metadataOnly: true })) times.push(p.timestamp);
          times.sort((a, b) => a - b);
          const end = Math.max(await track.computeDuration(), times.at(-1) ?? 0);
          const turn = Math.round(track.rotation / 90) & 3;
          return { input, sink: new m.VideoSampleSink(track), times, end, tagged: await track.getColorSpace(), turn, next: [], busy: false };
        } catch (e) {
          input.dispose();
          throw e;
        }
      };
      const proxy = async () => {
        if (!preview || opts.files || opts.opfs || /^(https?|blob|data):/.test(src)) return null;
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
      await ask({ op: 'clip', src, preview, times, end });
      return clip;
    };
    const kept: Promise<Clip | null> = start().catch((e: unknown) => {
      if (clips.get(key) === kept) fail(src, e, key);
      return null;
    });
    clips.set(key, kept);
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

  /** Decodes the clip's frames asked for, one run at a time, newest ask first. */
  const pump = async (clip: Clip, w: Wanted) => {
    const { src, preview } = w;
    const key = keyOf(w);
    const current = clips.get(key);
    if (clip.busy) return;
    clip.busy = true;
    try {
      while (current && current === clips.get(key) && clip.next.length) {
        const run = clip.next;
        clip.next = [];
        let k = 0;
        for await (const sample of readRun(clip, run, !!preview && !!opts.playing?.())) {
          if (current !== clips.get(key)) {
            sample?.close();
            return;
          }
          const index = run[k++]!;
          if (!sample) continue;
          const frame = planes ? sample.toVideoFrame() : null;
          const yuv = frame ? await nv12(frame, clip.tagged) : null;
          frame?.close();
          if (current !== clips.get(key)) {
            sample.close();
            return;
          }
          if (yuv) {
            sample.close();
            await ask({ op: 'frame', src, preview, index, width: yuv.w, height: yuv.h, nv12: yuv.matrix, turn: clip.turn }, yuv.bytes);
          } else {
            // as stored, not turned: the engine turns it
            const vf = sample.toVideoFrame();
            const w = vf.displayWidth,
              h = vf.displayHeight;
            const px = rgba((ctx) => ctx.drawImage(vf, 0, 0), w, h);
            vf.close();
            sample.close();
            await ask({ op: 'frame', src, preview, index, width: w, height: h, turn: clip.turn }, px);
          }
          if (k === 1) changed();
          // A new draw can still ask for the frame being handed over. Keep the matching
          // tail of this batch, but let a seek replace it immediately.
          if (clip.next.length) {
            if (!preview) break;
            if (clip.next[0] === index) clip.next = clip.next.slice(1);
            if (!clip.next.length || clip.next[0] !== run[k]) break;
          }
        }
      }
    } catch (e) {
      releaseCursor(clip);
      if (current === clips.get(key)) fail(src, e, key);
    } finally {
      clip.busy = false;
      if (!opts.playing?.()) releaseCursor(clip);
    }
  };

  /** Takes what a drawing answered it wants. */
  const want = (wants: Wanted[] | undefined) => {
    draw++;
    // Expire before taking new requests, just like Media::next_frame. An element
    // returning on the expiry draw needs its timing handed in again.
    for (const [key, seen] of previews) {
      if (seen + 2 >= draw) continue;
      void clips.get(key)?.then(dispose);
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
        if (!clip || !w.frames.length) return;
        clip.next = w.frames;
        void pump(clip, w);
      });
    }
  };

  /** Draws `req` (a draw or pixels) until no frame it shows is missing: what an export does. */
  const exact = async (req: Ask, tries = 200): Promise<Answered> => {
    for (let i = 0; ; i++) {
      const a = await ask(req);
      const wants = (a.answer as { wants?: Wanted[] } | null)?.wants;
      want(wants);
      if (!wants?.some((w) => w.waited && !broken.has(w.src) && !broken.has(keyOf(w))) || i >= tries) return a;
      // wait for what it asked for to come in
      await Promise.all(clips.values());
      await new Promise((r) => setTimeout(r, 15));
    }
  };

  // An explicit change takes effect at the next request, even if the engine
  // already knows the original timestamps and never requests a second open.
  function refreshProxy() {
    for (const key of previews.keys()) {
      const [src, preview] = JSON.parse(key) as [string, string];
      const previous = clips.get(key);
      broken.delete(key);
      void open({ src, preview, frames: [], waited: false, open: true }).finally(() => {
        void previous?.then(dispose);
        changed();
      });
    }
  }
  function pause() {
    for (const key of previews.keys())
      void clips.get(key)?.then((clip) => {
        if (clip && !clip.busy) releaseCursor(clip);
      });
  }
  return { want, exact, refreshProxy, pause };
}
