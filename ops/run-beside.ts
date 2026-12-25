// A program run beside this thread (docs/decisions/shared-serve.md#beside): one `moga serve` answers every agent and
// the Studio on one thread, so nothing it does may wait there for another program. ffmpeg and ffprobe, which also
// need memory, go through ops/ffmpeg.ts ffmpegBeside.
import { spawn, type ChildProcess, type SpawnOptions } from 'node:child_process';

/** How a program ended and what it said. It is not thrown when it ends badly: `status` is its exit code, null when it
 * was killed (`signal`) or never started (`error`). */
export type Ran = { status: number | null; signal: NodeJS.Signals | null; stdout: Buffer; stderr: string; error?: Error };

const live = new Set<ChildProcess>();
let hooked = false;

/** Runs `cmd` to its end without holding up this thread; it is killed after `timeout` ms, and with this process. */
export function runBeside(cmd: string, args: string[], o: Pick<SpawnOptions, 'env' | 'timeout'> = {}): Promise<Ran> {
  if (!hooked) {
    hooked = true;
    process.once('exit', () => live.forEach((p) => p.kill('SIGKILL')));
  }
  return new Promise((done, failed) => {
    const p = spawn(cmd, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], ...o });
    live.add(p);
    const [out, err]: Buffer[][] = [[], []];
    let error: Error | undefined;
    p.stdout!.on('data', (d: Buffer) => out.push(d)).on('error', failed);
    p.stderr!.on('data', (d: Buffer) => err.push(d)).on('error', failed);
    p.on('error', (e) => (error = e));
    // a program that never started closes too, with a negative code of the system's
    p.on('close', (code, signal) => {
      live.delete(p);
      done({ status: error ? null : code, signal, stdout: Buffer.concat(out), stderr: Buffer.concat(err).toString(), ...(error && { error }) });
    });
  });
}
