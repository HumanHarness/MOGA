import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Download } from '../core/library.ts';
import { watchDownload } from '../studio/features/watch-download.ts';

const key = 'hub:pack:item';
const sample = (revision: number, status: Download['status'] = 'downloading', id = 'mine'): Download => ({
  id,
  url: 'hub:pack',
  label: 'pack',
  status,
  revision,
  received: revision,
  total: 100,
  rate: 0,
  resumedFrom: 0,
  attempt: 1,
  started: '',
});
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => (resolve = done));
  return { promise, resolve };
}
const flush = () => new Promise<void>((resolve) => setImmediate(resolve));

test('stop before id, stale poll after event, one cancellation, no requests left after closing', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval', 'setTimeout'] });
  const poll = deferred<Download[]>();
  const cancel = deferred<Download>();
  const seen: number[] = [];
  const stops: string[] = [];
  const signals: AbortSignal[] = [];
  const watch = watchDownload(key, {
    current: () => true,
    list(signal) {
      signals.push(signal);
      return poll.promise;
    },
    cancel(id, signal) {
      stops.push(id);
      signals.push(signal);
      return cancel.promise;
    },
    progress: (d) => seen.push(d.received),
  });
  watch.stop();
  t.mock.timers.tick(900);
  watch.hear(sample(9, 'cancelled', 'old'));
  watch.hear(sample(3, 'queued'));
  watch.stop();
  poll.resolve([sample(2), sample(4, 'done', 'old')]);
  await flush();
  assert.deepEqual(seen, [3]);
  assert.deepEqual(stops, ['mine']);
  watch.close();
  assert.equal(signals[1].aborted, true);
  cancel.resolve(sample(4, 'done'));
  await flush();
  t.mock.timers.tick(9000);
  assert.equal(signals.length, 2);
  assert.deepEqual(seen, [3]);
});

test('one outstanding poll, timeout allows another, changing project aborts it', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval', 'setTimeout'] });
  const signals: AbortSignal[] = [];
  let current = true;
  const watch = watchDownload(key, {
    current: () => current,
    list(signal) {
      signals.push(signal);
      return new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason)));
    },
    cancel: async () => assert.fail(),
    progress: () => assert.fail(),
  });
  t.mock.timers.tick(300);
  t.mock.timers.tick(5100);
  await flush();
  assert.equal(signals.length, 1);
  assert.ok(signals[0].aborted);
  t.mock.timers.tick(300);
  current = false;
  t.mock.timers.tick(300);
  await flush();
  watch.hear(sample(1));
  t.mock.timers.tick(6000);
  assert.equal(signals.length, 2);
  assert.ok(signals[1].aborted);
});

test('seeded download monkey keeps observations ordered and isolated across retries', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval', 'setTimeout'] });
  const actions = ['event', 'poll', 'stop', 'stale', 'foreign', 'done', 'failed', 'cancelled', 'switch', 'close'] as const;
  let seed = 22862294;
  const pick = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0);
  const covered = new Set<string>();
  for (let run = 0; run < 300; run++) {
    let current = true,
      closed = false,
      bound = false,
      stops = 0,
      revision = 0,
      last = 0;
    const watch = watchDownload(key, {
      current: () => current,
      list: async () => [sample(++revision, 'queued')],
      cancel: async (id) => {
        assert.ok(!closed && current && id === 'mine' && ++stops === 1);
        return sample(++revision);
      },
      progress(d) {
        assert.ok(!closed && current && d.id === 'mine' && d.received >= last);
        bound = true;
        last = d.received;
      },
    });
    for (let i = 0; i < 25; i++) {
      const op = actions[pick() % actions.length];
      covered.add(op);
      switch (op) {
        case 'event':
          watch.hear(sample(++revision));
          break;
        case 'poll':
          t.mock.timers.tick(300);
          break;
        case 'stop':
          watch.stop();
          break;
        case 'stale':
          watch.hear(sample(0));
          break;
        case 'foreign':
          watch.hear({ ...sample(1, 'queued', 'other'), url: 'hub:another' });
          break;
        case 'switch':
          current = false;
          break;
        case 'close':
          watch.close();
          closed = true;
          break;
        default:
          watch.hear(sample(++revision, op));
          closed ||= bound;
      }
      await flush();
    }
    watch.close();
  }
  assert.equal(covered.size, actions.length);
});

test('a timed out stop is retried for the same download, and completion wins over a late reply', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval', 'setTimeout'] });
  const requests: AbortSignal[] = [];
  const reply = deferred<Download>();
  const seen: string[] = [];
  const watch = watchDownload(key, {
    current: () => true,
    list: async () => [sample(2, 'queued', 'foreign'), sample(2)],
    cancel(id, signal) {
      assert.equal(id, 'mine');
      requests.push(signal);
      return reply.promise;
    },
    progress: (d) => seen.push(d.status),
  });
  watch.hear(sample(1));
  watch.stop();
  t.mock.timers.tick(5100);
  await flush();
  assert.ok(requests[0].aborted);
  t.mock.timers.tick(300);
  await flush();
  assert.equal(requests.length, 2);
  watch.hear(sample(3, 'done'));
  assert.ok(requests[1].aborted);
  reply.resolve(sample(4, 'cancelled'));
  await flush();
  assert.equal(seen.at(-1), 'done');
  watch.close();
});
