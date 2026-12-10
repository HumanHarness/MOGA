// A stage page in the tab (DP9): the same runtime/stage.html the desktop renders with, in a sandboxed srcdoc iframe
// (opaque origin, so Chrome gives it its own process and a render never holds up the UI), fed the document by message. It stands in for the Playwright page the renderer and the checks drive: evaluate a function in
// the page, wait for one to be true, and take a picture of a frame. An iframe needs the page's document: in the engine
// worker a stage is the page's, driven over calls (stage-remote.ts, stage-host.ts).
import type { Project, Target } from '../../ops/project.ts';
import {
  stagePayload,
  type ExportMedia,
  type Encoded,
  type EncodedPacket,
  type EncodeJob,
  type Pixels,
  type Stage,
  type StageMeta,
  type StagePayload,
  type Theme,
} from './stage-doc.ts';
import { RemoteStage } from './stage-remote.ts';
import { engineFetch } from './engine-fetch.ts';
export { inlineCode, stagePayload, type Stage, type StageMeta, type StagePayload, type Theme } from './stage-doc.ts';

const stageUrl = () => new URL('stage.html', document.baseURI).href;

export class StagePage implements Stage {
  readonly frame: HTMLIFrameElement;
  readonly errors: string[] = [];
  meta: StageMeta = { duration: 0, fps: 30, width: 1920, height: 1080 };
  scale = 1;
  private base = '';
  private next = 0;
  private waiting = new Map<number, { ok: (d: Reply) => void; fail: (e: Error) => void }>();
  private heard: ((m: { type?: string; [k: string]: unknown }) => void)[] = [];
  private listen = (e: MessageEvent) => this.hear(e);
  private constructor(frame: HTMLIFrameElement) {
    this.frame = frame;
  }

  /** Opens a stage off screen at the composition's size times scale, loaded with the target. */
  static open(project: Project, tg: Target, theme?: Theme, o: { scale?: number; motion?: string; fingerprintMedia?: ExportMedia } = {}): Promise<Stage> {
    return StagePage.show({ ...stagePayload(project, tg, theme), motion: o.motion, fingerprintMedia: o.fingerprintMedia }, o);
  }

  /**
   * Opens a stage loaded with a document and its tokens (a target's, or one made on the spot). The stage is a frame
   * with no origin of its own (sandboxed), which Chrome runs in a process of its own: drawing and picturing frames
   * never holds up this page. It is talked to in messages (stage-bridge.ts), and handed the media it shows.
   */
  static async show(payload: StagePayload, { scale = 1 }: { scale?: number } = {}): Promise<Stage> {
    if (typeof document === 'undefined') return RemoteStage.show(payload, { scale });
    // laid out at full size, so text wraps and the checks measure exactly as in a render; pictures are scaled
    const w = payload.doc.meta?.width ?? 1920;
    const h = payload.doc.meta?.height ?? 1080;
    const frame = document.createElement('iframe');
    // in the viewport and above the page, though nearly see-through, shrunk to a corner and never pressed: WebKit
    // (Safari, every iPhone browser) stops animation frames in an iframe placed off screen, and Chromium all but stops
    // them (one a second) in a frame of another origin that the page covers, as it covered this one behind it, so the
    // stage, and the code layers in it, waited on every picture
    Object.assign(frame.style, {
      position: 'fixed',
      left: '0',
      top: '0',
      width: `${w}px`,
      height: `${h}px`,
      border: '0',
      pointerEvents: 'none',
      opacity: '0.01',
      zIndex: '2147483647',
      transform: 'scale(0.05)',
      transformOrigin: '0 0',
    });
    frame.setAttribute('aria-hidden', 'true');
    frame.setAttribute('sandbox', 'allow-scripts');
    // the stage answers this page by this name (runtime/host.ts), not NSH's bridge in an Android web view
    frame.name = 'moga-tab-stage';
    const page = new StagePage(frame);
    page.scale = scale;
    page.base = payload.base ?? '';
    addEventListener('message', page.listen);
    // a stage that never says hello says what it got to: its page loaded or not, and the errors it threw
    let loaded = false;
    frame.addEventListener('load', () => (loaded = true), { once: true });
    const hello = page.until('hello').catch(async (e: Error) => {
      await page.close();
      throw new Error(`${e.message} (its page ${loaded ? 'loaded' : 'never loaded'}${page.errors.length ? `; it threw: ${page.errors.join('; ')}` : ''})`);
    });
    // its relative paths (../footage, the stage's scripts) resolve where the tab serves this project's stage
    frame.srcdoc = (await stageHtml()).replace(/<head>/i, `<head><base href="${location.origin}${page.base}/runtime/stage.html">`);
    document.body.appendChild(frame);
    await hello;
    page.meta = await page.load(payload);
    return page;
  }

