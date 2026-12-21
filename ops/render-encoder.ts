// A Chromium video takes its encoder and drawing pages together.
import fs from 'node:fs';
import path from 'node:path';
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { Effect, type Scope } from 'effect';
import { errorCode } from '../core/error-code.ts';
import { ffmpeg, startFfmpeg } from './ffmpeg.ts';
import { imagePipeArgs, type Crop, type Encode } from './encode.ts';
import { holdPages, pageRetry } from './memory-lease.ts';
import { RenderError } from './render-jobs.ts';

type Encoder = ChildProcessWithoutNullStreams & { pages: ReturnType<typeof holdPages>; finished: Promise<{ code: number | null; stderr: string }> };
// An ffmpeg encoder fed JPEG frames on stdin (PNG with alpha); killed if the scope ends before it finishes.
export function encoderR(
  out: string,
  fps: number,
  fast: boolean,
  e?: Encode,
  o: { alpha?: boolean; crop?: Crop; workers?: number } = {},
): Effect.Effect<Encoder, RenderError, Scope.Scope> {
  const args = imagePipeArgs(out, fps, fast, e, o);
  return Effect.acquireRelease(
    Effect.try({
      try: () => {
        fs.mkdirSync(path.dirname(out), { recursive: true });
        const ff = startFfmpeg('ffmpeg', () => {
          // Synchronous pair acquisition. A busy page returns the encoder
          // reservation through startFfmpeg before the interruptible retry.
          const pages = holdPages('page', o.workers ?? 1);
          try {
            // sched: asked via memory
            return Object.assign(spawn(ffmpeg(), args, { windowsHide: true }), { pages }) as Encoder;
          } catch (error) {
            pages.release();
            throw error;
          }
        });
        let stderr = '';
        ff.on('error', (e) => (stderr += e.message));
        ff.stderr.on('data', (d) => (stderr += d));
        // a cancelled job kills ffmpeg while a frame is on its way: the broken pipe is the cancel, not a server crash
        ff.stdin.on('error', () => {});
        ff.finished = new Promise((r) => ff.on('close', (code) => r({ code: code ?? 1, stderr })));
        return ff;
      },
      catch: (error) => new RenderError({ ...errorCode(error), message: String(error) }),
    }),
    // wait for the killed encoder to exit, so a cancel that returns has nothing left running
    (ff) =>
      Effect.promise(async () => {
        if (ff.exitCode === null && ff.signalCode === null) ff.kill('SIGKILL');
        await ff.finished;
        ff.pages.release();
      }),
  ).pipe(Effect.retry(pageRetry));
}
