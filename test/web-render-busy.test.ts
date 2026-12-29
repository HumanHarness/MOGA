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
        tsx: 'export default <Composition id="busy-render" width={320} height={180} fps={30} duration={4} background="#3366ff" />;\n',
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

test('with the tab in the background, a still says to bring it to the front and a render says what it waits for', { timeout: 120_000 }, async (t) => {
  const chrome = await launchChromium();
  t.after(() => chrome.close());
  const page = await chrome.newPage();
  const started = () => page.waitForFunction(() => (globalThis as { mogaInPage?: boolean }).mogaInPage === true, null, { timeout: 90_000 });
  const op = (name: string, input: object) =>
    page.evaluate(
      async ([name, input]) =>
        (await fetch('/api/ops/' + name, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(input) })).json(),
      [name, input] as const,
    );
  await page.goto(base);
  await started();
  // a page whose frame is never done, as none is painted in a tab behind
  const tsx = (name: string, inside: string) =>
    `export default <Composition id="${name}" width={64} height={36} fps={30} duration={1} background="#000000">${inside}</Composition>;`;
  for (const [name, inside] of [
    ['paged', '<Html id="h" src="pages/never.html" x={32} y={18} w={64} h={36} />'],
    ['plain', '<Rect id="r" w={9} h={9} fill="#ffffff" />'],
  ] as const) {
    const r = await op('put_composition', { name, tsx: tsx(name, inside) });
    assert.ok(r.ok, r.error);
  }
  await page.waitForTimeout(1500);
  await page.evaluate(async () => {
    let d = await navigator.storage.getDirectory();
    for (const p of ['moga', 'project', 'pages']) d = await d.getDirectoryHandle(p, { create: true });
    const w = await (await d.getFileHandle('never.html', { create: true })).createWritable();
    await w.write('<!doctype html><body><script>moga.onFrame(() => new Promise(() => {}))</script>');
    await w.close();
  });
  await page.reload();
  await started();
  const show = (hidden: boolean) =>
    page.evaluate((hidden) => {
      Object.defineProperty(document, 'hidden', { configurable: true, value: hidden });
      document.dispatchEvent(new Event('visibilitychange'));
    }, hidden);
  await show(true);
  const still = await op('still', { composition: 'paged', t: ['0f'] });
  assert.equal(still.ok, false);
  if (/HTML layer, which this browser cannot draw/.test(still.error)) return t.skip('this browser draws no page');
  assert.match(still.error, /background/);
  // it let go of the engine: work without a page is drawn, the tab still behind
  const plain = await op('still', { composition: 'plain', t: ['0f'] });
  assert.ok(plain.ok, plain.error);
  // so is a film as a job, which ends with what the render answers when it is waited for: the Studio's export finds the file there
  const film = { composition: 'plain', quality: 'draft' };
  const begun = await op('render', { ...film, background: true });
  assert.ok(begun.ok, begun.error);
  const ended = await op('jobs', { job: begun.result.id, wait: true });
  assert.equal(ended.result.status, 'done', JSON.stringify(ended));
  const waited = await op('render', film);
  assert.ok(waited.ok, waited.error);
  const { seconds: _took, ...made } = waited.result;
  assert.partialDeepStrictEqual(ended.result.result, made);
  // a job waits, saying why, and can be stopped there
  const job = await op('render', { composition: 'paged', quality: 'draft', background: true });
  assert.ok(job.ok, job.error);
  const id = job.result.id ?? job.result.job;
  await page.waitForTimeout(4000);
  const now = await op('jobs', { job: id });
  assert.deepEqual([now.result.status, now.result.reason], ['running', 'background'], JSON.stringify(now));
  assert.match(now.result.note, /to the front/);
  // and a still asked for behind it is told the same
  assert.match((await op('still', { composition: 'plain', t: ['0f'] })).error ?? '', /background/);
  assert.equal((await op('cancel', { job: id })).result.status, 'cancelled');
});

test('the tab answers the Exports panel, which asks for the exports that were cut off', { timeout: 120_000 }, async () => {
  const chrome = await launchChromium();
  try {
    const page = await chrome.newPage();
    await page.goto(base);
    await page.waitForFunction(() => (globalThis as { mogaInPage?: boolean }).mogaInPage === true, null, { timeout: 90_000 });
    const asked = await page.evaluate(async () =>
      (await fetch('/api/ops/unfinished_exports', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })).json(),
    );
    assert.deepEqual([asked.error, asked.result], [undefined, []]);
  } finally {
    await chrome.close();
  }
});
