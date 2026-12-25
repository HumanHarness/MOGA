// A sound as the stage plays it: decoded once (ops/sound-decode.ts; in the web version, in the tab) into 48 kHz stereo 32-bit float samples on disk
// (out/footage/<name>-<size>-<mtime>.pcm/, beside the clips' stills and in their disk budget, ops/footage-cache.ts),
// which the stage reads a few seconds at a time by byte range and plays as it reads (runtime/sound.ts). An hour of
// sound is 1.4 GB decoded; the page holds a few seconds of it, not the whole file. As WeftCut's audio conform and the
// media caches of After Effects and Premiere: one decode, then exact windows by sample.
import fs from 'node:fs';
import path from 'node:path';
import { addedToClip, usedClip } from './footage-cache.ts';
import { CHANNELS, RATE, decodeSound } from './sound-decode.ts';

export { RATE, CHANNELS };
/** Bytes a frame (one sample of every channel) takes: 2 channels of 32-bit floats, interleaved. */
export const FRAME_BYTES = CHANNELS * 4;
export type Conformed = { file: string; frames: number; rate: number; channels: number };

/** Where a sound's samples go: keyed by the file's name, size and time, as a clip's stills are. */
function conformDir(dir: string, f: string) {
  const st = fs.statSync(f);
  return path.join(dir, 'out', 'footage', `${path.basename(f).replace(/[^A-Za-z0-9_.-]/g, '_')}-${st.size}-${Math.round(st.mtimeMs)}.pcm`);
}

type Making = { made: Promise<Conformed>; stop: AbortController; asking: number };
const making = new Map<string, Making>();
/** The sound file `f`'s samples, decoded the first time (written aside and moved in, so a file there is whole). Those
 * who ask for one file share its decode, and it is stopped once all of them have stopped asking (`signal`). */
export async function conformSound(dir: string, f: string, signal?: AbortSignal): Promise<Conformed> {
  signal?.throwIfAborted();
  const out = conformDir(dir, f);
  const pcm = path.join(out, 'pcm.f32');
  // one that was stopped still writes until its ffmpeg is gone
  for (let old = making.get(out); old?.stop.signal.aborted; old = making.get(out)) await old.made.catch(() => {});
  if (fs.existsSync(pcm)) {
    usedClip(out);
    return described(pcm);
  }
  const run = making.get(out) ?? make(f, out, pcm);
  run.asking++;
  let leave: (() => void) | undefined;
  try {
    if (!signal) return await run.made;
    const left = new Promise<never>((_, reject) => signal.addEventListener('abort', (leave = () => reject(signal.reason)), { once: true }));
    return await Promise.race([run.made, left]);
  } finally {
    if (leave) signal!.removeEventListener('abort', leave);
    if (!--run.asking) run.stop.abort();
  }
}

function make(f: string, out: string, pcm: string): Making {
  const stop = new AbortController();
  const made = (async () => {
    fs.mkdirSync(out, { recursive: true });
    await decodeSound(f, pcm, stop.signal);
    addedToClip(out, fs.statSync(pcm).size);
    return described(pcm);
  })().finally(() => making.delete(out));
  made.catch(() => {}); // whoever asked hears of it, unless all have gone
  const run = { made, stop, asking: 0 };
  making.set(out, run);
  return run;
}

const described = (file: string): Conformed => ({ file, frames: Math.floor(fs.statSync(file).size / FRAME_BYTES), rate: RATE, channels: CHANNELS });
