// A Chromium video takes its encoder and drawing pages together.
import fs from 'node:fs';
import path from 'node:path';
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { Effect, type Scope } from 'effect';
import { errorCode } from '../core/error-code.ts';
import { checkSoftware, ffmpeg, FFMPEG_GIB, holdFfmpeg, softwareH264, startFfmpeg, type FfmpegJob } from './ffmpeg.ts';
import { ENCODE_DEFAULTS, imagePipeArgs, type Crop, type Encode } from './encode.ts';
import { firstPageGiB, holdPages, retryForMemory, roomForPages } from './memory-lease.ts';
import { RenderError } from './render-jobs.ts';

type Encoder = ChildProcessWithoutNullStreams & {
  pages: ReturnType<typeof holdPages>;
  /** its memory, held until the scope ends: what follows the picture (its sound) runs in it */
  media: FfmpegJob;
  finished: Promise<{ code: number | null; stderr: string }>;
};
// An ffmpeg encoder fed JPEG frames on stdin (PNG with alpha); killed if the scope ends before it finishes.
export function encoderR(
  out: string,
  fps: number,
  fast: boolean,
  e: Encode | undefined,
  o: { size: { w: number; h: number }; alpha?: boolean; crop?: Crop; workers?: number },
): Effect.Effect<Encoder, RenderError, Scope.Scope> {
  const take = (turn: <T>(borrow: () => T) => T) =>
    Effect.acquireRelease(
      Effect.try({
        try: () => {
          fs.mkdirSync(path.dirname(out), { recursive: true });
          const { w, h } = o.crop ?? o.size;
          checkSoftware(e?.codec ?? ENCODE_DEFAULTS[fast ? 'draft' : 'final'].codec, w, h);
          const args = imagePipeArgs(out, fps, fast, e, { ...o, h264: softwareH264() });
          // Synchronous pair acquisition. A busy page returns the encoder
          // reservation before the interruptible retry.
          const media = turn(() => holdFfmpeg('ffmpeg'));
          let pages: Encoder['pages'] | undefined;
          let ff: Encoder;
          try {
            pages = turn(() => holdPages('page', o.workers ?? 1));
            // sched: asked via memory
            const child = media.run(() => startFfmpeg('ffmpeg', () => spawn(ffmpeg(), args, { windowsHide: true })));
            ff = Object.assign(child, { pages, media }) as Encoder;
          } catch (error) {
            pages?.release();
            media.release();
            throw error;
          }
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
          ff.media.release();
        }),
    );
  return Effect.andThen(roomForPages('page', o.workers ?? 1, FFMPEG_GIB), retryForMemory(firstPageGiB('page') + FFMPEG_GIB, take));
}
