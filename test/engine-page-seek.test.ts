import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import { setImmediate as turn } from 'node:timers/promises';
import { serveEngine } from '../runtime/engine-serve.ts';

// Keep the real page scheduling and replace the browser's Wasm module and page painter. The first
// page is deliberately late, as when the Studio seeks while its page server is starting.
test('a late page catches up with the last paused seek only', async (t) => {
  const wasm = 'export default function init(){};export const createEngine=()=>globalThis.testEngine(); export const pageShim=()=>""';
  const hooks = registerHooks({
    resolve(name, context, next) {
      return name === '/engine/pkg/moga_gpu.js' ? { url: 'data:text/javascript,' + encodeURIComponent(wasm), shortCircuit: true } : next(name, context);
    },
  });
  t.after(() => hooks.deregister());
  const stub = (obj: object, key: string, value: unknown) => {
    const old = Object.getOwnPropertyDescriptor(obj, key);
    Object.defineProperty(obj, key, { configurable: true, value });
    t.after(() => {
      if (old) Object.defineProperty(obj, key, old);
      else Reflect.deleteProperty(obj, key);
    });
  };
  stub(navigator, 'gpu', {});
  stub(globalThis, 'location', new URL('http://localhost/'));
  stub(globalThis, 'requestAnimationFrame', () => 1);
  let engine: object;
  stub(globalThis, 'testEngine', () => engine);
  const rate = { num: 30, den: 1 };
  const served: number[] = [];
  const files: number[] = [];
  const shown = new Set<number>();
  const name = (n: number) => n.toString(16).padStart(32, '0');
  // a project served beside others: all of its files, pages and caches are under its own address
  const root = 'http://localhost/p/p0123456789/';
  const asked: string[] = [];
  stub(globalThis, 'fetch', async (url: string, init?: RequestInit) => {
    asked.push(url);
    if (url.includes('/api/page-folder?')) return Response.json({ hash: name(42) });
    if (url.endsWith('/api/pages')) {
      const { pages } = JSON.parse(String(init?.body));
      served.push(pages[0].frame);
      const meta = new TextEncoder().encode(JSON.stringify({ pages: [{ ...pages[0], offset: 0, len: 4 }] }));
      const body = new Uint8Array(meta.length + 12);
      new DataView(body.buffer).setUint32(0, meta.length, true);
      new DataView(body.buffer).setUint32(4 + meta.length, 4, true);
      body.set(meta, 4);
      return new Response(body);
    }
    if (url.endsWith(name(2) + '.rgba.z')) return new Response(null, { status: 404 });
    return new Response(new Uint8Array([1]));
  });
  engine = {
    handle(msg: string) {
      const { op, at, frame } = JSON.parse(msg);
      if (op === 'meta') return { json: JSON.stringify({ frames: shown.size === 1 ? 120 : 0, rate }) };
      if (op === 'pageBake') return { json: JSON.stringify({ pages: [{ key: 'hud', frame: at.frame, width: 1, height: 1, names: [name(at.frame)] }] }) };
      if (op === 'draw') {
        const page = {
          key: 'hud',
          src: 'hud.html',
          frame: at.frame,
          names: at.frame === 1 && !shown.has(1) ? [] : [name(at.frame)],
          width: 1,
          height: 1,
          owed: !shown.has(at.frame),
        };
        return { json: JSON.stringify({ pages: at.frame === 1 ? [page] : [page, { ...page, key: 'ready', owed: false }] }) };
      }
      if (op === 'outsideKept') {
        files.push(frame);
        if (frame === 3) return { json: '{"miss":"damaged"}' };
        shown.add(frame);
      }
      if (op === 'outside') shown.add(frame);
      return { json: '{}' };
    },
  };
  const paused = await serveEngine(undefined, () => {}, { pages: 'server', root });
  for (const frame of [1, 2, 3, 4]) {
    await paused.ask({ op: 'draw', at: { frame, rate } });
    await turn();
    assert.ok(shown.has(frame));
    if (frame === 1) {
      paused.play(1, []);
      await turn();
      paused.pause();
      assert.deepEqual(served, [], 'opening a baked project and pressing play must not start CEF');
    }
  }
  assert.deepEqual(files, [1, 3, 4]);
  assert.deepEqual(
    asked.filter((url) => !url.startsWith(root)),
    [],
  );
  assert.deepEqual(served, [2, 3], 'only missing and damaged frames wake the server');
  async function scenario(seeks: number[], playback?: 'playing' | 'paused') {
    const asked: number[] = [],
      ready: number[] = [];
    const held = new Set<number>();
    let release!: () => void;
    const blocked = new Promise<void>((resolve) => (release = resolve));
    engine = {
      handle(msg: string) {
        const { op, at } = JSON.parse(msg);
        if (op === 'meta') return { json: JSON.stringify({ frames: 120, rate }) };
        if (op !== 'draw' || at.frame === 90) return { json: '{}' };
        const frame = at.frame as number;
        if (held.has(frame)) ready.push(frame);
        return { json: JSON.stringify({ pages: [{ key: 'hud', src: 'https://example.org/hud', frame, owed: !held.has(frame) }] }) };
      },
      handPage(_key: string, frame: number) {
        held.add(frame);
      },
    };
    const server = await serveEngine(
      undefined,
      () => {},
      { pages: 'canvas' },
      async ([page]) => {
        const { key, frame } = page!;
        asked.push(frame);
        await blocked;
        return { drawn: [{ key, frame, bitmap: {} as ImageBitmap }], errors: [] };
      },
    );
    for (const frame of [60, ...seeks]) await server.ask({ op: 'draw', at: { frame, rate } });
    if (playback) {
      server.play(0, []);
      await turn();
      if (playback === 'paused') server.pause();
    }
    release();
    await turn();
    server.pause();
    return { asked, ready };
  }
  assert.deepEqual(await scenario([30, 0]), { asked: [60, 0], ready: [0] });
  assert.deepEqual(await scenario([60]), { asked: [60], ready: [60] });
  assert.deepEqual(await scenario([90]), { asked: [60], ready: [] });
  assert.deepEqual(await scenario([], 'playing'), { asked: [60], ready: [] });
  assert.deepEqual(await scenario([], 'paused'), { asked: [60, 0], ready: [0] });
  let seed = 2333;
  for (let round = 0; round < 100; round++) {
    const seeks = Array.from({ length: 5 }, () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return (seed >>> 30) * 30;
    });
    const last = seeks.at(-1)!;
    assert.deepEqual(
      await scenario(seeks),
      {
        asked: last === 60 || last === 90 ? [60] : [60, last],
        ready: last === 90 ? [] : [last],
      },
      'seeks ' + seeks.join(','),
    );
  }
});
