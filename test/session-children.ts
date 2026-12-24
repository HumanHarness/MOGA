import type { TestContext } from 'node:test';
import { channel } from 'node:diagnostics_channel';
import { ChildProcess } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';

/** Only engines this process spawned for the test project. */
export function sessionChildren(t: TestContext, dir: string) {
  const children: ChildProcess[] = [];
  const starts = channel('child_process');
  const observe = (msg: unknown) => {
    if (!msg || typeof msg !== 'object' || !('process' in msg) || !(msg.process instanceof ChildProcess)) return;
    const child = msg.process;
    child.once('spawn', () => {
      if (child.spawnargs.includes('--serve') && child.spawnargs.includes(dir)) children.push(child);
    });
  };
  starts.subscribe(observe);
  t.after(() => {
    starts.unsubscribe(observe);
  });
  return children;
}

// A zombie loses its command line before its parent receives exit. Wait for both Node and the OS.
export async function waitForReap(child: ChildProcess, timeout = 20_000) {
  const pid = child.pid;
  if (!pid) throw Error('No engine PID');
  const until = performance.now() + timeout;
  for (;;) {
    let state = 'present';
    try {
      process.kill(pid, 0);
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code !== 'ESRCH') throw error;
      if (child.exitCode !== null || child.signalCode !== null) return;
      state = 'gone without exit notification';
    }
    const left = until - performance.now();
    if (left <= 0) throw Error(`Engine ${pid} still ${state} after ${timeout} ms (parent ${process.pid}, exit ${child.exitCode}, signal ${child.signalCode})`);
    await delay(Math.min(50, left));
  }
}
