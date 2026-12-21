// One memory pool for what draws in a MOGA process (ops/memory-lease.ts): a job always gets its first page, more only
// while the pool has their share, two jobs at once share the pool instead of each counting on all of it, and what a
// job took goes back when it ends, fails or is stopped.
import fs from 'node:fs';
import path from 'node:path';
import { home } from '../ops/projects.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Effect, Fiber } from 'effect';
import { holdMemory, holdPages, leasePages, poolState } from '../ops/memory-lease.ts';
import { setMemoryCap } from '../ops/memory.ts';

// 1.5 GiB of every budget stays with the Studio; a page takes 0.2 GiB, the first 0.95 with the engine; a view 1.25
const BUDGET = 1.5 + 2; // a 2 GiB pool

test('a job takes the pages the pool holds, and gives them back when it ends', () => {
  const a = holdPages('page', 10, BUDGET);
  // 0.95 for the first, then 0.2 each while 2 GiB lasts: 1 + 5
  assert.equal(a.n, 6);
  assert.equal(poolState().held, 2); // 1.95 GiB, to a tenth
  a.release();
  a.release(); // once only
  assert.equal(poolState().held, 0);
});

test('two jobs at once share the pool; the second still gets its first page when the pool is spent', () => {
  const a = holdPages('stage', 8, BUDGET);
  assert.equal(a.n, 1); // 1.25 GiB of 2: room for one stage
  const b = holdPages('stage', 8, BUDGET);
  assert.equal(b.n, 1); // nothing left, but every job goes on with one
  const c = holdPages('page', 3, BUDGET);
  assert.equal(c.n, 1); // a forced first page cannot authorize additional unbacked work
  a.release();
  b.release();
  c.release();
  assert.equal(poolState().held, 0);
  const again = holdPages('stage', 8, BUDGET);
  assert.equal(again.n, 1);
  again.release();
});

test('a stopped or failed job gives back what it took', async () => {
  const stopped = Effect.runFork(Effect.scoped(Effect.flatMap(leasePages('page', 4, BUDGET), () => Effect.never)));
  await new Promise((r) => setTimeout(r, 10));
  assert.ok(poolState().held > 0);
  await Effect.runPromise(Fiber.interrupt(stopped));
  assert.deepEqual(fs.readdirSync(path.join(home(), 'memory')), []);
  assert.equal(poolState().held, 0);
  await assert.rejects(Effect.runPromise(Effect.scoped(Effect.flatMap(leasePages('page', 4, BUDGET), () => Effect.fail(new Error('frame 3'))))), /frame 3/);
  assert.equal(poolState().held, 0);
});

test('the pool follows the budget: a smaller cap leaves fewer pages', () => {
  const big = holdPages('page', 10, 1.5 + 4);
  big.release();
  const small = holdPages('page', 10, 1.5 + 1);
  assert.equal(small.n, 1); // 1 GiB: the first page and its engine (0.95), no room for another 0.2
  small.release();
  assert.ok(big.n > small.n);
});

test('a borrowing that does not fit asks lower classes to give back, and a now borrowing opens from its reserve', async () => {
  setMemoryCap(BUDGET); // the pool holdMemory sizes from the budget: 2 GiB here
  try {
    const pool = poolState().pool;
    let asked = 0;
    let later: (() => void) | undefined;
    later = holdMemory(pool, {
      class: 'later',
      giveBack: () => {
        asked++;
        later!();
      },
    });
    assert.ok(later, 'the whole pool, for later');
    // an asked borrowing finds no room, and asks the later one to give back
    assert.equal(holdMemory(0.5, { class: 'asked' }), undefined);
    await new Promise((r) => setTimeout(r, 0));
    assert.equal(asked, 1);
    const job = holdMemory(0.5, { class: 'asked' });
    assert.ok(job, 'room once the later one gave back');
    // a borrowing of the same class is never asked to give back for another
    const fill = holdMemory(poolState().pool - poolState().held);
    assert.ok(fill);
    // a now borrowing past the pool takes from the small reserve, and no more
    const panel = holdMemory(0.2, { class: 'now' });
    assert.ok(panel, 'a panel under the hand opens');
    assert.equal(holdMemory(0.2, { class: 'now' }), undefined, 'past the reserve');
    panel!();
    panel!(); // once only
    fill!();
    job!();
    assert.equal(poolState().held, 0);
  } finally {
    setMemoryCap(0);
  }
});

test('a forced first page cannot borrow for extra pages from a half GiB remainder', () => {
  const first = holdPages('page', 3, 2);
  try {
    assert.equal(first.n, 1);
    assert.equal(poolState().held, 1);
  } finally {
    first.release();
  }
});
