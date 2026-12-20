// The web Studio's preview is the engine's page (runtime/engine-stage.html, #2236) in a sandboxed frame of no origin, as
// NSH's web view makes it: the page asks the Studio for every project file it reads (runtime/app-fetch.ts), and the
// Studio answers each ask from MOGA in the tab (studio/features/stage-asks.ts answerAsk). The tab's build is opened in
// Chromium with a stand-in Studio that writes a composition, frames the engine's page as the web view does, answers its
// asks and loads the composition: the page says it loaded and draws it.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { build, preview } from 'vite';
import { marketStageTarget } from '../studio/features/market-stage-target.ts';
import { launchChromium } from './web-chromium.ts';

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
    addEventListener('message', async (e) => {
      if (e.source !== frame.contentWindow || typeof e.data !== 'string') return;
      const m = JSON.parse(e.data);
      heard.push(m.type === 'fetch' ? 'fetch ' + m.url : m.type === 'loading' ? 'loading ' + m.phase : m.type);
      const post = (r) => frame.contentWindow.postMessage(JSON.stringify(r), '*');
      globalThis.post = post;
      if (m.type === 'hello') post(market ? { type: 'load', ...${JSON.stringify(market.target)}, theme: 'dark', seq: 1 } : { type: 'load', tsx: 'compositions/card.tsx', theme: 'light', seq: 1 });
      else if (m.type === 'fetch') {
        const r = await fetch('/' + m.url, { cache: 'no-store', ...(m.range ? { headers: { range: m.range } } : {}) });
        const headers = Object.fromEntries(['content-range', 'content-type'].flatMap((k) => (r.headers.get(k) ? [[k, r.headers.get(k)]] : [])));
        post({ type: 'fetched', id: m.id, status: r.status, headers, data: b64(new Uint8Array(await r.arrayBuffer())) });
      } else if (m.type === 'loaded' || m.type === 'error') resolve(m);
    });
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
  // a value tuned in the Studio is set in the source at the span the engine keeps for it and drawn at once, without
  // the source asked for again
  const sources = heard.filter((h) => h.startsWith('fetch api/engine-source')).length;
  await page.evaluate(() => (globalThis as unknown as { post(m: object): void }).post({ type: 'tune', tune: { card: { x: 120 } } }));
  for (let i = 0; i < 50 && (await yellow(420, 180)); i++) await page.waitForTimeout(100);
  assert.ok(!(await yellow(420, 180)), 'the card has left where it was');
  assert.ok(await yellow(100, 180), 'the card is drawn where it was tuned to');
  const after = await page.evaluate(() => (globalThis as unknown as { heard: string[] }).heard);
  assert.equal(after.filter((h) => h.startsWith('fetch api/engine-source')).length, sources, after.join(', '));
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
    const old = marketStageTarget({ kind, name: 'card', package: { name: 'cards' } }, true, false);
    assert.equal(old.engine, false);
    assert.equal(old.page, 'stage');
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
