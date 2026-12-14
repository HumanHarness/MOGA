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
export type Wanted = { src: string; frames: number[]; waited: boolean; open?: boolean };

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

type Clip = { input: Input; sink: VideoSampleSink; times: number[]; tagged: VideoColorSpaceInit; turn: number; next: number[]; busy: boolean };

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
  opts: { planes?: boolean; opfs?: string; files?: ProjectFiles; unplayable?: (src: string, error: string) => void } = {},
) {
  const planes = opts.planes ?? true;
  const clips = new Map<string, Promise<Clip | null>>();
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
  const fail = (src: string, e: unknown) => {
    const error = e instanceof Error ? e.message : String(e);
    console.error(`engine media: ${src}: ${error}`);
    if (broken.has(src)) return;
    broken.set(src, error);
    opts.unplayable?.(src, error);
  };

  const open = (src: string): Promise<Clip | null> => {
    const got = (async () => {
      const m = await load();
      const source = opts.files ? opts.files.source(src) : opts.opfs ? new m.BlobSource(await opfsFile(opts.opfs, src)) : new m.UrlSource(url(src));
      const input = new m.Input({ source, formats: m.ALL_FORMATS });
      const track = await input.getPrimaryVideoTrack();
      if (!track) throw new Error('it has no video track');
      if (!(await track.canDecode())) throw new Error(`this browser cannot decode ${await track.getCodecParameterString()}`);
      // every frame's time in presentation order, from the packets alone (nothing decoded)
      const times: number[] = [];
      for await (const p of new m.EncodedPacketSink(track).packets(undefined, undefined, { metadataOnly: true })) times.push(p.timestamp);
      times.sort((a, b) => a - b);
      const end = Math.max(await track.computeDuration(), times.length ? times[times.length - 1]! : 0);
      await ask({ op: 'clip', src, times, end });
      // quarter turns clockwise it is shown with (a phone video recorded upright is stored on its side): the engine
      // turns the frames, which are handed in as stored
      const turn = Math.round(track.rotation / 90) & 3;
      return { input, sink: new m.VideoSampleSink(track), times, tagged: await track.getColorSpace(), turn, next: [], busy: false };
    })();
    const kept = got.catch((e: unknown) => {
      fail(src, e);
      return null;
    });
    clips.set(src, kept);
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
  const pump = async (clip: Clip, src: string) => {
    if (clip.busy) return;
    clip.busy = true;
    try {
      while (clip.next.length) {
        const run = clip.next;
        clip.next = [];
        const times = run.map((i) => clip.times[i]!).filter((t) => t !== undefined);
        let k = 0;
        for await (const sample of clip.sink.samplesAtTimestamps(times)) {
          const index = run[k++]!;
          if (!sample) continue;
          const frame = planes ? sample.toVideoFrame() : null;
          const yuv = frame ? await nv12(frame, clip.tagged) : null;
          frame?.close();
          if (yuv) {
            sample.close();
            await ask({ op: 'frame', src, index, width: yuv.w, height: yuv.h, nv12: yuv.matrix, turn: clip.turn }, yuv.bytes);
          } else {
            // as stored, not turned: the engine turns it
            const vf = sample.toVideoFrame();
            const w = vf.displayWidth,
              h = vf.displayHeight;
            const px = rgba((ctx) => ctx.drawImage(vf, 0, 0), w, h);
            vf.close();
            sample.close();
            await ask({ op: 'frame', src, index, width: w, height: h, turn: clip.turn }, px);
          }
          if (k === 1) changed();
          // a newer ask came: the rest of this run is no longer what is wanted next
          if (clip.next.length) break;
        }
      }
    } catch (e) {
      fail(src, e);
    } finally {
      clip.busy = false;
    }
  };

  /** Takes what a drawing answered it wants. */
  const want = (wants: Wanted[] | undefined) => {
    for (const w of wants ?? []) {
      if (w.open) {
        if (AS_IS.test(w.src)) {
          if (!pictures.has(w.src)) void file(w.src);
        } else if (PICTURE.test(w.src)) {
          if (!pictures.has(w.src)) void picture(w.src);
        } else if (!clips.has(w.src)) void open(w.src).then(() => changed());
        continue;
      }
      void clips.get(w.src)?.then((clip) => {
        if (!clip || !w.frames.length) return;
        clip.next = w.frames;
        void pump(clip, w.src);
      });
    }
  };

  /** Draws `req` (a draw or pixels) until no frame it shows is missing: what an export does. */
  const exact = async (req: Ask, tries = 200): Promise<Answered> => {
    for (let i = 0; ; i++) {
      const a = await ask(req);
      const wants = (a.answer as { wants?: Wanted[] } | null)?.wants;
      want(wants);
      if (!wants?.some((w) => w.waited && !broken.has(w.src)) || i >= tries) return a;
      // wait for what it asked for to come in
      await Promise.all(clips.values());
      await new Promise((r) => setTimeout(r, 15));
    }
  };

  return { want, exact };
}
