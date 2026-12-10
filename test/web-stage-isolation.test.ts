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
import { chromium, type Page } from 'playwright';
import { ALL_FORMATS, BufferSource, EncodedPacketSink, Input } from 'mediabunny';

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

/** Decode the actual output in presentation order, independently of the stage and the project's footage cache. */
async function decodeMovie(page: Page, bytes: number[]) {
  const input = new Input({ formats: ALL_FORMATS, source: new BufferSource(Uint8Array.from(bytes)) });
  try {
    const track = (await input.getPrimaryVideoTrack())!;
    const { description, ...config } = (await track.getDecoderConfig())!;
    const extra = description
      ? [
          ...(ArrayBuffer.isView(description)
            ? new Uint8Array(description.buffer, description.byteOffset, description.byteLength)
            : new Uint8Array(description)),
        ]
      : [];
    const packets = [];
    for await (const p of new EncodedPacketSink(track).packets())
      packets.push({ type: p.type, timestamp: Math.round(p.timestamp * 1e6), duration: Math.round(p.duration * 1e6), data: [...p.data] });
    return await page.evaluate(
      async ({ config, extra, packets }) => {
        const frames: Promise<{ pts: number; hash: string }>[] = [];
        let error: Error | undefined;
        const decoder = new VideoDecoder({
          error: (e) => {
            error = e;
          },
          output: (f) => {
            frames.push(
              (async () => {
                try {
                  const pts = f.timestamp;
                  const data = new Uint8Array(f.allocationSize());
                  await f.copyTo(data);
                  const digest = await crypto.subtle.digest('SHA-256', data);
                  return { pts, hash: Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('') };
                } finally {
                  f.close();
                }
              })(),
            );
          },
        });
        try {
          decoder.configure({ ...config, description: extra.length ? Uint8Array.from(extra) : undefined });
          for (const p of packets) decoder.decode(new EncodedVideoChunk({ ...p, data: Uint8Array.from(p.data) }));
          await decoder.flush();
          if (error) throw error;
          return await Promise.all(frames);
        } finally {
          if (decoder.state !== 'closed') decoder.close();
        }
      },
      { config, extra, packets },
    );
  } finally {
    input.dispose();
  }
}

