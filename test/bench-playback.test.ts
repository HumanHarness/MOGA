import assert from 'node:assert/strict';
import test from 'node:test';
import { playbackMetrics } from '../scripts/bench-playback.ts';
import { now, stallProbe, stallsBetween, withoutStalls } from '../scripts/bench-stalls.ts';

test('a clock alone, a stalled track or missing lag cannot become a playback baseline', () => {
  const when = { lagAt: [1100, 1200, 1300], from: 1000, wall: 1 };
  const incomplete: Record<string, number>[] = [{}, { t0: 0 }, { t0: 30 }, { t0: 30, t1: 0 }];
  for (const shown of incomplete) {
    assert.throws(() => playbackMetrics('sample', 2, 10, { ...when, shown, lag: [1] }), /sample.*t[01]/);
  }
  const sample = { ...when, shown: { t0: 30, t1: 20 }, lag: [1, 2, 3] };
  assert.throws(() => playbackMetrics('sample', 4, 10, sample), /no frames shown on t2, t3/);
  assert.throws(() => playbackMetrics('sample', 2, 10, { ...sample, lag: [] }), /lag/);
  assert.throws(() => playbackMetrics('sample', 2, 10, { ...sample, wall: 0 }), /duration/);
  assert.deepEqual(playbackMetrics('sample', 2, 10, sample), { mean: 25, worst: 20, lagFrames: 2 });
});

test('a playback is judged by what the machine let it do: a stall takes neither pictures per second nor lag', () => {
  // 10 s at 10 fps, stopped from the 4th to the 6th second; the picture due as it stopped came 20 frames late
  const lagAt = Array.from({ length: 80 }, (_, k) => 1000 + (k < 40 ? k : k + 20) * 100);
  const r = { shown: { t0: 80 }, lag: lagAt.map((_, k) => (k === 40 ? 20 : 0)), lagAt, from: 1000, wall: 10 };
  const stalls = [{ from: 5000, to: 7000 }];
  assert.deepEqual(playbackMetrics('sample', 1, 10, r, stalls), { mean: 10, worst: 10, lagFrames: 0 });
  // one that is late on its own still counts
  const late = { ...r, lag: r.lag.map((n, k) => (k < 10 ? 3 : n)) };
  assert.equal(playbackMetrics('sample', 1, 10, late, stalls).lagFrames, 3);
});

test('late wakes of a busy machine are no stall, a machine that stopped is', () => {
  assert.deepEqual(stallsBetween([0, 20, 41, 160, 380, 400]), []);
  const stalls = stallsBetween([0, 20, 1020, 1040, 1060, 9060]);
  assert.deepEqual(stalls, [
    { from: 20, to: 1020 },
    { from: 1060, to: 9060 },
  ]);
  assert.deepEqual(withoutStalls({ from: 0, to: 1060 }, stalls), { seconds: 0.06, stalled: 1, refused: true });
  // only the part inside the measurement counts
  assert.deepEqual(withoutStalls({ from: 520, to: 1060 }, stalls), { seconds: 0.04, stalled: 0.5, refused: true });
  assert.equal(withoutStalls({ from: -9000, to: 1060 }, stalls).refused, false);
});

test('the probe tells of a moment when it could not run', { skip: process.platform === 'win32' }, async (t) => {
  const probe = await stallProbe();
  t.after(() => probe.close());
  const from = now();
  process.kill(probe.pid, 'SIGSTOP');
  await new Promise((r) => setTimeout(r, 800));
  const to = now();
  process.kill(probe.pid, 'SIGCONT');
  // a crowded machine may add stalls of its own: only the one made here is asked for
  assert.ok((await probe.stalls()).some((s) => s.from < from + 100 && s.to >= to));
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
