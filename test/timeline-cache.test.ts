import assert from 'node:assert/strict';
import { test } from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import { tmpProject } from './helpers.ts';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { BAKED_ENGINE } from '../ops/engine-baked.ts';
import { watchCache, spans, type CacheStrip } from '../studio/features/cache-strip.ts';

test('cached_frames follows final files through publication and eviction', async () => {
  const root = tmpProject(),
    ctx = createContext(root);
  const dir = path.join(root, BAKED_ENGINE);
  fs.mkdirSync(dir, { recursive: true });
  const name = 'a'.repeat(32) + '.rgba.z',
    file = path.join(dir, name);
  const read = (names = [name]) => registry.run('cached_frames', { names }, ctx);
  fs.writeFileSync(file + '.part', Buffer.alloc(100));
  assert.deepEqual(await read(), []);
  fs.renameSync(file + '.part', file);
  assert.deepEqual(await read(), [name]);
  fs.unlinkSync(file);
  assert.deepEqual(await read(), []);
  fs.mkdirSync(file);
  assert.deepEqual(await read(), []);
  await assert.rejects(read(Array(257).fill(name)));
});

test('seeded insert, evict, seek, zoom and scroll preserve exact half-open coverage', () => {
  let seed = 824;
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32;
  const held = new Set<number>();
  for (let i = 0; i < 1000; i++) {
    const f = Math.floor(random() * 256);
    if (random() < 0.5) held.add(f);
    else held.delete(f);
    const fps = 30000 / 1001,
      scale = 1 + random() * 1000,
      scroll = random() * 500,
      length = 255.5 / fps;
    const x = (t: number) => t * scale - scroll;
    const runs = spans(
      [...held].sort((a, b) => a - b),
      fps,
      length,
      x,
    );
    const seek = Math.floor(random() * 256);
    const point = x((seek + 0.25) / fps);
    assert.equal(
      runs.some((r) => r.left <= point && point < r.left + r.width),
      held.has(seek),
    );
    assert.ok(runs.every((r) => r.left + r.width <= x(length) + 1e-9));
  }
});

const batch = { seq: 1, from: 2, memory: [2], names: ['a', 'b'], fps: 30 };
test('paused checks see eviction, late completion and teardown release all work', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  let reads = 0;
  const seen: (CacheStrip | null)[] = [];
  const watch = watchCache(
    1,
    async () => (++reads === 1 ? ['a'] : []),
    (s) => seen.push(s),
  );
  watch.sample(batch);
  await Promise.resolve();
  await Promise.resolve();
  assert.deepEqual(seen.at(-1), { fps: 30, memory: [2], disk: [2] });
  t.mock.timers.tick(2000);
  await Promise.resolve();
  await Promise.resolve();
  assert.deepEqual(seen.at(-1), { fps: 30, memory: [2], disk: [] });
  watch.close();
  t.mock.timers.tick(20000);
  assert.equal(reads, 2);
  assert.equal(seen.at(-1), null);
});

// Exhaust every trace up to depth four against a reference state machine.
// A reply can publish only for the live request. A reset changes the media identity.
test('bounded model: load, replace media, stale event, reply out of order, evict and unmount', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const actions = ['load', 'replace', 'stale', 'first', 'last', 'evict', 'close'];
  for (let n = 0; n < actions.length ** 4; n++) {
    let code = n,
      closed = false,
      active = -1;
    const replies: { resolve: (names: string[]) => void; signal: AbortSignal }[] = [];
    const seen: (CacheStrip | null)[] = [];
    const watch = watchCache(
      1,
      (_, signal) => new Promise<string[]>((resolve) => replies.push({ resolve, signal })),
      (s) => seen.push(s),
    );
    let verified = false;
    let original = false;
    let expected: CacheStrip | null = null;
    for (let i = 0; i < 4; i++) {
      const action = actions[code % actions.length];
      code = Math.floor(code / actions.length);
      if (action === 'close') {
        watch.close();
        closed = true;
        active = -1;
        expected = null;
      } else if (action === 'first' || action === 'last') {
        const id = action === 'first' ? 0 : replies.length - 1;
        replies[id]?.resolve(['a', 'b']);
        await Promise.resolve();
        await Promise.resolve();
        if (id >= 0 && id === active && expected) {
          verified = original;
          expected = { ...expected, disk: verified ? [2, 3] : [] };
        }
      } else {
        const next = {
          ...batch,
          seq: action === 'stale' ? 0 : 1,
          memory: action === 'evict' ? [] : [2],
          names: action === 'replace' ? ['c', 'd'] : action === 'evict' ? [] : ['a', 'b'],
        };
        watch.sample(next);
        if (!closed && next.seq === 1) {
          active = next.names.length ? replies.length - 1 : -1;
          original = action === 'load';
          if (!original) verified = false;
          expected = { fps: 30, memory: next.memory, disk: original && verified ? [2, 3] : [] };
        }
      }
      assert.deepEqual(seen.at(-1) ?? null, expected);
      assert.equal(replies.filter((r) => !r.signal.aborted).length, active < 0 ? 0 : 1);
    }
    watch.close();
    assert.ok(replies.every((r) => r.signal.aborted));
  }
});
