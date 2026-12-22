// `<Html>` elements baked whole while the preview rests (runtime/engine-page-bake.ts): nearest the playhead first,
// each page frame drawn once, under a key of its own, and kept by its export name; frames kept already are not drawn.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pageBaker, stretches } from '../runtime/engine-page-bake.ts';
import type { Answered, Ask } from '../runtime/engine-media.ts';
import type { PageWanted } from '../runtime/engine-pages.ts';

test('a bake goes from the playhead to the end, then back from it to the start', () => {
  assert.deepEqual(stretches(25, 50, 10), [
    [25, 10],
    [35, 10],
    [45, 5],
    [15, 10],
    [5, 10],
    [0, 5],
  ]);
  assert.deepEqual(stretches(0, 25, 10), [
    [0, 10],
    [10, 10],
    [20, 5],
  ]);
  assert.deepEqual(stretches(99, 20, 10), [
    [19, 1],
    [9, 10],
    [0, 9],
  ]);
});

const page = (frame: number): PageWanted => ({
  key: 'card/index.html#0',
  src: 'card/index.html',
  t: frame / 30,
  frame,
  fps: 30,
  css: [4, 4],
  scale: 1,
  width: 4,
  height: 4,
  names: [`n${frame}`],
  owed: true,
});

test('each page frame not kept is drawn once under a key of its own and kept by name; a busy preview holds it', async () => {
  const asks: Ask[] = [];
  let told = false;
  const ask = async (req: Ask): Promise<Answered> => {
    asks.push(req);
    if (req.op === 'meta') return { answer: { frames: 12 } };
    if (req.op === 'pageBake') {
      // the folder is hashed first; until then nothing is named
      if (!told) return { answer: { pages: [], unhashed: ['card/index.html'] } };
      const { at, count } = req as unknown as { at: { frame: number }; count: number };
      return { answer: { pages: Array.from({ length: count }, (_, i) => page(at.frame + i)), unhashed: [] } };
    }
    return { answer: {} };
  };
  const drawn: string[] = [];
  const baked: string[] = [];
  let busy = true;
  const b = pageBaker({
    ask,
    frames: {
      tell: async (srcs) => {
        assert.deepEqual(srcs, ['card/index.html']);
        told = true;
      },
      refresh: async () => false,
      refuses: () => false,
    },
    bake: async (p, name) => {
      drawn.push(`${p.key}@${p.frame}`);
      baked.push(name);
      return true;
    },
    keptOf: async (names) => names.filter((n) => n === 'n5'),
    busy: () => busy,
  });
  b.from(3, { num: 30, den: 1 });
  await new Promise((r) => setTimeout(r, 700));
  assert.equal(drawn.length, 0, 'nothing is drawn while the preview is busy');
  busy = false;
  for (let i = 0; i < 100 && baked.length < 11; i++) await new Promise((r) => setTimeout(r, 30));
  // from frame 3 to the end, then 0–2; frame 5 was kept already
  assert.deepEqual(baked, ['n3', 'n4', 'n6', 'n7', 'n8', 'n9', 'n10', 'n11', 'n0', 'n1', 'n2']);
  assert.ok(drawn.every((d) => d.startsWith('bake:card/index.html#0@')));
  // asked again from the same place, nothing already baked is drawn again
  b.from(3, { num: 30, den: 1 });
  await new Promise((r) => setTimeout(r, 700));
  assert.equal(baked.length, 11);
});

test('a composition without pages is not walked: the bake stops at its first answer', async () => {
  const asks: string[] = [];
  const b = pageBaker({
    ask: async (req: Ask): Promise<Answered> => {
      asks.push(req.op);
      if (req.op === 'meta') return { answer: { frames: 900 } };
      return { answer: { pages: [], unhashed: [], none: true } };
    },
    frames: { tell: async () => {}, refresh: async () => false, refuses: () => false },
    bake: async () => true,
    keptOf: async () => [],
    busy: () => false,
  });
  b.from(0, { num: 30, den: 1 });
  await new Promise((r) => setTimeout(r, 600));
  assert.deepEqual(asks, ['meta', 'pageBake']);
});

test('a superseded preview bake cannot mark the next generation complete', async () => {
  function deferred<T>() {
    let resolve!: (value: T) => void;
    const promise = new Promise<T>((r) => {
      resolve = r;
    });
    return { resolve, promise };
  }
  const start = deferred<AbortSignal>(),
    finish = deferred<boolean>(),
    resumed = deferred<void>();
  let draws = 0;
  const b = pageBaker({
    preview: true,
    busy: () => false,
    frames: { tell: async () => {}, refresh: async () => false, refuses: () => false },
    keptOf: async () => [],
    ask: async (req) => {
      if (req.op === 'meta') return { answer: { frames: 1 } };
      assert.equal(req.preview, true);
      return { answer: { pages: [page(0)] } };
    },
    bake: async (_, __, signal) => {
      if (++draws === 1) {
        start.resolve(signal);
        return finish.promise;
      }
      resumed.resolve();
      return true;
    },
  });
  const rate = { num: 30, den: 1 };
  b.from(0, rate);
  const signal = await start.promise;
  b.forget();
  assert.ok(signal.aborted);
  finish.resolve(true);
  b.from(0, rate);
  await resumed.promise;
  b.stop();
  assert.equal(draws, 2);
});
