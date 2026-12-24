import assert from 'node:assert/strict';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { test } from './slow-test.ts';
import { launchChromium } from './web-chromium.ts';
import { drawerScript } from './page-drawer.ts';
import { captureHeader } from '../runtime/engine-pages.ts';

declare const pageDrawer: typeof import('../runtime/engine-pages.ts').pageDrawer;
declare const drawPagesHere: typeof import('../web/src/pages-host.ts').drawPagesHere;
/** The clock with a browser that paints nothing of a page at frame `n`. */
const blankAt = (shim: string, n: number) =>
  `${shim};{const p=CanvasRenderingContext2D.prototype,d=p.drawElementImage;if(d)p.drawElementImage=function(...a){if(window.__moga.frame()!==${n})return d.apply(this,a)}}`;
declare const pagesDoneHere: typeof import('../web/src/pages-host.ts').pagesDoneHere;

test('canvas-v1 checks the whole surface, frame identity, opaque origin and pixels across hosts', async (t) => {
  const b = await launchChromium();
  t.after(() => b.close());
  const p = await b.newPage();
  await p.route('https://fixture.invalid/', (route) => route.fulfill({ contentType: 'text/html', body: '<!doctype html><body>' }));
  await p.goto('https://fixture.invalid/');
  const read = (name: string) => fs.readFileSync(new URL('../' + name, import.meta.url), 'utf8');
  await p.addScriptTag({ content: drawerScript('web/src/pages-host.ts') });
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
  const failures = Array(6).fill('page capture unsupported');
  // a frame not handed over says nothing of the next one
  failures[4] = 'the page did not present this frame';
  assert.deepEqual(result.failures, failures);
  assert.deepEqual(result.denied, ['page source denied']);
  assert.deepEqual(result.unavailable, ['page capture unsupported']);
});

test('an undeclared page needs the complete browser paint and its visible clock strip', async (t) => {
  const browser = await launchChromium();
  t.after(() => browser.close());
  const p = await browser.newPage();
  const read = (file: string) => fs.readFileSync(new URL('../' + file, import.meta.url), 'utf8');
  await p.addScriptTag({ content: drawerScript() });
  const result = await p.evaluate(
    async (shim) => {
      const ctx = CanvasRenderingContext2D.prototype as CanvasRenderingContext2D & { drawElementImage?: unknown };
      const can = typeof ctx.drawElementImage === 'function' && 'requestPaint' in HTMLCanvasElement.prototype;
      const html =
        '<!doctype html><style>body{margin:0}canvas{display:block;background:blue}div{position:fixed;inset:0 50% 0 0;background:red}</style><canvas width="240" height="124"></canvas><div></div>';
      const d = pageDrawer(() => 'data:text/html,' + encodeURIComponent(html), shim);
      const ask = async (frame: number) => {
        const r = await d.draw(
          [{ key: 'x', src: 'mixed', width: 240, height: 120, scale: 1, css: [240, 120], fps: 30, t: frame / 30, frame, owed: true }],
          3000,
        );
        if (!r.drawn.length) return r.errors[0]?.error;
        const g = new OffscreenCanvas(240, 120).getContext('2d')!;
        const b = r.drawn[0]!.bitmap;
        g.drawImage(b, 0, 0);
        b.close();
        return [g.getImageData(5, 5, 1, 1).data[0], g.getImageData(230, 5, 1, 1).data[2]];
      };
      try {
        const mixed = await ask(30);
        const blank = await ask(31);
        return { can, mixed, blank };
      } finally {
        d.dispose();
      }
    },
    blankAt(read('engine/src/outside/shim.js'), 31),
  );
  t.diagnostic(JSON.stringify(result));
  assert.deepEqual(result.mixed, result.can ? [255, 255] : 'page capture unsupported');
  assert.equal(result.blank, 'page capture unsupported');
});

