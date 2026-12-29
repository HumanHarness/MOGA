// A program run beside this thread (docs/decisions/shared-serve.md#beside): one `moga serve` answers every agent and
// the Studio on one thread, so nothing it does may wait there for another program. ffmpeg and ffprobe, which also
// need memory, go through ops/ffmpeg.ts ffmpegBeside.
import { spawn, type ChildProcess, type SpawnOptions } from 'node:child_process';
import type { Writable } from 'node:stream';

/** How a program ended and what it said. It is not thrown when it ends badly: `status` is its exit code, null when it
 * was killed (`signal`) or never started (`error`). */
export type Ran = { status: number | null; signal: NodeJS.Signals | null; stdout: Buffer; stderr: string; error?: Error };

const live = new Set<ChildProcess>();
let hooked = false;

type Options = Pick<SpawnOptions, 'env' | 'timeout' | 'signal'>;

/** Runs `cmd` to its end without holding up this thread; it is killed after `timeout` ms, when `signal` aborts, and with
 * this process. */
export const runBeside = (cmd: string, args: string[], o: Options = {}): Promise<Ran> => start(cmd, args, o).ended;

/** A program and its arguments. */
export type Program = { cmd: string; args: string[] };

/** Runs `from` with what it writes read by `to` as it comes, never held whole: `to` reads no faster than `from` writes,
 * and the other way round. When either ends badly the other is killed, so half of what `from` had to write never passes
 * for all of it; `failed` is the one that ended badly first. `from`'s stdout is empty in its answer. */
export async function pipeBeside(from: Program, to: Program, o: Options = {}): Promise<{ from: Ran; to: Ran; failed?: Ran }> {
  const reader = start(to.cmd, to.args, o, 'pipe');
  const writer = start(from.cmd, from.args, o, 'ignore', reader.child.stdin!);
  let failed: Ran | undefined;
  const ended = async (own: typeof reader, other: typeof reader) => {
    const r = await own.ended;
    if (r.status !== 0 && !failed) {
      failed = r;
      other.child.kill('SIGKILL');
    }
    return r;
  };
  const [w, r] = await Promise.all([ended(writer, reader), ended(reader, writer)]);
  return { from: w, to: r, ...(failed && { failed }) };
}

function start(cmd: string, args: string[], o: Options, stdin: 'ignore' | 'pipe' = 'ignore', into?: Writable): { child: ChildProcess; ended: Promise<Ran> } {
  if (!hooked) {
    hooked = true;
    process.once('exit', () => live.forEach((p) => p.kill('SIGKILL')));
  }
  const p = spawn(cmd, args, { windowsHide: true, killSignal: 'SIGKILL', ...o, stdio: [stdin, 'pipe', 'pipe'] });
  live.add(p);
  const ended = new Promise<Ran>((done, failed) => {
    const [out, err]: Buffer[][] = [[], []];
    let error: Error | undefined;
    // it may end before it has read everything: how it ended says why
    p.stdin?.on('error', () => {});
    if (into) p.stdout!.pipe(into);
    else p.stdout!.on('data', (d: Buffer) => out.push(d));
    p.stdout!.on('error', failed);
    p.stderr!.on('data', (d: Buffer) => err.push(d)).on('error', failed);
    p.on('error', (e) => (error = e));
    // a program that never started closes too, with a negative code of the system's
    p.on('close', (code, signal) => {
      live.delete(p);
      done({ status: error ? null : code, signal, stdout: Buffer.concat(out), stderr: Buffer.concat(err).toString(), ...(error && { error }) });
    });
  });
  return { child: p, ended };
}