  /** Hands the stage the media the document names, then loads it; resolves with what the stage says it is. */
  async load(payload: StagePayload): Promise<StageMeta> {
    this.base = payload.base ?? this.base;
    const files: Record<string, Blob> = {};
    await Promise.all(
      (payload.media ?? []).map(async (rel) => {
        const r = await engineFetch(`${this.base}/${rel.split('/').map(encodeURIComponent).join('/')}`);
        if (r.ok) files[rel] = await r.blob();
      }),
    );
    if (Object.keys(files).length) await this.ask({ moga: 'files', files });
    const mediaHashes: Record<string, string> = {};
    if (globalThis.crypto?.subtle) {
      for (const [rel, kind] of Object.entries(payload.fingerprintMedia ?? {})) {
        const file = files[rel];
        if (file) {
          try {
            if (kind === 'video' || (await stillImage(file))) mediaHashes[rel] = await mediaHash(file);
          } catch {
            // Identifying the file is optional. Its absence from the map makes this export paint every frame.
          }
        }
      }
    }
    const loaded = this.until('loaded', 20000);
    // flat: frames are pictured one at a time, so the layers need no compositing layers of their own (memory)
    this.frame.contentWindow!.postMessage(
      JSON.stringify({
        type: 'load',
        doc: payload.doc,
        tokens: payload.tokens,
        motion: payload.motion,
        group: payload.group,
        baking: payload.previewScale !== undefined,
        previewScale: payload.previewScale,
        flat: true,
      }),
      '*',
    );
    const m = await loaded;
    return {
      mediaHashes,
      duration: m.duration as number,
      fps: m.fps as number,
      width: m.width as number,
      height: m.height as number,
    };
  }

  /** Loads another document into this page (its size too), as a fresh page would show it. */
  async reload(payload: StagePayload, scale = this.scale): Promise<void> {
    Object.assign(this.frame.style, {
      width: `${payload.doc.meta?.width ?? 1920}px`,
      height: `${payload.doc.meta?.height ?? 1080}px`,
    });
    this.scale = scale;
    this.errors.length = 0;
    this.meta = await this.load(payload);
  }

  /** Runs a self-contained function inside the stage page, the way Playwright's page.evaluate does. */
  async evaluate<A, R>(fn: (arg: A) => R | Promise<R>, arg?: A): Promise<R> {
    return this.evaluateSource(fn.toString(), arg);
  }

  /** evaluate, with the function as its source (as the engine worker sends it). */
  async evaluateSource<A, R>(source: string, arg?: A): Promise<R> {
    return (await this.ask({ moga: 'eval', source, arg })).value as R;
  }

  async waitForFunction(fn: () => unknown, { timeout = 10000 } = {}): Promise<void> {
    const end = Date.now() + timeout;
    while (!(await this.evaluate(fn))) {
      if (Date.now() > end) throw new Error('timed out waiting in the stage page');
      await new Promise((r) => setTimeout(r, 30));
    }
  }