test('a page drawn smaller than its clock strip is still drawn, at its own frame, and loaded once', async (t) => {
  const browser = await launchChromium();
  t.after(() => browser.close());
  const p = await browser.newPage();
  const read = (file: string) => fs.readFileSync(new URL('../' + file, import.meta.url), 'utf8');
  await p.addScriptTag({ content: drawerScript() });
  const result = await p.evaluate(
    async (shim) => {
      const ctx = CanvasRenderingContext2D.prototype as CanvasRenderingContext2D & { drawElementImage?: unknown };
      const can = typeof ctx.drawElementImage === 'function' && 'requestPaint' in HTMLCanvasElement.prototype;
      // the left half is red on even frames and green on odd ones, the right half blue
      const html = `<!doctype html><style>body{margin:0;background:blue}div{position:fixed;inset:0 50% 0 0}</style><div></div>
      <script>window.seek=(t)=>{document.querySelector('div').style.background=Math.round(t*30)%2?'lime':'red'}</script>`;
      const plain = window.fetch;
      let loads = 0;
      window.fetch = async () => (loads++, new Response(html));
      const run = async (css: [number, number], scale: number) => {
        loads = 0;
        const width = Math.max(1, Math.round(css[0] * scale)),
          height = Math.max(1, Math.round(css[1] * scale));
        const d = pageDrawer((src) => 'https://fixture.invalid' + src, shim);
        const ask = async (frame: number) => {
          const r = await d.draw([{ key: 'x', src: '/small.html', width, height, scale, css, fps: 30, t: frame / 30, frame, owed: true }], 5000);
          const b = r.drawn[0]?.bitmap;
          if (!b) return r.errors[0]?.error;
          const g = new OffscreenCanvas(width, height).getContext('2d')!;
          g.drawImage(b, 0, 0);
          const size = `${b.width}x${b.height}`;
          b.close();
          const at = (x: number) => [...g.getImageData(x, height >> 1, 1, 1).data].map((v) => (v > 127 ? 1 : 0)).join('');
          return `${size} ${at(0)} ${at(width - 1)}`;
        };
        try {
          const rows = [await ask(30), await ask(31), await ask(32), await ask(31)];
          // a browser that paints nothing is still refused
          const blank = await ask(33);
          return { rows, loads, blank };
        } finally {
          d.dispose();
        }
      };
      try {
        return {
          can,
          small: await run([48, 48], 1),
          tiny: await run([20, 20], 1),
          scaled: await run([1920, 1080], 0.02),
          large: await run([320, 180], 1),
        };
      } finally {
        window.fetch = plain;
      }
    },
    blankAt(read('engine/src/outside/shim.js'), 33),
  );
  t.diagnostic(JSON.stringify(result));
  const { can, ...sizes } = result;
  const sized = { small: '48x48', tiny: '20x20', scaled: '38x22', large: '320x180' };
  for (const [name, { rows, loads, blank }] of Object.entries(sizes)) {
    const size = sized[name as keyof typeof sized];
    const [even, odd] = [`${size} 1001 0011`, `${size} 0101 0011`];
    assert.deepEqual(rows, can ? [even, odd, even, odd] : Array(4).fill('page capture unsupported'), name);
    if (can) assert.equal(loads, 1, name);
    assert.equal(blank, 'page capture unsupported', name);
  }
});

test('a page edited just after it was read is read again, not kept as the page it became', async (t) => {
  const browser = await launchChromium();
  t.after(() => browser.close());
  const p = await browser.newPage();
  const read = (file: string) => fs.readFileSync(new URL('../' + file, import.meta.url), 'utf8');
  await p.addScriptTag({ content: drawerScript() });
  const result = await p.evaluate(
    async ({ shim, header }) => {
      const doc = (color: string) =>
        `${header}<style>html,body,canvas{height:100%;width:100%;margin:0;display:block}</style><canvas width="64" height="64"></canvas><script>
        const c=document.body.firstElementChild,g=c.getContext('2d');moga.onFrame(()=>{g.fillStyle='${color}';g.fillRect(0,0,64,64);moga.present(c)})</script>`;
      let now = 'red',
        loads = 0;
      const plain = window.fetch;
      window.fetch = async () => {
        const body = doc(now);
        loads++;
        // the edit lands as soon as the page has been read
        now = 'blue';
        return new Response(body);
      };
      const d = pageDrawer((src) => 'https://fixture.invalid' + src, shim, undefined, { folder: async () => now });
      const ask = async (frame: number, folder: string) => {
        const r = await d.draw(
          [{ key: 'x', src: '/a.html', width: 64, height: 64, scale: 1, css: [64, 64], fps: 30, t: frame / 30, frame, folder, owed: true }],
          5000,
        );
        const got = r.drawn[0];
        if (!got) return r.errors[0]?.error;
        const g = new OffscreenCanvas(64, 64).getContext('2d')!;
        g.drawImage(got.bitmap, 0, 0);
        got.bitmap.close();
        return `${g.getImageData(5, 5, 1, 1).data[0] ? 'red' : 'blue'} as ${got.folder}`;
      };
      try {
        return [await ask(1, 'red'), await ask(2, 'blue'), await ask(3, 'blue'), loads];
      } finally {
        d.dispose();
        window.fetch = plain;
      }
    },
    { shim: read('engine/src/outside/shim.js'), header: captureHeader },
  );
  assert.deepEqual(result, ['red as red', 'blue as blue', 'blue as blue', 2]);
});

