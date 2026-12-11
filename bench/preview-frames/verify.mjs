// On a Mac, with ffmpeg on PATH: MOGA_CAPTURE_VIEWS=1 node bench/preview-frames/verify.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { webkit } from 'playwright';
import { PNG } from 'pngjs';
import { frameCoverage } from '../../core/preview-frames.ts';
const repo = path.resolve(import.meta.dirname, '../..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-preview-frames-'));
process.env.MOGA_HOME = path.join(tmp, 'home');
delete process.env.MOGA_FRAME_PREVIEW;
const { bakeEvents } = await import('../../ops/registry/bake.ts');
const { createContext } = await import('../../ops/context.ts');
const { registry } = await import('../../ops/registry.ts');
const { capture, stopCapture } = await import('../../ops/capture-mac.ts');
const { createStageHandler, listen } = await import('../../ops/stage-server.ts');
const dir = path.join(tmp, 'project');
for (const folder of ['media', 'compositions']) fs.mkdirSync(path.join(dir, folder), { recursive: true });
fs.writeFileSync(path.join(dir, 'moga.json'), JSON.stringify({ name: 'frame-scrub' }));
const mark = {
  id: 'mark',
  type: 'shape',
  props: { x: 10, y: 64, w: 8, h: 24, fill: '#00ff00' },
  anim: [{ prop: 'x', at: 1, from: 10, to: 100, ease: 'linear', dur: 2 }],
};
const doc = {
  version: 2,
  meta: { width: 1920, height: 1080, fps: 30, duration: 3.1, background: '#182437' },
  elements: [
    { id: 'clip', type: 'video', props: { src: '/media/take.mp4', x: 960, y: 540, w: 1920, h: 1080 } },
    { id: 'track', type: 'shape', props: { x: 116, y: 64, w: 232, h: 36, fill: '#182437' } },
    ...Array.from({ length: 29 }, (_, i) => ({
      id: 'tile' + i,
      type: 'shape',
      props: { x: 90 + i * 22, y: 210 + i * 17, w: 60, h: 40, fill: i % 2 ? '#1517a9' : '#fa9412' },
    })),
    { id: 'title', type: 'text', props: { x: 600, y: 900, text: 'Frame preview', fontSize: 56 } },
    mark,
  ],
};
fs.writeFileSync(path.join(dir, 'compositions/film.json'), JSON.stringify(doc));
const ctx = createContext(dir);
let server, browser, page;
const sha = (b) => createHash('sha256').update(b).digest('hex');
let captures = new Map();
try {
  execFileSync('ffmpeg', [
    '-loglevel',
    'error',
    '-i',
    path.join(repo, 'examples/sample/media/studio-take.webm'),
    '-t',
    '3.2',
    '-vf',
    'scale=1920:1200,crop=1920:1080',
    '-filter_threads',
    '1',
    '-an',
    '-threads',
    '1',
    '-c:v',
    'libx264',
    '-pix_fmt',
    'yuv420p',
    path.join(dir, 'media/take.mp4'),
  ]);
  const cap = capture();
  assert.ok(cap);
  const draw = cap.frames.bind(cap);
  cap.frames = (url, w, h, fit, ns, views, got, signal) =>
    draw(
      url,
      w,
      h,
      fit,
      ns,
      views,
      (n, w, h, px) => {
        captures.set(n, sha(px));
        return got(n, w, h, px);
      },
      signal,
    );
  server = await listen(createStageHandler(ctx.project), 0);
  const base = 'http://127.0.0.1:' + server.address().port;
  browser = await webkit.launch();
  page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
  await page.goto(base + '/runtime/stage.html');
  let reads = 0;
  page.on('request', (r) => {
    if (r.url().includes('/baked/rgba/')) reads++;
  });
  const report = [];
  const write = () => registry.run('put_composition', { name: 'film', composition: doc }, ctx);
  for (const scale of [1, 0.5]) {
    const look = { composition: 'film', scale, previewScale: scale, views: 1, framePreview: true };
    const bake = () => registry.run('bake', look, ctx);
    const status = () => registry.run('bake_status', { composition: 'film', scale, previewScale: scale, framePreview: look.framePreview }, ctx);
    async function load(at) {
      const { doc, tokens } = await (await fetch(base + '/api/stage?composition=film')).json();
      await page.evaluate(
        async ({ doc, tokens, scale, at }) => {
          window.MOGA.setBakeScale(scale);
          await window.MOGA.load(doc, tokens, { live: true, previewScale: scale, at });
        },
        { doc, tokens, scale, at },
      );
      const s = await status();
      if (s.frameParts) await update(s);
      return s;
    }
    async function update(s) {
      await page.evaluate((parts) => window.MOGA.frameParts(parts), s.frameParts);
    }
    async function at(n, expected, baked) {
      const t = performance.now();
      await page.evaluate((t) => window.MOGA.scrub(t), n / 30);
      if (baked) await page.waitForFunction(() => document.querySelector('canvas.baked')?.style.display === '', {}, { polling: 'raf' });
      else assert.equal(await page.locator('canvas.baked:visible').count(), 0);
      const ms = performance.now() - t;
      const png = PNG.sync.read(await page.screenshot({ clip: { x: 0, y: 63, width: 225, height: 2 } }));
      const xs = [];
      for (let x = 0; x < png.width; x++) {
        const i = x * 4;
        if (png.data[i + 1] > 120 && png.data[i + 1] - png.data[i] > 80) xs.push(x);
      }
      const center = (xs[0] + xs.at(-1) + 1) / 2;
      assert.ok(Math.abs(center - expected) <= 2, JSON.stringify({ n, center, expected, baked, scale }));
      return +ms.toFixed(1);
    }
    mark.anim[0].to = 100;
    await write();
    captures.clear();
    const beforeReply = [];
    const published = ({ framePart }) => {
      if (!framePart) return;
      const ready = framePart.files.filter(Boolean).length;
      beforeReply.push(framePart.second * framePart.fps + ready);
      const file = framePart.files[ready - 1];
      assert.ok(fs.existsSync(path.join(dir, 'out/baked/frames', file + '.rgba.z')));
    };
    const cold = await (async () => {
      bakeEvents.on('bake', published);
      try {
        return await bake();
      } finally {
        bakeEvents.off('bake', published);
      }
    })();
    assert.deepEqual(
      beforeReply,
      Array.from({ length: 93 }, (_, i) => i + 1),
    );

    assert.equal(cold.encodes, 0);
    assert.equal(cold.drawn, 93);
    await load(2);
    await at(60, 55, true);
    mark.anim[0].to = 200;
    await write();
    const partial = await load(2);
    assert.deepEqual(frameCoverage(partial.frameParts), [{ from: 0, to: 31 / 30 }]);
    await at(60, 105, false);
    await at(45, 57.5, false);
    await at(81, 171.5, false);
    await at(30, 10, true);
    const staleFile = cold.frameParts[2].files[0];
    let release;
    const held = new Promise((ok) => (release = ok));
    let intercepted;
    const entered = new Promise((ok) => (intercepted = ok));
    await page.route(
      '**/baked/rgba/' + staleFile + '?*',
      async (route) => {
        intercepted();
        await held;
        await route.continue();
      },
      { times: 1 },
    );
    // Return to the previous document, hold its real frame read, and edit while that read is in flight.
    mark.anim[0].to = 100;
    await write();
    await page.reload();
    await load(0);
    await page.evaluate(() => {
      void window.MOGA.scrub(2);
    });
    await Promise.race([
      entered,
      page.waitForTimeout(5000).then(() => {
        throw new Error('Old frame read never started');
      }),
    ]);
    mark.anim[0].to = 200;
    await write();
    await load(2);
    release();
    await at(60, 105, false);
    const stale = await registry.run('bake', { ...look, frame: 60, expectedSegment: cold.frameParts[2].segment }, ctx);
    assert.equal(stale.drawn, 0);
    assert.equal(stale.skipped, 1);
    await page.evaluate(() => {
      window.frameNeeds = [];
      document.getElementById('stage').addEventListener('moga:frame-need', (e) => window.frameNeeds.push(e.detail));
    });
    await at(45, 57.5, false);
    const need = await page.evaluate(() => window.frameNeeds.at(-1));
    assert.equal(need.n, 45);
    const single = await registry.run('bake', { ...look, frame: need.n, expectedSegment: need.segment }, ctx);
    assert.equal(single.drawn, 1);
    assert.equal(single.encodes, 0);
    await update(await status());
    await at(45, 57.5, true);
    assert.deepEqual(frameCoverage((await status()).frameParts), [
      { from: 0, to: 31 / 30 },
      { from: 45 / 30, to: 46 / 30 },
    ]);
    captures.clear();
    const edited = await bake();
    assert.equal(edited.drawn, 61);
    assert.equal(edited.reused, 32);
    assert.equal(edited.encodes, 0);
    await update(edited);
    const diskMs = [],
      ramMs = [];
    for (const n of [36, 48, 59, 72, 84]) {
      const x = 10 + (190 * (n - 30)) / 60;
      let before = reads;
      diskMs.push(await at(n, x, true));
      assert.ok(reads > before, 'missing disk read');
      await at(n + 1, x + 190 / 60, true);
      before = reads;
      ramMs.push(await at(n, x, true));
      assert.equal(reads, before, 'RAM hit performed I/O');
    }
    // Play through every frame, then step back through all of them: count the steps served from RAM.
    const xAt = (n) => (n <= 30 ? 10 : n >= 90 ? 200 : 10 + (190 * (n - 30)) / 60);
    for (let n = 0; n < 93; n++) await at(n, xAt(n), true);
    let backFromRam = 0;
    for (let n = 92; n >= 0; n--) {
      const before = reads;
      await at(n, xAt(n), true);
      if (reads === before) backFromRam++;
    }
    await at(60, 105, true);
    const part = edited.frameParts[2];
    const file = part.files[0];
    const bytes = Buffer.from(await (await fetch(base + '/baked/rgba/' + file + '?bytes=' + part.width * part.height * 4)).arrayBuffer());
    assert.equal(sha(bytes), captures.get(60));
    assert.equal(part.width, 1920 * scale);
    assert.equal(part.height, 1080 * scale);
    const independent = [];
    for (const n of [0, 30, 45, 60, 89, 92]) {
      const part = edited.frameParts[Math.floor(n / 30)],
        file = part.files[n % 30];
      const stored = Buffer.from(await (await fetch(base + '/baked/rgba/' + file + '?bytes=' + part.width * part.height * 4)).arrayBuffer());
      const rebuilt = await registry.run('bake', { ...look, frame: n, fresh: true, expectedSegment: part.segment }, ctx);
      assert.equal(rebuilt.drawn, 1);
      assert.equal(sha(stored), captures.get(n));
      independent.push(n);
    }
    const uniqueFiles = new Set(edited.frameParts.flatMap((part) => part.files));
    const diskBytes = [...uniqueFiles].reduce((bytes, file) => bytes + fs.statSync(path.join(dir, 'out/baked/frames', file + '.rgba.z')).size, 0);
    const canvasHash = await page.evaluate(async () => {
      const c = document.querySelector('canvas.baked');
      const px = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
      return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', px)))
        .map((x) => x.toString(16).padStart(2, '0'))
        .join('');
    });
    assert.equal(canvasHash, captures.get(60));
    // Evict the disk file while the playhead still has its exact pixels. Check the actual canvas and no re-read.
    const framePath = path.join(dir, 'out', 'baked', 'frames', file + '.rgba.z');
    const packed = fs.readFileSync(framePath);
    fs.unlinkSync(framePath);
    await update(await status());
    const previousReads = reads;
    await at(60, 105, true);
    assert.equal(reads, previousReads);
    fs.writeFileSync(framePath, packed);
    await update(await status());
    await page.evaluate(() => {
      window.cachePaints = 0;
      window.cacheHidden = 0;
      window.cacheVisible = 0;
      const ctx = CanvasRenderingContext2D.prototype,
        put = ctx.putImageData;
      ctx.putImageData = function (...args) {
        if (this.canvas.matches('canvas.baked')) window.cachePaints++;
        return put.apply(this, args);
      };
      const sample = () => {
        if (document.querySelector('canvas.baked')?.style.display === '') window.cacheVisible++;
        else window.cacheHidden++;
        window.probeRAF = requestAnimationFrame(sample);
      };
      window.probeRAF = requestAnimationFrame(sample);
      return window.MOGA.play(1);
    });
    await page.waitForTimeout(1900);
    const playing = await page.evaluate(() => {
      cancelAnimationFrame(window.probeRAF);
      return { time: window.MOGA.pause(), cachedDraws: window.cachePaints, visible: window.cacheVisible, live: window.cacheHidden };
    });
    assert.ok(playing.time > 1.5);
    const movieDir = path.join(dir, 'out', 'baked');
    assert.equal(fs.readdirSync(movieDir).filter((f) => f.endsWith('.mp4')).length, 0);
    // Same revision, backend, resolution, frames and playhead trace through the segment player.
    process.env.MOGA_FRAME_PREVIEW = '1';
    look.framePreview = false;
    const segments = await registry.run('bake', { ...look, keys: true }, ctx);
    assert.equal(segments.encodes, 4);
    const movieFiles = Object.values(segments.keys).map((key) => path.join(movieDir, key + '.mp4'));
    const movieBytes = movieFiles.reduce((n, file) => n + fs.statSync(file).size, 0);
    await page.evaluate(async () => {
      window.MOGA.frameParts(null);
      await window.MOGA.refreshBake();
    });
    const segmentMs = [];
    for (const n of [36, 48, 59, 72, 84]) {
      const x = 10 + (190 * (n - 30)) / 60;
      segmentMs.push(await at(n, x, true));
      await at(n + 1, x + 190 / 60, true);
      await at(n, x, true);
    }
    for (const file of movieFiles) fs.unlinkSync(file);
    delete process.env.MOGA_FRAME_PREVIEW;
    report.push({
      scale,
      size: [part.width, part.height],
      layers: doc.elements.length,
      cold: cold.drawn,
      afterEdit: single.drawn + edited.drawn,
      reused: 31,
      immediateFill: single.drawn,
      publishedBeforeReply: beforeReply.length,
      coverage: frameCoverage(partial.frameParts),
      encodes: edited.encodes,
      displayHash: canvasHash,
      diskMs,
      ramMs,
      backFromRam,
      independent,
      diskBytes,
      movieBytes,
      segmentMs,
      playing,
    });
  }
  assert.equal(fs.readdirSync(path.join(dir, 'out/baked')).filter((f) => f.endsWith('.mp4')).length, 0);
  console.log(JSON.stringify(report, null, 2));
} finally {
  await browser?.close();
  server?.close();
  stopCapture();
  await ctx.renderer.close();
  fs.rmSync(tmp, { recursive: true, force: true });
}
