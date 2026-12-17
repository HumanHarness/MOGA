// A long sound played as it is read (a desktop, where the stage server decodes it once: ops/sound-conform.ts; or a
// sound at another speed, which the engine's mixer reads along its time map): its samples come a few seconds at a
// time (by byte range, or mixed), each window becomes a buffer scheduled on the sound card's clock
// right after the last, so the page holds seconds of an hour-long sound, not all of it, and every window starts on
// its exact sample (no gap, no overlap). A window not in by its time starts late, where it would be by then, so the
// sound stays on the play clock. Web Audio alone: the stage (runtime/sound.ts) and the app that plays handed sounds
// (studio/features/stage-sound.ts) use it the same way.

/** Seconds a window holds, and how far ahead of the sound card windows are fetched and scheduled. */
const WINDOW = 2;
const AHEAD = 6;

export type StreamMeta = { frames: number; rate: number; channels: number };
/** Frames [from, to) of a sound, interleaved, or null when they could not be read. */
export type ReadFrames = (from: number, to: number) => Promise<Float32Array | null>;
/** What playStream needs of a voice: where it plays. */
export type Streamed = { start: number; skip: number; len?: number };

/** A sound's samples by window, fetched as they are needed and let go once played. */
export class SoundStream {
  private wins = new Map<number, Promise<AudioBuffer | null>>();
  private readonly perWin: number;
  private readonly ctx: BaseAudioContext;
  private readonly read: ReadFrames;
  readonly meta: StreamMeta;
  private constructor(ctx: BaseAudioContext, read: ReadFrames, meta: StreamMeta) {
    this.ctx = ctx;
    this.read = read;
    this.meta = meta;
    this.perWin = Math.round(WINDOW * meta.rate);
  }

  /** The sound at `url` (the stage server's /sound?src=…), 'silent' when its file has none (a video with no sound of
   * its own), or null where the server has no such answer (the web version: its sounds are decoded whole, as before). */
  static async open(ctx: BaseAudioContext, url: string): Promise<SoundStream | 'silent' | null> {
    const meta = (await fetch(url + '&meta')
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null)) as StreamMeta | null;
    if (meta && meta.frames === 0 && meta.rate > 0) return 'silent';
    if (!meta || !(meta.frames > 0 && meta.rate > 0)) return null;
    const bytes = meta.channels * 4;
    const read: ReadFrames = (a, b) =>
      fetch(url, { headers: { range: `bytes=${a * bytes}-${b * bytes - 1}` } })
        .then((r) => (r.ok ? r.arrayBuffer() : null))
        .then((got) => got && new Float32Array(got, 0, Math.floor(got.byteLength / 4)));
    return new SoundStream(ctx, read, meta);
  }

  /** A sound whose windows `read` makes (the engine's mixer, for a sound at another speed). */
  static of(ctx: BaseAudioContext, meta: StreamMeta, read: ReadFrames): SoundStream {
    return new SoundStream(ctx, read, meta);
  }

  get duration() {
    return this.meta.frames / this.meta.rate;
  }
  /** The window holding frame f. */
  winOf(f: number) {
    return Math.floor(f / this.perWin);
  }
  /** Window k's frames [from, to). */
  span(k: number): [number, number] {
    return [k * this.perWin, Math.min(this.meta.frames, (k + 1) * this.perWin)];
  }
  /** Window k as a buffer, fetched once (null past the end, or when it could not be read). */
  window(k: number): Promise<AudioBuffer | null> {
    let w = this.wins.get(k);
    if (w) return w;
    const [a, b] = this.span(k);
    const ch = this.meta.channels;
    w =
      b <= a
        ? Promise.resolve(null)
        : this.read(a, b)
            .then((pcm) => {
              if (!pcm) return null;
              const n = Math.floor(pcm.length / ch);
              const buf = this.ctx.createBuffer(ch, Math.max(1, n), this.meta.rate);
              for (let c = 0; c < ch; c++) {
                const out = buf.getChannelData(c);
                for (let i = 0; i < n; i++) out[i] = pcm[i * ch + c]!;
              }
              return buf;
            })
            .catch(() => null);
    this.wins.set(k, w);
    return w;
  }
  /** Lets go of the windows before k. */
  drop(k: number) {
    for (const i of this.wins.keys()) if (i < k) this.wins.delete(i);
  }
  /** Lets go of every window (a stop). */
  clear() {
    this.wins.clear();
  }
}

/**
 * Plays voice `v` of `s` on the play clock (the context's time `clock` is play time 0) into `into` (the head of its
 * fade and gain), from where it is now; returns its stop. Windows are scheduled AHEAD seconds ahead as the sound card
 * gets there, each on the sample after the last.
 */
export function playStream(ctx: BaseAudioContext, s: SoundStream, v: Streamed, clock: number, into: AudioNode): () => void {
  const rate = s.meta.rate;
  const late = Math.max(0, ctx.currentTime - (clock + v.start));
  const skip = v.skip + late;
  const len = Math.min((v.len ?? Infinity) - late, s.duration - skip);
  if (!(len > 0)) return () => {};
  const at = clock + v.start + late; // when frame f0 is heard
  const f0 = Math.round(skip * rate);
  const fEnd = Math.min(s.meta.frames, f0 + Math.round(len * rate));
  const sources = new Set<AudioBufferSourceNode>();
  let next = s.winOf(f0);
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const timeOf = (f: number) => at + (f - f0) / rate;
  const schedule = () => {
    if (stopped) return;
    while (next <= s.winOf(fEnd - 1) && timeOf(s.span(next)[0]) < ctx.currentTime + AHEAD) {
      const k = next++;
      void s.window(k).then((buf) => {
        if (stopped || !buf) return;
        const [a] = s.span(k);
        const from = Math.max(a, f0); // the first window starts part way in
        const to = Math.min(a + buf.length, fEnd);
        if (to <= from) return;
        let when = timeOf(from);
        let offset = (from - a) / rate;
        let dur = (to - from) / rate;
        // in after its time: from where it would be now, so the sound stays on the clock
        const behind = ctx.currentTime - when;
        if (behind > 0) {
          if (behind >= dur) return;
          [when, offset, dur] = [ctx.currentTime, offset + behind, dur - behind];
        }
        const src = ctx.createBufferSource();
        src.buffer = buf;
        src.connect(into);
        src.onended = () => sources.delete(src);
        src.start(when, offset, dur);
        sources.add(src);
      });
      s.drop(k - 1);
    }
    if (next <= s.winOf(fEnd - 1)) timer = setTimeout(schedule, (WINDOW / 2) * 1000);
  };
  schedule();
  return () => {
    stopped = true;
    if (timer) clearTimeout(timer);
    for (const x of sources) x.stop();
    sources.clear();
    s.clear();
  };
}
