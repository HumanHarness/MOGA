// A sound at another speed as the stage's own engine mixes it (engine/src/mix.rs `Stretch`: its pitch kept, or moved
// with its speed), and one with effects as the engine runs them (engine/src/effects.rs, each window started a second
// early so it sounds as the whole mix does there), so the browser hears what an export mixes
// (docs/decisions/media.md#speed-sound, #sound-effects). Its file is
// fetched and decoded once at the mixer's 48 kHz stereo and handed to the engine (`sound`); the engine then mixes it a
// window at a time (`mix`) on the film's clock from the sound's `at`, at volume 1: its voice fades and gains it
// (runtime/sound.ts), as every other sound's.
import { reaches } from '../core/sound-track.ts';
import type { Sound } from '../core/types.ts';
import type { EngineClient } from './engine-client.ts';
import type { Mixer } from './sound.ts';

const RATE = 48_000;
const CHANNELS = 2;

/** What a `<Denoise>` first in a sound asks of the stage server's /sound (ops/denoise.ts `denoiseParam`). */
function denoiseOf(s: Sound): string | null {
  const e = s.effects?.[0];
  if (e?.kind !== 'denoise') return null;
  return `${e.choice ?? 'deepFilterNet3'}:${typeof e.values.reduce === 'number' ? e.values.reduce : 100}`;
}

/** The mixer of the engine `engine()` answers, reading each file from `url(src)`; a sound with a `<Denoise>` first
 * reads its samples with the noise taken out from `denoised(src, denoise)` (the desktop's stage server works them out
 * once, ops/denoise.ts), and where none answers (the browser tab has no server to run the model) plays as recorded. */
export function engineMixer(
  engine: () => EngineClient | null,
  url: (src: string) => string,
  denoised: (src: string, denoise: string) => string | null = () => null,
): Mixer {
  // each file's seconds once handed to the engine; null when it has no sound
  const files = new Map<string, Promise<number | null>>();
  return {
    clear: () => files.clear(),
    async mix(s: Sound) {
      const e = engine();
      if (!e || !(s.map || s.effects?.length)) return null;
      const d = denoiseOf(s);
      // the engine holds the denoised samples under a name of their own, beside the file's
      const src = d ? `${s.src}#denoise=${d}` : s.src;
      let handed = files.get(src);
      if (!handed) {
        const taken = d ? handSamples(e, src, denoised(s.src, d)) : Promise.resolve(null);
        // played as recorded while the server takes the noise out: asked again on a later play
        taken.then((t) => t?.making && setTimeout(() => files.get(src) === handed && files.delete(src), MAKING_MS));
        files.set(src, (handed = taken.then((t) => t?.seconds ?? hand(e, src, url(s.src)))));
      }
      const seconds = await handed;
      if (seconds === null) return null;
      const dur = Math.min(s.dur ?? Infinity, s.map ? reaches(s.map, seconds) : seconds - (s.in ?? 0));
      if (!(dur > 0 && Number.isFinite(dur))) return null;
      const one = { src, video: s.video, in: s.in, dur: s.dur, map: s.map, pitch: s.pitch, effects: s.effects };
      return {
        // and as long again as its effects ring once it ends
        meta: { frames: Math.round((dur + (s.tail ?? 0)) * RATE), rate: RATE, channels: CHANNELS },
        read: async (a: number, b: number) => {
          const got = await e.ask<{ frames: number }>({ op: 'mix', sounds: [one], from: a / RATE, len: (b - a) / RATE });
          // no frames: silent there (held, or past its file)
          if (!got.answer.frames || !got.bytes) return new Float32Array((b - a) * CHANNELS);
          const { buffer, byteOffset, byteLength } = got.bytes;
          return new Float32Array(buffer.slice(byteOffset, byteOffset + byteLength));
        },
      };
    },
  };
}

/** How long a sound the server plays as recorded, while it takes its noise out, is kept before it is asked for again. */
const MAKING_MS = 3000;

/** Hands the engine samples already at its rate and channels (the stage server's /sound): their seconds, and whether
 * they are the sound as recorded for now (x-moga-denoise: making), or null when there is no such address or it does
 * not answer. */
async function handSamples(e: EngineClient, src: string, url: string | null): Promise<{ seconds: number; making: boolean } | null> {
  if (!url) return null;
  const got = await fetch(url)
    .then(async (r) => (r.ok ? { bytes: await r.arrayBuffer(), making: r.headers.get('x-moga-denoise') === 'making' } : null))
    .catch(() => null);
  if (!got) return null;
  await e.ask({ op: 'sound', src }, new Uint8Array(got.bytes));
  return { seconds: got.bytes.byteLength / 4 / CHANNELS / RATE, making: got.making };
}

/** Decodes the file at `url` and hands its samples to the engine as `src`: its seconds, or null when it has no sound. */
async function hand(e: EngineClient, src: string, url: string): Promise<number | null> {
  const bytes = await fetch(url)
    .then((r) => (r.ok ? r.arrayBuffer() : null))
    .catch(() => null);
  if (!bytes) return null;
  // a video with no sound of its own does not decode
  const buf = await new OfflineAudioContext(CHANNELS, 1, RATE).decodeAudioData(bytes).catch(() => null);
  if (!buf) return null;
  const pcm = new Float32Array(buf.length * CHANNELS);
  for (let c = 0; c < CHANNELS; c++) {
    const from = buf.getChannelData(Math.min(c, buf.numberOfChannels - 1));
    for (let i = 0; i < buf.length; i++) pcm[i * CHANNELS + c] = from[i]!;
  }
  await e.ask({ op: 'sound', src }, new Uint8Array(pcm.buffer));
  return buf.duration;
}
