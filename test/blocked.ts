// Loaded with `node --import` before the tests (scripts/tests.ts): ends a test that blocks its process for longer than
// `--test-timeout`. Node keeps that limit with a timer in the test's own process, and nothing outside watches it, so a
// test that waits in spawnSync for a program that never ends, or loops, was never failed: CI cancelled the job after 10
// minutes without naming it. A worker thread here goes on while the main thread is blocked. It says which file is stuck
// and on what, and ends the programs the file started: the call returns, and the test that made it fails under its
// name. A process still blocked after that is ended itself, and the runner fails its file.
import path from 'node:path';
import { isMainThread, Worker } from 'node:worker_threads';
import type { Watch } from './blocked-watch.ts';

// a worker a test starts takes this preload too, and is not the thread to watch
if (isMainThread) {
  const limit = Number(process.execArgv.findLast((a) => a.startsWith('--test-timeout='))?.split('=')[1]);
  if (limit > 0) {
    const state = new Int32Array(new SharedArrayBuffer(8));
    const every = Math.min(1000, limit / 10);
    setInterval(() => Atomics.add(state, 0, 1), every / 2).unref();
    const file = path.relative(process.cwd(), process.argv[1] ?? '');
    // execArgv: the worker loads none of the other preloads
    new Worker(new URL('./blocked-watch.ts', import.meta.url), { workerData: { state, limit, every, file } satisfies Watch, execArgv: [] }).unref();
    // a test that does not look at how its program ended would pass
    process.on('exit', () => {
      if (Atomics.load(state, 1)) process.exitCode = 1;
    });
  }
}
