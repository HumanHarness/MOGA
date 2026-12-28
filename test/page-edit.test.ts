// What the web preview keeps of an <Html> page follows the page's own files (runtime/engine-serve.ts with
// engine-bake.ts, engine-page-bake.ts and engine-page-frames.ts): a page edited in place, wherever it is in the
// project, is never shown from a frame baked before; a page this browser cannot draw is loaded once, not for every
// frame, and tried again once its files change. The engine and the page's drawer are stand-ins; the hashes are real.
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import { bakedStamp } from '../ops/engine-baked.ts';
import { pageFolderHash } from '../ops/page-frames.ts';
import { pageFolder } from '../runtime/engine-page-frames.ts';
import type { PageWanted } from '../runtime/engine-pages.ts';
import { type PlayEvent, serveEngine } from '../runtime/engine-serve.ts';

const wasm = 'export default function init(){};export const createEngine=()=>globalThis.testEngine(); export const pageShim=()=>""';
registerHooks({
  resolve: (name, context, next) =>
    name === '/engine/pkg/moga_gpu.js' ? { url: 'data:text/javascript,' + encodeURIComponent(wasm), shortCircuit: true } : next(name, context),
});
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const rate = { num: 10, den: 1 };
type Bitmap = ImageBitmap & { text: string };

