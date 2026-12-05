// Baked frames (ops/bake.ts, runtime/baked.ts): a frame the preview shows baked is the frame it paints live, pixel for
// pixel, at a desktop's pixel ratio and an iPad's; an edit leaves baked only the frames it did not change; a pick reads
// the live layout under a baked picture. Driven the way the Studio drives its stage (a frame in a page, the load and
// frame messages). Needs Chromium, so it runs in local `pnpm check` (render tests), not on GitHub.
import { after } from 'node:test';
import { test } from './slow-test.ts';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { chromium, type Page } from 'playwright';
import { createContext } from '../ops/context.ts';
import { listen } from '../ops/stage-server.ts';
import { createHandler } from '../server/http.ts';
import { bakerOf, decodePng } from '../ops/bake.ts';
import { tmpProject } from './helpers.ts';

const dir = tmpProject('sample');
const ctx = createContext(dir);
const server = await listen(createHandler(ctx.project, { ctx }), 0);
const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
const baker = bakerOf(ctx.project, ctx.renderer);
const browser = await chromium.launch();
after(async () => {
  await browser.close();
  await ctx.renderer.close();
  server.close();
});

type Answer = { type: string; runs?: [number, number][]; layers?: unknown[] };
/** A page with the stage in a frame `width` CSS pixels wide, as the preview hosts it. */
async function preview(width: number, dpr: number): Promise<Page> {
  const page = await browser.newPage({ viewport: { width: width + 40, height: 800 }, deviceScaleFactor: dpr });
  await page.goto(`${base}/host`);
  await page.evaluate((width) => {
    const w = window as unknown as { answers: Answer[]; send(m: object): void };
    w.answers = [];
    const f = document.createElement('iframe');
    f.id = 'stage';
    f.style.cssText = `width:${width}px;height:${Math.ceil((width * 9) / 16)}px;border:0;display:block`;
    f.src = '/runtime/stage.html';
    addEventListener('message', (e) => e.source === f.contentWindow && w.answers.push(JSON.parse(e.data)));
    w.send = (m) => f.contentWindow!.postMessage(JSON.stringify(m), '*');
    document.body.style.margin = '0';
    document.body.appendChild(f);
  }, width);
  await page.waitForFunction(() => (window as unknown as { answers: Answer[] }).answers.some((m) => m.type === 'hello'));
  return page;
}
const send = (p: Page, m: object) => p.evaluate((m) => (window as unknown as { send(m: object): void }).send(m), m);
const answer = (p: Page, type: string, after = 0) =>
  p
    .waitForFunction(([type, after]) => (window as unknown as { answers: Answer[] }).answers.slice(after as number).find((m) => m.type === type), [
      type,
      after,
    ] as const)
    .then((h) => h.jsonValue() as Promise<Answer>);
const count = (p: Page) => p.evaluate(() => (window as unknown as { answers: Answer[] }).answers.length);
async function load(p: Page, composition = 'promo') {
  const n = await count(p);
  await send(p, { type: 'load', composition, seq: 1 });
  await answer(p, 'loaded', n);
  return answer(p, 'baked', n);
}
const stage = (p: Page) => p.frame({ url: /stage\.html/ })!;
/** Shows frame t and waits until it is on screen: baked (the picture over the stage) or painted live. */
async function frame(p: Page, t: number, baked: boolean) {
  await send(p, { type: 'frame', t });
  await stage(p).waitForFunction(
    (baked) => {
      const c = document.getElementById('baked');
      return baked ? !!c && c.style.display !== 'none' : !c || c.style.display === 'none';
    },
    baked,
    { timeout: 20_000 },
  );
  await p.waitForTimeout(400);
  return decodePng(await p.locator('#stage').screenshot());
}
/** Times of frames that can be baked (no video clip shows), spread over a stretch of the film (default its first ten seconds). */
const bakeable = async (width: number, dpr: number, n: number, composition = 'promo', from = 0, to = 10) => {
  const { keys, fps } = await baker.keysFor({ composition }, undefined, { width, dpr });
  const ok = keys.map((k, f) => (k && f >= from * fps && f < to * fps ? f : -1)).filter((f) => f >= 0);
  return Array.from({ length: n }, (_, i) => ok[Math.floor(((i + 0.5) * ok.length) / n)] / fps);
};
const same = (a: { rgba: Uint8Array }, b: { rgba: Uint8Array }) =>
  a.rgba.length === b.rgba.length && Buffer.compare(Buffer.from(a.rgba), Buffer.from(b.rgba)) === 0;

