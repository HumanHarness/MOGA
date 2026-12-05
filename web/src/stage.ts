// A stage page in the tab (DP9): the same runtime/stage.html the desktop renders with, in a same-origin iframe, fed the
// document directly. It stands in for the Playwright page the renderer and the checks drive: evaluate a function in
// the page, wait for one to be true, and take a picture of a frame.
import type { Project, Target } from '../../ops/project.ts';
import { inlineMedia } from './inline.ts';

export type Theme = 'light' | 'dark';
export type StageMeta = { duration: number; fps: number; width: number; height: number };
type StageWindow = Window & {
  /** A promise while a video layer is still loading the frame (runtime/protocol.ts). */
  renderFrameIndex(n: number): void | Promise<void>;
  renderFrame(t: number): void;
  mogaCapture(scale: number, alpha?: boolean): Promise<HTMLCanvasElement>;
  mogaSettled(): Promise<void>;
};

export const STAGE_URL = new URL('stage.html', document.baseURI).href;

/** A code element's page in a document with the files it names under /media/ as data: URLs: the page is of no origin
 * (sandboxed), so the service worker that serves this origin's /media/ never sees what it asks for. */
export function inlineCode<T>(v: T, dir: string): T {
  if (Array.isArray(v)) return v.map((x) => inlineCode(x, dir)) as T;
  if (!v || typeof v !== 'object') return v;
  const o = v as { type?: unknown; props?: { html?: unknown } };
  if (o.type === 'code' && typeof o.props?.html === 'string') return { ...o, props: { ...o.props, html: inlineMedia(o.props.html, dir) } } as T;
  return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, inlineCode(x, dir)])) as T;
}

/** The document and tokens the stage needs for a target, the way the desktop stage server answers /api/stage. */
export function stagePayload(project: Project, tg: Target, theme?: Theme) {
  const doc = inlineCode(tg.asset ? project.assetDoc(tg.asset, tg.lang) : project.stageDoc(tg.composition || '', tg.lang), project.dir);
  if (theme) doc.meta = { ...doc.meta, theme };
  return { doc, tokens: tg.asset ? project.tokens() : project.tokensFor(tg.composition) };
}

export class StagePage {
  readonly frame: HTMLIFrameElement;
  readonly errors: string[] = [];
  meta: StageMeta = { duration: 0, fps: 30, width: 1920, height: 1080 };
  scale = 1;
  private constructor(frame: HTMLIFrameElement) {
    this.frame = frame;
  }

  /** Opens a stage off screen at the composition's size times scale, loaded with the target. */
  static open(project: Project, tg: Target, theme?: Theme, o: { scale?: number } = {}): Promise<StagePage> {
    return StagePage.show(stagePayload(project, tg, theme), o);
  }

  /** Opens a stage loaded with a document and its tokens (a target's, or one made on the spot). */
  static async show(
    payload: { doc: { meta?: { width?: number; height?: number } }; tokens: unknown },
    { scale = 1 }: { scale?: number } = {},
  ): Promise<StagePage> {
    // laid out at full size, so text wraps and the checks measure exactly as in a render; pictures are scaled
    const w = payload.doc.meta?.width ?? 1920;
    const h = payload.doc.meta?.height ?? 1080;
    const frame = document.createElement('iframe');
    // in the viewport, though nearly see-through and behind the page: WebKit (Safari, every iPhone browser) stops
    // animation frames in an iframe placed off screen, so the stage, and the code layers in it, never settled there
    Object.assign(frame.style, {
      position: 'fixed',
      left: '0',
      top: '0',
      width: `${w}px`,
      height: `${h}px`,
      border: '0',
      pointerEvents: 'none',
      opacity: '0.01',
      zIndex: '-1',
      transform: 'scale(0.05)',
      transformOrigin: '0 0',
    });
    frame.setAttribute('aria-hidden', 'true');
    // the stage answers this page by this name (runtime/host.ts), not NSH's bridge in an Android web view
    frame.name = 'moga-tab-stage';
    frame.src = STAGE_URL;
    const page = new StagePage(frame);
    page.scale = scale;
    const loaded = new Promise<void>((ok) => frame.addEventListener('load', () => ok(), { once: true }));
    document.body.appendChild(frame);
    await loaded;
    const win = frame.contentWindow!;
    win.addEventListener('error', (e) => page.errors.push(e.message));
    // a code element's page is of another origin, which a picture of the stage cannot see into: it sends its own
    (win as { mogaPictures?: boolean }).mogaPictures = true;
    page.meta = await page.load(payload);
    return page;
  }

  load(payload: { doc: unknown; tokens: unknown }): Promise<StageMeta> {
    const win = this.frame.contentWindow!;
    return new Promise((ok, fail) => {
      const t = setTimeout(() => fail(new Error('the stage did not load in 20 s')), 20000);
      const on = (e: MessageEvent) => {
        if (e.source !== win || typeof e.data !== 'string') return;
        const m = JSON.parse(e.data);
        if (m.type !== 'loaded') return;
        clearTimeout(t);
        removeEventListener('message', on);
        ok({ duration: m.duration, fps: m.fps, width: m.width, height: m.height });
      };
      addEventListener('message', on);
      // flat: frames are pictured one at a time, so the layers need no compositing layers of their own (memory)
      win.postMessage(JSON.stringify({ type: 'load', ...payload, flat: true }), '*');
    });
  }

  /** Loads another document into this page (its size too), as a fresh page would show it. */
  async reload(payload: { doc: { meta?: { width?: number; height?: number } }; tokens: unknown }, scale = this.scale): Promise<void> {
    Object.assign(this.frame.style, { width: `${payload.doc.meta?.width ?? 1920}px`, height: `${payload.doc.meta?.height ?? 1080}px` });
    this.scale = scale;
    this.errors.length = 0;
    this.meta = await this.load(payload);
  }

  get window(): StageWindow {
    return this.frame.contentWindow as StageWindow;
  }

  /** Runs a self-contained function inside the stage page, the way Playwright's page.evaluate does. */
  async evaluate<A, R>(fn: (arg: A) => R | Promise<R>, arg?: A): Promise<R> {
    const inPage = (this.window as unknown as { eval(s: string): (a: A) => R }).eval(`(${fn.toString()})`);
    return await inPage(arg as A);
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

  /** Paints frame n and takes a picture of it at the page's size (with alpha: what is see-through stays so). */
  async capture(n: number, scale = this.scale, alpha = false): Promise<HTMLCanvasElement> {
    // a video layer still loading its frame answers with a promise: the picture waits for it, as the desktop's does
    await this.window.renderFrameIndex(n);
    await this.window.mogaSettled();
    return this.window.mogaCapture(scale, alpha);
  }

  async close(): Promise<void> {
    this.frame.remove();
  }
}

export async function canvasPng(c: HTMLCanvasElement): Promise<Uint8Array> {
  const blob = await new Promise<Blob>((ok, fail) => c.toBlob((b) => (b ? ok(b) : fail(new Error('could not encode PNG'))), 'image/png'));
  return new Uint8Array(await blob.arrayBuffer());
}
