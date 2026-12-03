// The composition's sounds while it plays, mixed as a render mixes them (ops/render.ts mixSounds) for the stretch
// from the playhead on: each starts at its `at`, from `in` seconds into its file, for `dur`, at `volume`, with
// linear fades. Returns the time heard since the playhead (the sound card's clock, less its output latency), or
// null when there is nothing to hear or the page may not play sound yet.
import { gainAt, type Sound } from '../core/types.ts';

export class Sounds {
  private audio: AudioContext | null = null;
  private readonly buffers = new Map<string, Promise<AudioBuffer | null>>();
  private voices: AudioBufferSourceNode[] = [];
  /** Turns a sound's src into what the page fetches. */
  private readonly url: (src: string) => string;
  constructor(url: (src: string) => string) {
    this.url = url;
  }

  stop() {
    for (const v of this.voices) v.stop();
    this.voices = [];
  }

  /** Forgets the decoded files (one may have changed on disk; another composition's are not this one's). */
  clear() {
    this.buffers.clear();
  }

  async start(list: Sound[], from: number): Promise<(() => number) | null> {
    if (!list.length || typeof AudioContext === 'undefined') return null;
    this.audio ??= new AudioContext();
    const ctx = this.audio;
    await Promise.race([ctx.resume().catch(() => {}), new Promise((r) => setTimeout(r, 300))]);
    if (ctx.state !== 'running') return null;
    const bufs = await Promise.all(
      list.map((x) => {
        if (!this.buffers.has(x.src))
          this.buffers.set(
            x.src,
            fetch(this.url(x.src))
              .then((r) => r.arrayBuffer())
              .then((b) => ctx.decodeAudioData(b))
              .catch(() => null),
          );
        return this.buffers.get(x.src)!;
      }),
    );
    // scheduled a little ahead, so every sound starts on the same sample
    const t0 = ctx.currentTime + 0.05;
    list.forEach((x, i) => {
      const buf = bufs[i];
      const at = (x.at ?? 0) - from;
      const skip = (x.in ?? 0) + Math.max(0, -at);
      const dur = Math.max(0, (x.dur ?? Infinity) - Math.max(0, -at));
      if (!buf || !(dur > 0) || skip >= buf.duration) return;
      const src = ctx.createBufferSource();
      src.buffer = buf;
      const gain = ctx.createGain();
      const vol = x.gain ? 1 : (x.volume ?? 1);
      const start = t0 + Math.max(0, at);
      const len = Math.min(dur, buf.duration - skip);
      gain.gain.setValueAtTime(x.fadeIn ? 0 : vol, start);
      if (x.fadeIn) gain.gain.linearRampToValueAtTime(vol, start + x.fadeIn);
      if (x.fadeOut && Number.isFinite(dur)) {
        gain.gain.setValueAtTime(vol, start + Math.max(0, dur - x.fadeOut));
        gain.gain.linearRampToValueAtTime(0, start + dur);
      }
      src
        .connect(envelope(ctx, x, start, Math.max(0, -at)))
        .connect(gain)
        .connect(ctx.destination);
      src.start(start, skip, len);
      this.voices.push(src);
    });
    const late = (ctx.outputLatency || 0) + (ctx.baseLatency || 0);
    return () => ctx.currentTime - t0 - late;
  }
}

/** A keyframed volume (gain points) as a gain that follows it, from `off` seconds into the sound at `start`. */
function envelope(ctx: BaseAudioContext, x: { gain?: [number, number][]; volume?: number }, start: number, off: number): GainNode {
  const g = ctx.createGain();
  g.gain.setValueAtTime(x.gain ? gainAt(x, off) : 1, start);
  for (const [t, v] of x.gain ?? []) if (t > off) g.gain.linearRampToValueAtTime(v, start + t - off);
  return g;
}