test('web export reuses unchanged frames after a one-second edit and matches an independent cold export', { timeout: 120_000 }, async (t) => {
  const browser = await chromium.launch(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {});
  try {
    const open = async () => {
      const p = await browser.newPage();
      await p.goto(base);
      await p.waitForFunction(() => (globalThis as { mogaInPage?: boolean }).mogaInPage === true);
      return p;
    };
    const sample = (name: string) => fs.readFileSync(path.join(repo, 'examples/sample/media', name)).toString('base64');
    const importFile = async (p: Page, name: string, data: string) => {
      const r = await p.evaluate(
        async ({ name, data }) =>
          (
            await fetch('/api/ops/import_file', {
              method: 'POST',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify({ name, data, replace: true }),
            })
          ).json(),
        { name, data },
      );
      assert.ok(r.ok, r.error);
    };
    const assign = (p: Page, edited: boolean, image = false) =>
      p.evaluate(
        async ({ edit, image }) => {
          const fills = ['#dd1100', edit ? '#eecd11' : '#00cc55', '#0055ff'];
          const composition = {
            version: 2,
            meta: { width: 320, height: 180, fps: 12, duration: 3, background: '#222222' },
            elements: [
              {
                id: 'footage',
                type: image ? 'image' : 'video',
                start: 0,
                end: 3,
                props: { src: image ? '/media/photo.webp' : '/media/source.webm', x: 160, y: 90, w: 320, h: 180, volume: 0, rate: 0.375 },
              },
              ...fills.map((fill, s) => ({
                id: 'box' + s,
                type: 'shape',
                start: s,
                end: s + 1,
                props: { x: 60, y: 90, w: 80, h: 80, fill },
                anim: [{ prop: 'x', from: 60, to: 260, dur: 1, ease: 'linear' }],
              })),
            ],
          };
          const r = await (
            await fetch('/api/ops/put_composition', {
              method: 'POST',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify({ name: 'cut', composition }),
            })
          ).json();
          if (!r.ok) throw new Error(r.error);
        },
        { edit: edited, image },
      );
    const render = async (p: Page, label: string, rendered: number, cached: number, scale = 1) => {
      const r = await p.evaluate(
        async ({ label, scale }) => {
          let captured = 0;
          const count = (e: MessageEvent) => {
            if (e.data?.moga === 'captured') captured++;
          };
          window.addEventListener('message', count);
          try {
            const start = performance.now();
            const answer = await (
              await fetch('/api/ops/render', {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify({ composition: 'cut', out: 'out/' + label + '.mp4', scale, encode: { keyframe: 1 } }),
              })
            ).json();
            const ms = Math.round(performance.now() - start);
            if (!answer.ok) throw new Error(answer.error);
            const movie = await fetch('/files/' + answer.result.out.split('/').pop());
            if (!movie.ok) throw new Error('reading movie: ' + movie.status);
            return { result: answer.result, captured, ms, movie: [...new Uint8Array(await movie.arrayBuffer())] };
          } finally {
            window.removeEventListener('message', count);
          }
        },
        { label, scale },
      );
      const metrics = { label, rendered: r.result.rendered, cached: r.result.cached, captured: r.captured, ms: r.ms };
      t.diagnostic(JSON.stringify(metrics));
      assert.deepEqual([r.result.rendered, r.result.cached, r.captured], [rendered, cached, rendered], label);
      const frames = await decodeMovie(p, r.movie);
      assert.equal(frames.length, 36);
      // WebM timestamps use millisecond ticks, MP4 uses the frame rate.
      const tick = r.result.out.endsWith('.webm') ? 1000 : 1;
      assert.deepEqual(
        frames.map((f) => f.pts),
        frames.map((_, i) => Math.round((i * 1e6) / 12 / tick) * tick),
        label,
      );
      const evidence = process.env.MOGA_EXPORT_EVIDENCE;
      if (evidence) {
        fs.mkdirSync(evidence, { recursive: true });
        fs.writeFileSync(path.join(evidence, path.basename(r.result.out)), Buffer.from(r.movie));
        fs.writeFileSync(path.join(evidence, label + '.json'), JSON.stringify({ ...metrics, frames }, null, 2));
      }
      return frames.map((f) => f.hash);
    };
    const page = await open();
    await importFile(page, 'source.webm', sample('app.webm'));
    await assign(page, false);
    const first = await render(page, 'cold', 36, 0);
    assert.deepEqual(await render(page, 'repeat', 0, 36), first);
    await assign(page, true);
    const edit = await render(page, 'edit', 12, 24);
    const clean = await open();
    await importFile(clean, 'source.webm', sample('app.webm'));
    await assign(clean, true);
    assert.deepEqual(edit, await render(clean, 'edited-cold', 36, 0));
    assert.equal(new Set(first).size, 36);
    assert.deepEqual(
      first.map((h, i) => h !== edit[i]),
      first.map((_, i) => i >= 12 && i < 24),
    );
    await render(page, 'half', 36, 0, 0.5);
    await importFile(page, 'source.webm', sample('studio-take.webm'));
    const replaced = await render(page, 'replaced', 36, 0);
    assert.ok(
      replaced.every((h, i) => h !== edit[i]),
      'the changed source appeared in every frame',
    );
    assert.deepEqual(await render(page, 'replaced-repeat', 0, 36), replaced);
    await importFile(page, 'photo.webp', sample('coffee.webp'));
    await assign(page, true, true);
    const still = await render(page, 'still', 36, 0);
    assert.deepEqual(await render(page, 'still-repeat', 0, 36), still);
    // A two-frame APNG under the same filename. Its clock belongs to the image element.
    await importFile(
      page,
      'photo.webp',
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAACGFjVEwAAAACAAAAAPONk3AAAAAaZmNUTAAAAAAAAAABAAAAAQAAAAAAAAAAAAEACgAAWn8w0AAAAAxJREFUeJxj+M/AAAADAQEAyf6S7wAAABpmY1RMAAAAAQAAAAEAAAABAAAAAAAAAAAAAQAKAADBDNoEAAAAEGZkQVQAAAACeJxjYGD4DwABAwEAaL/t9AAAAABJRU5ErkJggg==',
    );
    await render(page, 'animated', 36, 0);
    await render(page, 'animated-repeat', 36, 0);
  } finally {
    await browser.close();
  }
});

