// The tab's render stage in a sandboxed frame (docs: "Web engine in a worker"): a frame with no origin of its own runs
// in a process of its own in Chrome, so drawing and picturing frames never holds up the Studio's page. Such a frame
// cannot be scripted by the page, reach its service worker or be read for pixels, so this page talks to it in messages
// (web/src/stage.ts holds the other end):
//   page → { moga: 'files', seq, files: { <media/…>: Blob } }     ← { moga: 'filed', seq }: the media, as the preview's are handed
//   page → { moga: 'capture', seq, n, scale, alpha }             ← { moga: 'captured', seq, width, height, pixels } (moved)
//   page → { moga: 'eval', seq, source, arg }                    ← { moga: 'evaluated', seq, value } (a function's source)
//   page → { moga: 'encode', seq, from, to, … }                  ← { moga: 'encoded', seq, packets, description } (moved)
//     frames [from, to) painted and encoded to H.264 here, never read back; page → { moga: 'stop', seq } stops one
//   ← { moga: 'fetch', seq, url }  → { moga: 'fetched', seq, blob }   what the stage would ask the tab's service worker
//   ← { moga: 'error', message }                                  an error thrown in the stage
// Its other messages (load, its answers) are the stage's own protocol (runtime/host.ts).
import type { EncodeJob, EncodedPacket } from './stage-doc.ts';

type W = Window & {
  renderFrameIndex(n: number): void | Promise<void>;
  mogaSettled(): Promise<void>;
  mogaCapture(scale: number, alpha?: boolean): Promise<HTMLCanvasElement>;
  mogaPrepare?(gpu?: boolean): void;
  /** A URL the stage would ask this origin for, as one it can load (runtime/runtime.ts stills). */
  mogaFetchUrl?: (url: string) => Promise<string>;
};
const w = window as unknown as W;
type Ask =
  | { moga: 'files'; seq: number; files: Record<string, Blob> }
  | { moga: 'capture'; seq: number; n: number; scale: number; alpha?: boolean }
  | { moga: 'eval'; seq: number; source: string; arg: unknown }
  | ({ moga: 'encode'; seq: number } & EncodeJob)
  | { moga: 'stop'; seq: number }
  | { moga: 'fetched'; seq: number; blob?: Blob; error?: string };

/** Only a stage the tab made sandboxed talks this way: its origin is opaque. */
const bridged = window.origin === 'null' && parent !== window;
const tell = (m: object, transfer: Transferable[] = []) => parent.postMessage(m, '*', transfer);
let next = 0;
const fetching = new Map<number, { ok: (b: Blob) => void; fail: (e: Error) => void }>();
const urls = new Map<string, Promise<string>>();
/** The captures asked for, one after another: one frame painted and pictured at a time, however many are asked ahead. */
let painting: Promise<void> = Promise.resolve();

if (bridged) {
  // code layers draw pictures, as the tab's stage always asked (runtime/code.ts)
  (window as { mogaPictures?: boolean }).mogaPictures = true;
  addEventListener('error', (e) => tell({ moga: 'error', message: e.message }));
  // a still of a video layer (../footage?…): asked of the page, which asks its service worker; kept by URL
  w.mogaFetchUrl = (url) => {
    let u = urls.get(url);
    if (!u) {
      const seq = ++next;
      u = new Promise<Blob>((ok, fail) => {
        fetching.set(seq, { ok, fail });
        tell({ moga: 'fetch', seq, url });
      }).then((b) => URL.createObjectURL(b));
      urls.set(url, u);
      u.catch(() => urls.delete(url));
    }
    return u;
  };
  addEventListener('message', (e: MessageEvent) => {
    if (e.source !== parent) return;
    const d = e.data as Ask | null;
    if (!d || typeof d !== 'object' || !('moga' in d)) return;
    void answer(d);
  });
}

