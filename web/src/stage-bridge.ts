// The tab's render stage in a sandboxed frame (docs: "Web engine in a worker"): a frame with no origin of its own runs
// in a process of its own in Chrome, so drawing and picturing frames never holds up the Studio's page. Such a frame
// cannot be scripted by the page, reach its service worker or be read for pixels, so this page talks to it in messages
// (web/src/stage.ts holds the other end):
//   page → { moga: 'files', seq, files: { <media/…>: Blob } }     ← { moga: 'filed', seq }: the media, as the preview's are handed
//   page → { moga: 'capture', seq, n, scale, alpha }             ← { moga: 'captured', seq, width, height, pixels } (moved)
//   page → { moga: 'eval', seq, source, arg }                    ← { moga: 'evaluated', seq, value } (a function's source)
//   ← { moga: 'fetch', seq, url }  → { moga: 'fetched', seq, blob }   what the stage would ask the tab's service worker
//   ← { moga: 'error', message }                                  an error thrown in the stage
// Its other messages (load, its answers) are the stage's own protocol (runtime/host.ts).

import { applyLook, cameraFrame, cameraLook } from './camera-look.ts';
import type { PageLook } from '../../core/colour-interpretations.ts';

// The video owns the clock and sound. Paint the same decoded frames and table as the stills: a camera's codes from the
// decoder's own planes, anything else as the browser decodes it, the look laid on after (web/src/media-read.ts frameAt).
async function referenceLook(video: HTMLVideoElement, look: string | PageLook, canvas: HTMLCanvasElement, signal: AbortSignal) {
  const table = await cameraLook(look);
  const camera = typeof look === 'string' || look.camera;
  if (signal.aborted) return;
  canvas.width = video.videoWidth;
  canvas.height = video.videoHeight;
  const g = canvas.getContext('2d')!;
  let pending = 0;
  async function draw() {
    if (signal.aborted) return;
    if (video.readyState >= 2) {
      const frame = camera && typeof VideoFrame === 'function' ? new VideoFrame(video) : null;
      try {
        const converted = frame && (await cameraFrame(frame, frame.colorSpace.toJSON(), table));
        if (converted) {
          try {
            g.drawImage(converted, 0, 0, canvas.width, canvas.height);
          } finally {
            converted.close();
          }
        } else {
          g.drawImage(video, 0, 0, canvas.width, canvas.height);
          const image = g.getImageData(0, 0, canvas.width, canvas.height);
          applyLook(table, image);
          g.putImageData(image, 0, 0);
        }
      } finally {
        frame?.close();
      }
    }
    if (!signal.aborted) pending = video.requestVideoFrameCallback(() => void draw());
  }
  signal.addEventListener('abort', () => video.cancelVideoFrameCallback(pending), { once: true });
  await draw();
}
(window as Window & { mogaReferenceLook?: typeof referenceLook }).mogaReferenceLook = referenceLook;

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
