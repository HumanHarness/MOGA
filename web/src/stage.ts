// A stage page in the tab (DP9): the same runtime/stage.html the desktop renders with, in a same-origin iframe, fed the
// document directly. It stands in for the Playwright page the renderer and the checks drive: evaluate a function in
// the page, wait for one to be true, and take a picture of a frame. An iframe needs the page's document: in the engine
// worker a stage is the page's, driven over calls (stage-remote.ts, stage-host.ts).
import type { Project, Target } from '../../ops/project.ts';
import { stagePayload, type Stage, type StageMeta, type Theme } from './stage-doc.ts';
import { RemoteStage } from './stage-remote.ts';
export { inlineCode, stagePayload, type Stage, type StageMeta, type Theme } from './stage-doc.ts';

type StageWindow = Window & {
  /** A promise while a video layer is still loading the frame (runtime/protocol.ts). */
  renderFrameIndex(n: number): void | Promise<void>;
  renderFrame(t: number): void;
  mogaCapture(scale: number, alpha?: boolean): Promise<HTMLCanvasElement>;
  mogaSettled(): Promise<void>;
};

const stageUrl = () => new URL('stage.html', document.baseURI).href;

export class StagePage implements Stage {
  readonly frame: HTMLIFrameElement;
  readonly errors: string[] = [];
  meta: StageMeta = { duration: 0, fps: 30, width: 1920, height: 1080 };
  scale = 1;
  private constructor(frame: HTMLIFrameElement) {
    this.frame = frame;
  }

  /** Opens a stage off screen at the composition's size times scale, loaded with the target. */
  static open(project: Project, tg: Target, theme?: Theme, o: { scale?: number } = {}): Promise<Stage> {
    return StagePage.show(stagePayload(project, tg, theme), o);
  }

  /** Opens a stage loaded with a document and its tokens (a target's, or one made on the spot). */
  static async show(payload: { doc: { meta?: { width?: number; height?: number } }; tokens: unknown }, { scale = 1 }: { scale?: number } = {}): Promise<Stage> {
    if (typeof document === 'undefined') return RemoteStage.show(payload, { scale });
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
    frame.src = stageUrl();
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
    return this.evaluateSource(fn.toString(), arg);
  }

  /** evaluate, with the function as its source (as the engine worker sends it). */
  async evaluateSource<A, R>(source: string, arg?: A): Promise<R> {
    const inPage = (this.window as unknown as { eval(s: string): (a: A) => R }).eval(`(${source})`);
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

/** A picture of a frame as PNG bytes. */
export async function canvasPng(c: HTMLCanvasElement | OffscreenCanvas): Promise<Uint8Array> {
  const blob =
    'convertToBlob' in c
      ? await c.convertToBlob({ type: 'image/png' })
      : await new Promise<Blob>((ok, fail) => c.toBlob((b) => (b ? ok(b) : fail(new Error('could not encode PNG'))), 'image/png'));
  return new Uint8Array(await blob.arrayBuffer());
}
