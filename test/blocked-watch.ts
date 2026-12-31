// The worker thread of test/blocked.ts: it goes on while the test's main thread is blocked, and ends what blocks it.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { workerData } from 'node:worker_threads';

export interface Watch {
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

watch(workerData as Watch);
