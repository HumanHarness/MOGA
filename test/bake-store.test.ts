// out/baked/ through its store (ops/bake-store.ts): a second is published only whole, a failed or stopped bake leaves no
// temporary file, and bakes and prunes running at once leave an index that names exactly what is on disk.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { bakeBudget, bakeStore, BUDGET, TAB_BUDGET } from '../ops/bake-store.ts';

const folder = () => fs.mkdtempSync(path.join(os.tmpdir(), 'bake-store-'));

test('a second is published under its key only once its bake succeeds; a failed one leaves nothing behind', async () => {
  const store = bakeStore(folder());
  assert.equal(await store.write('a', async (tmp) => (fs.writeFileSync(tmp, 'x'), true)), true);
  assert.equal(await store.write('b', async (tmp) => (fs.writeFileSync(tmp, 'x'), false)), false);
  await assert.rejects(
    store.write('c', async (tmp) => (fs.writeFileSync(tmp, 'x'), Promise.reject(new Error('stopped')))),
    /stopped/,
  );
  assert.deepEqual(fs.readdirSync(store.dir).sort(), ['a.mp4']);
  assert.deepEqual([...(await store.published())], ['a']);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(store.dir, 'index.json'), 'utf8')), { version: 3, segments: ['a'] });
  assert.equal(await store.keep('a'), true);
  assert.equal(await store.keep('b'), false);
});

test('bakes and prunes running at once leave an index naming exactly the seconds on disk, and the touched kept', async () => {
  const dir = folder();
  for (const k of ['old1', 'old2', 'old3']) fs.writeFileSync(path.join(dir, `${k}.mp4`), Buffer.alloc(100));
  const past = new Date(Date.now() - 60_000);
  for (const k of ['old1', 'old2', 'old3']) fs.utimesSync(path.join(dir, `${k}.mp4`), past, past);
  const touched = new Set<string>();
  // several bakes of the same folder (capture views, a Studio and an agent): each its own store, one permit
  await Promise.all(
    ['n1', 'n2', 'n3', 'n4'].map(async (k, i) => {
      const store = bakeStore(dir);
      await store.write(k, async (tmp) => {
        fs.writeFileSync(tmp, Buffer.alloc(100));
        await new Promise((ok) => setTimeout(ok, 5 * i));
        return true;
      });
      touched.add(`${k}.mp4`);
      await store.settle(new Set(touched), 450);
    }),
  );
  const onDisk = fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.mp4'))
    .map((f) => f.slice(0, -4))
    .sort();
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, 'index.json'), 'utf8')).segments, onDisk);
  for (const k of ['n1', 'n2', 'n3', 'n4']) assert.ok(onDisk.includes(k), k);
  assert.ok(onDisk.length <= 4, onDisk.join());
});

test('the disk cap is the Studio setting, else 2 GiB, and never past 1 GiB in a browser tab', () => {
  assert.equal(bakeBudget(undefined), BUDGET);
  assert.equal(bakeBudget(5), 5 * 2 ** 30);
  assert.equal(bakeBudget(5, true), TAB_BUDGET);
  assert.equal(bakeBudget(0.5, true), 0.5 * 2 ** 30);
});
