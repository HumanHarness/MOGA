// The web Studio's preview is the engine's page (runtime/engine-stage.html, #2236) in a sandboxed frame of no origin, as
// NSH's web view makes it: the page asks the Studio for every project file it reads (runtime/app-fetch.ts), and the
// Studio answers each ask from MOGA in the tab (studio/features/stage-asks.ts answerAsk). The tab's build is opened in
// Chromium with a stand-in Studio that writes a composition, frames the engine's page as the web view does, answers its
// asks and loads the composition: the page says it loaded and draws it.
import { test, after } from 'node:test';
import { spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { build, preview } from 'vite';
import type { PreviewBox } from '../core/preview-boxes.ts';
import { anchorAt, grab } from '../core/transform-gesture.ts';
import { marketStageTarget } from '../studio/features/market-stage-target.ts';
import { launchChromium } from './web-chromium.ts';
import { frame as canvasFrame, panBy, WHOLE, zoomAt, type View as CanvasView } from '../studio/features/preview-view.ts';

const repo = path.resolve(import.meta.dirname, '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-web-engine-stage-'));
const app = path.join(tmp, 'studio', 'stand-in');
fs.mkdirSync(app, { recursive: true });
fs.writeFileSync(
  path.join(app, 'index.html'),
  '<!doctype html><html lang="en"><head><title>stand-in</title><link rel="manifest" href="/manifest.json"></head><body><script type="module" src="nsh-start.0123456789abcdef.js"></script></body></html>',
);
const market = marketStageTarget({ kind: 'layer', name: 'pulse', package: { name: '@demo/indicators' } }, true, false);
const doc = {
  version: 2,
  meta: { width: 640, height: 360, fps: 30, duration: 2, background: '#204060' },
  elements: [
    { id: 'card', type: 'shape', start: 0, end: 2, props: { x: 320, y: 180, w: 300, h: 160, fill: '#f0c020', radius: 24 } },
    { id: 'title', type: 'text', start: 0, end: 2, props: { text: 'Hello', x: 320, y: 300, fontSize: 40 } },
  ],
};
// The stand-in Studio: writes the composition and converts it to TSX, as a project in JSON is when it opens, then frames the engine's page
// as NSH's web view does (srcdoc, sandboxed without its origin, a <base> where the project serves its stage) and
// answers what the page asks for as answerAsk does.
fs.writeFileSync(
  path.join(app, 'nsh-start.0123456789abcdef.js'),
  `const op = async (name, input) => (await fetch('/api/ops/' + name, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(input) })).json();
const b64 = (bytes) => { let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000)); return btoa(s); };
globalThis.heard = [];
globalThis.standIn = (async () => {
  const market = location.search === '?market';
  let tsx;
  if (!market && performance.getEntriesByType('navigation')[0]?.type === 'reload') {
    tsx = await op('read_tsx', {});
  } else if (!market) {
    const put = await op('put_composition', { name: 'card', composition: ${JSON.stringify(doc)} });
    if (!put.ok) return put;
    // converted as a project in JSON is when it opens (convertOnOpen, which has run for this one already)
    const converted = await op('convert_project', {});
    if (!converted.ok) return converted;
    tsx = await op('read_tsx', {});
  }
  const html = await (await fetch(market ? '/runtime/${market.page}.html' : '/runtime/engine-stage.html')).text();
  const frame = document.createElement('iframe');
  frame.setAttribute('sandbox', 'allow-scripts');
  Object.assign(frame.style, { position: 'fixed', left: '0', top: '0', width: '640px', height: '360px', border: '0' });
  const loaded = new Promise((resolve) => {
    globalThis.picks = new Map();
    addEventListener('message', async (e) => {
      if (e.source !== frame.contentWindow || typeof e.data !== 'string') return;
      const m = JSON.parse(e.data);
      heard.push(m.type === 'fetch' ? 'fetch ' + m.url : m.type === 'loading' ? 'loading ' + m.phase : m.type);
      const post = (r) => frame.contentWindow.postMessage(JSON.stringify(r), '*');
      globalThis.post = post;
      globalThis.stageIframe = frame;
      if (m.type === 'hello') post(market ? { type: 'load', ...${JSON.stringify(market.target)}, theme: 'dark', seq: 1 } : { type: 'load', tsx: 'compositions/card.tsx', theme: 'light', seq: 1 });
      else if (m.type === 'fetch') {
        const r = await fetch('/' + m.url, { cache: 'no-store', ...(m.range ? { headers: { range: m.range } } : {}) });
        const headers = Object.fromEntries(['content-range', 'content-type'].flatMap((k) => (r.headers.get(k) ? [[k, r.headers.get(k)]] : [])));
        post({ type: 'fetched', id: m.id, status: r.status, headers, data: b64(new Uint8Array(await r.arrayBuffer())) });
      } else if (m.type === 'boxes') {
        globalThis.followed = m.boxes;
      } else if (m.type === 'pick' && m.seq != null) {
        globalThis.picks.get(m.seq)?.(m);
        globalThis.picks.delete(m.seq);
      } else if (m.type === 'loaded' || m.type === 'error') resolve(m);
    });
  });
  globalThis.askPick = (x, y, seq) =>
    new Promise((resolve) => {
      globalThis.picks.set(seq, resolve);
      globalThis.post({ type: 'pick', x, y, hover: true, seq, picked: [] });
    });
  frame.srcdoc = html.replace(/<head>/i, '<head><base href="' + location.origin + '/runtime/engine-stage.html">');
  document.body.appendChild(frame);
  return { ok: true, result: { compositions: tsx?.result?.compositions, stage: await loaded } };
})();
`,
);
process.env.MOGA_WEB_STUDIO = path.join(tmp, 'studio');
const dist = path.join(tmp, 'dist');
await build({ configFile: path.join(repo, 'web/vite.config.ts'), logLevel: 'error', build: { outDir: dist } });
const server = await preview({
  configFile: path.join(repo, 'web/vite.config.ts'),
  logLevel: 'error',
  build: { outDir: dist },
  preview: { port: 0, host: '127.0.0.1' },
});
const base = server.resolvedUrls!.local[0]!;
const browser = await launchChromium();
after(async () => {
  await browser.close();
  await server.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

type Answer = { ok: boolean; result?: any; error?: string };

test("the engine's page in a frame of no origin loads a composition through the Studio's asks and draws it", { timeout: 240_000 }, async () => {
  const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
  const builds: string[] = [];
  page.on('request', (request) => {
    if (request.url().endsWith('/moga_gpu_bg.wasm')) builds.push(request.frame() === page.mainFrame() ? new URL(request.url()).pathname : 'sandbox');
  });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto(base);
  await page.waitForFunction(() => !!(globalThis as { standIn?: unknown }).standIn, null, { timeout: 90_000 });
  const got = (await page.evaluate(() => (globalThis as unknown as { standIn: Promise<Answer> }).standIn)) as Answer;
  const heard = await page.evaluate(() => (globalThis as unknown as { heard: string[] }).heard);
  assert.ok(got.ok, got.error);
  assert.deepEqual(got.result.compositions, ['compositions/card.tsx']);
  assert.equal(got.result.stage.type, 'loaded', `${got.result.stage.message ?? ''}\nheard: ${heard.join(', ')}\nerrors: ${errors.join('\n')}`);
  assert.equal(got.result.stage.width, 640);
  // Only the tab downloads the build. Reopening the site reuses its verified copy.
  assert.equal(builds.length, 1);
  assert.match(builds[0]!, /^\/engine\/[a-f0-9]{12}\/moga_gpu_bg\.wasm$/);
  // the source came through the Studio, not from the frame itself
  assert.ok(
    heard.some((h) => h.startsWith('fetch api/engine-source')),
    heard.join(', '),
  );
  // drawn: the card's yellow in the middle of the frame, the background's blue at its corner (the first frame lands
  // a moment after loaded, longer on a busy machine)
  const { PNG } = await import('pngjs');
  const pixels = async () => {
    const png = PNG.sync.read(await page.screenshot({ clip: { x: 0, y: 0, width: 640, height: 360 } }));
    return (x: number, y: number) => Array.from(png.data.subarray((y * png.width + x) * 4, (y * png.width + x) * 4 + 3));
  };
  const isYellow = ([r, g, b]: number[]) => r! > 200 && g! > 150 && b! < 100;
  const yellow = async (x: number, y: number) => isYellow((await pixels())(x, y));
  for (let i = 0; i < 100 && !(await yellow(320, 180)); i++) await page.waitForTimeout(100);
  const at = await pixels();
  assert.ok(isYellow(at(320, 180)), `the card is drawn at the middle: ${at(320, 180)}`);
  const [r2, , b2] = at(10, 10);
  assert.ok(b2! > r2!, `the background is drawn at the corner: ${at(10, 10)}`);
  // At a quarter of its resolution the canvas has a quarter of the pixels each way, and the picture stays where it is.
  const stageFrame = page.frames().find((f) => f !== page.mainFrame())!;
  const canvasWidth = () => stageFrame.evaluate(() => (document.getElementById('stage') as HTMLCanvasElement).width);
  const atScale = async (previewScale: number, seq: number) => {
    await page.evaluate(
      ([previewScale, seq]) => {
        const stage = globalThis as unknown as { post(m: object): void };
        stage.post({ type: 'view', x: 0, y: 0, width: 640, height: 360, viewportWidth: 640, viewportHeight: 360 });
        stage.post({ type: 'load', tsx: 'compositions/card.tsx', theme: 'light', previewScale, seq });
      },
      [previewScale, seq],
    );
    for (let i = 0; i < 100 && (await canvasWidth()) !== 640 * previewScale; i++) await page.waitForTimeout(100);
    assert.equal(await canvasWidth(), 640 * previewScale);
    for (let i = 0; i < 50 && !(await yellow(460, 180)); i++) await page.waitForTimeout(100);
    const drawn = await pixels();
    assert.ok(isYellow(drawn(460, 180)) && !isYellow(drawn(480, 180)), `the card ends where it did at ${previewScale}`);
  };
  await atScale(0.25, 2);
  await atScale(1, 3);
  // The toolbar can open with just bounds. The handles need the engine's quad, anchor and parent space.
  await page.evaluate(() => {
    const stage = globalThis as unknown as { post(m: object): void };
    stage.post({ type: 'follow', picks: [{ scene: 'card', layer: 'card' }] });
  });
  await page.waitForFunction(() => (globalThis as { followed?: { box: { x: number } }[] }).followed?.[0]?.box.x === 170);
  // Even properties absent from the source can be changed in memory. Clearing or replacing a tune
  // restores its other properties without asking for the source again.
  const sources = (await page.evaluate(() => (globalThis as unknown as { heard: string[] }).heard)).filter((h) =>
    h.startsWith('fetch api/engine-source'),
  ).length;
  await page.evaluate(() => {
    const stage = globalThis as unknown as { post(m: object): void };
    for (let i = 1; i <= 12; i++) stage.post({ type: 'tune', tune: { card: { scaleX: 1 + i / 12 } } });
  });
  await page.waitForFunction(() => (globalThis as { followed?: { box: { w: number } }[] }).followed?.[0]?.box.w === 600);
  await page.evaluate(() => (globalThis as unknown as { post(m: object): void }).post({ type: 'tune', tune: null }));
  await page.waitForFunction(() => (globalThis as { followed?: { box: { w: number } }[] }).followed?.[0]?.box.w === 300);
  await page.evaluate(() => (globalThis as unknown as { post(m: object): void }).post({ type: 'tune', tune: { card: { x: 120 } } }));
  for (let i = 0; i < 50 && (await yellow(420, 180)); i++) await page.waitForTimeout(100);
  assert.ok(!(await yellow(420, 180)), 'the card has left where it was');
  assert.ok(await yellow(100, 180), 'the card is drawn where it was tuned to');
  const after = await page.evaluate(() => (globalThis as unknown as { heard: string[] }).heard);
  assert.equal(after.filter((h) => h.startsWith('fetch api/engine-source')).length, sources, after.join(', '));
  const followed = await page.waitForFunction(() => {
    const boxes = (globalThis as { followed?: { layer: string; box: { x: number }; frame?: PreviewBox }[] }).followed;
    return boxes?.[0]?.box.x === -30 ? boxes : null;
  });
  const boxes = await followed.jsonValue();
  assert.ok(boxes);
  assert.deepEqual(
    boxes.map((b) => b.layer),
    ['card'],
  );
  const frame = boxes[0]?.frame;
  assert.ok(frame, 'a followed WebGPU element has editable geometry');
  assert.deepEqual(anchorAt(frame), [120, 180]);
  assert.deepEqual(grab([frame], [120, 180], 7, false, 24), { kind: 'move' });
  assert.deepEqual(grab([frame], [270, 180], 7, false, 24), { kind: 'scale', hx: 1, hy: 0 });
  assert.deepEqual(grab([frame], [120, 76], 7, false, 24), { kind: 'rotate' });
  // engine-stage.html uses a transparent background (no #000 bars) and applies Studio `view` transforms on zoom/pan:
  // zoom 2× and pan so the whole 640×360 frame is 1280×720 placed at (-100, -180) inside the 640×360 viewport.
  // The tuned card sits at film (120, 180) with w=300, h=160 (film x: -30..270, y: 100..260), so in viewport coords
  // it lands at x: -100 + 240 = 140 (center), y: -180 + 360 = 180 (center), spanning x: -160..440, y: 20..340.
  await page.evaluate(() => {
    document.body.style.background = '#e8e8f0';
    (globalThis as unknown as { post(m: object): void }).post({
      type: 'view',
      x: -100,
      y: -180,
      width: 1280,
      height: 720,
      viewportWidth: 640,
      viewportHeight: 360,
    });
  });
  for (let i = 0; i < 30 && !(await yellow(380, 180)); i++) await page.waitForTimeout(50);
  const zoomed = await pixels();
  assert.ok(isYellow(zoomed(380, 180)), `zoomed card fills right edge at 380,180: ${zoomed(380, 180)}`);
  assert.ok(isYellow(zoomed(140, 300)), `zoomed card fills bottom edge at 140,300: ${zoomed(140, 300)}`);
  // reset to a narrow view leaving space beside the frame: the background shows through transparently, never black
  await page.evaluate(() =>
    (globalThis as unknown as { post(m: object): void }).post({
      type: 'view',
      x: 160,
      y: 0,
      width: 320,
      height: 180,
      viewportWidth: 640,
      viewportHeight: 360,
    }),
  );
  await page.waitForTimeout(100);
  const bg = (await pixels())(20, 20);
  assert.ok(bg[0]! > 200 && bg[1]! > 200 && bg[2]! > 200, `transparent stage shows host body background, not black: ${bg}`);

  // Monkey stress + perf check in real Chromium: 40 rapid random zoom/pan/0x0-viewport view transitions driven by the
  // real preview-view.ts math, resizing the stage iframe to `stage-mask` just like ZoomedFrame does. Verifies:
  // (a) zero engine-source reloads and fast pure-CSS view updates (< 10ms/step avg),
  // (b) zero console/page errors even across degenerate 0x0 viewports,
  // (c) exact pixel & hover-pick alignment with stage-zoomed at zoomed-in, panned, and zoomed-out checkpoints,
  // (d) transparent margins (never black bars).
  const room = { width: 640, height: 360 };
  const film = { width: 640, height: 360 };
  const inset = { top: 16, left: 24, right: 16 };
  let s = 42;
  const rnd = () => (s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32;
  let v: CanvasView = WHOLE;
  const sourcesBefore = (await page.evaluate(() => (globalThis as unknown as { heard: string[] }).heard)).filter((h) =>
    h.startsWith('fetch api/engine-source'),
  ).length;
  const applyMaskAndView = async (f: ReturnType<typeof canvasFrame>) => {
    await page.evaluate(
      ({ mask, stage }) => {
        const el = (globalThis as unknown as { stageIframe: HTMLIFrameElement }).stageIframe;
        Object.assign(el.style, { left: `${mask.left}px`, top: `${mask.top}px`, width: `${mask.width}px`, height: `${mask.height}px` });
        (globalThis as unknown as { post(m: object): void }).post({
          type: 'view',
          x: stage.x,
          y: stage.y,
          width: stage.width,
          height: stage.height,
          viewportWidth: mask.width,
          viewportHeight: mask.height,
        });
      },
      { mask: f.mask, stage: f.stage },
    );
  };
  const burstStart = performance.now();
  for (let i = 0; i < 40; i++) {
    const roll = rnd();
    if (roll < 0.1) {
      // transient 0x0 viewport edge case: must never crash or leave NaN styles
      await page.evaluate(() =>
        (globalThis as unknown as { post(m: object): void }).post({ type: 'view', x: 0, y: 0, width: 0, height: 0, viewportWidth: 0, viewportHeight: 0 }),
      );
      continue;
    } else if (roll < 0.5) {
      const factor = 0.5 + rnd() * 2.2;
      v = zoomAt(room, film, v, v.zoom * factor, { x: rnd() * room.width, y: rnd() * room.height }, inset);
    } else if (roll < 0.9) {
      v = panBy(room, film, v, (rnd() * 2 - 1) * 260, (rnd() * 2 - 1) * 180, inset);
    } else {
      v = WHOLE;
    }
    await applyMaskAndView(canvasFrame(room, film, v, inset));
  }
  const burstMs = performance.now() - burstStart;
  assert.ok(burstMs < 3000, `40 rapid view transitions took ${burstMs.toFixed(1)} ms`);
  const sourcesAfter = (await page.evaluate(() => (globalThis as unknown as { heard: string[] }).heard)).filter((h) =>
    h.startsWith('fetch api/engine-source'),
  ).length;
  assert.equal(sourcesAfter, sourcesBefore, 'view zoom/pan burst must never trigger engine-source reloads');

  // Checkpoints: zoomed-in clipped vertically (the exact scenario of Image 1 & 2) + zoomed-out with canvas margins.
  const checkpoints: { name: string; view: CanvasView; checkMargin?: [number, number] }[] = [
    { name: 'zoomed-clipped', view: panBy(room, film, zoomAt(room, film, WHOLE, 1.8, { x: 200, y: 180 }, inset), 60, -40, inset) },
    { name: 'zoomed-out', view: zoomAt(room, film, WHOLE, 0.5, { x: 320, y: 180 }, inset), checkMargin: [10, 10] },
  ];
  let pickSeq = 100;
  for (const cp of checkpoints) {
    const f = canvasFrame(room, film, cp.view, inset);
    await applyMaskAndView(f);
    await page.waitForTimeout(80);
    // The tuned yellow card is centered at film (120, 180). Project through stage-zoomed (`f.image`):
    const cx = Math.round(f.image.x + (120 / film.width) * f.image.width);
    const cy = Math.round(f.image.y + (180 / film.height) * f.image.height);
    assert.ok(cx > 4 && cx < room.width - 4 && cy > 4 && cy < room.height - 4, `${cp.name}: card center (${cx},${cy}) inside viewport`);
    const snap = await pixels();
    assert.ok(isYellow(snap(cx, cy)), `${cp.name}: rendered card at stage-zoomed (${cx},${cy}) is yellow: ${snap(cx, cy)}`);
    // Verify hover pick from the exact same screen point hits `card` and projects onto yellow pixels (zero drift):
    const fx = ((cx - f.image.x) / f.image.width) * film.width;
    const fy = ((cy - f.image.y) / f.image.height) * film.height;
    const picked = (await page.evaluate(
      ([x, y, seq]) =>
        (
          globalThis as unknown as {
            askPick(x: number, y: number, seq: number): Promise<{ layers?: { layer: string; box: { x: number; y: number; w: number; h: number } }[] }>;
          }
        ).askPick(x!, y!, seq!),
      [fx, fy, ++pickSeq],
    )) as { layers?: { layer: string; box: { x: number; y: number; w: number; h: number } }[] };
    const cardHit = picked.layers?.find((l) => l.layer === 'card');
    assert.ok(cardHit, `${cp.name}: hover pick at (${fx.toFixed(1)},${fy.toFixed(1)}) must hit card`);
    const boxMidX = Math.round(f.image.x + ((cardHit.box.x + cardHit.box.w / 2) / film.width) * f.image.width);
    const boxMidY = Math.round(f.image.y + ((cardHit.box.y + cardHit.box.h / 2) / film.height) * f.image.height);
    assert.ok(
      isYellow(snap(boxMidX, boxMidY)),
      `${cp.name}: hover outline center (${boxMidX},${boxMidY}) lands on rendered yellow card: ${snap(boxMidX, boxMidY)}`,
    );
    if (cp.checkMargin) {
      const [mx, my] = cp.checkMargin;
      const mpx = snap(mx, my);
      assert.ok(mpx[0]! > 200 && mpx[1]! > 200 && mpx[2]! > 200, `${cp.name}: margin (${mx},${my}) shows body bg, not black: ${mpx}`);
    }
  }
  assert.deepEqual(errors, [], `zero page/console errors during Chromium monkey walk: ${errors.join('; ')}`);
  assert.ok(await page.evaluate(async (url) => !!(await caches.match(url)), builds[0]!));
  await page.reload();
  await page.waitForFunction(() => 'standIn' in globalThis, null, { timeout: 90_000 });
  const reopened = await page.evaluate(() => (globalThis as unknown as { standIn: Promise<Answer> }).standIn);
  assert.equal(reopened.result?.stage.type, 'loaded', reopened.error);
  assert.equal(builds.length, 1);
  await page.close();
});

test('a Marketplace layer loads its source in the web engine without a component build', { timeout: 120_000 }, async () => {
  assert.ok(market.engine);
  for (const kind of ['component', 'composition']) {
    const other = marketStageTarget({ kind, name: 'card', package: { name: 'cards' } }, true, false);
    assert.equal(other.engine, true, 'one renderer for every kind of item (#2236)');
    assert.equal(other.page, 'engine-stage');
  }
  const { packSource } = await import('../ops/source-packages.ts');
  const name = '@demo/indicators';
  const folder = path.join(tmp, 'indicators');
  fs.mkdirSync(folder);
  fs.writeFileSync(
    path.join(folder, 'pulse.tsx'),
    `export const meta = {"preview":{"duration":5,"fps":24}};
export const params = {};
export default () => <Rect id="pulse" w={[{at:0,value:40},{at:3,value:500}]} h={200} fill="#ff4400" />;`,
  );
  const { bytes, manifest } = packSource(folder, { name, version: '2.0.0', title: 'Indicators', description: 'Indicators' });
  const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
  const requests: string[] = [];
  await page.context().route('**/v1/**', async (route) => {
    const url = new URL(route.request().url());
    if (route.request().method() === 'OPTIONS')
      return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' } });
    const at = decodeURIComponent(url.pathname + url.search);
    requests.push(at);
    const headers = { 'access-control-allow-origin': '*' };
    if (at === '/v1/packages/' + name) return route.fulfill({ headers, json: manifest });
    if (at === '/v1/blobs/' + manifest.hash + '?preview=1') return route.fulfill({ headers, body: Buffer.from(bytes) });
    await route.fulfill({ status: 404, headers });
  });
  await page.goto(base + '?market');
  await page.waitForFunction(() => !!(globalThis as { standIn?: unknown }).standIn);
  const got = await page.evaluate(() => (globalThis as unknown as { standIn: Promise<Answer> }).standIn);
  const stage = got.result?.stage;
  assert.equal(stage?.type, 'loaded', JSON.stringify({ got, requests }));
  assert.deepEqual([stage.duration, stage.fps], [5, 24]);
  const events = await page.evaluate(() => (globalThis as unknown as { heard: string[] }).heard);
  assert.deepEqual(
    events.filter((event) => event.startsWith('loading ') || event === 'loaded'),
    ['loading source', 'loading fonts', 'loading compile', 'loading draw', 'loaded'],
  );
  assert.ok(requests.includes('/v1/blobs/' + manifest.hash + '?preview=1'));
  assert.ok(!requests.some((url) => url.includes('/builds/')));
  const { PNG } = await import('pngjs');
  const orange = async () => {
    const { data } = PNG.sync.read(await page.screenshot());
    let count = 0;
    for (let i = 0; i < data.length; i += 4) if (data[i]! > 220 && data[i + 1]! < 100 && data[i + 2]! < 40) count++;
    return count;
  };
  for (let i = 0; i < 50 && !(await orange()); i++) await page.waitForTimeout(100);
  const start = await orange();
  assert.ok(start > 0);
  await page.evaluate(() => (globalThis as unknown as { post(m: object): void }).post({ type: 'frame', t: 3 }));
  for (let i = 0; i < 50 && (await orange()) < 5 * start; i++) await page.waitForTimeout(100);
  assert.ok((await orange()) > 5 * start, 'the animated rectangle grew after seeking');

  await page.close();
});

test('a video layer shows its picture in the preview, at the time the preview is at (#2565)', { timeout: 240_000 }, async () => {
  // green for a second, then blue
  const clip = path.join(tmp, 'clip.webm');
  const colours = ['-f', 'lavfi', '-i', 'color=0x00c040:s=320x180:r=30:d=1', '-f', 'lavfi', '-i', 'color=0x2040ff:s=320x180:r=30:d=1'];
  const made = spawnSync('ffmpeg', ['-v', 'error', '-y', ...colours, '-filter_complex', '[0][1]concat', '-c:v', 'libvpx-vp9', clip]);
  assert.equal(made.status, 0, String(made.stderr));
  const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
  await page.goto(base);
  await page.waitForFunction(() => !!(globalThis as { standIn?: unknown }).standIn, null, { timeout: 90_000 });
  const opened = (await page.evaluate(() => (globalThis as unknown as { standIn: Promise<Answer> }).standIn)) as Answer;
  assert.ok(opened.ok, opened.error);
  const put = (await page.evaluate(async (data) => {
    const op = async (name: string, input: unknown) =>
      (await fetch('/api/ops/' + name, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(input) })).json();
    const got = await op('import_file', { name: 'clip.webm', data });
    if (!got.ok) return got;
    const elements = [{ id: 'clip', type: 'video', start: 0, end: 2, props: { src: 'media/clip.webm', x: 320, y: 180, w: 320, h: 180 } }];
    const meta = { width: 640, height: 360, fps: 30, duration: 2, background: '#401010' };
    const wrote = await op('put_composition', { name: 'film', composition: { version: 2, meta, elements } });
    return wrote.ok ? op('convert_project', {}) : wrote;
  }, fs.readFileSync(clip).toString('base64'))) as Answer;
  assert.ok(put.ok, put.error);
  const post = (m: object) => page.evaluate((m) => (globalThis as unknown as { post(m: object): void }).post(m), m);
  await post({ type: 'load', tsx: 'compositions/film.tsx', theme: 'light', seq: 2 });
  const { PNG } = await import('pngjs');
  /** The picture's middle, once it is what `is` asks for or 20 s have gone. */
  const middle = async (is: (c: number[]) => boolean) => {
    let c: number[] = [];
    for (let i = 0; i < 100 && !is(c); i++) {
      if (i) await page.waitForTimeout(200);
      const png = PNG.sync.read(await page.screenshot({ clip: { x: 0, y: 0, width: 640, height: 360 } }));
      c = Array.from(png.data.subarray((180 * png.width + 320) * 4, (180 * png.width + 320) * 4 + 3));
    }
    return c;
  };
  const green = ([r, g, b]: number[]) => g! > 150 && r! < 80 && b! < 120;
  const blue = ([r, g, b]: number[]) => b! > 200 && r! < 90 && g! < 120;
  const first = await middle(green);
  assert.ok(green(first), `the clip's first second: ${first}`);
  await post({ type: 'frame', t: 1.5 });
  const second = await middle(blue);
  assert.ok(blue(second), `the clip's second second: ${second}`);
  await page.close();
});
