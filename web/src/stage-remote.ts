// A stage the engine worker drives in its page (docs: "Web engine in a worker"): the iframe is the page's
// (stage-host.ts); every call goes there, and a picture comes back as a bitmap or its pixels, moved, not copied.
import type { Pixels, Stage, StageMeta } from './stage-doc.ts';
import { page } from './page-link.ts';

type Shown = { id: number; meta: StageMeta; errors: string[] };

export class RemoteStage implements Stage {
  errors: string[] = [];
  meta: StageMeta;
  scale: number;
  private id: number;
  private constructor(s: Shown, scale: number) {
    this.id = s.id;
    this.meta = s.meta;
    this.errors = s.errors;
    this.scale = scale;
  }

  static async show(payload: { doc: { meta?: { width?: number; height?: number } }; tokens: unknown }, { scale = 1 } = {}): Promise<RemoteStage> {
    return new RemoteStage(await page().call<Shown>('stage.show', [payload]), scale);
  }

  async reload(payload: { doc: { meta?: { width?: number; height?: number } }; tokens: unknown }, scale = this.scale): Promise<void> {
    const s = await page().call<Shown>('stage.reload', [this.id, payload]);
    this.scale = scale;
    this.meta = s.meta;
    this.errors = s.errors;
  }

  async evaluate<A, R>(fn: (arg: A) => R | Promise<R>, arg?: A): Promise<R> {
    const r = await page().call<{ value: R; errors: string[] }>('stage.evaluate', [this.id, fn.toString(), arg]);
    this.errors = r.errors;
    return r.value;
  }

  async waitForFunction(fn: () => unknown, { timeout = 10000 } = {}): Promise<void> {
    const end = Date.now() + timeout;
    while (!(await this.evaluate(fn))) {
      if (Date.now() > end) throw new Error('timed out waiting in the stage page');
      await new Promise((r) => setTimeout(r, 30));
    }
  }

  async addScriptTag(_o: unknown): Promise<void> {}

  async capture(n: number, scale = this.scale, alpha = false): Promise<OffscreenCanvas> {
    const r = await page().call<{ bitmap: ImageBitmap; errors: string[] }>('stage.capture', [this.id, n, scale, alpha]);
    this.errors = r.errors;
    const c = new OffscreenCanvas(r.bitmap.width, r.bitmap.height);
    c.getContext('2d')!.drawImage(r.bitmap, 0, 0);
    r.bitmap.close();
    return c;
  }

  async pixels(n: number, scale = this.scale, alpha = false): Promise<Pixels> {
    const { errors, ...p } = await page().call<Pixels & { errors: string[] }>('stage.pixels', [this.id, n, scale, alpha]);
    this.errors = errors;
    return p;
  }

  async close(): Promise<void> {
    await page().call('stage.close', [this.id]);
  }
}
