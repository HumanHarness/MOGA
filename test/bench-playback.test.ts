import assert from 'node:assert/strict';
import test from 'node:test';
import { playbackMetrics } from '../scripts/bench-playback.ts';

test('a clock alone, a stalled track or missing lag cannot become a playback baseline', () => {
  const incomplete: Record<string, number>[] = [{}, { t0: 0 }, { t0: 30 }, { t0: 30, t1: 0 }];
  for (const shown of incomplete) {
    assert.throws(() => playbackMetrics('sample', 2, { shown, lag: [1], wall: 1 }), /sample.*t[01]/);
  }
  const sample = { shown: { t0: 30, t1: 20 }, lag: [1, 2, 3], wall: 1 };
  assert.throws(() => playbackMetrics('sample', 4, sample), /no frames shown on t2, t3/);
  assert.throws(() => playbackMetrics('sample', 2, { ...sample, lag: [] }), /lag/);
  assert.throws(() => playbackMetrics('sample', 2, { ...sample, wall: 0 }), /duration/);
  assert.deepEqual(playbackMetrics('sample', 2, sample), { mean: 25, worst: 20, lagFrames: 2 });
});

test('Windows counts only the running process tree, including a real child', { skip: process.platform !== 'win32' }, async (t) => {
  const { spawn } = await import('node:child_process');
  const { once } = await import('node:events');
  const { windowsTree, windowsUsage } = await import('../scripts/bench-windows.ts');
  const usage = windowsUsage();
  const child = spawn(process.execPath, ['-e', "process.stdout.write('ready'); process.stdin.resume()"], { windowsHide: true });
  t.after(() => child.kill());
  await once(child.stdout, 'data');
  const tree = windowsTree(process.pid);
  const own = tree.get(process.pid)!;
  assert.ok(own.bytes > 0 && own.cpu > 0);
  assert.ok(tree.get(child.pid!)!.bytes > 0);
  assert.ok(!tree.has(process.ppid));
  const sample = usage();
  assert.ok(sample.rss > 0 && sample.seconds > 0);
  assert.ok(Number.isFinite(sample.cores) && sample.cores > 0);
  const closed = once(child, 'close');
  child.stdin.end();
  await closed;
  assert.ok(!windowsTree(process.pid).has(child.pid!));
  assert.ok(usage().seconds >= sample.seconds);
});
