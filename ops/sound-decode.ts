// How a sound's file is decoded into the samples the stage plays and the mixer reads (ops/sound-conform.ts): ffmpeg,
// into a file of 48 kHz stereo 32-bit floats. The web version decodes in the tab instead (web/src/sound-decode.ts).
import fs from 'node:fs';
import { ffmpeg, FfmpegError, runFfmpeg } from './ffmpeg.ts';

export const RATE = 48000;
export const CHANNELS = 2;

/** `f`'s sound into `pcm`, written aside and moved in, so a file there is whole; empty when it has none. */
export async function decodeSound(f: string, pcm: string, signal?: AbortSignal): Promise<void> {
  const tmp = `${pcm}.${process.pid}.part`;
  try {
    await runFfmpeg(ffmpeg(), ['-v', 'error', '-y', '-i', f, '-vn', '-ac', String(CHANNELS), '-ar', String(RATE), '-f', 'f32le', tmp], { signal });
  } catch (e) {
    fs.rmSync(tmp, { force: true });
    // a video with no sound of its own: no samples, kept as such so it is not decoded again
    if (!(e instanceof FfmpegError && /does not contain any stream|matches no streams/i.test(e.message))) throw e;
    fs.writeFileSync(tmp, '');
  }
  fs.renameSync(tmp, pcm);
}
