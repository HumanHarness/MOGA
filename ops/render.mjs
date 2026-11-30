// Headless rendering: one Chromium, one stage server, any number of pages. No display, no GPU.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { createHandler, listen } from '../server/http.mjs';
import { MG } from './project.mjs';

export class Renderer {
  constructor(project, { baseUrl } = {}) {
    this.project = project;
    this.baseUrl = baseUrl || null;
  }
  async browser() {
    if (!this._browser) {
      const { chromium } = await import('playwright');
      this._browser = await chromium.launch();
    }
    if (!this.baseUrl) {
      this.server = await listen(createHandler(this.project));
      this.baseUrl = `http://127.0.0.1:${this.server.address().port}`;
    }
    return this._browser;
  }
  async page(target, theme) {
    const b = await this.browser();
    const c = this.project.compiled(target);
    const p = await b.newPage({ viewport: { width: c.meta.width, height: c.meta.height } });
    const errors = [];
    p.on('pageerror', (e) => errors.push(e.message));
    const q = new URLSearchParams(target.asset ? { asset: target.asset } : { composition: target.composition });
    if (theme) q.set('theme', theme);
    await p.goto(`${this.baseUrl}/runtime/stage.html?${q}`);
    await p.evaluate(() => window.ready);
    p.errors = errors;
    return p;
  }
  async stills(target, times, { theme, outDir }) {
    fs.mkdirSync(outDir, { recursive: true });
    const p = await this.page(target, theme);
    try {
      const files = [];
      for (const t of times) {
        await p.evaluate((t) => window.renderFrame(t), t);
        const file = path.join(outDir, `t${t.toFixed(3).padStart(8, '0')}${theme ? '-' + theme : ''}.png`);
        await p.screenshot({ path: file });
        files.push({ t, file });
      }
      return files;
    } finally {
      await p.close();
    }
  }
  async inspect(target, times, theme) {
    const p = await this.page(target, theme);
    try {
      const out = [];
      for (const t of times) out.push(...(await p.evaluate((t) => window.MOGA.inspect(t), t)));
      p.errors.forEach((m) => out.push({ rule: 'runtime/error', severity: 'error', message: m, fix: 'Fix the script error in the runtime or component.' }));
      return out;
    } finally {
      await p.close();
    }
  }
  async video(target, { out, workers = 2, theme }) {
    const c = this.project.compiled(target);
    const fps = c.meta.fps;
    const n = Math.round(MG.duration(c) * fps);
    const per = Math.ceil(n / workers);
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-'));
    const t0 = Date.now();
    await Promise.all(
      Array.from({ length: workers }, async (_, w) => {
        const p = await this.page(target, theme);
        const a = w * per,
          b = Math.min(n, a + per);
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
          '-preset',
          'medium',
          '-crf',
          '18',
          '-pix_fmt',
          'yuv420p',
          part,
        ]);
        for (let i = a; i < b; i++) {
          await p.evaluate((t) => window.renderFrame(t), i / fps);
          const buf = await p.screenshot({ type: 'jpeg', quality: 95 });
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
    if (r.status) throw new Error(r.stderr.toString());
    return { out, frames: n, seconds: +((Date.now() - t0) / 1000).toFixed(1) };
  }
  async close() {
    if (this._browser) await this._browser.close();
    if (this.server) this.server.close();
    this._browser = null;
  }
}

// Contact sheet: label each still with its time and tile them (ffmpeg xstack).
export function contactSheet(files, out, cols = 4) {
  const rows = Math.ceil(files.length / cols),
    cells = rows * cols,
    pad = cells - files.length;
  const inputs = files.flatMap((f) => ['-i', f.file]);
  const lbl = files.map(
    (f, i) => `[${i}:v]scale=480:-1,drawtext=text='${f.t.toFixed(2)}s':x=10:y=10:fontsize=22:fontcolor=white:box=1:boxcolor=black@0.55:boxborderw=6[v${i}]`,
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