  /** Inspect, the render-level checks, is part of the web stage already. */
  async addScriptTag(_o: unknown): Promise<void> {}

  /** Paints frame n and pictures it at the page's size (with alpha: what is see-through stays so), as a bitmap. */
  async captureBitmap(n: number, scale = this.scale, alpha = false): Promise<ImageBitmap> {
    const p = await this.pixels(n, scale, alpha);
    return createImageBitmap(new ImageData(new Uint8ClampedArray(p.data), p.width, p.height));
  }

  /** Paints frame n and pictures it as its RGBA pixels, as the stage page read them. */
  async pixels(n: number, scale = this.scale, alpha = false): Promise<Pixels> {
    const r = await this.ask({ moga: 'capture', n, scale, alpha });
    return { width: r.width!, height: r.height!, data: r.pixels! };
  }

  /** Paints frames and encodes them in the stage (stage-bridge.ts encode); stopped there when `signal` aborts. */
  async encode(job: EncodeJob, signal?: AbortSignal): Promise<Encoded> {
    const seq = ++this.next;
    const stop = () => this.frame.contentWindow?.postMessage({ moga: 'stop', seq }, '*');
    signal?.addEventListener('abort', stop, { once: true });
    try {
      const r = await new Promise<Reply>((ok, fail) => {
        this.waiting.set(seq, { ok, fail });
        this.frame.contentWindow!.postMessage({ moga: 'encode', ...job, seq }, '*');
      });
      return { packets: r.packets!, description: r.description, pictures: r.pictures };
    } finally {
      signal?.removeEventListener('abort', stop);
    }
  }

  /** Paints frame n and takes a picture of it at the page's size (with alpha: what is see-through stays so). */
  async capture(n: number, scale = this.scale, alpha = false): Promise<OffscreenCanvas> {
    const bitmap = await this.captureBitmap(n, scale, alpha);
    const c = new OffscreenCanvas(bitmap.width, bitmap.height);
    c.getContext('2d')!.drawImage(bitmap, 0, 0);
    bitmap.close();
    return c;
  }

  async close(): Promise<void> {
    removeEventListener('message', this.listen);
    for (const w of this.waiting.values()) w.fail(new Error('the stage was closed'));
    this.waiting.clear();
    this.frame.remove();
  }

  /** Asks the stage's bridge (stage-bridge.ts) and waits for its answer. */
  private ask(m: Record<string, unknown>): Promise<Reply> {
    const seq = ++this.next;
    return new Promise<Reply>((ok, fail) => {
      this.waiting.set(seq, { ok, fail });
      this.frame.contentWindow!.postMessage({ ...m, seq }, '*');
    });
  }

  /** The stage's next message of a type (its own protocol, runtime/host.ts); fails on an error it says, or in `ms`. */
  private until(type: string, ms = 20000): Promise<{ type?: string; [k: string]: unknown }> {
    return new Promise((ok, fail) => {
      const t = setTimeout(() => fail(new Error(`the stage did not say ${type} in ${ms / 1000} s`)), ms);
      const f = (m: { type?: string; message?: unknown }) => {
        if (m.type !== type && m.type !== 'error') return false;
        clearTimeout(t);
        if (m.type === 'error') fail(new Error(String(m.message)));
        else ok(m);
        return true;
      };
      this.heard.push(f as never);
    });
  }

  private hear(e: MessageEvent) {
    if (e.source !== this.frame.contentWindow) return;
    const d = e.data as Reply | string;
    if (typeof d === 'string') {
      let m: { type?: string };
      try {
        m = JSON.parse(d);
      } catch {
        return;
      }
      this.heard = this.heard.filter((f) => !(f as unknown as (m: unknown) => boolean)(m));
      return;
    }
    if (!d || typeof d !== 'object') return;
    if (d.moga === 'error') this.errors.push(String(d.message));
    else if (d.moga === 'fetch') void this.fetchFor(d.seq!, String(d.url));
    else if (typeof d.seq === 'number' && this.waiting.has(d.seq)) {
      const w = this.waiting.get(d.seq)!;
      this.waiting.delete(d.seq);
      if (d.error) w.fail(new Error(d.error));
      else w.ok(d);
    }
  }

