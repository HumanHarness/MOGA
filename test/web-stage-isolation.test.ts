// The web's render stage runs apart from the Studio (DP9, docs/decisions/0009-web-trial.md): the tab's stage iframe is
// sandboxed, so Chrome, with site isolation on as it ships, runs it in a process of its own, and a render, a cover or
// a bake drawing frames never holds up the page. Playwright turns site isolation off, so this launches Chrome as it
// ships. Builds the tab like web-boot.test.ts (MOGA_WEB_DIST reuses one).
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { build, preview } from 'vite';
import { chromium } from 'playwright';

const repo = path.resolve(import.meta.dirname, '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-web-stage-'));
const real = process.env.MOGA_WEB_DIST;
const dist = real ? path.resolve(real) : path.join(tmp, 'dist');
if (!real) {
  const app = path.join(tmp, 'studio', 'stand-in');
  fs.mkdirSync(app, { recursive: true });
  fs.writeFileSync(
    path.join(app, 'index.html'),
    '<!doctype html><html lang="en"><head><title>stand-in</title></head><body><script type="module" src="nsh-start.0123456789abcdef.js"></script></body></html>',
  );
  fs.writeFileSync(path.join(app, 'nsh-start.0123456789abcdef.js'), '');
  process.env.MOGA_WEB_STUDIO = path.join(tmp, 'studio');
  await build({ configFile: path.join(repo, 'web/vite.config.ts'), logLevel: 'error', build: { outDir: dist } });
}
const server = await preview({
  configFile: path.join(repo, 'web/vite.config.ts'),
  logLevel: 'error',
  build: { outDir: dist },
  preview: { port: 0, host: '127.0.0.1' },
});
const base = server.resolvedUrls!.local[0]!;
after(async () => {
  await server.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

test('a busy render stage does not hold up the Studio: the stage runs in a process of its own, so the page keeps drawing', { timeout: 120_000 }, async () => {
  const chrome = await chromium.launch({
    ...(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {}),
    args: ['--site-per-process'],
    ignoreDefaultArgs: ['--disable-site-isolation-trials'],
  });
  try {
    const page = await chrome.newPage();
    await page.goto(base);
    await page.waitForFunction(() => (globalThis as { mogaInPage?: boolean }).mogaInPage === true, null, { timeout: 90_000 });
    const rendering = page.evaluate(async () => {
      const op = async (name: string, input: unknown) =>
        (await fetch('/api/ops/' + name, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(input) })).json();
      await op('put_composition', {
        name: 'busy-render',
        composition: { version: 2, meta: { width: 320, height: 180, fps: 30, duration: 4, background: '#3366ff' }, elements: [] },
      });
      return op('render', { composition: 'busy-render', quality: 'draft' });
    });
    rendering.catch(() => {}); // awaited below; a failed check closes the browser under it
    let stage = page.frames().find((f) => f.name() === 'moga-tab-stage');
    for (let i = 0; !stage && i < 600; i++) {
      await page.waitForTimeout(50);
      stage = page.frames().find((f) => f.name() === 'moga-tab-stage');
    }
    assert.ok(stage, 'the render made no stage frame');
    assert.equal(await stage.evaluate(() => window.origin), 'null');
    // the page counts its frames while the stage is busy for a second
    const gaps = page.evaluate(
      () =>
        new Promise<number>((done) => {
          let last = performance.now();
          let worst = 0;
          const end = last + 1500;
          const tick = (t: number) => {
            worst = Math.max(worst, t - last);
            last = t;
            if (t < end) requestAnimationFrame(tick);
            else done(worst);
          };
          requestAnimationFrame(tick);
        }),
    );
    await stage
      .evaluate(() => {
        const until = performance.now() + 1000;
        while (performance.now() < until);
      })
      .catch(() => {}); // the render may end and take the frame with it
    const worst = await gaps;
    assert.ok(worst < 250, `the page went ${Math.round(worst)} ms without a frame while the stage was busy`);
    const r = await rendering;
    assert.ok(r.ok, r.error);
  } finally {
    await chrome.close();
  }
});

test("a render's video is the stage's pixels, whole and one element alone", { timeout: 120_000 }, async () => {
  const chrome = await chromium.launch({
    ...(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {}),
    args: ['--site-per-process'],
    ignoreDefaultArgs: ['--disable-site-isolation-trials'],
  });
  try {
    const page = await chrome.newPage();
    await page.goto(base);
    await page.waitForFunction(() => (globalThis as { mogaInPage?: boolean }).mogaInPage === true, null, { timeout: 90_000 });
    const r = await page.evaluate(async () => {
      const op = async (name: string, input: unknown) =>
        (await fetch('/api/ops/' + name, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(input) })).json();
      // a frame of the video, decoded by the tab (/footage), as its size and the colour at a point
      const at = async (out: string, x: number, y: number) => {
        const pic = await createImageBitmap(await (await fetch(`/footage?src=${encodeURIComponent(out)}&fps=30&n=10`)).blob());
        const c = new OffscreenCanvas(pic.width, pic.height);
        const g = c.getContext('2d')!;
        g.drawImage(pic, 0, 0);
        return {
          width: pic.width,
          height: pic.height,
          rgb: Array.from(g.getImageData(Math.round(x * pic.width), Math.round(y * pic.height), 1, 1).data.slice(0, 3)),
        };
      };
      await op('put_composition', {
        name: 'pixels',
        composition: {
          version: 2,
          meta: { width: 320, height: 180, fps: 30, duration: 1, background: '#ff0000' },
          elements: [{ id: 'box', type: 'shape', start: 0, end: 1, props: { x: 200, y: 40, w: 80, h: 60, fill: '#0000ff' } }],
        },
      });
      const whole = await op('render', { composition: 'pixels', quality: 'draft' });
      const alone = await op('render', { composition: 'pixels', element: 'box', alone: true, quality: 'draft' });
      return {
        whole,
        alone,
        corner: whole.ok ? await at(whole.result.out, 0.02, 0.95) : null,
        box: alone.ok ? await at(alone.result.out, 0.5, 0.5) : null,
      };
    });
    assert.ok(r.whole.ok, r.whole.error);
    assert.ok(r.alone.ok, r.alone.error);
    const near = (rgb: number[], want: number[]) => rgb.every((v, i) => Math.abs(v - want[i]) < 40);
    assert.equal(r.corner!.width, 320);
    assert.equal(r.corner!.height, 180);
    assert.ok(near(r.corner!.rgb, [255, 0, 0]), `the ground came out ${r.corner!.rgb}`);
    assert.ok(r.box!.width < 320 && r.box!.height < 180, `the element alone came out ${r.box!.width}×${r.box!.height}`);
    assert.ok(near(r.box!.rgb, [0, 0, 255]), `the element alone came out ${r.box!.rgb}`);
  } finally {
    await chrome.close();
  }
});