for (const [composition, width, dpr, from, to, label] of [
  ['promo', 640, 1, 0, 10, 'a desktop'],
  ['promo', 480, 2, 0, 10, "an iPad's pixel ratio"],
  // the main film's camera push through three nested compositions: a lens, depth of field and motion blur
  ['moga-promo', 640, 1, 10, 13, 'a camera push in depth'],
] as const)
  test(`a baked frame is the frame painted live, pixel for pixel, at ${label}`, async () => {
    const p = await preview(width, dpr);
    await load(p, composition);
    const times = await bakeable(width, dpr, 4, composition, from, to);
    const { fps } = await baker.keysFor({ composition }, undefined, { width, dpr });
    const live: ReturnType<typeof decodePng>[] = [];
    for (const t of times) live.push(await frame(p, t, false));
    for (const t of times) await baker.bake({ composition }, { from: Math.round(t * fps), to: Math.round(t * fps) + 1, view: { width, dpr } });
    // the bake made frames of this view: the stage hears of them
    const n = await count(p);
    await send(p, { type: 'baked' });
    const said = await answer(p, 'baked', n);
    for (const t of times)
      assert.ok(
        said.runs!.some(([a, b]) => a <= t * fps && b > t * fps),
        `${t} s in ${JSON.stringify(said.runs)}`,
      );
    for (const [k, t] of times.entries()) {
      const shot = await frame(p, t, true);
      assert.ok(same(shot, live[k]), `frame at ${t} s: the baked picture differs from the live paint`);
    }
    await p.close();
  });

test('an edit leaves baked only the frames it did not change, and the stage paints the rest live', async () => {
  const width = 400,
    fps = 30;
  await baker.bake({ composition: 'promo' }, { from: 0, to: 6 * fps, view: { width, dpr: 1 }, max: 2000 });
  const p = await preview(width, 1);
  const before = await baker.keysFor({ composition: 'promo' }, undefined, { width, dpr: 1 });
  assert.ok(baker.baked(before.keys).filter(Boolean).length > 100);
  // one element's words change: a text shown for a stretch of the film
  const file = path.join(dir, 'compositions/promo.json');
  const doc = JSON.parse(fs.readFileSync(file, 'utf8'));
  // a text that first shows after the stretch baked
  const c = ctx.project.compiled({ composition: 'promo' });
  const text = c.groups.flatMap((g) => g.layers).find((l) => l.type === 'text' && l.start > 7)!.id;
  const edit = (els: { id: string; props?: { text?: string }; elements?: unknown[] }[]): void =>
    els.forEach((e) => (e.id === text ? (e.props!.text += '!') : e.elements && edit(e.elements as typeof els)));
  edit(doc.elements);
  fs.writeFileSync(file, JSON.stringify(doc));
  const after = await baker.keysFor({ composition: 'promo' }, undefined, { width, dpr: 1 });
  const stays = baker.baked(after.keys);
  const changed = after.keys.map((k, n) => k !== before.keys[n]);
  assert.ok(changed.some(Boolean) && changed.some((c) => !c), 'some frames change, some do not');
  assert.deepEqual(
    stays.map((b, n) => b && changed[n]),
    stays.map(() => false),
    'no changed frame is baked',
  );
  assert.ok(stays.filter(Boolean).length > 0, 'the frames it did not change stay baked');
  // the stage shows a changed frame live and an unchanged one baked
  const said = await load(p);
  const unchanged = stays.findIndex(Boolean),
    hit = changed.findIndex(Boolean);
  assert.ok(!said.runs!.some(([a, b]) => hit >= a && hit < b));
  await frame(p, unchanged / fps, true);
  await frame(p, hit / fps, false);
  await p.close();
});

test('a pick under a baked frame reads the layout of that frame', async () => {
  const width = 640,
    t = (await bakeable(width, 1, 3))[2];
  await baker.bake({ composition: 'promo' }, { from: Math.round(t * 30), to: Math.round(t * 30) + 1, view: { width, dpr: 1 } });
  const pickAt = async (p: Page) => {
    const n = await count(p);
    await send(p, { type: 'pick', x: 960, y: 540 });
    return (await answer(p, 'pick', n)).layers;
  };
  // laid out at 0 s on loading, then frame t shown baked: the pick is t's, as on a stage that bakes nothing
  const p = await preview(width, 1);
  await load(p);
  await frame(p, t, true);
  const plain = await preview(width, 1);
  await stage(plain).evaluate(() => ((window as { MOGA_BAKING?: boolean }).MOGA_BAKING = true));
  await load(plain);
  await frame(plain, t, false);
  const want = await pickAt(plain);
  assert.ok(want!.length > 0);
  assert.deepEqual(await pickAt(p), want);
  await p.close();
  await plain.close();
});

test('a preview in another browser build gets no baked frames: they would not be its pixels', async () => {
  const k = await baker.keysFor({ composition: 'promo' }, undefined, { width: 640, dpr: 1, browser: 'Chromium/1.0.0.0' });
  assert.ok(k.keys.length > 0 && k.keys.every((x) => x === null));
  const r = await baker.bake({ composition: 'promo' }, { from: 0, to: 30, view: { width: 640, dpr: 1, browser: 'Chromium/1.0.0.0' } });
  assert.equal(r.baked, 0);
});
