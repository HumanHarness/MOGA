// One memory pool for the work of a MOGA process (ops/memory-pool.ts): jobs at once share it instead of each counting on all
// of it, it follows the cap, and what a job took goes back once.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { holdMemory, poolState } from '../ops/memory-lease.ts';
import { setMemoryCap } from '../ops/memory.ts';

const BUDGET = 1.5 + 2; // a 2 GiB pool: 1.5 GiB of every budget stays with the Studio

test('two jobs at once share the pool, and a smaller cap leaves less of it', () => {
  setMemoryCap(BUDGET);
  try {
    const a = holdMemory(1.25);
    assert.ok(a);
    assert.equal(holdMemory(1.25), undefined);
    const b = holdMemory(0.5);
    assert.ok(b);
    a();
    a(); // once only
    assert.equal(poolState().held, 0.5);
    setMemoryCap(BUDGET - 1);
    assert.equal(holdMemory(1.25), undefined);
    b();
    assert.equal(poolState().held, 0);
  } finally {
    setMemoryCap(0);
  }
});

test('a borrowing that does not fit asks lower classes to give back, and a now borrowing opens from its reserve', async () => {
  setMemoryCap(BUDGET);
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
