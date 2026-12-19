// Transfers to and from the Hub run together and stop together (ops/cloud-parallel.ts): the first failure aborts the
// ones in flight, a cancel aborts every one, the byte budget holds, and a chunk upload retries only what is worth it.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Effect } from 'effect';
import { gate, hubTime, inParallel, Transient, withRetry } from '../ops/cloud-parallel.ts';

/** A transfer that takes `ms` unless its signal stops it first; says which way it ended. */
const transfer = (ms: number, ended: string[], name: string) => (signal: AbortSignal) =>
  new Promise<void>((ok, no) => {
    const t = setTimeout(() => (ended.push(`${name} done`), ok()), ms);
    signal.addEventListener('abort', () => (clearTimeout(t), ended.push(`${name} stopped`), no(new Error('aborted'))), { once: true });
  });

test('the first failure stops the transfers in flight and starts none after it, and is what is thrown', async () => {
  const ended: string[] = [];
  const started: number[] = [];
  const t0 = Date.now();
  await assert.rejects(
    inParallel([1, 2, 3, 4, 5], 3, async (x, signal) => {
      started.push(x);
      if (x === 2) {
        await new Promise((r) => setTimeout(r, 30));
        throw new Error('chunk 2 is broken');
      }
      await transfer(5_000, ended, String(x))(signal);
    }),
    /chunk 2 is broken/,
  );
  assert.ok(Date.now() - t0 < 1_000, 'waited for the transfers in flight');
  assert.deepEqual(started, [1, 2, 3]);
  assert.deepEqual(ended.sort(), ['1 stopped', '3 stopped']);
});

test('a cancel stops every transfer and says cancelled', async () => {
  const ended: string[] = [];
  const stop = new AbortController();
  setTimeout(() => stop.abort(), 30);
  await assert.rejects(
    inParallel([1, 2], 2, (x, signal) => transfer(5_000, ended, String(x))(signal), undefined, Infinity, stop.signal),
    /cancelled/,
  );
  assert.deepEqual(ended.sort(), ['1 stopped', '2 stopped']);
  // cancelled before it began: nothing starts
  let ran = false;
  await assert.rejects(
    inParallel([1], 1, async () => void (ran = true), undefined, Infinity, stop.signal),
    /cancelled/,
  );
  assert.equal(ran, false);
});

test('at most n at once and at most the budget of sizes at once; one past the budget runs alone', async () => {
  let at = 0;
  let most = 0;
  let held = 0;
  let mostHeld = 0;
  const sizes = [4, 4, 4, 4, 30, 2, 2];
  await inParallel(
    sizes,
    3,
    async (s) => {
      at++;
      held += s;
      most = Math.max(most, at);
      mostHeld = Math.max(mostHeld, held);
      await new Promise((r) => setTimeout(r, 20));
      at--;
      held -= s;
    },
    (s) => s,
    10,
  );
  assert.equal(most, 2, 'two of 4 fit in 10, a third does not');
  assert.equal(mostHeld, 30, 'the large one alone');
});

test('one by one, a transfer that needs the whole budget gets its turn behind a stream of small ones: none asked after it starts before it', async () => {
  // as live sync asks: several copies each fetching one small file after another, and one copy asking for a file that
  // needs the whole budget. Each small one holds a tenth of it while it runs.
  const run = gate(100, () => 10);
  const started: string[] = [];
  let bigDone = false;
  const pause = () => new Promise((r) => setTimeout(r, 2));
  const feed = async (copy: number) => {
    // bounded, so that a gate that lets the large one starve ends the test instead of hanging it
    for (let i = 0; i < 100 && !bigDone; i++)
      await run(1, async () => {
        started.push(`s${copy}.${i}`);
        await pause();
      });
  };
  const feeders = [0, 1, 2, 3, 4].map(feed);
  await pause();
  const asked = started.length;
  const big = run(100, async () => {
    started.push('big');
    bigDone = true;
  });
  await Promise.all([big, ...feeders]);
  const turn = started.indexOf('big');
  assert.deepEqual(started.slice(asked, turn), [], 'small transfers asked after the large one started before it');
});

test('a chunk upload retries a Transient failure, and fails at once on another', async () => {
  hubTime.retryMs = 1;
  let tries = 0;
  const flaky = async () => {
    if (++tries < 3) throw new Transient('busy');
    return 'sent';
  };
  assert.equal(await Effect.runPromise(withRetry(flaky)), 'sent');
  assert.equal(tries, 3);
  tries = 0;
  await assert.rejects(
    Effect.runPromise(
      withRetry(async () => {
        tries++;
        throw new Error('this space is full');
      }),
    ),
    /space is full/,
  );
  assert.equal(tries, 1);
  tries = 0;
  await assert.rejects(
    Effect.runPromise(
      withRetry(async () => {
        tries++;
        throw new Transient('still down');
      }),
    ),
    /still down/,
  );
  assert.equal(tries, 4, 'three more tries, then the failure');
});
