// Finds the moments when the whole machine stopped, so a benchmark does not count them as MOGA's time. One Windows test
// machine was thought to stop for seconds at a time (#2520); it was other programs that kept its efficiency cores full, so
// a benchmark looks at both: this probe finds real stops, [busySeconds] what others used.
// The probe is a process of its own that only wakes every 20 ms. Its priority is raised, so a workload that keeps every
// core busy does not hold it back: when it wakes late, everything was held back.
//   const probe = await stallProbe(); … const stalls = await probe.stalls(); probe.close();
//   node scripts/bench-stalls.ts     on its own, beside a measurement made by hand: prints each stall as it ends
// All times are milliseconds since 1970, which every process and page of the machine reads from the same clock.
import os from 'node:os';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import readline from 'node:readline';

const EVERY = 20;
/** Waking later than this is a stall. Scheduling on a busy machine stays far below it; a stop that matters is longer. */
const LATE = 250;
/** A measurement with more than this share of its time stalled is refused: what is left of it says too little. */
export const MOST_STALLED = 0.2;

/** A measurement beside which other programs used more than this share of the computer is refused. With the 4 efficiency
 * cores of a 16-thread machine full, one 1080p track played at 16 frames a second instead of 29 (#2520). */
export const MOST_ELSEWHERE = 0.2;
/** The seconds all cores of the computer have worked since it started, whoever they worked for. */
export const busySeconds = () => os.cpus().reduce((sum, { times: t }) => sum + t.user + t.nice + t.sys + t.irq, 0) / 1000;

export type Span = { from: number; to: number };
export const now = () => performance.timeOrigin + performance.now();
export const overlaps = (a: Span, b: Span) => a.from < b.to && b.from < a.to;

/** The stalls between wakes at these times: each gap too long to be a busy machine's scheduling. */
export const stallsBetween = (wakes: number[]): Span[] => wakes.slice(1).flatMap((to, n) => (to - wakes[n]! > LATE ? [{ from: wakes[n]!, to }] : []));

/** A measurement's time without the stalls in it, in seconds, and how much was taken out. */
export function withoutStalls(span: Span, stalls: Span[]) {
  const stalled = stalls.reduce((sum, s) => sum + Math.max(0, Math.min(s.to, span.to) - Math.max(s.from, span.from)), 0);
  const whole = span.to - span.from;
  return { seconds: (whole - stalled) / 1000, stalled: stalled / 1000, refused: stalled > whole * MOST_STALLED };
}

export async function stallProbe() {
  const child = spawn(process.execPath, [import.meta.filename, '--asked'], { stdio: ['pipe', 'pipe', 'inherit'], windowsHide: true });
  const lines = readline.createInterface({ input: child.stdout })[Symbol.asyncIterator]();
  const answer = async () => {
    const line = await lines.next();
    if (line.done) throw new Error('the stall probe ended before the measurement did');
    return JSON.parse(line.value) as Span[];
  };
  await answer(); // it is running
  return {
    pid: child.pid!,
    /** Every stall so far, one that has only just ended included. */
    stalls: () => {
      child.stdin.write('\n');
      return answer();
    },
    close: async () => {
      const closed = once(child, 'close');
      child.stdin.end();
      await closed;
    },
  };
}

function watch(asked: boolean) {
  // elsewhere raising it takes an administrator
  if (process.platform === 'win32') os.setPriority(os.constants.priority.PRIORITY_HIGH);
  const stalls: Span[] = [];
  let last = now();
  const wake = () => {
    const at = now();
    for (const s of stallsBetween([last, at])) {
      stalls.push(s);
      if (!asked) console.log(`${new Date(s.from).toISOString()} stopped for ${((s.to - s.from) / 1000).toFixed(2)} s`);
    }
    last = at;
  };
  setInterval(wake, EVERY);
  if (!asked) return;
  const tell = () => {
    wake(); // the question can arrive before the late timer does
    process.stdout.write(JSON.stringify(stalls) + '\n');
  };
  tell();
  process.stdin.on('data', tell);
  process.stdin.on('end', () => process.exit());
}

if (import.meta.main) watch(process.argv.includes('--asked'));
