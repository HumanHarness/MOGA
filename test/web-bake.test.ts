// The web version bakes its preview (DP9, ops/registry/bake.ts): each second drawn by the tab's stage and encoded in
// the engine's worker into out/baked/, and the preview, a frame with no origin of its own, plays those seconds as
// video, asking the app for their index and bytes (runtime/app-fetch.ts) as it cannot fetch them itself.
// Builds the tab like web-boot.test.ts (MOGA_WEB_DIST reuses one).
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { build, preview } from 'vite';
import { chromium } from 'playwright';

const repo = path.resolve(import.meta.dirname, '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-web-bake-'));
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

// CHROMIUM=<path> picks the browser (one Playwright did not install)
const browser = await chromium.launch(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {});
after(() => browser.close());

test(
  'a composition baked in the tab plays baked in the preview: its seconds are videos the preview draws, not pages it paints',
  { timeout: 180_000 },
  async () => {
    const page = await browser.newPage();
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(base);
    await page.waitForFunction(() => (globalThis as { mogaInPage?: boolean }).mogaInPage === true, null, { timeout: 90_000 });
    const r = await page.evaluate(async () => {
      const op = async (name: string, input: unknown) =>
        (await fetch('/api/ops/' + name, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(input) })).json();
      await op('put_composition', {
        name: 'bake-check',
        composition: {
          version: 2,
          meta: { width: 320, height: 180, fps: 30, duration: 2, background: '#ffffff', theme: 'light' },
          elements: [
            {
              id: 'box',
              type: 'shape',
              start: 0,
              end: 2,
              props: { x: 40, y: 60, w: 80, h: 60, fill: '#3366ff' },
            },
          ],
        },
      });
      const bake = await op('bake', { composition: 'bake-check', theme: 'light' });
      // a bake that failed says why here, not as the index that is missing below
      if (!bake.ok) return { bake } as never;
      const ix = await (await fetch('/baked/index.json', { cache: 'no-store' })).json();
      const seg = ix.segments[0];
      const clip = await (await fetch(`/footage?src=${encodeURIComponent(`out/baked/${seg}.mp4`)}&fps=30&index`)).json();
      const part = await fetch(`/footage?src=${encodeURIComponent(`out/baked/${seg}.mp4`)}&fps=30&bytes`, {
        headers: { range: `bytes=${clip.samples[0].o}-${clip.samples[0].o + clip.samples[0].s - 1}` },
      });
      const partBytes = (await part.arrayBuffer()).byteLength;

      // the preview as the Studio's web view loads it: a frame with no origin, which asks this page for files
      const stage = await (await fetch('/api/stage?composition=bake-check&inline=refs')).json();
      const html = await (await fetch('/runtime/stage.html')).text();
      const frame = document.createElement('iframe');
      frame.setAttribute('sandbox', 'allow-scripts');
      frame.style.cssText = 'width:320px;height:180px';
      frame.srcdoc = html.replace(/<head>/i, `<head><base href="${location.origin}/runtime/stage.html">`);
      const said: { type: string; [k: string]: unknown }[] = [];
      const asked: string[] = [];
      const heard = (type: string, ms = 20_000) =>
        new Promise<(typeof said)[number]>((ok, fail) => {
          const end = Date.now() + ms;
          const look = () => {
            const m = said.find((x) => x.type === type);
            if (m) ok(m);
            else if (Date.now() > end) fail(new Error(`no ${type}: ${said.map((x) => x.type).join(', ')}`));
            else setTimeout(look, 50);
          };
          look();
        });
      const send = (m: object) => frame.contentWindow!.postMessage(JSON.stringify(m), '*');
      addEventListener('message', async (e) => {
        if (e.source !== frame.contentWindow || typeof e.data !== 'string') return;
        let m: { type: string; id?: number; url?: string; range?: string };
        try {
          m = JSON.parse(e.data);
        } catch {
          return;
        }
        said.push(m);
        // as the app answers (studio/features/preview-stage.ts answerFetch)
        if (m.type === 'fetch') {
          asked.push(m.url!);
          const x = await fetch('/' + m.url, { cache: 'no-store', ...(m.range ? { headers: { range: m.range } } : {}) });
          const b = new Uint8Array(await x.arrayBuffer());
          let s = '';
          for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
          send({ type: 'fetched', id: m.id, status: x.status, data: btoa(s) });
        }
      });
      document.body.appendChild(frame);
      await heard('hello');
      // as the Studio hands them (bake-preview.ts): each second's key from bake_status, for this revision and variant
      const status = await op('bake_status', { composition: 'bake-check', theme: 'light', keys: true });
      const variant = JSON.stringify(['light', 'full', 1, 1, '']); // core/bake-key.ts bakeVariant
      send({ type: 'baked', revision: 1, bakeKeys: { variant, seconds: status.result.segments } });
      send({ type: 'load', composition: 'bake-check', theme: 'light', doc: stage.doc, tokens: stage.tokens, seq: 1, revision: 1 });
      await heard('loaded');
      await new Promise((ok) => setTimeout(ok, 1500));
      send({ type: 'play', t: 0 });
      await heard('ended', 30_000);
      const perf = said.filter((x) => x.type === 'perf') as unknown as { frames: number; painted: number }[];
      return {
        bake,
        segments: ix.segments.length,
        samples: clip.samples.length,
        key: clip.samples[0].k,
        partBytes,
        firstSize: clip.samples[0].s,
        asked,
        frames: perf.reduce((n, p) => n + p.frames, 0),
        painted: perf.reduce((n, p) => n + p.painted, 0),
      };
    });
    assert.ok(r.bake.ok, r.bake.error);
    assert.equal(r.bake.result.baked, 2, JSON.stringify(r.bake.result));
    assert.equal(r.segments, 2);
    assert.equal(r.samples, 30);
    assert.equal(r.key, true);
    assert.equal(r.partBytes, r.firstSize);
    assert.ok(r.asked.includes('baked/index.json'), r.asked.join(', '));
    assert.ok(
      r.asked.some((u) => u.includes('bytes')),
      r.asked.join(', '),
    );
    // played from the baked seconds: the page painted few of the frames shown
    assert.ok(r.frames > 0 && r.painted < r.frames / 4, `frames ${r.frames}, painted ${r.painted}`);
    assert.deepEqual(errors, []);
  },
);