test('a changed Web preview second redraws just its edited frame and matches a cold bake', { timeout: 180_000 }, async (t) => {
  const browser = await chromium.launch(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {});
  try {
    for (const host of [false, true]) {
      const open = async () => {
        const page = await browser.newPage();
        await page.addInitScript((host) => {
          if (window.top === window) return;
          if (host) Object.defineProperty(window, 'VideoEncoder', { value: undefined, configurable: true });
          let render: ((n: number) => unknown) | undefined;
          Object.defineProperty(window, 'renderFrameIndex', {
            configurable: true,
            get: () => render,
            set: (fn: (n: number) => unknown) => {
              render = (n) => {
                window.top!.postMessage({ bakeDraw: n }, '*');
                return fn(n);
              };
            },
          });
        }, host);
        await page.goto(base);
        await page.waitForFunction(() => (globalThis as { mogaInPage?: boolean }).mogaInPage === true);
        return page;
      };
      const bake = async (page: Page, edited: boolean) => {
        const result = await page.evaluate(async (edited) => {
          const op = async (name: string, input: unknown) => {
            const r = await (
              await fetch('/api/ops/' + name, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(input) })
            ).json();
            if (!r.ok) throw Error(r.error);
            return r.result;
          };
          await op('put_composition', {
            name: 'change-one',
            composition: {
              version: 2,
              meta: { width: 96, height: 64, duration: 3, fps: 30, background: '#111111' },
              elements: [
                { id: 'back', type: 'shape', props: { x: 40, y: 25, w: 50, h: 30, fill: '#665544' } },
                {
                  id: 'mark',
                  type: 'shape',
                  props: { x: 64, y: 32, w: 18, h: 14, fill: '#22dd44' },
                  anim: edited
                    ? [
                        { prop: 'x', at: '44f', from: 64, to: 24, ease: 'linear', dur: 1 / 30 },
                        { prop: 'x', at: '45f', from: 24, to: 64, ease: 'linear', dur: 1 / 30 },
                      ]
                    : [],
                },
              ],
            },
          });
          const drawn: number[] = [];
          let encoded = 0;
          const observe = (e: MessageEvent) => {
            if (typeof e.data?.bakeDraw === 'number') drawn.push(e.data.bakeDraw);
            if (e.data?.moga === 'encoded' && e.data.packets) encoded++;
          };
          window.addEventListener('message', observe);
          try {
            const r = await op('bake', { composition: 'change-one', keys: true });
            const movies = await Promise.all(
              [0, 1, 2].map(async (second) => {
                const movie = await fetch('/baked/' + r.keys[second] + '.mp4');
                if (!movie.ok) throw Error('missing second ' + second);
                return [...new Uint8Array(await movie.arrayBuffer())];
              }),
            );
            return { drawn, encoded, baked: r.baked, kept: r.kept, ms: r.ms, movies };
          } finally {
            window.removeEventListener('message', observe);
          }
        }, edited);
        t.diagnostic(JSON.stringify({ host, edited, baked: result.baked, draws: result.drawn.length, ms: result.ms, encodes: result.encoded }));
        return result;
      };
      const page = await open();
      const cold = await bake(page, false);
      assert.equal(cold.drawn.length, 90);
      assert.equal(cold.encoded > 0, !host);
      const repeat = await bake(page, false);
      assert.deepEqual([repeat.baked, repeat.kept, repeat.drawn.length], [0, 3, 0]);
      const edit = await bake(page, true);
      assert.deepEqual([edit.baked, edit.kept, edit.drawn], [1, 2, [45]]);
      const clean = await open();
      const rebuilt = await bake(clean, true);
      assert.equal(rebuilt.drawn.length, 90);
      for (const second of [0, 1, 2]) {
        const frames = await decodeMovie(page, edit.movies[second]!);
        assert.deepEqual(frames, await decodeMovie(clean, rebuilt.movies[second]!));
        assert.equal(frames.length, 30);
        frames.forEach((f, i) => assert.ok(Math.abs(f.pts - (i * 1e6) / 30) <= 1));
        if (second === 1) {
          const before = await decodeMovie(page, cold.movies[second]!);
          assert.notEqual(before[15].hash, frames[15].hash);
        } else assert.deepEqual(edit.movies[second], cold.movies[second]);
      }
      await page.close();
      await clean.close();
    }
  } finally {
    await browser.close();
  }
});