test('a declared page slower than one asking is asked again until it draws, and is never taken for one that cannot', async (t) => {
  const browser = await launchChromium();
  t.after(() => browser.close());
  const p = await browser.newPage();
  const read = (file: string) => fs.readFileSync(new URL('../' + file, import.meta.url), 'utf8');
  await p.addScriptTag({ content: drawerScript() });
  const result = await p.evaluate(
    async ({ shim, header }) => {
      // each frame takes 200 ms of the browser's own time, which the page's timers do not follow
      const html = `${header}<style>html,body,canvas{height:100%;width:100%;margin:0;display:block}</style><canvas width="64" height="64"></canvas><script>
        const c=document.body.firstElementChild,g=c.getContext('2d');let runs=0;
        const passed=(ms)=>new Promise(r=>{const a=document.timeline,from=a.currentTime,m=new MessageChannel();m.port1.onmessage=()=>a.currentTime-from<ms?m.port2.postMessage(0):r();m.port2.postMessage(0)});
        moga.onFrame(async()=>{const n=moga.frame;runs++;await passed(200);if(n===9)return;g.fillStyle=n%2?'red':'blue';g.fillRect(0,0,64,64);g.fillStyle='rgb(0,'+runs+',0)';g.fillRect(0,0,8,8);moga.present(c)})</script>`;
      const plain = window.fetch;
      let loads = 0;
      window.fetch = async () => (loads++, new Response(html));
      const d = pageDrawer((src) => 'https://fixture.invalid' + src, shim);
      const ask = async (frame: number) => {
        const r = await d.draw(
          [{ key: 'x', src: '/slow.html', width: 64, height: 64, scale: 1, css: [64, 64], fps: 30, t: frame / 30, frame, owed: true }],
          120,
        );
        const b = r.drawn[0]?.bitmap;
        if (!b) return r.errors[0]!.error;
        const g = new OffscreenCanvas(64, 64).getContext('2d')!;
        g.drawImage(b, 0, 0);
        b.close();
        const [red, , blue] = g.getImageData(32, 32, 1, 1).data;
        return { colour: red ? 'red' : blue ? 'blue' : 'none', runs: g.getImageData(2, 2, 1, 1).data[1]! };
      };
      try {
        const rows = [];
        for (const frame of [3, 4, 9, 11]) {
          const errors: string[] = [];
          let got: Awaited<ReturnType<typeof ask>> = '';
          for (let i = 0; i < 20; i++) {
            got = await ask(frame);
            if (typeof got !== 'string') break;
            errors.push(got);
            await new Promise((r) => setTimeout(r, 30));
          }
          rows.push({ frame, got, errors });
        }
        return { rows, loads };
      } finally {
        d.dispose();
        window.fetch = plain;
      }
    },
    { shim: read('engine/src/outside/shim.js'), header: captureHeader },
  );
  t.diagnostic(JSON.stringify(result));
  const [three, four, nine, eleven] = result.rows;
  for (const [row, colour] of [
    [three, 'red'],
    [four, 'blue'],
    [eleven, 'red'],
  ] as const) {
    assert.equal(typeof row!.got === 'string' ? row!.got : row!.got.colour, colour, `frame ${row!.frame}`);
    assert.ok(row!.errors.length > 0, 'it took more than one asking');
  }
  assert.ok(result.rows.every((r) => !r.errors.includes('page capture unsupported')));
  assert.equal(nine!.got, 'the page did not present this frame');
  assert.equal(result.loads, 1, 'it is opened once');
});
