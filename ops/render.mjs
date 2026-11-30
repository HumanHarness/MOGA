// Headless rendering (DP4): one Chromium, one stage server, any number of pages. No display, no GPU.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { createStageHandler, listen } from './stage-server.mjs';
import { MG } from './project.mjs';

export class Renderer {
  constructor(project, { baseUrl } = {}) {
    this.project = project;
    this.baseUrl = baseUrl || null;
  }
  // one launch even when parallel workers ask at once (a second launch would leak a Chromium)
  browser() {
    this._starting ??= (async () => {
      const { chromium } = await import('playwright');
      this._browser = await chromium.launch();
      if (!this.baseUrl) {
        this.server = await listen(createStageHandler(this.project));
        this.baseUrl = `http://127.0.0.1:${this.server.address().port}`;
      }
      return this._browser;
    })();
    return this._starting;
  }
  // scale < 1 renders the same layout at fewer pixels (device scale factor), for fast previews
  async page(target, theme, { scale = 1 } = {}) {
    const b = await this.browser();
    const c = this.project.compiled(target);
    const p = await b.newPage({ viewport: { width: c.meta.width, height: c.meta.height }, deviceScaleFactor: scale });
    const errors = [];
    p.on('pageerror', (e) => errors.push(e.message));
    const q = new URLSearchParams(target.asset ? { asset: target.asset } : { composition: target.composition });
    if (theme) q.set('theme', theme);
    await p.goto(`${this.baseUrl}/runtime/stage.html?${q}`);
    await p.evaluate(() => window.ready);
    p.errors = errors;
    return p;
  }
  // PNG per frame number; files are named by frame so goldens are frame-exact
  async stills(target, frames, { theme, outDir, scale = 1 }) {
    fs.mkdirSync(outDir, { recursive: true });
    const fps = this.project.compiled(target).meta.fps;
    const p = await this.page(target, theme, { scale });
    try {
      const files = [];
      for (const f of frames) {
        await p.evaluate((n) => window.renderFrameIndex(n), f);
        const file = path.join(outDir, `f${String(f).padStart(5, '0')}${theme ? '-' + theme : ''}.png`);
        await p.screenshot({ path: file });
        files.push({ frame: f, t: f / fps, file });
      }
      return files;
    } finally {
      await p.close();
    }
  }
  // MP4 of frames [range.fromFrame, range.toFrame), split across parallel pages.
  // fast = preview quality (ultrafast encode); scale < 1 = fewer pixels.
  async video(target, { out, workers = 2, theme, range, scale = 1, fast = false }) {
    const c = this.project.compiled(target);
    const fps = c.meta.fps;
    const { fromFrame: a0, toFrame: b0 } = range || MG.frameRange(c);
    const n = b0 - a0;
    workers = Math.max(1, Math.min(workers, Math.ceil(n / 15)));
    const per = Math.ceil(n / workers);
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-'));
    const t0 = Date.now();
    const enc = fast ? ['-preset', 'ultrafast', '-crf', '26'] : ['-preset', 'medium', '-crf', '18'];
    await Promise.all(
      Array.from({ length: workers }, async (_, w) => {
        const p = await this.page(target, theme, { scale });
        const a = a0 + w * per,
          b = Math.min(b0, a + per);
        const part = path.join(tmp, `part${w}.mp4`);
        const ff = spawn('ffmpeg', [
          '-y',
          '-v',
          'error',
          '-f',
          'image2pipe',
          '-framerate',
          String(fps),
          '-c:v',
          'mjpeg',
          '-i',
          '-',
          '-c:v',
          'libx264',
          ...enc,
          '-pix_fmt',
          'yuv420p',
          part,
        ]);
        for (let i = a; i < b; i++) {
          await p.evaluate((n) => window.renderFrameIndex(n), i);
          const buf = await p.screenshot({ type: 'jpeg', quality: fast ? 80 : 95 });
          if (!ff.stdin.write(buf)) await new Promise((r) => ff.stdin.once('drain', r));
        }
        ff.stdin.end();
        await new Promise((r) => ff.on('close', r));
        await p.close();
      }),
    );
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(path.join(tmp, 'list.txt'), Array.from({ length: workers }, (_, w) => `file 'part${w}.mp4'`).join('\n'));
    const r = spawnSync('ffmpeg', ['-y', '-v', 'error', '-f', 'concat', '-safe', '0', '-i', path.join(tmp, 'list.txt'), '-c', 'copy', out]);
    fs.rmSync(tmp, { recursive: true, force: true });
    if (r.status) throw new Error(r.stderr.toString());
    return { out, fromFrame: a0, toFrame: b0, frames: n, seconds: +((Date.now() - t0) / 1000).toFixed(1) };
  }
  async close() {
    if (this._browser) await this._browser.close();
    if (this.server) {
      this.server.closeAllConnections(); // keep-alive sockets would hold the process open
      this.server.close();
    }
    this._browser = null;
    this._starting = null;
  }
}

// Contact sheet: label each still with its time and tile them (ffmpeg xstack).
export function contactSheet(files, out, cols = 4) {
  const rows = Math.ceil(files.length / cols),
    cells = rows * cols,
    pad = cells - files.length;
  const inputs = files.flatMap((f) => ['-i', f.file]);
  const lbl = files.map(
    (f, i) =>
      `[${i}:v]scale=480:-1,drawtext=text='${f.t.toFixed(2)}s  f${f.frame}':x=10:y=10:fontsize=22:fontcolor=white:box=1:boxcolor=black@0.55:boxborderw=6[v${i}]`,
  );
  const fill = Array.from({ length: pad }, (_, i) => `color=c=gray:s=480x270:d=1[p${i}]`);
  const all = files.map((_, i) => `[v${i}]`).join('') + Array.from({ length: pad }, (_, i) => `[p${i}]`).join('');
  const layout = Array.from({ length: cells }, (_, i) => `${(i % cols) * 480}_${Math.floor(i / cols) * 270}`).join('|');
  fs.mkdirSync(path.dirname(out), { recursive: true });
  const r = spawnSync('ffmpeg', [
    '-y',
    '-v',
    'error',
    ...inputs,
    '-filter_complex',
    [...lbl, ...fill, `${all}xstack=inputs=${cells}:layout=${layout}:fill=gray`].join(';'),
    '-frames:v',
    '1',
    out,
  ]);
  if (r.status) throw new Error(r.stderr.toString());
  return out;
}
