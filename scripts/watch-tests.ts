// Ends a test file that outlasts its limit, watched from outside its process. Node keeps `--test-timeout` with a timer
// inside the test's process, for each test: it never fires while the process is blocked (spawnSync on a program that
// does not end), nor once the tests are over and the process hangs on its way out, as Node 26.15.0 now and then did
// (nodejs/node#64274). CI then cancelled the job after 10 minutes without naming the file.
import { execFile } from 'node:child_process';

type Row = { pid: number; parent: number; args: string };

const rows = () =>
  new Promise<Row[]>((done) =>
    execFile('ps', ['-A', '-o', 'pid=,ppid=,args='], { maxBuffer: 1 << 26, timeout: 10_000 }, (_, out) =>
      done(
        out.split('\n').flatMap((line) => {
          const m = /^\s*(\d+)\s+(\d+)\s+(.*)$/.exec(line);
          return m ? [{ pid: Number(m[1]), parent: Number(m[2]), args: m[3]! }] : [];
        }),
      ),
    ),
  );

const kill = (pid: number) => {
  try {
    process.kill(pid, 'SIGKILL');
  } catch {
    // ended by itself
  }
};

/** Watches the test files `runner` (a `node --test`) runs, each a process right below it. One that runs for longer than
 * `limit` ms is named with the programs it started, and those are ended: a test that waited for one fails under its own
 * name and the file goes on. A file still there a moment later is ended itself, and the runner fails it. `stop` answers
 * how many were over the limit: a test that does not look at how its program ended would pass. Not on Windows, where
 * there is no ps. */
export function watchTests(runner: number, limit: number, every = 5000): { stop(): number } {
  if (process.platform === 'win32') return { stop: () => 0 };
  // rounds each file was seen in, not its age: a computer that slept did not run it
  const seen = new Map<number, number>();
  const over = new Set<number>();
  let stopped = false;
  const look = async () => {
    const all = await rows();
    if (stopped) return;
    const below = (pid: number): Row[] => all.filter((r) => r.parent === pid).flatMap((r) => [r, ...below(r.pid)]);
    const files = all.filter((r) => r.parent === runner);
    for (const pid of seen.keys()) if (!files.some((f) => f.pid === pid)) seen.delete(pid);
    for (const f of files) {
      const n = (seen.get(f.pid) ?? 0) + 1;
      seen.set(f.pid, n);
      const late = n - Math.ceil(limit / every);
      const name = f.args.split(' ').at(-1);
      if (late === 1) {
        over.add(f.pid);
        const started = below(f.pid);
        console.error(`\n${name} has run for ${limit / 1000} s, ${started.length ? 'ending what it started:' : 'with no program running below it: ending it'}`);
        for (const p of started) {
          console.error(`  ${p.pid} ${p.args.slice(0, 300)}`);
          kill(p.pid);
        }
        if (!started.length) kill(f.pid);
      } else if (late === 3) {
        console.error(`\n${name} still runs, ending it`);
        for (const p of below(f.pid)) kill(p.pid);
        kill(f.pid);
      }
    }
  };
  let next = setTimeout(async function again() {
    await look();
    if (!stopped) next = setTimeout(again, every);
  }, every);
  return {
    stop() {
      stopped = true;
      clearTimeout(next);
      return over.size;
    },
  };
}
