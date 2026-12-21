import assert from 'node:assert/strict';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { stripTypeScriptTypes } from 'node:module';
import { test } from './slow-test.ts';
import { launchChromium } from './web-chromium.ts';
import { captureHeader } from '../runtime/engine-pages.ts';

declare const pageDrawer: typeof import('../runtime/engine-pages.ts').pageDrawer;
declare const drawPagesHere: typeof import('../web/src/pages-host.ts').drawPagesHere;
declare const pagesDoneHere: typeof import('../web/src/pages-host.ts').pagesDoneHere;

test('canvas-v1 checks the whole surface, frame identity, opaque origin and pixels across hosts', async (t) => {
  const b = await launchChromium();
  t.after(() => b.close());
  const p = await b.newPage();
  const read = (name: string) => fs.readFileSync(new URL('../' + name, import.meta.url), 'utf8');
  const script = (name: string) =>
    stripTypeScriptTypes(read(name))
      .replace(/^import .*$/gm, '')
      .replaceAll('export ', '');
  await p.addScriptTag({ content: script('runtime/engine-pages.ts') + '\n' + script('web/src/pages-host.ts') });
  const original = read('engine/library/product-ui/pages/device-3d.html');
  const device = execFileSync(process.execPath, ['engine/library/product-ui/generate/device-3d.ts', '--capture-fixture'], {
    encoding: 'utf8',
    maxBuffer: 8 * 1024 * 1024,
  });
  assert.ok(device.startsWith(captureHeader));
  const third =
    captureHeader +
    `<style>html,body,canvas{height:100%;width:100%;margin:0;display:block}</style>
 <canvas width="860" height="504"></canvas><script>
 const c=document.body.firstElementChild,g=c.getContext('2d');
 moga.onFrame(()=>{
   g.clearRect(0,0,860,504);
   if(moga.frame) {
     g.fillStyle=moga.mode==='export'?'blue':'red';
     g.fillRect(moga.frame,0,100,100);
     g.fillRect(0,500,860,4);
   }
   moga.present(c);
 });
 </script>`;
  const result = await p.evaluate(
    async ({ original, device, third, shim }) => {
      const path = 'packages/@moga/product-ui/pages/device-3d.html';
      const run = async (html: string, host: 'market' | 'project' | 'export' | 'legacy', src: string, frames: number[], bound = src) => {
        const previous = window.fetch;
        const local = host === 'project' || host === 'export';
        window.fetch = async () => {
          if (!local) throw new Error('unauthorized fetch');
          return new Response(html);
        };
        const drawer = pageDrawer(() => 'https://fixture.invalid/card', shim, local ? undefined : host === 'legacy' ? html : { src: bound, html });
        const rows = [];
        try {
          for (const frame of frames) {
            const w = {
              src,
              key: 'a',
              fps: 30,
              t: frame / 30,
              frame,
              css: [860, 500] as [number, number],
              scale: 0.5,
              width: 430,
              height: 250,
              owed: true,
              state: { mode: host === 'export' ? 'export' : 'preview', duration: 6, params: { demo: 1 } },
            };
            const r = host === 'export' ? await drawPagesHere('work', [w], 15000, shim, 'https://fixture.invalid') : await drawer.draw([w], 15000);
            const bitmap = r.drawn[0]?.bitmap;
            if (!bitmap) {
              rows.push(r.errors[0]?.error ?? 'missing');
              continue;
            }
            const iframe = document.querySelector('iframe')!;
            if (iframe.contentDocument !== null || iframe.getAttribute('sandbox') !== 'allow-scripts') throw Error('not isolated');
            const g = new OffscreenCanvas(430, 250).getContext('2d')!;
            g.drawImage(bitmap, 0, 0);
            bitmap.close();
            const data = g.getImageData(0, 0, 430, 250).data;
            rows.push([data.reduce((h, v) => (Math.imul(h, 31) + v) | 0, 0), data.filter((v, i) => i % 4 === 3 && v > 0).length, data[80], data[82]]);
          }
        } finally {
          drawer.dispose();
          pagesDoneHere('work');
          window.fetch = previous;
        }
        return rows;
      };
      const times = [3, 30, 120, 30];
      const old = await run(original, 'legacy', path, times);
      const copies = [];
      for (const host of ['project', 'market', 'export'] as const) copies.push(await run(device, host, 'elsewhere.html', times));
      const a = await run(third, 'market', path, [0, 30, 120, 30]);
      const b = await run(third, 'project', 'independent.html', [0, 30, 120, 30]);
      const blue = await run(third, 'export', 'independent.html', [30]);
      const failures = [];
      for (const doc of [
        third + 'text',
        third + '<canvas></canvas>',
        third + '<style>body:after{content:"title"}</style>',
        third + '<style>canvas{filter:blur(2px)}</style>',
        third.replace('moga.present(c);', ''),
        original,
      ]) {
        failures.push(...(await run(doc, 'market', path, [3])));
      }
      const denied = await run(third, 'market', 'wrong.html', [3], path);
      Object.defineProperty(window, 'MessageChannel', { value: undefined });
      const unavailable = await run(third, 'market', path, [30]);
      return { old, copies, a, b, blue, failures, denied, unavailable, clean: !document.querySelector('iframe,canvas') };
    },
    { original, device, third, shim: read('engine/src/outside/shim.js') },
  );
  assert.equal(result.clean, true);
  assert.ok(result.old.every((row) => Array.isArray(row) && row[1]! > 0));
  for (const rows of result.copies) assert.deepEqual(rows, result.old);
  assert.deepEqual(result.a, result.b);
  assert.deepEqual(result.a[0], [0, 0, 0, 0]);
  assert.deepEqual(result.a[1], result.a[3]);
  assert.notDeepEqual(result.a[1], result.a[2]);
  assert.deepEqual(result.a[1]?.slice(1), [2500, 255, 0]);
  assert.deepEqual(result.blue[0]?.slice(1), [2500, 0, 255]);
  assert.deepEqual(result.failures, Array(6).fill('page capture unsupported'));
  assert.deepEqual(result.denied, ['page source denied']);
  assert.deepEqual(result.unavailable, ['page capture unsupported']);
});

