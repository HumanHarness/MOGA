// A page's chance is seeded by MOGA's clock shim (engine/src/outside/shim.js): what it draws from random values and ids
// is the same each time it is opened, so a kept frame of it is the frame it would draw again.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { launchChromium } from './web-chromium.ts';

const shim = fs.readFileSync(path.join(import.meta.dirname, '../engine/src/outside/shim.js'), 'utf8');
const browser = await launchChromium();
after(() => browser.close());

/** What a page opened now gets, from a secure origin. */
async function opened(ids = 0) {
  const page = await browser.newPage();
  await page.route('**/*', (route) => route.fulfill({ contentType: 'text/html', body: '<body></body>' }));
  await page.addInitScript(shim);
  await page.goto('https://fixture.invalid/card');
  const got = await page.evaluate((ids) => {
    for (let i = 0; i < ids; i++) crypto.randomUUID();
    const bytes = new Uint8Array(1000);
    const part = new Uint16Array(bytes.buffer, 4, 8);
    const same = crypto.getRandomValues(part) === part;
    const outside = [...bytes.subarray(0, 4), ...bytes.subarray(20)].some(Boolean);
    let refused = '';
    try {
      crypto.getRandomValues(new Float32Array(1) as never);
    } catch (e) {
      refused = (e as Error).name;
    }
    return {
      random: [Math.random(), Math.random()],
      same,
      outside,
      refused,
      words: [...part],
      spread: new Set(crypto.getRandomValues(new Uint8Array(4096))).size,
      ids: [crypto.randomUUID(), crypto.randomUUID()],
    };
  }, ids);
  await page.close();
  return got;
}

test("a page's random values and ids are the same each time it is opened", { timeout: 60_000 }, async () => {
  const first = await opened();
  assert.deepEqual(await opened(), first);
  assert.ok(first.same && !first.outside, 'only the view handed in is filled');
  assert.equal(first.refused, 'TypeMismatchError');
  assert.ok(first.spread > 200, `${first.spread} of 256 values seen`);
  assert.notEqual(first.ids[0], first.ids[1]);
  for (const id of first.ids) assert.match(id, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  // asking for ids moves nothing Math.random places
  const later = await opened(3);
  assert.deepEqual(later.random, first.random);
  assert.notDeepEqual(later.ids, first.ids);
});

test('a page says what it does that its clock does not reach, and an ordinary page nothing', { timeout: 60_000 }, async () => {
  const page = await browser.newPage();
  await page.route('**/*', (route) => route.fulfill({ contentType: 'text/html', body: '<body></body>' }));
  await page.addInitScript(shim);
  const after = async (what: string) => {
    await page.goto('https://fixture.invalid/card');
    return page.evaluate(async (what) => {
      await (0, eval)(`(async () => { ${what} })()`);
      return (window as unknown as { __moga: { live(): string | null } }).__moga.live();
    }, what);
  };
  assert.equal(
    await after(
      'requestAnimationFrame(() => {}); setTimeout(() => {}, 5); await fetch("/data.json"); await new OfflineAudioContext(1, 128, 48000).startRendering();',
    ),
    null,
  );
  assert.equal(await after('const c = new OfflineAudioContext(1, 128, 48000); c.currentTime;'), null);
  assert.match((await after('const w = new Worker("data:text/javascript,"); if (!(w instanceof Worker)) throw 0;'))!, /worker/);
  assert.match(
    (await after('class Feed extends EventSource {} const f = new Feed("/feed"); if (!(f instanceof Feed)) throw 0; f.close();'))!,
    /live connection/,
  );
  assert.match((await after('new WebSocket("wss://fixture.invalid/").close();'))!, /live connection/);
  assert.match((await after('new AudioContext().currentTime;'))!, /audio clock/);
  await page.close();
});
