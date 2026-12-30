// One run of moga-gpu from start to answer (ops/engine-draw.ts): what it wrote, and when it is over.
//
// The pipes of a build with CEF stay open after moga-gpu has exited, until the last of CEF's processes is gone: they
// hold copies of them, which took seconds on Windows (#2336). So with MOGA_DONE set, moga-gpu ends both its outputs
// with a line of their own once everything it writes is written and closed, and that line in both ends the run. Any
// other end (an error, a crash, a kill, an engine without the line) still waits for `close`, which alone proves nothing
// more will come.
//
// The exit after the line is not waited for. Windows takes a process down by having each of its threads end itself, and
// Chromium leaves some at its background priority: with other programs on the cores those get no time, and on BEAR-PC an
// answer that was complete came 54 s later in the middle and up to 196 s (#3027). By then the engine
// has let go of what it held.
//
// With MOGA_PROGRESS set, an encode says on stderr how many frames it has encoded, a few times a second. Those lines go to
// `on.frame` and are not part of what it wrote: the last line of `err` is still what went wrong. An export written in parts
// (`--segments`) says each that is on the disk the same way, to `on.segment`.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import { log } from '../core/log.ts';
import { engineMissing } from './engine-package.ts';

/** The last line of each output (engine/src/bin/moga-gpu.rs `main`). */
export const DONE = 'moga-gpu: done';
const ended = (said: string) => /(?:^|\n)moga-gpu: done\r?\n$/.test(said);
const ENCODED = /(?<=^|\n)moga-gpu: encoded (\d+)\r?\n/g;
const SEGMENT = /(?<=^|\n)moga-gpu: segment (\d+) (\d+)\r?\n/g;
const without = (said: string) => said.replace(/moga-gpu: done\r?\n$/, '');

/** `code`: 0 when it did what it was asked. Ended by a signal (it crashed, or the system stopped it) there is no exit
 * code: it is then 128 and the signal's number, as a shell gives it, and `err` ends with a line naming the signal. */
export type Ran = { code: number; out: string; err: string };
const exitOf = (code: number | null, by: NodeJS.Signals | null) => code ?? 128 + ((by && os.constants.signals[by]) || 0);
/** What an encode says as it goes: how many frames it has encoded, and that frames [from, to) are a part on the disk. */
export type Heard = { frame?: (done: number) => void; segment?: (from: number, to: number) => void };

export function runEngine(bin: string, args: string[], env: NodeJS.ProcessEnv, signal?: AbortSignal, on: Heard = {}): Promise<Ran> {
  return new Promise((resolve, reject) => {
    signal?.throwIfAborted();
    // without a window of its own: started from an agent's shell, whose console it would share, its threads started
    // slowly enough to add 10 s to an export (#2336)
    const p = spawn(bin, args, {
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...env, MOGA_DONE: '1', ...(on.frame && { MOGA_PROGRESS: '1' }) },
      windowsHide: true,
    });
    const abort = () => {
      p.kill('SIGKILL');
    };
    signal?.addEventListener('abort', abort, { once: true });
    let out = '',
      err = '',
      exit: number | undefined;
    const over = (code: number) => {
      signal?.removeEventListener('abort', abort);
      if (signal?.aborted) reject(signal.reason);
      else resolve({ code, out: without(out), err: without(err) });
    };
    let left = false;
    const maybe = () => {
      // stopped, it is over once it has exited: nobody reads what its pipes still hold
      if (left || (signal?.aborted ? exit === undefined : !ended(out) || !ended(err))) return;
      left = true;
      p.removeAllListeners('close');
      // let go of: neither it nor what still holds the other ends keeps this run or this process waiting
      p.stdout.destroy();
      p.stderr.destroy();
      p.unref();
      over(signal?.aborted ? exit! : 0);
    };
    // decoded across chunks: a character may be split between two
    p.stdout.setEncoding('utf8').on('data', (s: string) => {
      out += s;
      maybe();
    });
    p.stderr.setEncoding('utf8').on('data', (s: string) => {
      err += s;
      if (on.frame)
        err = err.replace(ENCODED, (_, done: string) => {
          on.frame!(Number(done));
          return '';
        });
      if (on.segment)
        err = err.replace(SEGMENT, (_, from: string, to: string) => {
          on.segment!(Number(from), Number(to));
          return '';
        });
      maybe();
    });
    p.on('exit', (coded, by) => {
      const code = (exit = exitOf(coded, by));
      if (left && code) log('warn', 'engine.exit', { msg: 'moga-gpu failed as it left, its work done', data: { code } });
      maybe();
    });
    p.on('error', (x) => {
      signal?.removeEventListener('abort', abort);
      reject(new Error(fs.existsSync(bin) ? `moga-gpu (${bin}): ${x.message}` : engineMissing()));
    });
    p.on('close', (code, by) => {
      if (by) err += `${err && !err.endsWith('\n') ? '\n' : ''}moga-gpu was ended by ${by}`;
      over(exitOf(code, by));
    });
  });
}