test('an undeclared page needs the complete browser paint and its visible clock strip', async (t) => {
  const browser = await launchChromium();
  t.after(() => browser.close());
  const p = await browser.newPage();
  const read = (file: string) => fs.readFileSync(new URL('../' + file, import.meta.url), 'utf8');
  await p.addScriptTag({ content: stripTypeScriptTypes(read('runtime/engine-pages.ts')).replaceAll('export ', '') });
  const result = await p.evaluate(async (shim) => {
    const ctx = CanvasRenderingContext2D.prototype as CanvasRenderingContext2D & { drawElementImage?: unknown };
    const can = typeof ctx.drawElementImage === 'function' && 'requestPaint' in HTMLCanvasElement.prototype;
    const html =
      '<!doctype html><style>body{margin:0}canvas{display:block;background:blue}div{position:fixed;inset:0 50% 0 0;background:red}</style><canvas width="240" height="124"></canvas><div></div>';
    const d = pageDrawer(() => 'data:text/html,' + encodeURIComponent(html), shim);
    const ask = async (frame: number) => {
      const r = await d.draw([{ key: 'x', src: 'mixed', width: 240, height: 120, scale: 1, css: [240, 120], fps: 30, t: frame / 30, frame, owed: true }], 3000);
      if (!r.drawn.length) return r.errors[0]?.error;
      const g = new OffscreenCanvas(240, 120).getContext('2d')!;
      const b = r.drawn[0]!.bitmap;
      g.drawImage(b, 0, 0);
      b.close();
      return [g.getImageData(5, 5, 1, 1).data[0], g.getImageData(230, 5, 1, 1).data[2]];
    };
    try {
      const mixed = await ask(30);
      if (can) ctx.drawElementImage = () => {};
      const blank = await ask(31);
      return { can, mixed, blank };
    } finally {
      d.dispose();
    }
  }, read('engine/src/outside/shim.js'));
  t.diagnostic(JSON.stringify(result));
  assert.deepEqual(result.mixed, result.can ? [255, 255] : 'page capture unsupported');
  assert.equal(result.blank, 'page capture unsupported');
});
