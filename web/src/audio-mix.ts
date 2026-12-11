// The sound track mixed with Web Audio, as the desktop mixes it with ffmpeg (ops/render.ts mixSounds). Web Audio is
// the page's: the engine worker sends the sounds' bytes here to mix (export.ts), and the mix comes back moved.
import { gainAt, type Sound } from '../../core/types.ts';
import { moving } from './rpc.ts';

/** A mixed sound track: one stereo buffer, a channel at a time. */
export type Mix = { channels: [Float32Array, Float32Array]; sampleRate: number };
export type Part = { s: Sound; bytes: Uint8Array };

/** The page's side: Web Audio mixes the sounds the engine worker sent. */
export const mixHandlers = {
  async 'audio.mix'(parts: Part[], from: number, len: number) {
    const m = await mixParts(parts, from, len);
    return m ? moving(m, [m.channels[0].buffer as ArrayBuffer, m.channels[1].buffer as ArrayBuffer]) : null;
  },
};

export async function mixParts(parts: Part[], from: number, len: number): Promise<Mix | null> {
  const rate = 48000;
  const ctx = new OfflineAudioContext(2, Math.max(1, Math.ceil(len * rate)), rate);
  let any = false;
  for (const { s, bytes } of parts) {
    const at = (s.at ?? 0) - from;
    const skip = (s.in ?? 0) + Math.max(0, -at);
    const dur = Math.max(0, (s.dur ?? Infinity) - Math.max(0, -at));
    // a video with no sound of its own (nothing to decode) adds nothing; any other sound that cannot be read fails the mix
    const buf = await ctx.decodeAudioData(bytes.slice().buffer).catch((e: Error) => (s.video ? null : Promise.reject(e)));
    if (!buf) continue;
    const play = Math.min(Number.isFinite(dur) ? dur : Infinity, buf.duration - skip, len - Math.max(0, at));
    if (!(play > 0)) continue;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const gain = ctx.createGain();
    const t0 = Math.max(0, at);
    const v = s.gain ? 1 : (s.volume ?? 1);
    gain.gain.setValueAtTime(s.fadeIn ? 0 : v, t0);
    if (s.fadeIn) gain.gain.linearRampToValueAtTime(v, t0 + s.fadeIn);
    if (s.fadeOut && Number.isFinite(dur)) {
      gain.gain.setValueAtTime(v, t0 + Math.max(0, dur - s.fadeOut));
      gain.gain.linearRampToValueAtTime(0, t0 + dur);
    }
    // a keyframed volume: a second gain that follows its points
    const env = ctx.createGain();
    const off = Math.max(0, -at);
    env.gain.setValueAtTime(s.gain ? gainAt(s, off) : 1, t0);
    for (const [t, g] of s.gain ?? []) if (t > off) env.gain.linearRampToValueAtTime(g, t0 + t - off);
    src.connect(env).connect(gain).connect(ctx.destination);
    src.start(t0, skip, play);
    any = true;
  }
  if (!any) return null;
  const out = await ctx.startRendering();
  return { channels: [out.getChannelData(0).slice(), out.getChannelData(1).slice()], sampleRate: out.sampleRate };
}
