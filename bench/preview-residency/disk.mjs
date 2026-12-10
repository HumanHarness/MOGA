import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { webkit } from 'playwright';
import { createContext } from '../../ops/context.ts';
import { createStageHandler, listen } from '../../ops/stage-server.ts';

// Compare the same lossless composite pixels in one-file-per-frame stores.
// The browser receives the desktop bytes from a loopback server like a desktop Stage.
const project = path.resolve(process.argv[2]);
const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'moga-frame-ssd-'));
const ctx = createContext(project);
const handler = createStageHandler(ctx.project);
const server = await listen(async (req, res) => {
  const file = /^\/lab\/(\d+)\.png$/.exec(req.url);
  if (!file) return handler(req, res);
  const target = path.join(temp, file[1] + '.png');
  if (req.method === 'PUT') {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    await fs.writeFile(target, Buffer.concat(chunks));
    res.end();
  } else {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Type', 'image/png');
    res.end(await fs.readFile(target));
  }
}, 0);
const base = 'http://127.0.0.1:' + server.address().port;
const context = await webkit.launchPersistentContext(path.join(temp, 'profile'));
try {
  const page = await context.newPage();
  await page.goto(base + '/runtime/stage.html');
  const payload = await (await fetch(base + '/api/stage?composition=promo')).json();
  const writes = await page.evaluate(async ({ doc, tokens }) => {
    const api = window.MOGA;
    api.viewGroup('world');
    api.setBakeScale(0.25);
    await import('/runtime/depth.ts').then((m) => m.setMotionLevel('off'));
    await api.load(doc, tokens, { live: true, previewScale: 0.25, at: 0 });
    const store = await navigator.storage.getDirectory();
    const rows = [];
    for (let i = 0; i < 60; i++) {
      const n = i < 30 ? i : i + 90;
      await api.scrub(n / 30);
      const start = performance.now();
      let c;
      while (!(c = document.querySelector('canvas.baked')) || c.style.display === 'none') {
        if (performance.now() - start > 5000) throw Error('Missing frame ' + n);
        await new Promise((r) => requestAnimationFrame(r));
      }
      const clock = () => performance.now();
      const t = clock();
      const blob = await new Promise((resolve) => c.toBlob(resolve, 'image/png'));
      const encode = clock() - t;
      const pixels = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
      const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', pixels))).join(',');
      const times = {};
      for (const mode of i % 2 ? ['opfs', 'ssd'] : ['ssd', 'opfs']) {
        const t = clock();
        if (mode === 'ssd') {
          const res = await fetch('/lab/' + n + '.png', { method: 'PUT', body: blob });
          if (!res.ok) throw Error('SSD write ' + res.status);
        } else {
          const file = await store.getFileHandle(n + '.png', { create: true });
          const stream = await file.createWritable();
          await stream.write(blob);
          await stream.close();
        }
        times[mode] = clock() - t;
      }
      rows.push({ n, bytes: blob.size, encode, ...times, hash });
    }
    return rows;
  }, payload);
  await page.close();
  const reads = [];
  for (let round = 0; round < 5; round++) {
    for (const mode of round % 2 ? ['opfs', 'ssd'] : ['ssd', 'opfs']) {
      const tab = await context.newPage();
      await tab.goto(base + '/runtime/stage.html');
      try {
        const rows = await tab.evaluate(async (mode) => {
          const store = await navigator.storage.getDirectory();
          const c = document.createElement('canvas');
          c.width = 480;
          c.height = 270;
          const ctx = c.getContext('2d');
          const rows = [];
          for (let i = 0; i < 60; i++) {
            const n = (i % 2 ? 0 : 120) + ((Math.floor(i / 2) * 11) % 30);
            const t = performance.now();
            const blob = mode === 'opfs' ? await (await store.getFileHandle(n + '.png')).getFile() : await (await fetch('/lab/' + n + '.png')).blob();
            const img = await createImageBitmap(blob);
            ctx.drawImage(img, 0, 0);
            img.close();
            const ms = performance.now() - t;
            const pixels = ctx.getImageData(0, 0, c.width, c.height).data;
            const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', pixels))).join(',');
            rows.push({ n, ms, hash });
          }
          return rows;
        }, mode);
        for (const r of rows) assert.equal(r.hash, writes.find((w) => w.n === r.n).hash);
        reads.push({ round, mode, rows: rows.map(({ n, ms }) => ({ n, ms })) });
      } finally {
        await tab.close();
      }
    }
  }
  await fs.writeFile('out/frame-disk.json', JSON.stringify({ writes, reads }, null, 2));
} finally {
  await context.close();
  server.close();
  await ctx.renderer.close();
  await fs.rm(temp, { recursive: true, force: true });
}