/** A project with one page, `src`, shown on every frame, and the preview on it. */
/** `film`: an export instead, with no canvas, whose drawer reads the page once and does not say from which folder. */
async function preview(t: TestContext, src: string, frames: number, draws = true, film = false) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-page-edit-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, src);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const write = (text: string) => fs.writeFileSync(file, text);
  write('old');
  const stub = (obj: object, key: string, value: unknown) => {
    const was = Object.getOwnPropertyDescriptor(obj, key);
    Object.defineProperty(obj, key, { configurable: true, value });
    t.after(() => (was ? Object.defineProperty(obj, key, was) : Reflect.deleteProperty(obj, key)));
  };
  const baked = new Map<string, Uint8Array>();
  // a drawn page's pixels are its text
  stub(
    globalThis,
    'OffscreenCanvas',
    class {
      text = '';
      getContext() {
        return { drawImage: (b: Bitmap) => (this.text = b.text), getImageData: () => ({ data: new TextEncoder().encode(this.text) }) };
      }
    },
  );
  stub(navigator, 'gpu', {});
  stub(globalThis, 'location', new URL('http://localhost/'));
  stub(globalThis, 'fetch', async (input: string | URL, init?: RequestInit) => {
    const u = new URL(String(input));
    if (u.pathname === '/api/baked-stamp') return Response.json({ stamp: bakedStamp(dir) });
    if (u.pathname === '/api/page-folder') return Response.json({ hash: await pageFolderHash(dir, u.searchParams.get('src')!) });
    if (u.pathname === '/api/baked-kept') return Response.json({ kept: [] });
    if (init?.method === 'PUT') {
      baked.set(u.pathname, new Uint8Array(init.body as Uint8Array));
      return new Response(null, { status: 204 });
    }
    const f = baked.get(u.pathname);
    return f ? new Response(f as BufferSource) : new Response(null, { status: 404 });
  });
  let folder: string | null = null,
    held: { frame: number; text: string } | null = null;
  const shown: string[] = [];
  const page = (frame: number) => ({
    key: src + '#0',
    src,
    frame,
    fps: 10,
    width: 1,
    height: 1,
    ...(folder ? { folder, names: [frame.toString(16).padStart(4, '0') + folder.slice(4)] } : { names: [] }),
    owed: held?.frame !== frame,
  });
  stub(globalThis, 'testEngine', () => ({
    handle(msg: string, bytes?: Uint8Array) {
      const q = JSON.parse(msg);
      const frame = q.at?.frame as number;
      const say = (a: unknown, b?: Uint8Array) => ({ json: JSON.stringify(a), bytes: b });
      if (q.op === 'meta') return say({ frames, rate, width: 1, height: 1 });
      if (q.op === 'pageFolders') {
        const now = q.folders[src] as string | null;
        if (!now || (folder && folder !== now)) held = null;
        folder = now;
      }
      if (q.op === 'key')
        return folder ? say({ key: frame.toString(16).padStart(4, '0') + folder.slice(4), pages: { [src]: folder } }) : say({ unhashed: [src] });
      if (q.op === 'draw') return say({ pages: frame < starts.at ? [] : [page(frame)] });
      if (q.op === 'pixels' || q.op === 'planes') return say({ width: 1, pages: [page(frame)] }, new TextEncoder().encode(held?.text ?? 'none'));
      if (q.op === 'encode' || q.op === 'encodePage') return say({}, bytes);
      if (q.op === 'outsideKept') held = { frame: q.frame, text: new TextDecoder().decode(bytes) };
      if (q.op === 'show') shown.push(new TextDecoder().decode(bytes));
      if (q.op === 'pageBake') return say(folder ? { pages: Array.from({ length: q.count }, (_, i) => page(frame + i)) } : { pages: [], unhashed: [src] });
      return say({});
    },
    handPage(_key: string, frame: number, b: Bitmap) {
      held = { frame, text: b.text };
    },
  }));
  /** The first frame the page is on. */
  const starts = { at: 0 };
  let loads = 0;
  /** While set, the page's file holds this just as the page is read, and what it held before again after. */
  const swap = { to: '' };
  const seen: string[] = [];
  /** Files the page is drawn without, and what the preview says of its pages. */
  const without: string[] = [];
  const said: PlayEvent[] = [];
  /** While set, every page drawn ends with this error, a moment after it was asked for. */
  const ends = { with: '' };
  /** An export's page, open until the next export. */
  let open: { text: string } | null = null;
  const server = await serveEngine(
    film ? undefined : ({} as HTMLCanvasElement),
    (e) => void ((e.moga === 'unplayable' || e.moga === 'playable') && said.push(e)),
    { pages: 'canvas' },
    async (pages: PageWanted[]) => {
      if (film) {
        if (!open) {
          loads++;
          open = { text: fs.readFileSync(file, 'utf8') };
        }
        const { text } = open;
        return { drawn: pages.map(({ key, frame }) => ({ key, frame, bitmap: { text, width: 1, height: 1, close() {} } as Bitmap })), errors: [] };
      }
      loads += pages.length;
      if (ends.with) {
        const error = ends.with;
        await sleep(20);
        return { drawn: [], errors: pages.map(({ key }) => ({ key, error })) };
      }
      const kept = swap.to ? fs.readFileSync(file, 'utf8') : '';
      if (swap.to) write(swap.to);
      const hash = await pageFolder(src, 'http://localhost/', true);
      const text = fs.readFileSync(file, 'utf8');
      if (swap.to) write(kept);
      if (!draws && text === 'old') return { drawn: [], errors: pages.map(({ key }) => ({ key, error: 'page capture unsupported' })) };
      seen.push(text);
      // slower than a frame: playing, every page comes late, which makes its second heavy
      if (pages[0]!.frame) await sleep(1);
      return {
        drawn: pages.map(({ key, frame }) => ({
          key,
          frame,
          folder: hash,
          bitmap: { text, width: 1, height: 1, close() {} } as Bitmap,
          ...(without.length ? { missing: [...without] } : {}),
        })),
        errors: [],
      };
    },
  );
  t.after(() => server.ask({ op: 'load' }));
  const still = (frame: number) => server.ask({ op: 'draw', at: { frame, rate } });
  /** Every frame read back, as an export reads them; `each` runs before each. */
  const whole = async (each: (frame: number) => unknown = () => {}) => {
    open = null;
    await server.ask({ op: 'load' });
    const out: string[] = [];
    for (let frame = 0; frame < frames; frame++) {
      await each(frame);
      out.push(new TextDecoder().decode((await server.ask({ op: 'planes', at: { frame, rate } })).bytes));
    }
    await sleep(100);
    return out;
  };
  const beside = (text: string) => fs.writeFileSync(path.join(path.dirname(file), 'beside.css'), text);
  /** The folder as its frames are named by it: this browser's own (runtime/engine-page-frames.ts). */
  const hash = () => pageFolder(src, 'http://localhost/', true);
  return { server, still, write, beside, hash, film: whole, baked, shown, seen, swap, without, said, ends, starts, loads: () => loads };
}

