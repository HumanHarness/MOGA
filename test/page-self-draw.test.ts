// `<Html>` pages drawn by the browser (runtime/engine-pages.ts): each page draws itself in a frame of its own and hands
// its picture over. What it draws, what it is given, and what it can reach.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { chromium, type LaunchOptions, type Page } from 'playwright';
import { test } from './slow-test.ts';
import { drawerScript } from './page-drawer.ts';
import { launchChromium } from './web-chromium.ts';

declare const pageDrawer: typeof import('../runtime/engine-pages.ts').pageDrawer;
declare const drawsPages: typeof import('../runtime/engine-pages.ts').drawsPages;

const REPO = path.join(import.meta.dirname, '..');
const shim = fs.readFileSync(path.join(REPO, 'engine/src/outside/shim.js'), 'utf8');
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNgYPj/HwADAgH/p+wkGgAAAABJRU5ErkJggg==', 'base64');

/** A site that serves `files` under /project/, and says what was asked of it. */
async function site(files: Record<string, string | Buffer>) {
  const asked: string[] = [];
  const types: Record<string, string> = { html: 'text/html', js: 'text/javascript', css: 'text/css', png: 'image/png' };
  const server = http.createServer((q, s) => {
    const u = decodeURIComponent(q.url!);
    asked.push(u);
    s.setHeader('access-control-allow-origin', '*');
    if (u === '/') return void s.setHeader('content-type', 'text/html').end('<!doctype html><title>site</title><body>');
    const three = /^\/assets\/three-[\d.]+\/(.+)$/.exec(u)?.[1];
    const body = three ? fs.readFileSync(path.join(REPO, 'node_modules/three', three)) : files[u.replace('/project/', '')];
    if (body === undefined) return void s.writeHead(404).end();
    s.setHeader('content-type', types[u.split('.').pop()!] ?? 'application/octet-stream').end(body);
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  return { asked, url: `http://127.0.0.1:${(server.address() as { port: number }).port}/`, close: () => (server.closeAllConnections(), server.close()) };
}

type Shot = { at?: string[]; error?: string; ms: number };
/** Draws `src` at each frame with one drawer; the colour at each of `points` of each picture, as red, green, blue and alpha on or off. */
const draw = (page: Page, src: string, frames: number[], points: [number, number][] = [[5, 5]], budget = 15_000) =>
  page.evaluate(
    async ({ src, frames, points, budget, shim }) => {
      const d = pageDrawer((s) => new URL('project/' + s, document.baseURI).href, shim, undefined, {
        three: new URL('assets/three-0.187.0/', document.baseURI).href,
      });
      const out: { at?: string[]; error?: string; ms: number }[] = [];
      try {
        for (const frame of frames) {
          const from = performance.now();
          const r = await d.draw(
            [{ key: 'a', src, t: frame / 30, frame, fps: 30, css: [160, 90], scale: 1, width: 160, height: 90, owed: true, state: { mode: 'export' } }],
            budget,
          );
          const ms = performance.now() - from;
          const b = r.drawn[0]?.bitmap;
          if (!b) {
            out.push({ error: r.errors[0]?.error, ms });
            continue;
          }
          const g = new OffscreenCanvas(160, 90).getContext('2d')!;
          g.drawImage(b, 0, 0);
          b.close();
          out.push({ at: points.map(([x, y]) => [...g.getImageData(x, y, 1, 1).data].map((v) => (v > 127 ? 1 : 0)).join('')), ms });
        }
        const frames_ = [...document.querySelectorAll('iframe')];
        if (!frames_.every((f) => f.getAttribute('sandbox') === 'allow-scripts' && f.contentDocument === null)) throw new Error('not in a frame of its own');
      } finally {
        d.dispose();
      }
      if (document.querySelector('iframe')) throw new Error('a frame was left');
      return out;
    },
    { src, frames, points, budget, shim },
  ) as Promise<Shot[]>;

async function open(t: { after(f: () => unknown): void }, files: Record<string, string | Buffer>, o: LaunchOptions = {}) {
  const s = await site(files);
  const browser = await launchChromium(o);
  t.after(async () => {
    await browser.close();
    s.close();
  });
  const page = await browser.newPage();
  await page.goto(s.url);
  await page.addScriptTag({ content: drawerScript() });
  return { page, s, can: await page.evaluate(() => drawsPages()) };
}

test('a page is drawn with its layout, images, styles, animations, modules and WebGL, forwards and back', async (t) => {
  const { page, s, can } = await open(t, {
    'dom.html': `<!doctype html><link rel=stylesheet href="css/a.css"><body><img src="blue.png"><div class=b></div>
      <script type=module>import { colour } from './lib/colour.js'; window.seek = (t) => { document.querySelector('.b').style.background = colour(Math.round(t * 30)) }</script>`,
    'css/a.css':
      'body{margin:0}img,.b,i{position:absolute;top:0;width:40px;height:90px}.b{left:40px}body::after{content:"";position:absolute;left:80px;width:40px;height:90px;background:url(../blue.png) 0 0/cover}',
    'lib/colour.js': `import { even } from './even.js'; export const colour = (n) => even(n) ? 'yellow' : 'red'`,
    'lib/even.js': `import { colour } from './colour.js'; export const even = (n) => n % 2 === 0 && !!colour`,
    'blue.png': PNG,
    'animated.html':
      '<!doctype html><style>body{margin:0}div{height:90px;width:80px;background:red;animation:go 2s linear infinite}@keyframes go{0%,49%{transform:none}50%,100%{transform:translateX(80px)}}</style><div></div>',
    'gl.html': `<!doctype html><style>body{margin:0}canvas{position:absolute;left:80px;top:0}</style><canvas width=80 height=90></canvas><script>
      const g = document.querySelector('canvas').getContext('webgl'); window.seek = (t) => { g.clearColor(t < 1 ? 1 : 0, 0, t < 1 ? 0 : 1, 1); g.clear(g.COLOR_BUFFER_BIT) }</script>`,
    'three.html': `<!doctype html><style>body{margin:0}</style><script type=module>import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.187.0/build/three.module.js';
      const r = new THREE.WebGLRenderer(); r.setSize(160, 90); document.body.append(r.domElement); const scene = new THREE.Scene(), eye = new THREE.PerspectiveCamera();
      window.seek = (t) => { scene.background = new THREE.Color(t < 1 ? 'red' : 'blue'); r.render(scene, eye) }</script>`,
  });
  if (!can) return t.skip('this browser draws no page');
  const at: [number, number][] = [
    [5, 5],
    [45, 45],
    [85, 85],
    [150, 45],
  ];
  const colours = async (src: string, frames: number[], points = at) => (await draw(page, src, frames, points)).map((r) => r.at ?? r.error);
  const [even, odd] = [
    ['0011', '1101', '0011', '0000'],
    ['0011', '1001', '0011', '0000'],
  ];
  assert.deepEqual(await colours('dom.html', [2, 3, 40, 3]), [even, odd, even, odd]);
  assert.equal(s.asked.filter((u) => u === '/project/dom.html').length, 1, 'the page is read once');
  const [left, right] = [
    ['1001', '0000'],
    ['0000', '1001'],
  ];
  assert.deepEqual(
    await colours(
      'animated.html',
      [3, 45, 3],
      [
        [5, 5],
        [150, 45],
      ],
    ),
    [left, right, left],
  );
  assert.deepEqual(
    await colours(
      'gl.html',
      [3, 45, 3],
      [
        [5, 5],
        [150, 45],
      ],
    ),
    [
      ['0000', '1001'],
      ['0000', '0011'],
      ['0000', '1001'],
    ],
  );
  assert.deepEqual(await colours('three.html', [3, 45, 3], [[5, 5]]), [['1001'], ['0011'], ['1001']]);
});

test('a page whose WebGL context is taken away draws that frame anew, and one that loses it each time says so', async (t) => {
  // green, losing its context just after it drew frame 2: the browser keeps 16, and takes the oldest away for another
  const page_ = (head: string, loses: boolean) => `${head}<style>html,body,canvas{margin:0;display:block;width:100%;height:100%}</style>
    <canvas width=160 height=94></canvas><script>
      const c = document.querySelector('canvas'), g = c.getContext('webgl', { preserveDrawingBuffer: true }), more = [];
      moga.onFrame(() => {
        g.clearColor(0, 1, 0, 1); g.clear(g.COLOR_BUFFER_BIT); moga.present?.(c);
        while (${loses} && moga.frame === 2 && more.length < 16) more.push(document.createElement('canvas').getContext('webgl'));
      });
    </script>`;
  let read = 0;
  const files = {};
  for (const [name, head] of [
    ['page', '<!doctype html>'],
    ['declared', '<!doctype html><meta name="moga-capture" content="canvas-v1">'],
  ] as const) {
    Object.defineProperty(files, `${name}-once.html`, { get: () => page_(head, read++ === 0) });
    Object.defineProperty(files, `${name}-always.html`, { value: page_(head, true) });
  }
  const { page, can } = await open(t, files);
  if (!can) return t.skip('this browser draws no page');
  const lost = 'the page lost its WebGL context, and again once it was opened again (a page keeps 16 at most)';
  const got = async (src: string, frames: number[]) => (await draw(page, src, frames)).map((r) => r.at?.[0] ?? r.error);
  for (const name of ['page', 'declared']) {
    read = 0;
    assert.deepEqual(await got(`${name}-once.html`, [1, 2, 3]), ['0101', '0101', '0101'], name);
    assert.equal(read, 2, `${name}: opened again once`);
    assert.deepEqual(await got(`${name}-always.html`, [1, 2, 2, 3]), ['0101', lost, lost, '0101'], name);
  }
});

test('a page reads the GL errors it made, each kind once, however many frames it left them', async (t) => {
  const { page, can } = await open(t, {
    // green once it reads what a browser alone would have told it
    'errors.html': `<!doctype html><style>html,body,canvas{margin:0;display:block;width:100%;height:100%}</style><canvas width=160 height=94></canvas><script>
      const g = document.querySelector('canvas').getContext('webgl', { preserveDrawingBuffer: true });
      moga.onFrame(() => {
        g.enable(1); g.viewport(0, 0, -1, -1);
        let met = [];
        if (moga.frame === 4) for (let e; (e = g.getError()); ) met.push(e);
        const right = met.sort().join() === [g.INVALID_ENUM, g.INVALID_VALUE].join();
        g.clearColor(right ? 0 : 1, right ? 1 : 0, 0, 1); g.clear(g.COLOR_BUFFER_BIT);
      });
    </script>`,
  });
  if (!can) return t.skip('this browser draws no page');
  assert.deepEqual(
    (await draw(page, 'errors.html', [1, 2, 3, 4])).map((r) => r.at?.[0] ?? r.error),
    ['1001', '1001', '1001', '0101'],
  );
});

test('a page that starts slowly is kept until it draws, and one that cannot load says so at every frame', async (t) => {
  const { page, s, can } = await open(t, {
    'slow.html': `<!doctype html><style>body{margin:0;background:red}</style><script>window.moga?.onFrame(async () => { if (!window.up) { await new Promise((r) => { const c = new MessageChannel(); const end = performance.timeOrigin; let n = 0; c.port1.onmessage = () => ++n < 40000 ? c.port2.postMessage(0) : r(); c.port2.postMessage(0) }); window.up = true } })</script>`,
    'gone.html': `<!doctype html><script type=module src="gone.js"></script>`,
    'blank.html': '<!doctype html><p>',
    'mistake.html': '<!doctype html><style>body{background:red}</style><script type=module>const a = ;</script>',
    'kind.html': `<!doctype html><style>body{background:red}</style><script type=module>import a from './a.js' with { type: 'json' }</script>`,
    'a.js': 'export default 1',
    // a server's "not found" page kept as a script, imported by one of the page's own
    'web.html': `<!doctype html><style>body{background:red}</style><script type=module src="lib/start.js"></script>`,
    'lib/start.js': `import './three.js'`,
    'lib/three.js': '\n<!doctype html><title>Not found</title>',
    'classic.html': `<!doctype html><style>body{background:red}</style><script src="lib/three.js"></script>`,
    // errors of the page's own code, none with a call of its in the stack
    'own.html': `<!doctype html><style>body{background:red}</style><script type=module>WebAssembly.instantiateStreaming(fetch('data:text/plain,x'))</script>
      <script type=module>Error.stackTraceLimit = 0; null.x</script>`,
  });
  if (!can) return t.skip('this browser draws no page');
  const rows = await draw(page, 'slow.html', Array(200).fill(4), undefined, 20);
  const first = rows.findIndex((r) => r.at);
  assert.ok(first > 0, 'it does not come within one asking: ' + JSON.stringify(rows[0]));
  assert.ok(rows.slice(0, first).every((r) => r.error === 'the page has not shown this frame yet'));
  assert.deepEqual(rows[first]!.at, ['1001']);
  assert.equal(s.asked.filter((u) => u === '/project/slow.html').length, 1, 'it is opened once');
  const gone = await draw(page, 'gone.html', [1, 2, 1]);
  assert.deepEqual(
    gone.map((r) => r.error),
    Array(3).fill('the page imports gone.js, which is not in the project'),
  );
  assert.equal(s.asked.filter((u) => u === '/project/gone.js').length, 1);
  for (const r of await draw(page, 'mistake.html', [1, 2, 1])) assert.match(r.error ?? 'drawn', /loading a script failed: SyntaxError/);
  for (const name of ['web.html', 'classic.html'])
    for (const r of await draw(page, name, [1, 2]))
      assert.match(r.error ?? 'drawn', /loading a script failed: SyntaxError: Unexpected token '<' \(lib\/three\.js:2\)$/, name);
  for (const r of await draw(page, 'kind.html', [1, 2])) assert.match(r.error ?? 'drawn', /loading a script failed: .* did not load/);
  assert.deepEqual(
    (await draw(page, 'own.html', [1, 2])).map((r) => r.error),
    [undefined, undefined],
  );
  assert.deepEqual(
    (await draw(page, 'blank.html', [1])).map((r) => r.at),
    [['0000']],
    'an empty page is an empty picture',
  );
});

test('a page is drawn without a picture or a style sheet its project does not have, and says which, at every frame', async (t) => {
  const { page, can } = await open(t, {
    'pages/bare.html': `<!doctype html><link rel=stylesheet href="look/gone.css"><style>body{margin:0;background:blue url(gone-too.png)}</style><img src="../pics/gone.png" hidden>
      <script>window.moga?.onFrame(async () => { if (moga.frame === 2 && !window.asked) { window.asked = true; await fetch('gone.json').catch(() => {}) } })</script>`,
  });
  if (!can) return t.skip('this browser draws no page');
  const rows = await page.evaluate(async (shim) => {
    const d = pageDrawer((s) => new URL('project/' + s, document.baseURI).href, shim);
    const out: unknown[] = [];
    for (const frame of [1, 1, 2, 3]) {
      const r = await d.draw([{ key: 'a', src: 'pages/bare.html', t: 0, frame, fps: 30, css: [80, 80], scale: 1, width: 80, height: 80, owed: true }], 15_000);
      for (const x of r.drawn) x.bitmap.close();
      out.push([r.errors.map((e) => e.error), r.drawn.map((x) => [...(x.missing ?? [])].sort())]);
    }
    d.dispose();
    return out;
  }, shim);
  const first = ['pages/gone-too.png', 'pages/look/gone.css', 'pics/gone.png'];
  const then = ['pages/gone-too.png', 'pages/gone.json', 'pages/look/gone.css', 'pics/gone.png'];
  assert.deepEqual(rows, [
    [[], [first]],
    [[], [first]],
    [[], [then]],
    [[], [then]],
  ]);
});

test('an export shows one version of a page, though it leaves the film and comes back with its files edited', async (t) => {
  const files: Record<string, string> = {};
  const { page, s, can } = await open(t, files);
  if (!can) return t.skip('this browser draws no page');
  /** The page's three parts: its own colour, its style sheet's and its module's. */
  const write = (colour: string) =>
    Object.assign(files, {
      'part.html': `<!doctype html><link rel=stylesheet href="part.css"><style>body{margin:0}i{position:absolute;top:0;width:40px;height:90px}</style>
        <i style="left:0;background:${colour}"></i><i class=b></i><i class=c style="left:80px"></i>
        <script type=module>import { colour } from './part.js'; window.seek = () => { document.querySelector('.c').style.background = colour }</script>`,
      'part.css': `.b{left:40px;background:${colour}}`,
      'part.js': `export const colour = '${colour}'`,
      'other.html': '<!doctype html><style>body{background:lime}</style>',
    });
  const film = async (fixed: boolean) => {
    write('red');
    s.asked.length = 0;
    await page.exposeFunction(`edit${fixed}`, () => write('blue'));
    const rows = await page.evaluate(
      async ({ shim, fixed }) => {
        const drawer = () => pageDrawer((s) => new URL('project/' + s, document.baseURI).href, shim, undefined, { fixed });
        const page = (key: string, src: string, frame: number) => ({
          key,
          src,
          t: frame / 30,
          frame,
          fps: 30,
          css: [160, 90] as [number, number],
          scale: 1,
          width: 160,
          height: 90,
          owed: true,
        });
        const colours = async (d: ReturnType<typeof drawer>, ...wanted: ReturnType<typeof page>[]) => {
          const r = await d.draw(wanted, 15_000);
          if (r.errors.length) throw new Error(r.errors[0]!.error);
          return r.drawn.map(({ bitmap }) => {
            const g = new OffscreenCanvas(160, 90).getContext('2d')!;
            g.drawImage(bitmap, 0, 0);
            bitmap.close();
            return [5, 45, 85].map((x) => (g.getImageData(x, 45, 1, 1).data[0]! > 127 ? 'red' : 'blue')).join(' ');
          });
        };
        const d = drawer();
        const out = [await colours(d, page('a', 'part.html', 0))];
        // it leaves the film, its files change, and it comes back, with another layer of it
        await colours(d, page('c', 'other.html', 1));
        await (window as unknown as Record<string, () => Promise<void>>)[`edit${fixed}`]!();
        out.push(await colours(d, page('a', 'part.html', 2), page('b', 'part.html', 2)));
        d.dispose();
        const next = drawer();
        out.push(await colours(next, page('a', 'part.html', 0)));
        next.dispose();
        return out;
      },
      { shim, fixed },
    );
    return { rows, reads: s.asked.filter((u) => u.startsWith('/project/part.')).length };
  };
  const [red, blue] = ['red red red', 'blue blue blue'];
  assert.deepEqual(await film(true), { rows: [[red], [red, red], [blue]], reads: 6 }, 'the next export is of the page as it is now');
  assert.deepEqual((await film(false)).rows, [[red], [blue, blue], [blue]], 'the preview follows its files');
});

test('a page reaches its own files only', async (t) => {
  const other = await site({});
  t.after(() => other.close());
  // each try says what came of it, so one that never ran is not taken for one refused
  const tries = `const say = (name, what) => console.log('probe ' + name + ': ' + what);
    const attempt = async (name, f) => { try { say(name, (await f()) ?? 'ran') } catch (e) { say(name, 'refused') } };
    (async () => {
      const site = SITE, other = OTHER;
      await attempt('storage', () => localStorage.length + ' kept');
      await attempt('session', () => sessionStorage.length + ' kept');
      await attempt('cookie', () => 'read ' + document.cookie);
      await attempt('database', () => new Promise((r, j) => { const q = indexedDB.open('x'); q.onsuccess = () => r('opened'); q.onerror = j }));
      await attempt('parent', () => 'read ' + parent.document.title);
      await attempt('top', () => 'read ' + top.document.title);
      await attempt('own', async () => (await fetch('kept.txt')).status);
      await attempt('operations', async () => (await fetch(site + 'api/ops')).status);
      await attempt('elsewhere', async () => (await fetch(other + 'fetch')).status);
      await attempt('socket', () => new Promise((r, j) => { const w = new WebSocket(other.replace('http', 'ws') + 'socket'); w.onopen = () => r('opened'); w.onerror = j }));
      await attempt('image', () => new Promise((r, j) => { const i = new Image(); i.onload = () => r('loaded'); i.onerror = j; i.src = other + 'image.png' }));
      await attempt('script', () => new Promise((r, j) => { const i = document.createElement('script'); i.onload = () => r('loaded'); i.onerror = j; i.src = other + 'script.js'; document.head.append(i) }));
      await attempt('beacon', () => { navigator.sendBeacon(other + 'beacon', 'x') });
      await attempt('form', () => { const f = document.createElement('form'); f.action = other + 'form'; document.body.append(f); f.submit() });
      await attempt('window', () => String(window.open(other + 'window')));
      await attempt('channel', () => typeof RTCPeerConnection + ' ' + typeof WebTransport);
      say('done', 'yes');
      location.href = other + 'location';
    })();`;
  const files: Record<string, string> = { 'kept.txt': 'kept' };
  const { page, s, can } = await open(t, files);
  files['probe.html'] =
    `<!doctype html><meta http-equiv=refresh content="0;url=${other.url}refresh"><body><script>` +
    tries.replace('SITE', JSON.stringify(s.url)).replace('OTHER', JSON.stringify(other.url)) +
    '</script>';
  if (!can) return t.skip('this browser draws no page');
  await page.evaluate(() => localStorage.setItem('kept', 'by the site'));
  const said = new Map<string, string>();
  page.on('console', (m) => {
    const hit = /^probe ([\w ]+): (.*)$/.exec(m.text());
    if (hit) said.set(hit[1]!, hit[2]!);
  });
  await draw(page, 'probe.html', Array(12).fill(3), undefined, 500);
  t.diagnostic(JSON.stringify([...said]));
  assert.equal(said.get('done'), 'yes', 'every try ran');
  for (const name of ['storage', 'session', 'cookie', 'database', 'parent', 'top', 'operations', 'elsewhere', 'socket', 'image', 'script'])
    assert.equal(said.get(name), 'refused', name);
  assert.equal(said.get('own'), '200');
  assert.equal(said.get('window'), 'null');
  assert.equal(said.get('channel'), 'undefined undefined');
  assert.deepEqual(other.asked, [], 'nothing was asked of another site');
  assert.deepEqual(
    s.asked.filter((u) => u.startsWith('/api')),
    [],
  );
});

test("a Hub item's page reads the files handed to it, and neither the open project nor the web", async (t) => {
  // the open project has a file of the same name beside the page's: only the item's own is ever read
  const { page, s, can } = await open(t, { 'pages/a/mine.txt': 'project', 'pages/b/index.html': '<body style="background:#f00">' });
  if (!can) return t.skip('this browser draws no page');
  const html = `<!doctype html><script type="module">
    const text = async (f) => { const r = await fetch(f).catch(() => null); return r?.ok ? r.text() : 'none' };
    const got = [await text('own.txt'), await text('mine.txt'), await text('../b/index.html')];
    document.body.style.background = String(got) === 'item,none,none' ? '#0f0' : '#f00';
  </script><body>`;
  const web = '<!doctype html><script type="module" src="https://example.com/x.js"></script><body>';
  const from = s.asked.length;
  const got = await page.evaluate(
    async ({ files, shim }) => {
      const asked: string[] = [];
      const d = pageDrawer((f) => new URL('project/' + f, document.baseURI).href, shim, undefined, {
        files,
        web: async (u) => (asked.push(String(u)), new Response('')),
      });
      const one = async (src: string, frame: number) => {
        const w = { key: src, src, t: frame / 30, frame, fps: 30, css: [160, 90] as [number, number], scale: 1, width: 160, height: 90, owed: true };
        const r = await d.draw([w], 15_000);
        const b = r.drawn[0]?.bitmap;
        if (!b) return r.errors[0]!.error;
        const g = new OffscreenCanvas(160, 90).getContext('2d')!;
        g.drawImage(b, 0, 0);
        b.close();
        return [...g.getImageData(5, 5, 1, 1).data].join();
      };
      for (let f = 0; f < 20 && (await one('pages/a/index.html', f)) === '0,0,0,0'; f++) await new Promise((r) => setTimeout(r, 50));
      const out = [await one('pages/a/index.html', 30), await one('pages/w/index.html', 0), await one('pages/b/index.html', 0), asked.join()];
      d.dispose();
      return out;
    },
    {
      files: Object.fromEntries(
        Object.entries({ 'pages/a/index.html': html, 'pages/a/own.txt': 'item', 'pages/w/index.html': web }).map(([k, v]) => [
          k,
          Buffer.from(v).toString('base64'),
        ]),
      ),
      shim,
    },
  );
  assert.equal(got[0], '0,255,0,255');
  assert.match(got[1]!, /https:\/\/example\.com\/x\.js: a preview reads nothing from the web/);
  assert.equal(got[2], 'pages/b/index.html: 404');
  assert.equal(got[3], '');
  assert.deepEqual(s.asked.slice(from), []);
});

test('every frame that shows a page someone wrote is sandboxed without an origin', () => {
  // the one frame with none holds no page: an empty document that styles are measured in
  const empty = ['ops/site-style.ts'];
  const skip = new Set(['node_modules', 'dist', 'test', 'target', 'pkg']);
  const made: string[] = [];
  const walk = (dir: string) => {
    for (const e of fs.readdirSync(path.join(REPO, dir), { withFileTypes: true })) {
      const f = `${dir}/${e.name}`;
      if (e.isDirectory()) {
        if (!skip.has(e.name)) walk(f);
        continue;
      }
      if (!/\.(tsx?|js|html)$/.test(e.name) || empty.includes(f)) continue;
      const text = fs.readFileSync(path.join(REPO, f), 'utf8');
      assert.ok(!/allow-same-origin/.test(text.replace(/\/\/.*|\/\*[\s\S]*?\*\//g, '')), `${f}: a frame with this site's origin`);
      for (const m of text.matchAll(/createElement\(['"]iframe['"]\)|<iframe\b/g)) {
        made.push(f);
        const near = text.slice(m.index, m.index + 1800);
        assert.match(near, /setAttribute\('sandbox', 'allow-scripts'\)|sandbox=\\?["']allow-scripts/, `${f}: a frame without a sandbox`);
      }
    }
  };
  for (const dir of ['runtime', 'web/src', 'studio', 'ops', 'server']) walk(dir);
  assert.ok(made.includes('runtime/engine-pages.ts') && made.includes('runtime/page-document.ts'), String(made));
});

test("MOGA's faces reach a page file by file, as it shows their characters, before the frame that shows them", async (t) => {
  const face = (script: string) => fs.readFileSync(path.join(REPO, `node_modules/@fontsource/roboto/files/roboto-${script}-400-normal.woff2`));
  const rule = (src: string, range: string) => `@font-face{font-family:Roboto;font-weight:400;src:url(${src}) format("woff2");unicode-range:${range}}`;
  const LATIN = 'U+0000-00FF',
    GREEK = 'U+0370-03FF',
    CYRILLIC = 'U+0400-045F';
  const written = (script: string) => `data:font/woff2;base64,${face(script).toString('base64')}`;
  // Latin until the second frame, then Cyrillic too
  const body = (
    style: string,
  ) => `<!doctype html>${style}<style>body{margin:0;font:40px Roboto,monospace;color:#000;background:#fff}</style><body><p id=p>Wing</p>
    <script>window.seek = (t) => { p.textContent = t < 0.02 ? 'Wing' : 'Жук Wing'; };</script>`;
  const { page, s, can } = await open(t, {
    // by the path MOGA had where the page was written
    'far.html': body('<link rel=stylesheet href="../../opt/moga/node_modules/@fontsource/roboto/400.css">'),
    'written.html': body(`<style>${rule(written('latin'), LATIN)}${rule(written('cyrillic'), CYRILLIC)}</style>`),
    'none.html': body(''),
    'latin.woff2': face('latin'),
    'greek.woff2': face('greek'),
    'cyrillic.woff2': face('cyrillic'),
  });
  if (!can) return;
  const css = rule(`${s.url}project/latin.woff2`, LATIN) + rule(`${s.url}project/greek.woff2`, GREEK) + rule(`${s.url}project/cyrillic.woff2`, CYRILLIC);
  const shots = (src: string, frames: number[]) =>
    page.evaluate(
      async ({ src, frames, shim, css }) => {
        const d = pageDrawer((f) => new URL('project/' + f, document.baseURI).href, shim, undefined, {
          sheets: async (name) => (name === '@fontsource/roboto/400.css' ? css : null),
        });
        const out: string[] = [];
        for (const frame of frames) {
          const state = { mode: 'export' };
          const want = {
            key: 'a',
            src,
            t: frame / 30,
            frame,
            fps: 30,
            css: [200, 90] as [number, number],
            scale: 1,
            width: 200,
            height: 90,
            owed: true,
            state,
          };
          const { drawn, errors } = await d.draw([want], 15_000);
          if (!drawn[0]) throw new Error(errors[0]?.error);
          const g = new OffscreenCanvas(200, 90).getContext('2d')!;
          g.drawImage(drawn[0].bitmap, 0, 0);
          const hash = await crypto.subtle.digest('SHA-256', g.getImageData(0, 0, 200, 90).data);
          out.push([...new Uint8Array(hash)].join());
        }
        d.dispose();
        return out;
      },
      { src, frames, shim, css },
    );
  const fonts = () => s.asked.filter((u) => u.endsWith('.woff2')).map((u) => path.basename(u));
  const want = await shots('written.html', [0, 1]);
  assert.deepEqual(await shots('far.html', [0, 1]), want);
  assert.deepEqual(fonts(), ['latin.woff2', 'cyrillic.woff2']);
  assert.notDeepEqual(await shots('none.html', [0, 1]), want);
});

/** Two pages shown together, drawn frame by frame under a studio that covers the window and does nothing: how long each
 * drawing took, and how many of the pages have a pixel nothing covers. */
const underStudio = (page: Page, frames: number) =>
  page.evaluate(
    async ({ frames, shim }) => {
      const studio = document.createElement('div');
      studio.style.cssText = 'position:fixed;inset:0;background:#eee;z-index:9999';
      document.body.append(studio);
      const d = pageDrawer((s) => new URL('project/' + s, document.baseURI).href, shim);
      const took: number[] = [];
      try {
        for (let frame = 0; frame < frames; frame++) {
          const from = performance.now();
          const wanted = ['a', 'b'].map((key) => ({
            key,
            src: 'page.html',
            t: frame / 30,
            frame,
            fps: 30,
            css: [160, 90] as [number, number],
            scale: 1,
            width: 160,
            height: 90,
            owed: true,
            state: { mode: 'export' },
          }));
          const r = await d.draw(wanted, 15_000);
          if (r.drawn.length !== 2) throw new Error(r.errors[0]?.error ?? 'not drawn');
          for (const p of r.drawn) p.bitmap.close();
          took.push(performance.now() - from);
        }
        const pressed = document.elementFromPoint(0, 0) !== studio;
        const pages = [...document.querySelectorAll('iframe')];
        for (const f of pages) f.style.pointerEvents = 'auto';
        const onTop = pages.filter((f) => {
          const box = f.getBoundingClientRect();
          return document.elementFromPoint(box.x, box.y) === f;
        }).length;
        return { took, onTop, pressed };
      } finally {
        d.dispose();
      }
    },
    { frames, shim },
  );
const PAGE = {
  'page.html':
    '<!doctype html><style>body{margin:0;background:red}</style><p></p><script>window.seek = (t) => { document.querySelector("p").textContent = t }</script>',
};

test('a page drawn under the studio keeps a pixel nothing covers, and is never pressed', async (t) => {
  const { page, can } = await open(t, PAGE);
  if (!can) return t.skip('this browser draws no page');
  const { onTop, pressed } = await underStudio(page, 1);
  assert.equal(onTop, 2);
  assert.equal(pressed, false);
});

// Playwright's headless shell never slows a frame, so only the whole browser can show this.
test('pages under an idle studio are painted at full rate for as long as an export asks', async (t) => {
  if (!fs.existsSync(chromium.executablePath())) return t.skip('only the headless shell is installed');
  const { page, can } = await open(t, PAGE, { channel: 'chromium' });
  if (!can) return t.skip('this browser draws no page');
  const { took } = await underStudio(page, 30);
  const last = took.slice(-10).sort((a, b) => a - b);
  assert.ok(last[5]! < 500, `a slowed frame is painted once a second; the last ten took ${last.map(Math.round).join(', ')} ms`);
});

test('a hidden tab is not painted, so no page is late in it: the time it has starts again when the tab is back', async (t) => {
  const { page, can } = await open(t, {
    'slow.html': '<!doctype html><body><script src="slow.js"></script>',
    'slow.js': '',
  });
  if (!can) return t.skip('this browser draws no page');
  await page.route('**/slow.js', (r) => void setTimeout(() => void r.continue(), 1500));
  const shot = async (hidden: boolean) => {
    await page.evaluate((hidden) => {
      const show = (hidden: boolean) => {
        Object.defineProperty(document, 'hidden', { configurable: true, value: hidden });
        document.dispatchEvent(new Event('visibilitychange'));
      };
      show(hidden);
      if (hidden) setTimeout(show, 1200, false);
    }, hidden);
    return (await draw(page, 'slow.html', [1], [[5, 5]], 1000))[0]!.error;
  };
  assert.equal(await shot(false), 'the page has not shown this frame yet');
  assert.equal(await shot(true), undefined);
});

test('a page is laid out and painted alike whatever the scale of the screen, at each size asked of it', async (t) => {
  const s = await site({
    // hairlines and a slope: a size off by a pixel, or a paint at another scale, moves or blurs them
    'lines.html': `<!doctype html><style>body{margin:0}div{position:absolute;inset:0;box-sizing:border-box;border:1px solid red;border-radius:9px}
      i{position:absolute;left:33.3%;top:20%;width:1px;height:50%;background:blue;transform:rotate(20deg)}</style><div><i></i></div>`,
  });
  t.after(() => s.close());
  const pictures = async (scale: number, viewport: null | undefined) => {
    const browser = await launchChromium({ args: [`--force-device-scale-factor=${scale}`] });
    try {
      const page = await (await browser.newContext({ viewport })).newPage();
      await page.goto(s.url);
      await page.addScriptTag({ content: drawerScript() });
      if (!(await page.evaluate(() => drawsPages()))) return null;
      return await page.evaluate(async (shim) => {
        const d = pageDrawer((s) => new URL('project/' + s, document.baseURI).href, shim);
        const out: string[] = [];
        for (const css of [
          [641, 361],
          [173, 97],
          [642, 363],
        ] as [number, number][]) {
          const [width, height] = css;
          const w = { key: 'a', src: 'lines.html', t: 0, frame: 0, fps: 30, css, scale: 1, width, height, owed: true };
          const r = await d.draw([w], 15_000);
          const b = r.drawn[0]?.bitmap;
          if (!b) {
            out.push(`${css}: ${r.errors[0]?.error}`);
            continue;
          }
          const g = new OffscreenCanvas(width, height).getContext('2d')!;
          g.drawImage(b, 0, 0);
          b.close();
          const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', g.getImageData(0, 0, width, height).data));
          out.push(`${css}: ${[...hash].map((v) => v.toString(16).padStart(2, '0')).join('')}`);
        }
        d.dispose();
        return out;
      }, shim);
    } finally {
      await browser.close();
    }
  };
  const plain = await pictures(1, null);
  if (!plain) return t.skip('this browser draws no page');
  assert.deepEqual(await pictures(1.25, null), plain, 'a screen at 125 %');
  assert.deepEqual(await pictures(1.14, null), plain, 'a screen at 114 %');
  // the size of the tab set from outside, as DevTools does, where no frame may know the screen's scale: drawn all the same
  for (const [i, shown] of (await pictures(1.14, undefined))!.entries()) assert.match(shown, /: [0-9a-f]{64}$/, `size ${i + 1}`);
});