async function answer(d: Ask) {
  if (d.moga === 'files') {
    // handed to the stage as the preview hands its files (runtime/host.ts takeFiles), as blob: URLs of this frame
    const files = Object.fromEntries(Object.entries(d.files).map(([rel, b]) => [rel, URL.createObjectURL(b)]));
    postMessage(JSON.stringify({ type: 'files', files }), '*');
    // after the stage has them queued: the page's load comes after this answer, so after the files
    tell({ moga: 'filed', seq: d.seq });
  } else if (d.moga === 'fetched') {
    const f = fetching.get(d.seq);
    fetching.delete(d.seq);
    if (d.blob) f?.ok(d.blob);
    else f?.fail(new Error(d.error || 'not found'));
  } else if (d.moga === 'capture') {
    const mine = painting.then(() => capture(d));
    painting = mine;
    await mine;
  } else if (d.moga === 'encode') {
    const mine = painting.then(() => encode(d));
    painting = mine;
    await mine;
  } else if (d.moga === 'stop') {
    stopped.add(d.seq);
  } else if (d.moga === 'eval') {
    try {
      const fn = (w as unknown as { eval(s: string): (a: unknown) => unknown }).eval(`(${d.source})`);
      tell({ moga: 'evaluated', seq: d.seq, value: await fn(d.arg) });
    } catch (err) {
      tell({ moga: 'evaluated', seq: d.seq, error: String(err) });
    }
  }
}

async function capture(d: Extract<Ask, { moga: 'capture' }>) {
  try {
    w.mogaPrepare?.();
    await w.renderFrameIndex(d.n);
    await w.mogaSettled();
    // its pixels, not a bitmap: a bitmap moved to the page (another process) cost 24 ms a 1080p frame, read back where
    // it crossed; the pixels read here and moved cost a few
    const pic = await w.mogaCapture(d.scale, d.alpha);
    const { data, width, height } = pic.getContext('2d')!.getImageData(0, 0, pic.width, pic.height);
    tell({ moga: 'captured', seq: d.seq, width, height, pixels: data.buffer }, [data.buffer]);
  } catch (err) {
    tell({ moga: 'captured', seq: d.seq, error: String(err) });
  }
}

/** Encodes asked to stop (by their seq). */
const stopped = new Set<number>();
/** High, main, then baseline profile, level 5.1: whichever this browser's encoder takes. */
const AVC = ['avc1.640033', 'avc1.4d0033', 'avc1.42e033'];
/** The encoder, kept from one encode to the next while its settings are the same (configuring one costs a few tens of
 * ms); its decoder description comes once, with its first frame. */
type Coder = { key: string; enc: VideoEncoder; quantizer: number | null; description?: ArrayBuffer; out: EncodedPacket[]; failed?: Error };
let coder: Coder | null = null;

async function encoderFor(job: EncodeJob) {
  const key = JSON.stringify([job.width, job.height, job.fps, job.bitrate, job.quantizer]);
  if (!job.pictures && coder?.key === key && coder.enc.state === 'configured' && !coder.failed) return coder;
  if (coder?.enc.state !== 'closed') coder?.enc.close();
  coder = null;
  if (typeof VideoEncoder === 'undefined') throw new Error('no VideoEncoder in the stage');
  const base = { width: job.width, height: job.height, framerate: job.fps, latencyMode: 'quality', avc: { format: 'avc' } } as const;
  const tries: { config: VideoEncoderConfig; quantizer: number | null }[] = [];
  for (const codec of AVC) {
    if (job.quantizer !== null) tries.push({ config: { ...base, codec, bitrateMode: 'quantizer' as VideoEncoderBitrateMode }, quantizer: job.quantizer });
    tries.push({ config: { ...base, codec, bitrate: job.bitrate, bitrateMode: 'variable' }, quantizer: null });
  }
  for (const t of tries) {
    if (!(await VideoEncoder.isConfigSupported(t.config).catch(() => ({ supported: false }))).supported) continue;
    const c: Coder = {
      key,
      quantizer: t.quantizer,
      out: [],
      enc: new VideoEncoder({
        output: (chunk, meta) => {
          const desc = meta?.decoderConfig?.description;
          if (desc && !c.description) c.description = copyOf(desc);
          const data = new ArrayBuffer(chunk.byteLength);
          chunk.copyTo(data);
          c.out.push({ key: chunk.type === 'key', t: chunk.timestamp, d: chunk.duration ?? 0, data });
        },
        error: (e) => (c.failed = e instanceof Error ? e : new Error(String(e))),
      }),
    };
    c.enc.configure(t.config);
    coder = c;
    return c;
  }
  throw new Error('the stage encodes no H.264');
}