for (const src of ['pages/card.html', 'packages/@you/cards/pages/card.html'])
  test(`a page edited in place is never shown from a frame baked before: ${src}`, async (t) => {
    const p = await preview(t, src, 10);
    const whole = () => [...p.baked].filter(([name]) => name.startsWith('/baked/engine/'));
    const playOnce = async () => {
      p.server.play(0, []);
      await sleep(1100);
    };
    await p.still(0);
    await playOnce();
    await sleep(900);
    const before = whole();
    assert.equal(before.length, 10, 'the heavy second is baked');
    await playOnce();
    assert.deepEqual([...new Set(p.shown)], ['old'], 'and played from its bake');

    // only the page changes: no load, no new source
    p.shown.length = 0;
    await sleep(5);
    p.write('new');
    await playOnce();
    assert.deepEqual(p.shown, [], 'no frame of the old page');
    await sleep(900);
    const after = whole().filter(([name]) => !before.some(([was]) => was === name));
    assert.equal(after.length, 10, 'every frame has another key');
    assert.deepEqual([...new Set(after.map(([, b]) => new TextDecoder().decode(b)))], ['new']);
    await playOnce();
    assert.deepEqual([...new Set(p.shown)], ['new']);
  });

test('a page this browser cannot draw is loaded once over 300 frames, and once more after an edit', async (t) => {
  const p = await preview(t, 'pages/plain.html', 300, false);
  await p.still(0);
  await sleep(700);
  assert.equal(p.loads(), 1, 'at rest');
  for (const f of [40, 41, 42, 150]) await p.still(f);
  await sleep(700);
  p.server.play(0, []);
  await sleep(300);
  p.server.pause();
  await sleep(900);
  assert.equal(p.loads(), 1, 'after seeks, a play and a pause');

  // its files change to a page that can be drawn: the frame on screen gets it with no load of the document
  p.write('can be drawn');
  await p.still(7);
  await sleep(600);
  assert.ok(p.loads() > 1);
  assert.equal(p.seen[0], 'can be drawn');
});

test('a page this browser cannot draw is said when it is on screen, also when a bake at rest found it out', async (t) => {
  const p = await preview(t, 'pages/plain.html', 30, false);
  p.starts.at = 10;
  await p.still(0);
  await sleep(700);
  assert.equal(p.loads(), 1, 'the bake tried it');
  assert.equal(p.said.length, 0, 'and it is not on screen yet');
  for (const frame of [12, 13]) await p.still(frame);
  p.server.play(0, []);
  await sleep(1500);
  p.server.pause();
  assert.deepEqual(
    p.said.map((e) => 'error' in e && e.error),
    ['page capture unsupported'],
    'once',
  );
});

test('a page swapped while its frame is baked, then put back, leaves nothing kept of the other', async (t) => {
  const p = await preview(t, 'pages/card.html', 10);
  const texts = () => new Set([...p.baked.values()].map((b) => new TextDecoder().decode(b)));
  await p.still(0);
  p.server.play(0, []);
  await sleep(1100);
  p.swap.to = 'mid';
  await sleep(1500);
  assert.ok(p.seen.includes('mid'), 'the other page was drawn');
  assert.ok(!texts().has('mid'), 'and not kept');
  // the files hold still again: the page they are is baked
  p.swap.to = '';
  await p.still(1);
  await sleep(1500);
  assert.deepEqual([...texts()], ['old']);
  assert.ok([...p.baked.keys()].some((name) => name.startsWith('/baked/pages/')));
  assert.ok([...p.baked.keys()].some((name) => name.startsWith('/baked/engine/')));
});

