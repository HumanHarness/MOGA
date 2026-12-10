// Code layers in the native engine's export (ops/native-video.ts). A code layer's page needs a browser, so Chromium
// runs only those: each layer's page in its own frame (runtime/code.ts, the stage's own driver: seek, adapter or clock,
// seeded, virtual clocks) on a clear page, asked for each frame's time and screenshotted with its alpha. The picture
// is handed to the painter as a file (mogapaint reads it once, then removes it), which draws it where the display
// list puts the layer, with its transform, opacity, clip, blur and grade. Everything else stays native.
import fs from 'node:fs';
import path from 'node:path';
import type { Server } from 'node:http';
import type { Browser, CDPSession, Page } from 'playwright';
import { createStageHandler, listen } from './stage-server.ts';
import { launchChromium } from './chromium.ts';
import type { Project } from './project.ts';
import type { Compiled } from '../core/types.ts';

/** What a code layer's page is asked for at a frame (display-list.ts puts it on the layer's image op). */
type Code = { layer: string; html: string; ms: number; seed: number; drive?: unknown; params: Record<string, unknown> };
type CodeOp = { k: string; id?: string; src?: string; w?: number; h?: number; code?: Code; raw?: [number, number] };

export type CodePass = {
  /** Draws the code layers among `ops` (frame n) and points their ops at the pictures; frames may be asked at once. */
  frame(ops: CodeOp[], n: number): Promise<void>;
  close(): Promise<void>;
};

/** Whether a composition or one it nests has a code layer. */
export const hasCode = (c: Compiled) => [c, ...Object.values(c.nested ?? {})].some((x) => x.groups.some((g) => g.layers.some((l) => l.type === 'code')));

export async function codePass(project: Project, c: Compiled, theme: 'light' | 'dark', work: string, workers = 3): Promise<CodePass> {
  const stage = createStageHandler(project);
  // the stage's server (its media, three.js for the pages), and a clear page for the frames
  const server: Server = await listen((req, res) => {
    if (req.url === '/native-code/host.html') {
      res.writeHead(200, { 'content-type': 'text/html' });
      res.end('<!doctype html><html><body style="margin:0;background:transparent"></body></html>');
      return;
    }
    stage(req, res);
  });
  const origin = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  type Worker = { page: Page; cdp: CDPSession; view: { width: number; height: number } };
  const open = async (b: Browser): Promise<Worker> => {
    const view = { width: c.meta.width, height: c.meta.height };
    const page = await b.newPage({ viewport: view });
    await page.goto(origin + '/native-code/host.html');
    // screenshots straight from the compositor over nothing, PNG encoded for speed (a screenshot is most of a frame)
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Emulation.setDefaultBackgroundColorOverride', { color: { r: 0, g: 0, b: 0, a: 0 } });
    // the stage's module, served by the stage's server (named at run time: it is the page's import, not this file's)
    await page.evaluate(async (mod) => {
      const w = window as unknown as { codeFrames: unknown; CodeFrame: unknown };
      w.CodeFrame = (await import(/* @vite-ignore */ mod)).CodeFrame;
      w.codeFrames = new Map();
    }, '/runtime/code.ts');
    return { page, cdp, view };
  };
  let browser: Browser | null = null;
  try {
    browser = await launchChromium();
    // pages that take the next frame asked for, as the stage's export runs its workers (frames come out about in order)
    const pages = await Promise.all(Array.from({ length: Math.max(1, workers) }, () => open(browser!)));
    const free = [...pages];
    const waiting: ((p: Worker) => void)[] = [];
    const take = () => free.shift() ?? new Promise<Worker>((r) => waiting.push(r));
    const give = (p: Worker) => (waiting.length ? waiting.shift()!(p) : free.push(p));
    const colors: Record<string, string> = {};
    for (const [k, tok] of Object.entries(c.tokens)) if (tok.type === 'color') colors[k] = String(theme === 'dark' && tok.dark ? tok.dark : tok.value);
    return {
      async frame(ops, n) {
        if (!ops.some((o) => o.code)) return;
        const wk = await take();
        try {
          await draw(wk, ops, n);
        } finally {
          give(wk);
        }
      },
      async close() {
        await browser?.close();
        server.close();
      },
    };
    async function draw({ page, cdp, view }: Worker, ops: CodeOp[], n: number) {
      for (const [i, o] of ops.entries()) {
        if (!o.code) continue;
        const { layer, html, ms, seed, drive, params } = o.code;
        delete o.code;
        const w = Math.max(1, Math.round(o.w || 0)),
          h = Math.max(1, Math.round(o.h || 0));
        if (w > view.width || h > view.height)
          await page.setViewportSize(Object.assign(view, { width: Math.max(w, view.width), height: Math.max(h, view.height) }));
        const how = ['seek', 'adapter', 'clock'].includes(String(drive)) ? String(drive) : 'auto';
        const key = o.id || layer;
        const errors = await page.evaluate(
          async (a) => {
            const W = window as unknown as {
              codeFrames: Map<string, { frame: HTMLIFrameElement; errors: string[]; show: (...x: unknown[]) => Promise<void> }>;
              CodeFrame: new (host: HTMLElement) => { frame: HTMLIFrameElement; errors: string[]; show: (...x: unknown[]) => Promise<void> };
            };
            let cf = W.codeFrames.get(a.key);
            if (!cf) {
              const host = document.createElement('div');
              host.dataset.key = a.key;
              host.style.cssText = 'position:fixed;left:0;top:0;visibility:hidden';
              document.body.appendChild(host);
              cf = new W.CodeFrame(host);
              W.codeFrames.set(a.key, cf);
            }
            // only the frame asked for is seen (and screenshotted)
            for (const [k, f] of W.codeFrames) f.frame.parentElement!.style.visibility = k === a.key ? 'visible' : 'hidden';
            const host = cf.frame.parentElement!;
            host.style.width = a.w + 'px';
            host.style.height = a.h + 'px';
            await cf.show(a.html, a.cfg, a.base, a.ms, a.params);
            return cf.errors;
          },
          { key, w, h, html, ms, params, base: origin + '/', cfg: { fps: c.meta.fps, width: w, height: h, seed, drive: how, theme, colors } },
        );
        for (const e of errors) console.error(`[code layer ${layer}]`, e);
        const file = path.join(work, `code-${n}-${i}.png`);
        const shot = await cdp.send('Page.captureScreenshot', { format: 'png', optimizeForSpeed: true, clip: { x: 0, y: 0, width: w, height: h, scale: 1 } });
        fs.writeFileSync(file, Buffer.from(shot.data, 'base64'));
        o.src = file;
        o.raw = [w, h];
      }
    }
  } catch (e) {
    await browser?.close();
    server.close();
    throw e;
  }
}
