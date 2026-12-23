// A render in the web version leaves the Studio's page free: the engine draws and encodes in a worker of its own
// (web/src/engine-host.ts), so the page's own thread goes on while a film is made. The film itself is held to the desktop's
// in web-engine-draw.test.ts. Builds the tab like web-boot.test.ts (MOGA_WEB_DIST reuses one).
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { build, preview } from 'vite';
import { launchChromium } from './web-chromium.ts';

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

test('a render does not hold up the Studio: its page goes on while the engine makes the film', { timeout: 120_000 }, async () => {
  const chrome = await launchChromium();
  try {
    const page = await chrome.newPage();
    await page.goto(base);
    await page.waitForFunction(() => (globalThis as { mogaInPage?: boolean }).mogaInPage === true, null, { timeout: 90_000 });
    const r = await page.evaluate(async () => {
      const op = async (name: string, input: unknown) =>
        (await fetch('/api/ops/' + name, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(input) })).json();
      const made = await op('put_composition', {
        name: 'busy-render',
        composition: { version: 2, meta: { width: 320, height: 180, fps: 30, duration: 4, background: '#3366ff' }, elements: [] },
      });
      if (!made.ok) return { made, turns: 0, worst: 0, took: 0 };
      let done = false;
      const rendering = op('render', { composition: 'busy-render', quality: 'draft' }).finally(() => (done = true));
      const began = performance.now();
      let last = began;
      let [turns, worst] = [0, 0];
      while (!done) {
        // a timer, not a frame: with WebGPU in software the engine's shaders hold up the process that shows frames
        await new Promise((next) => setTimeout(next, 5));
        const t = performance.now();
        worst = Math.max(worst, t - last);
        last = t;
        turns++;
      }
      return { made: await rendering, turns, worst, took: last - began };
    });
    assert.ok(r.made.ok, r.made.error);
    assert.equal(r.made.result.frames, 120);
    // against the render's own time, so a slow machine is not a failure: drawn on the page's thread, the render is one long gap
    assert.ok(r.turns > 20, `the page took ${r.turns} turns during the render`);
    assert.ok(r.worst < r.took / 3, `the page went ${Math.round(r.worst)} ms without a turn of the render's ${Math.round(r.took)} ms`);
  } finally {
    await chrome.close();
  }
});

test('the agent makes a draft of a stretch, and measures a composition against it as a reference', { timeout: 120_000 }, async () => {
  const chrome = await launchChromium();
  try {
    const page = await chrome.newPage();
    await page.goto(base);
    await page.waitForFunction(() => (globalThis as { mogaInPage?: boolean }).mogaInPage === true, null, { timeout: 90_000 });
    const op = (name: string, input: object) =>
      page.evaluate(
        async ([name, input]) =>
          (await fetch('/api/ops/' + name, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(input) })).json(),
        [name, input] as const,
      );
    // a white bar that crosses a black frame from `at` seconds on
    const slide = (name: string, at: number) =>
      `export default <Composition id="${name}" width={320} height={180} fps={30} duration={2} background="#000000">
        <Rect id="bar" w={60} h={180} fill="#ffffff" y={0} x={[{ at: ${at}, value: 0 }, { at: ${at + 0.6}, value: 240 }]} />
      </Composition>;`;
    for (const [name, at] of [
      ['first', 0.3],
      ['late', 0.5],
    ] as const) {
      const r = await op('put_composition', { name, tsx: slide(name, at) });
      assert.ok(r.ok, r.error);
    }
    const drawn = await op('preview', { composition: 'first', from: 0, to: 1.5, scale: 0.5, strip: 4 });
    assert.ok(drawn.ok, drawn.error);
    assert.equal(drawn.result.frames, 45);
    const { video, file } = drawn.result as { video: string; file: string };
    const strip = await page.evaluate(
      async (u) => {
        const pic = await createImageBitmap(await (await fetch(u)).blob());
        return [pic.width, pic.height];
      },
      '/files/' + file.replace(/^out\//, ''),
    );
    assert.equal(strip[0], 4 * 480, 'four frames side by side');
    const same = await op('compare', { composition: 'first', reference: video, ref_t: 0, dur: 1.4 });
    assert.ok(same.ok, same.error);
    assert.equal(same.result.lag, 0);
    assert.deepEqual(same.result.findings, []);
    const late = await op('compare', { composition: 'late', reference: video, ref_t: 0, dur: 1.4 });
    assert.ok(late.result.position.rms > same.result.position.rms + 0.02, JSON.stringify([same.result, late.result]));
  } finally {
    await chrome.close();
  }
});
