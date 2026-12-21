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