  /** What the stage would ask the tab's service worker for (a video layer's still), asked here on its behalf. */
  private async fetchFor(seq: number, url: string) {
    const win = this.frame.contentWindow;
    try {
      const r = await engineFetch(new URL(url, `${location.origin}${this.base}/runtime/stage.html`));
      if (!r.ok) throw new Error(`${r.status}`);
      win?.postMessage({ moga: 'fetched', seq, blob: await r.blob() }, '*');
    } catch (err) {
      win?.postMessage({ moga: 'fetched', seq, error: String(err) }, '*');
    }
  }
}

type Reply = {
  moga?: string;
  seq?: number;
  error?: string;
  message?: unknown;
  url?: unknown;
  value?: unknown;
  /** a picture: its size and RGBA pixels */
  width?: number;
  height?: number;
  pixels?: ArrayBuffer;
  /** frames encoded */
  packets?: EncodedPacket[];
  pictures?: Encoded['pictures'];
  description?: ArrayBuffer;
};

/** The stage page's HTML, fetched once per page. */
let html: Promise<string> | null = null;
const stageHtml = () => (html ??= fetch(stageUrl()).then((r) => (r.ok ? r.text() : Promise.reject(new Error(`stage page: ${r.status}`)))));

/** An image element can animate on the browser's clock. Admit only still JPEG, PNG and WebP images,
 * inspecting the bytes the stage receives. An unrecognised or unusually long header falls back to paint. */
async function stillImage(file: Blob): Promise<boolean> {
  const data = new Uint8Array(await file.slice(0, 65536).arrayBuffer());
  const tag = (at: number) => String.fromCharCode(...data.subarray(at, at + 4));
  if (data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) return true;
  if (tag(0) === 'RIFF' && tag(8) === 'WEBP') {
    const kind = tag(12);
    return kind === 'VP8 ' || kind === 'VP8L' || (kind === 'VP8X' && data.length >= 30 && !(data[20]! & 2));
  }
  const view = new DataView(data.buffer);
  if (data.length < 8 || view.getUint32(0) !== 0x89504e47 || view.getUint32(4) !== 0x0d0a1a0a) return false;
  // In an animated PNG the animation control chunk precedes the first image data chunk.
  for (let at = 8; at + 8 <= data.length; at += 12 + view.getUint32(at)) {
    const kind = tag(at + 4);
    if (kind === 'acTL') return false;
    if (kind === 'IDAT') return true;
  }
  return false;
}

/** Identify the exact blob handed to this stage. Fixed-size chunks bound scratch memory for large clips. */
async function mediaHash(file: Blob) {
  const chunk = 4 * 1024 * 1024;
  const hashes = new Uint8Array(Math.ceil(file.size / chunk) * 32);
  for (let at = 0; at < file.size; at += chunk) {
    const part = await file.slice(at, at + chunk).arrayBuffer();
    hashes.set(new Uint8Array(await crypto.subtle.digest('SHA-256', part)), (at / chunk) * 32);
  }
  const digest = await crypto.subtle.digest('SHA-256', hashes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

/** A picture of a frame as PNG bytes. */
export async function canvasPng(c: HTMLCanvasElement | OffscreenCanvas): Promise<Uint8Array> {
  const blob =
    'convertToBlob' in c
      ? await c.convertToBlob({ type: 'image/png' })
      : await new Promise<Blob>((ok, fail) => c.toBlob((b) => (b ? ok(b) : fail(new Error('could not encode PNG'))), 'image/png'));
  return new Uint8Array(await blob.arrayBuffer());
}