for (const wait of [0, 30])
  for (const what of ['the page', 'a file beside it'])
    test(`an export shows a page as it was when it began, ${what} edited on the way, a frame every ${wait} ms`, async (t) => {
      const p = await preview(t, 'pages/card.html', 30, true, true);
      const was = (await p.hash())!;
      const frames = await p.film(async (frame) => {
        await sleep(wait);
        if (frame === 10) (what === 'the page' ? p.write : p.beside)('new');
      });
      assert.deepEqual(frames, Array(30).fill('old'), 'one picture of the page from beginning to end');
      const now = (await p.hash())!;
      assert.notEqual(now, was);
      const under = (hash: string) => [...p.baked].filter(([name]) => name.includes(hash.slice(4))).map(([, b]) => new TextDecoder().decode(b));
      assert.deepEqual(under(now), [], 'no frame is kept as the page it became');
      assert.ok(under(was).every((text) => text === 'old'));
      if (wait) assert.ok(under(was).length > 0, 'those before the edit are kept');

      const next = what === 'the page' ? 'new' : 'old';
      assert.deepEqual(await p.film(() => sleep(wait)), Array(30).fill(next), 'the next export is of the page as it is now');
      assert.ok(under(now).length > 0 && under(now).every((text) => text === next));
      assert.equal(p.loads(), 2);
    });

test('the preview says which file a page is drawn without, once while its composition is open, and keeps no such frame', async (t) => {
  const p = await preview(t, 'pages/card.html', 10);
  p.without.push('pages/gone.png', 'pages/gone.css');
  for (const frame of [0, 1, 2]) await p.still(frame);
  p.server.play(0, []);
  await sleep(2000);
  const names = () => p.said.map((e) => 'missing' in e && e.missing);
  const both = ['pages/gone.png', 'pages/gone.css'];
  assert.deepEqual(names(), [both], 'both in one notice, as a second one would take its place');
  assert.equal(p.baked.size, 0, 'a frame drawn without a file is not kept');
  // an edit loads the same composition again; opening another, then this one, is a new look at it
  for (const [entry, frame, times] of [
    ['a.tsx', 3, 2],
    ['a.tsx', 4, 2],
    ['b.tsx', 5, 3],
  ] as const) {
    await p.server.ask({ op: 'load', entry });
    await p.still(frame);
    await sleep(600);
    assert.deepEqual(names(), Array(times).fill(both), entry);
  }
});

test('a page let go while it is drawn is not said to have failed, and one that fails is', async (t) => {
  const p = await preview(t, 'pages/card.html', 10);
  // another load, as the Studio's second one while it opens a project, lets the first one's page go
  p.ends.with = 'page unavailable';
  await p.still(0);
  await p.server.ask({ op: 'load' });
  await sleep(100);
  // or a frame asked for meanwhile does, with the document as it was
  p.ends.with = 'closed';
  await p.still(1);
  await sleep(100);
  assert.equal(p.said.length, 0, JSON.stringify(p.said));
  p.ends.with = 'its script threw';
  await p.still(2);
  await sleep(100);
  assert.deepEqual(
    p.said.map((e) => e.moga === 'unplayable' && e.error),
    ['its script threw'],
  );
});

test('a page said to have failed is said to be drawn once a later load draws it, and one that fails again is not', async (t) => {
  const p = await preview(t, 'pages/card.html', 10);
  const load = (entry = 'a.tsx') => p.server.ask({ op: 'load', entry });
  const said = () => p.said.map((e) => (e.moga === 'unplayable' ? e.error : e.moga));
  await load();
  p.ends.with = 'its script threw';
  await p.still(0);
  await sleep(100);
  // an edit loads it again, and it still fails: neither said again nor said to be drawn
  await load();
  await p.still(1);
  await sleep(100);
  assert.deepEqual(said(), ['its script threw']);
  p.ends.with = '';
  await load();
  await p.still(2);
  await sleep(100);
  assert.deepEqual(said(), ['its script threw', 'playable']);
  // from now on it is a page like any other: drawn is no news, and a failure is
  await load();
  await p.still(3);
  await sleep(100);
  p.ends.with = 'its script threw';
  p.write('new');
  await load();
  await p.still(4);
  await sleep(100);
  assert.deepEqual(said(), ['its script threw', 'playable', 'its script threw']);
});