const copyOf = (b: AllowSharedBufferSource): ArrayBuffer =>
  ArrayBuffer.isView(b) ? (new Uint8Array(b.buffer, b.byteOffset, b.byteLength).slice().buffer as ArrayBuffer) : (b as ArrayBuffer).slice(0);

/** Paints frames [from, to) and encodes each as it is drawn, in the stage: the picture goes to the encoder from its
 * canvas, never read back to pixels and moved to the engine (8 MB a 1080p frame). */
async function encode(d: Extract<Ask, { moga: 'encode' }>) {
  try {
    const c = await encoderFor(d);
    c.out = [];
    // a canvas on the GPU: one the CPU reads (the pixels capture's) is drawn by the CPU
    w.mogaPrepare?.(true);
    let pad: OffscreenCanvas | null = null;
    const pictures: { n: number; blob: Blob }[] = [];
    let savedBytes = 0;
    let previousPaint = -2;
    const per = 1e6 / d.fps;
    for (let n = d.from; n < d.to; n++) {
      if (stopped.delete(d.seq)) throw new Error('stopped');
      if (c.failed) throw c.failed;
      const stored = d.pictures?.[n - d.from];
      const bitmap = stored ? await createImageBitmap(stored).catch(() => null) : null;
      let pic: HTMLCanvasElement | ImageBitmap | OffscreenCanvas;
      if (bitmap) pic = bitmap;
      else {
        await w.renderFrameIndex(n);
        await w.mogaSettled();
        // After a discontinuity the browser may still show the previous DOM picture on the first capture.
        if (previousPaint + 1 !== n) await w.mogaCapture(d.scale, false);
        previousPaint = n;
        const canvas = await w.mogaCapture(d.scale, false);
        pic = canvas;
        // Per-stage pending PNGs are bounded until the completed run reaches the worker's shared LRU.
        if (d.pictures && savedBytes < 8 * 1024 ** 2) {
          const blob = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, 'image/png'));
          if (blob && savedBytes + blob.size <= 8 * 1024 ** 2) {
            pictures.push({ n, blob });
            savedBytes += blob.size;
          }
        }
      }
      // Use the same canvas colour conversion for a restored picture and a fresh one.
      if (d.pictures || pic.width !== d.width || pic.height !== d.height) {
        pad ??= new OffscreenCanvas(d.width, d.height);
        const g = pad.getContext('2d')!;
        g.clearRect(0, 0, d.width, d.height);
        g.drawImage(pic, 0, 0);
        bitmap?.close();
        pic = pad;
      }
      const frame = new VideoFrame(pic, { timestamp: Math.round((n - d.first) * per), duration: Math.round(per) });
      const opts: VideoEncoderEncodeOptions & { avc?: { quantizer?: number } } = { keyFrame: n === d.from };
      if (c.quantizer !== null) opts.avc = { quantizer: c.quantizer };
      try {
        c.enc.encode(frame, opts);
      } finally {
        frame.close();
      }
      // painting runs ahead of the encoder by a frame or two, no more (memory)
      while (c.enc.encodeQueueSize > 2) await new Promise((r) => c.enc.addEventListener('dequeue', r, { once: true }));
    }
    await c.enc.flush();
    if (c.failed) throw c.failed;
    const packets = c.out;
    c.out = [];
    const description = c.description?.slice(0);
    tell({ moga: 'encoded', seq: d.seq, packets, description, pictures }, [...packets.map((p) => p.data), ...(description ? [description] : [])]);
  } catch (err) {
    // an encoder that failed or was stopped mid-way starts anew next time
    if (coder && coder.enc.state !== 'closed') coder.enc.close();
    coder = null;
    tell({ moga: 'encoded', seq: d.seq, error: String(err) });
  } finally {
    stopped.delete(d.seq);
  }
}
