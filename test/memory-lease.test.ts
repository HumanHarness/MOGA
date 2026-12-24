// One memory pool for what draws in a MOGA process (ops/memory-lease.ts): one emergency first page keeps work moving, more only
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
  assert.equal(b.n, 1); // the emergency grant
  assert.throws(() => holdPages('page', 3, BUDGET), { code: 'media/memory' });
  b.release();
  const c = holdPages('page', 3, BUDGET);
  assert.equal(c.n, 1);
  assert.equal(c.emergency, true);
  a.release();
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

test('an emergency waiter can cancel, time out or retry without retaining a grant', { timeout: 15000 }, async () => {
  const dir = path.join(home(), 'memory');
  const first = holdPages('page', 1, 1.5);
  const waiting = () => Effect.scoped(leasePages('stage', 2, 1.5));
  try {
    const cancelled = Effect.runFork(waiting());
    await new Promise((r) => setTimeout(r, 30));
    await Effect.runPromise(Fiber.interrupt(cancelled));
    await assert.rejects(Effect.runPromise(waiting()), { code: 'media/memory' });
    assert.equal(fs.readdirSync(dir).filter((f) => f.endsWith('.claim')).length, 1);
    const next = Effect.runPromise(waiting());
    setTimeout(first.release, 50);
    assert.equal(await next, 1);
  } finally {
    first.release();
  }
  assert.deepEqual(fs.readdirSync(dir), []);
});

test('seed 2358: concurrent first pages never multiply the emergency allowance', () => {
  let seed = 2358;
  const next = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0);
  const dir = path.join(home(), 'memory');
  const live: ReturnType<typeof holdPages>[] = [];
  const seen = new Set<string>();
  try {
    for (let i = 0; i < 128; i++) {
      if (live.length && next() % 3 === 0) {
        const [lease] = live.splice(next() % live.length, 1);
        lease!.release();
        lease!.release();
        seen.add('cancel');
      } else {
        const kind = next() % 2 ? 'page' : 'stage';
        try {
          const lease = holdPages(kind, 3, 4);
          live.push(lease);
          seen.add(lease.emergency ? 'emergency' : 'regular');
          if (lease.emergency) assert.equal(lease.n, 1);
        } catch (e) {
          assert.equal((e as { code: string }).code, 'media/memory');
          seen.add('refuse');
        }
      }
      const claims = fs.readdirSync(dir).filter((n) => n.endsWith('.claim'));
      const forced = claims.filter((n) => n.includes('.f-'));
      assert.ok(forced.length <= 1);
      assert.equal(forced.length, live.filter((l) => l.emergency).length);
      assert.ok(claims.filter((n) => !n.includes('.f-')).reduce((a, n) => a + Number(n.split('.')[1]), 0) <= 2560);
    }
    assert.equal(seen.size, 4);
  } finally {
    for (const lease of live) lease.release();
  }
  assert.deepEqual(fs.readdirSync(dir), []);
});

test('a queued video gives the encoder back before sleeping and starts only after release', { timeout: 15000 }, async (t) => {
  const { encoderR } = await import('../ops/render-encoder.ts');
  setMemoryCap(3.25);
  t.after(() => setMemoryCap(0));
  const occupied = holdPages('stage', 1, 1.5);
  const dir = path.join(home(), 'memory');
  const out = path.join(home(), 'retry.mp4');
  const render = () => Effect.scoped(Effect.map(encoderR(out, 24, true, undefined, { size: { w: 320, h: 180 } }), (ff) => ff.pid));
  try {
    const cancel = Effect.runFork(render());
    await new Promise((r) => setTimeout(r, 150));
    assert.equal(fs.readdirSync(dir).filter((n) => n.endsWith('.claim')).length, 1);
    await Effect.runPromise(Fiber.interrupt(cancel));
    assert.ok(!fs.existsSync(out));
    const retry = Effect.runPromise(render());
    setTimeout(occupied.release, 150);
    assert.ok(await retry);
  } finally {
    occupied.release();
  }
  assert.deepEqual(fs.readdirSync(dir), []);
});
