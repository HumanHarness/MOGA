// ops/sound-decode.ts in the tab: a sound's file decoded by this browser (mediabunny and WebCodecs, the tab has no
// ffmpeg) a stretch at a time, each written to browser storage as it comes, so a long recording's samples never sit
// whole in memory (store.ts writeInStorage).
import { floatChunks, inputOf } from './media-read.ts';
import { writeInStorage } from './store.ts';

export const RATE = 48000;
export const CHANNELS = 2;

/** `f`'s sound into `pcm`, whole once it is there; empty when it has none. */
export async function decodeSound(f: string, pcm: string): Promise<void> {
  // a video with no sound of its own: no samples, kept as such so it is not decoded again
  const heard = !!(await inputOf(f).getPrimaryAudioTrack());
  await writeInStorage(pcm, async (put) => {
    if (!heard) return;
    let at = 0;
    for await (const y of floatChunks(f, { rate: RATE, channels: CHANNELS })) {
      put(new Uint8Array(y.buffer, y.byteOffset, y.byteLength), at);
      at += y.byteLength;
    }
  });
}
