import assert from 'node:assert/strict';
import path from 'node:path';
import { webkit } from 'playwright';
import { createContext } from '../../ops/context.ts';
import { createStageHandler, listen } from '../../ops/stage-server.ts';
import { instrument } from './observe.mjs';

const ctx = createContext(path.resolve(process.argv[2]));
const server = await listen(createStageHandler(ctx.project), 0);
const base = 'http://127.0.0.1:' + server.address().port;
const browser = await webkit.launch();
try {
  const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript(instrument);
  await page.goto(base + '/runtime/stage.html?frameCache=refs');
  const payload = await (await fetch(base + '/api/stage?composition=promo')).json();
  const load = async (scale, doc = payload.doc) =>
    page.evaluate(
      async ({ scale, doc, tokens }) => {
        await ask(
          { type: 'load', composition: 'promo', group: 'world', theme: 'light', motion: 'off', bakeScale: scale, previewScale: scale, doc, tokens },
          'loaded',
        );
      },
      { scale, doc, tokens: payload.tokens },
    );
  const seek = (n) => page.evaluate((n) => ask({ type: 'frame', t: n / 30, request: n }, 'shown'), n);
  const exact = async (n) => {
    await seek(n);
    await page.evaluate(() => settle());
  };
  const count = () => page.evaluate(() => counts.live);
  const visible = () => page.evaluate(() => window.visible());
  await load(1);
  for (const n of [8, 122, 34, 8]) await exact(n);
  assert.ok((await count()) > 0);
  assert.ok((await page.evaluate(() => counts.hits)) > 0);
  const edited = structuredClone(payload.doc);
  const group = edited.elements.find((e) => e.id === 'world');
  group.background = '#dc327f';
  group.elements.find((e) => e.id === 'scrub-code').props.x = 400;
  await load(1, edited);
  await seek(8);
  assert.equal(await visible(), false);
  assert.equal(await count(), 0);
  await load(1);
  await exact(8);
  await load(0.25);
  await exact(8);
  assert.equal(await page.locator('canvas.baked').evaluate((c) => c.width), 480);
  // Switch to a detail with no published segments and try the same hot timestamp.
  await load(0.125);
  await seek(8);
  assert.equal(await count(), 0);
  assert.equal(await visible(), false);
  await load(1);
  await exact(8);
  await exact(122);
  await page.route('**/baked/index.json', (r) => r.fulfill({ json: { version: 3, segments: [] } }));
  await page.evaluate(() => MOGA.refreshBake());
  assert.equal(await count(), 0);
  assert.equal(await visible(), false);
  await page.unroute('**/baked/index.json');
  await page.evaluate(() => MOGA.refreshBake());
  await exact(122);
  // Expire an already-cached second via a failed range for a different frame in it.
  await exact(8);
  const bytes = (url) => url.pathname.endsWith('/footage') && url.searchParams.get('src')?.startsWith('out/baked/') && url.searchParams.has('bytes');
  await page.route(bytes, (r) => r.fulfill({ status: 206, body: Buffer.alloc(1) }));
  await page.evaluate(() =>
    document.getElementById('stage').addEventListener('moga:baked', (e) => {
      if (!e.detail.ok) window.badSecond = e.detail.second;
    }),
  );
  await seek(125);
  await page.waitForFunction(() => window.badSecond === 4);
  await seek(122);
  assert.equal(await visible(), false);
  await page.unroute(bytes);
  await page.evaluate(() => MOGA.refreshBake());
  await exact(122);
  await page.waitForFunction(() => counts.live === 0, null, { timeout: 8000 });
  await exact(8);
  assert.ok((await count()) > 0);
  await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
  assert.equal(await count(), 0);
  await exact(122);
  // Failure to acquire a reference turns off admission. Exact segment decoding remains usable.
  await exact(8);
  assert.ok((await count()) > 0);
  await page.evaluate(() => (counts.fail = true));
  await exact(10);
  assert.equal(await count(), 0);
  await exact(125);
  assert.equal(await count(), 0);
  await seek(91); // unpublished second, live fallback remains available
  assert.equal(await visible(), false);
  assert.deepEqual([...errors, ...(await page.evaluate(() => counts.errors))], []);
  for (const kind of ['reduced phone budget', 'opaque surface']) {
    const constrained = await browser.newPage({ userAgent: kind === 'reduced phone budget' ? 'iPhone' : 'Macintosh' });
    await constrained.addInitScript(instrument);
    await constrained.addInitScript((kind) => {
      if (kind === 'reduced phone budget') localStorage.setItem('moga.baked.step', '3');
      else Object.defineProperty(VideoFrame.prototype, 'format', { get: () => null });
    }, kind);
    await constrained.goto(base + '/runtime/stage.html?frameCache=refs');
    await constrained.evaluate(async () => {
      await ask({ type: 'load', composition: 'promo', group: 'world', theme: 'light', motion: 'off', bakeScale: 1, previewScale: 1 }, 'loaded');
      for (const n of [8, 122, 34, 8]) {
        await ask({ type: 'frame', t: n / 30, request: n }, 'shown');
        await settle();
      }
    });
    assert.equal(await constrained.evaluate(() => counts.clones), 0, kind);
    await constrained.close();
  }
  console.log(
    'PASS: constrained budget and opaque surfaces, edit, published and missing detail, index withdrawal, short read + republication, idle and pagehide release, clone failure, missing segment.',
  );
} finally {
  await browser.close();
  server.close();
  await ctx.renderer.close();
}