test('a preview with motion blur fast or off bakes its seconds too, at its own size: none is skipped', { timeout: 180_000 }, async () => {
  const page = await browser.newPage();
  await page.goto(base);
  await page.waitForFunction(() => (globalThis as { mogaInPage?: boolean }).mogaInPage === true, null, { timeout: 90_000 });
  const r = await page.evaluate(async () => {
    const op = async (name: string, input: unknown) =>
      (await fetch('/api/ops/' + name, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(input) })).json();
    await op('put_composition', {
      name: 'bake-motion',
      composition: {
        version: 2,
        meta: { width: 320, height: 180, fps: 30, duration: 1, background: '#ffffff', theme: 'light' },
        elements: [{ id: 'box', type: 'shape', start: 0, end: 1, motionBlur: true, props: { x: 40, y: 60, w: 80, h: 60, fill: '#3366ff' } }],
      },
    });
    return {
      off: await op('bake', { composition: 'bake-motion', theme: 'light', motion: 'off', scale: 0.5 }),
      fast: await op('bake', { composition: 'bake-motion', theme: 'light', motion: 'fast' }),
    };
  });
  for (const b of [r.off, r.fast]) {
    assert.ok(b.ok, b.error);
    assert.equal(b.result.baked, 1, JSON.stringify(b.result));
    assert.equal(b.result.skipped, 0, JSON.stringify(b.result));
  }
  await page.close();
});

test('two code resolutions at one encoded size keep their own pictures and reuse them when switching back', { timeout: 180_000 }, async () => {
  const page = await browser.newPage();
  try {
    await page.goto(base);
    await page.waitForFunction(() => (globalThis as { mogaInPage?: boolean }).mogaInPage === true, null, { timeout: 90_000 });
    const results = await page.evaluate(async () => {
      const op = async (name: string, input: object) => {
        const res = await fetch('/api/ops/' + name, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(input) });
        const reply = await res.json();
        if (!reply.ok) throw new Error(reply.error);
        return reply.result;
      };
      const name = 'bake-code-detail';
      const html = `<canvas id="drawing" style="width:100%;height:100%"></canvas><script>
        const {width, height} = MOGA_CODE;
        drawing.width = width; drawing.height = height;
        const ctx = drawing.getContext('2d');
        window.seek = () => { ctx.fillStyle = width === 160 ? '#ff0000' : '#0000ff'; ctx.fillRect(0, 0, width, height); };
      </script>`;
      await op('put_composition', {
        name,
        composition: {
          version: 2,
          meta: { width: 320, height: 180, fps: 4, duration: 1 },
          elements: [{ id: 'draw', type: 'code', start: 0, end: 1, props: { html, x: 160, y: 90, w: 320, h: 180 } }],
        },
      });
      const index = async (): Promise<string[]> => (await (await fetch('/baked/index.json', { cache: 'no-store' })).json()).segments;
      const settings = { composition: name, scale: 0.25 };
      const colors: number[][] = [];
      const sizes: number[][] = [];
      let previous = new Set<string>();
      for (const previewScale of [0.5, 0.25]) {
        const bake = await op('bake', { ...settings, previewScale });
        if (bake.baked !== 1) throw new Error(JSON.stringify(bake));
        const keys = await index();
        const key = keys.find((k) => !previous.has(k))!;
        previous = new Set(keys);
        const clip = await (await fetch('/footage?src=out/baked/' + key + '.mp4&fps=4&index')).json();
        const bytes = await (await fetch('/baked/' + key + '.mp4')).arrayBuffer();
        const sample = clip.samples[0];
        await new Promise<void>((ok, fail) => {
          const decoder = new VideoDecoder({
            output(frame) {
              const ctx = new OffscreenCanvas(frame.displayWidth, frame.displayHeight).getContext('2d')!;
              ctx.drawImage(frame, 0, 0);
              colors.push(Array.from(ctx.getImageData(frame.displayWidth / 2, frame.displayHeight / 2, 1, 1).data));
              sizes.push([frame.displayWidth, frame.displayHeight]);
              frame.close();
            },
            error: fail,
          });
          decoder.configure({ codec: clip.codec, description: Uint8Array.from(atob(clip.description), (c) => c.charCodeAt(0)) });
          decoder.decode(new EncodedVideoChunk({ type: 'key', data: bytes.slice(sample.o, sample.o + sample.s), timestamp: 0 }));
          decoder.flush().then(() => {
            decoder.close();
            ok();
          }, fail);
        });
      }
      return { sizes, colors, again: await op('bake', { ...settings, previewScale: 0.5 }) };
    });
    assert.deepEqual(results.sizes, [
      [80, 46],
      [80, 46],
    ]);
    const [red, blue] = results.colors;
    assert.ok(red![0]! > 220 && red![2]! < 30, String(red));
    assert.ok(blue![2]! > 220 && blue![0]! < 30, String(blue));
    assert.equal(results.again.kept, 1);
    assert.equal(results.again.baked, 0);
  } finally {
    await page.close();
  }
});
