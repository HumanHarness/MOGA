// A sound as the stage plays it on a desktop: decoded once into 48 kHz stereo 32-bit float samples on disk
// (out/footage/<name>-<size>-<mtime>.pcm/, beside the clips' stills and in their disk budget, ops/footage-cache.ts),
// which the stage reads a few seconds at a time by byte range and plays as it reads (runtime/sound.ts). An hour of
// sound is 1.4 GB decoded; the page holds a few seconds of it, not the whole file. As WeftCut's audio conform and the
// media caches of After Effects and Premiere: one decode, then exact windows by sample.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { ffmpeg } from './ffmpeg.ts';
import { addedToClip, usedClip } from './footage-cache.ts';

export const RATE = 48000;
export const CHANNELS = 2;
/** Bytes a frame (one sample of every channel) takes: 2 channels of 32-bit floats, interleaved. */
export const FRAME_BYTES = CHANNELS * 4;
export type Conformed = { file: string; frames: number; rate: number; channels: number };

/** Where a sound's samples go: keyed by the file's name, size and time, as a clip's stills are. */
function conformDir(dir: string, f: string) {
  const st = fs.statSync(f);
  return path.join(dir, 'out', 'footage', `${path.basename(f).replace(/[^A-Za-z0-9_.-]/g, '_')}-${st.size}-${Math.round(st.mtimeMs)}.pcm`);
}

const making = new Map<string, Promise<Conformed>>();
/** The sound file `f`'s samples, decoded the first time (written aside and moved in, so a file there is whole). */
export function conformSound(dir: string, f: string): Promise<Conformed> {
  const out = conformDir(dir, f);
  const pcm = path.join(out, 'pcm.f32');
  if (fs.existsSync(pcm)) {
    usedClip(out);
    return Promise.resolve(described(pcm));
  }
  let p = making.get(out);
  if (p) return p;
  p = new Promise<Conformed>((ok, fail) => {
    fs.mkdirSync(out, { recursive: true });
    const tmp = `${pcm}.${process.pid}.part`;
    const c = spawn(ffmpeg(), ['-v', 'error', '-y', '-i', f, '-vn', '-ac', String(CHANNELS), '-ar', String(RATE), '-f', 'f32le', tmp]);
    let err = '';
    c.stderr.on('data', (d) => (err += d));
    c.on('error', fail);
    c.on('close', (code) => {
      if (code) {
        fs.rmSync(tmp, { force: true });
        // a video with no sound of its own: no samples, kept as such so it is not decoded again
        if (/does not contain any stream|matches no streams/i.test(err)) fs.writeFileSync(tmp, '');
        else return fail(new Error(`ffmpeg: ${err.trim() || `exit ${code}`}`));
      }
      fs.renameSync(tmp, pcm);
      addedToClip(out, fs.statSync(pcm).size);
      ok(described(pcm));
    });
  }).finally(() => making.delete(out));
  making.set(out, p);
  return p;
}

const described = (file: string): Conformed => ({ file, frames: Math.floor(fs.statSync(file).size / FRAME_BYTES), rate: RATE, channels: CHANNELS });
