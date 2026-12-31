// Loaded with `node --import` before the tests (scripts/tests.ts): ends a test that blocks its process for longer than
// `--test-timeout`. Node keeps that limit with a timer in the test's own process, and nothing outside watches it, so a
// test that waits in spawnSync for a program that never ends, or loops, was never failed: CI cancelled the job after 10
// minutes without naming it. A worker thread here goes on while the main thread is blocked. It says which file is stuck
// and on what, and ends the programs the file started: the call returns, and the test that made it fails under its
// name. A process still blocked after that is ended itself, and the runner fails its file.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { isMainThread, Worker, workerData } from 'node:worker_threads';

interface Watch {
  /** [beats of the main thread, 1 once it was found blocked] */
  state: Int32Array;
  limit: number;
  /** ms between two beats */
  every: number;
  file: string;
}

/** Every program started below this process, with its command line. */
function programs(): { pid: number; args: string }[] {
  const ps = spawnSync('ps', ['-A', '-o', 'pid=,ppid=,args='], { encoding: 'utf8', timeout: 10_000, maxBuffer: 1 << 26 });
  const rows = (ps.stdout ?? '').split('\n').flatMap((line) => {
    const m = /^\s*(\d+)\s+(\d+)\s+(.*)$/.exec(line);
    return m && Number(m[1]) !== ps.pid ? [{ pid: Number(m[1]), parent: Number(m[2]), args: m[3]! }] : [];
  });
  const below = (parent: number): typeof rows => rows.filter((r) => r.parent === parent).flatMap((r) => [r, ...below(r.pid)]);
  return below(process.pid);
}

function watch({ state, limit, every, file }: Watch): void {
  // counted in ticks of this thread, not read from a clock: a computer that slept was not blocked
  let last = -1;
  let quiet = 0;
  let ended = false;
  setInterval(() => {
    const beats = Atomics.load(state, 0);
    if (beats !== last) {
      last = beats;
      quiet = 0;
      ended = false;
      return;
    }
    quiet++;
    // console writes through the main thread
    const say = (text: string) => fs.writeSync(2, `${file}: ${text}\n`);
    if (!ended && quiet * every >= limit) {
      Atomics.store(state, 1, 1);
      ended = true;
      quiet = 0;
      if (process.platform === 'win32') {
        say(`blocked its process for ${limit / 1000} s, ended with what it started`);
        spawnSync('taskkill', ['/pid', String(process.pid), '/t', '/f'], { windowsHide: true });
        return;
      }
      const running = programs();
      say(`blocked its process for ${limit / 1000} s, ${running.length ? `ending what it started:` : 'with no program running below it'}`);
      for (const { pid, args } of running) {
        say(`  ${pid} ${args.slice(0, 300)}`);
        try {
          process.kill(pid, 'SIGKILL');
        } catch {
          // ended by itself
        }
      }
    } else if (ended && quiet >= 10) {
      say('still blocked, ended');
      process.kill(process.pid, 'SIGKILL');
    }
  }, every);
}

if (isMainThread) {
  const limit = Number(process.execArgv.findLast((a) => a.startsWith('--test-timeout='))?.split('=')[1]);
  if (limit > 0) {
    const state = new Int32Array(new SharedArrayBuffer(8));
    const every = Math.min(1000, limit / 10);
    setInterval(() => Atomics.add(state, 0, 1), every / 2).unref();
    const file = path.relative(process.cwd(), process.argv[1] ?? '');
    // execArgv: the worker loads none of the other preloads
    new Worker(new URL(import.meta.url), { workerData: { state, limit, every, file } satisfies Watch, execArgv: [] }).unref();
    // a test that does not look at how its program ended would pass
    process.on('exit', () => {
      if (Atomics.load(state, 1)) process.exitCode = 1;
    });
  }
} else watch(workerData as Watch);
