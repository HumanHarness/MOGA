// The tab's AsyncLocalStorage (web/src/node/async_hooks.ts): a store holds until what `run` returned settles, so the
// project lock is found held by an operation run inside a change after an await (ops/history.ts exclusive).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AsyncLocalStorage } from '../web/src/node/async_hooks.ts';

const tick = () => new Promise((ok) => setTimeout(ok, 1));

test('a store is seen after an await inside its run, and gone once the run settles', async () => {
  const als = new AsyncLocalStorage<string>();
  assert.equal(als.getStore(), undefined);
  const seen: (string | undefined)[] = [];
  await als.run('a', async () => {
    await tick();
    seen.push(als.getStore());
    await als.run('b', async () => {
      await tick();
      seen.push(als.getStore());
    });
    seen.push(als.getStore());
  });
  assert.deepEqual(seen, ['a', 'b', 'a']);
  assert.equal(als.getStore(), undefined);
});

test('a synchronous run, a throw and a rejection each leave the store as it was', async () => {
  const als = new AsyncLocalStorage<number>();
  assert.equal(
    als.run(1, () => als.getStore()),
    1,
  );
  assert.throws(() =>
    als.run(2, () => {
      throw new Error('x');
    }),
  );
  await assert.rejects(als.run(3, async () => Promise.reject(new Error('y'))));
  await tick();
  assert.equal(als.getStore(), undefined);
});

test('runs that end out of order each leave only their own store', async () => {
  const als = new AsyncLocalStorage<string>();
  let endA!: () => void;
  const a = als.run('a', () => new Promise<void>((ok) => (endA = ok)));
  const b = als.run('b', () => tick());
  endA();
  await a;
  assert.equal(als.getStore(), 'b');
  await b;
  await tick();
  assert.equal(als.getStore(), undefined);
});
