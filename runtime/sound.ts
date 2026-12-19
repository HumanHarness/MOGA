// The composition's sounds while it plays, mixed as a render mixes them (ops/render.ts mixSounds) for the stretch
// from the playhead on: each starts at its `at`, from `in` seconds into its file, for `dur`, at `volume`, with
// linear fades. Returns the time heard since the playhead (the sound card's clock, less its output latency), or
// null when there is nothing to hear or the page may not play sound yet.
//
// A browser lets a page start sound only from a tap or key in that page, and the stage is a frame of its own that the
// play button is not in: Safari on an iPad (and every iPhone browser) never lets the stage's AudioContext run, whatever
// the frame is allowed. The stage then hands its sounds to the app that shows it (handSoundTo, host.ts "sound"), which
// heard the tap and plays them on the stage's clock (studio/features/stage-sound.ts).
//
// The app that shows the stage sets how loud it is heard (its listening volume, host.ts "volume"): one gain every sound
// goes through on its way out, so muting or turning it down changes nothing a render mixes.
import { gainAt, type Sound } from '../core/types.ts';
import type { SoundMaster } from '../core/sound-track.ts';
import { playStream, SoundStream, type ReadFrames, type StreamMeta } from './sound-stream.ts';

/** One sound on the play clock (seconds since it started at the playhead): from `start`, `skip` seconds into its file,
 * for `len` seconds (to the file's end when left out); its level is `fade` times `gain`, each [clock seconds, level]
 * points joined by straight lines. */
export type Voice = {
  url: string;
  /** where its samples are read a window at a time (a desktop's stage server, ops/sound-conform.ts): played as read */
  stream?: string;
  /** a sound at another speed, which the engine's mixer reads along its time map (engine/src/mix.rs `Stretch`), its
   * pitch kept, or one with effects, which the engine runs (engine/src/effects.rs): played as mixed, a window at a
   * time, its skip and len on the film's clock from its `at` */
  mixed?: Sound;
  start: number;
  skip: number;
  len?: number;
  fade: [number, number][];
  gain: [number, number][];
};
/** What the stage hands the app when it may not play sound: the voices, and when (Date.now()) its clock started. */
export type HandOff = { voices: Voice[]; at: number } | { stop: true };

let handTo: ((m: HandOff) => void) | null = null;

/** The listening volume, 0–1.5 (above 1 louder than the film, for a quiet mix), and the gain each context's sounds go out through. */
let level = 1;
const outs = new Set<GainNode>();
/** Sets how loud the stage is heard (0 mutes it), at once, sounds already playing included. */
export function setVolume(v: number) {
  level = Math.max(0, Math.min(1.5, Number.isFinite(v) ? v : 1));
  for (const g of outs) g.gain.setTargetAtTime(level, g.context.currentTime, 0.015);
  for (const el of heard) tune(el);
}

/** Media elements that play their own sound (a reference video, host.ts), heard at the listening volume. */
const heard = new Set<HTMLMediaElement>();
/** A media element plays at most as recorded (volume 1), so above 1 it plays at 1; at 0 it is muted. */
function tune(el: HTMLMediaElement) {
  el.muted = level === 0;
  el.volume = Math.min(1, level);
}
/** Lets a media element's own sound be heard, at the listening volume now and as it changes; returns how to stop.
 * Its owner calls it again before each play, to unmute one it muted when the page could not start sound. */
export function hear(el: HTMLMediaElement): () => void {
  heard.add(el);
  tune(el);
  return () => void heard.delete(el);
}

/** Where the sounds go when the page may not play them itself (the host's app), or null. */
export function handSoundTo(to: ((m: HandOff) => void) | null) {
  handTo = to;
}

/** A sound at another speed as its stage's engine mixes it on the film's clock from its `at`, at volume 1 (its voice
 * fades and gains it): its frames and how to read them, or null when it cannot be heard. */
export type Mixer = {
  mix(s: Sound): Promise<{ meta: StreamMeta; read: ReadFrames } | null>;
  /** Forgets what it read of the files. */
  clear(): void;
};

/** The sounds heard from `from` on, as voices on the play clock. */
export function voices(list: Sound[], from: number, url: (src: string) => string, streamOf?: (src: string) => string | null): Voice[] {
  const out: Voice[] = [];
  for (const x of list) {
    const at = (x.at ?? 0) - from;
    const off = Math.max(0, -at);
    const dur = Math.max(0, (x.dur ?? Infinity) - off);
    if (!(dur > 0)) continue;
    const start = Math.max(0, at);
    const vol = x.gain ? 1 : (x.volume ?? 1);
    const fade: [number, number][] = [[start, x.fadeIn ? 0 : vol]];
    if (x.fadeIn) fade.push([start + x.fadeIn, vol]);
    if (x.fadeOut && Number.isFinite(dur)) fade.push([start + Math.max(0, dur - x.fadeOut), vol], [start + dur, 0]);
    const gain: [number, number][] = [[start, x.gain ? gainAt(x, off) : 1]];
    for (const [t, v] of x.gain ?? []) if (t > off) gain.push([start + t - off, v]);
    const mixed = !!(x.map || x.effects?.length);
    const stream = mixed ? null : streamOf?.(x.src);
    // a room in its effects rings on past its end (the engine mixes the tail)
    const len = dur + (mixed ? (x.tail ?? 0) : 0);
    out.push({
      url: url(x.src),
      ...(stream ? { stream } : {}),
      ...(mixed ? { mixed: x } : {}),
      start,
      skip: mixed ? off : (x.in ?? 0) + off,
      ...(Number.isFinite(len) ? { len } : {}),
      fade,
      gain,
    });
  }
  return out;
}

/** Plays a voice whose play clock started at `clock` (the context's time), out through `out`; one already under way
 * starts where it is now. studio/features/stage-sound.ts plays a handed voice with a copy of this: keep the two the same. */
export function sing(ctx: BaseAudioContext, v: Voice, buf: AudioBuffer, clock: number, out: AudioNode = ctx.destination): AudioBufferSourceNode | null {
  const late = Math.max(0, ctx.currentTime - (clock + v.start));
  const skip = v.skip + late;
  const len = Math.min((v.len ?? Infinity) - late, buf.duration - skip);
  if (!(len > 0)) return null;
  const from = clock + v.start + late;
  const src = ctx.createBufferSource();
  src.buffer = buf;
  src.connect(levels(ctx, v, clock, out));
  src.start(from, skip, len);
  return src;
}

/** A voice's fade and gain on the play clock, from now, into `out`: what its sound goes into. */
export function levels(ctx: BaseAudioContext, v: Voice, clock: number, out: AudioNode): AudioNode {
  const from = Math.max(ctx.currentTime, clock + v.start);
  let head: AudioNode | null = null;
  let tail: AudioNode | null = null;
  for (const points of [v.fade, v.gain]) {
    const g = ctx.createGain();
    g.gain.setValueAtTime(levelAt(points, from - clock), from);
    for (const [t, l] of points) if (clock + t > from) g.gain.linearRampToValueAtTime(l, clock + t);
    if (tail) tail.connect(g);
    head ??= g;
    tail = g;
  }
  tail!.connect(out);
  return head!;
}

/** A level along [time, level] points joined by straight lines, held before the first and after the last. */
export function levelAt(points: [number, number][], t: number): number {
  if (t <= points[0]![0]) return points[0]![1];
  for (let k = 1; k < points.length; k++) {
    const [b, vb] = points[k]!,
      [a, va] = points[k - 1]!;
    if (t <= b) return b > a ? va + ((vb - va) * (t - a)) / (b - a) : vb;
  }
  return points[points.length - 1]![1];
}

export class Sounds {
  private generation = 0;
  private audio: AudioContext | null = null;
  /** The listening volume's gain, between the sounds and the speakers. */
  private out: GainNode | null = null;
  private readonly buffers = new Map<string, Promise<AudioBuffer | null>>();
  private voices: AudioBufferSourceNode[] = [];
  /** the stops of sounds played as they are read */
  private streams: (() => void)[] = [];
  /** Whether the sounds playing were handed to the app. */
  private handed = false;
  /** Turns a sound's src into what the page fetches. */
  private readonly url: (src: string) => string;
  /** Where a sound's samples are read a window at a time (the stage server's /sound), or null: decoded whole. */
  private readonly streamOf?: (src: string) => string | null;
  /** Mixes a sound at another speed (its stage's engine), or none: such a sound is not heard. */
  private readonly mixer?: Mixer;
  constructor(url: (src: string) => string, streamOf?: (src: string) => string | null, mixer?: Mixer) {
    this.url = url;
    this.streamOf = streamOf;
    this.mixer = mixer;
  }

  stop() {
    this.generation++;
    for (const v of this.voices) v.stop();
    this.voices = [];
    for (const stop of this.streams) stop();
    this.streams = [];
    if (this.handed) handTo?.({ stop: true });
    this.handed = false;
  }

  /** Forgets the decoded files (one may have changed on disk; another composition's are not this one's). */
  clear() {
    this.buffers.clear();
    this.mixer?.clear();
  }

  /** The composition's master (its gain, then its true-peak limiter) between the sounds and the listening volume, and
   * the master it was made for. */
  private master: { key: string; input: AudioNode } | null = null;

  /** Where the sounds go in `ctx`: through `master` as an export applies it, then the listening volume. The browser
   * holds the ceiling with its own compressor as a limiter (3 ms attack, 100 ms release, as the export's), which
   * holds the sample peak rather than the true peak; the export's limiter is exact (engine/src/loudness.rs). */
  private into(ctx: AudioContext, out: GainNode, master: SoundMaster): AudioNode {
    const key = JSON.stringify([master.gain ?? 0, master.truePeak ?? null]);
    if (this.master?.key === key) return this.master.input;
    this.master?.input.disconnect();
    let input: AudioNode = out;
    if (master.truePeak !== undefined) {
      const limiter = ctx.createDynamicsCompressor();
      limiter.threshold.value = master.truePeak;
      limiter.knee.value = 0;
      limiter.ratio.value = 20;
      limiter.attack.value = 0.003;
      limiter.release.value = 0.1;
      limiter.connect(out);
      input = limiter;
    }
    if (master.gain) {
      const gain = ctx.createGain();
      gain.gain.value = Math.pow(10, master.gain / 20);
      gain.connect(input);
      input = gain;
    }
    this.master = { key, input };
    return input;
  }

  async start(list: Sound[], from: number, at?: number, master: SoundMaster = {}): Promise<(() => number) | null> {
    const generation = this.generation;
    if (!list.length) return null;
    if (typeof AudioContext === 'undefined') return this.hand(list, from);
    this.audio ??= new AudioContext();
    const ctx = this.audio;
    if (!this.out) {
      this.out = ctx.createGain();
      this.out.gain.value = level;
      this.out.connect(ctx.destination);
      outs.add(this.out);
    }
    const out = this.into(ctx, this.out, master);
    await Promise.race([ctx.resume().catch(() => {}), new Promise((r) => setTimeout(r, 300))]);
    if (generation !== this.generation) return null;
    if (ctx.state !== 'running') return this.hand(list, from);
    const plan = voices(list, from, this.url, this.streamOf);
    // a sound the server reads by window plays as it is read (its first window in before the clock starts); one it
    // cannot (the web version) is decoded whole
    const opened = await Promise.all(
      plan.map(async (v) => {
        if (v.mixed) {
          const m = await this.mixer?.mix(v.mixed);
          if (!m) return null;
          const s = SoundStream.of(ctx, m.meta, m.read);
          await s.window(s.winOf(Math.round(v.skip * s.meta.rate)));
          return s;
        }
        const s = v.stream ? await SoundStream.open(ctx, v.stream) : null;
        if (s === 'silent') return null;
        if (s) {
          await s.window(s.winOf(Math.round(v.skip * s.meta.rate)));
          return s;
        }
        if (!this.buffers.has(v.url))
          this.buffers.set(
            v.url,
            fetch(v.url)
              .then((r) => r.arrayBuffer())
              .then((b) => ctx.decodeAudioData(b))
              .catch(() => null),
          );
        return this.buffers.get(v.url)!;
      }),
    );
    if (generation !== this.generation) return null;
    // A comparison is already playing. Skip the time spent opening files, as for a mix handed to the app.
    const late = (ctx.outputLatency || 0) + (ctx.baseLatency || 0);
    const t0 = at === undefined ? ctx.currentTime + 0.05 : ctx.currentTime - (Date.now() - at) / 1000 - late;
    plan.forEach((v, i) => {
      const o = opened[i];
      if (o instanceof SoundStream) this.streams.push(playStream(ctx, o, v, t0, levels(ctx, v, t0, out)));
      else {
        const src = o && sing(ctx, v, o, t0, out);
        if (src) this.voices.push(src);
      }
    });
    return () => ctx.currentTime - t0 - late;
  }

  /** Hands the sounds to the app (whole addresses: it fetches them from its own page); the page's own clock runs. A
   * sound at another speed stays here: only this stage's engine mixes it. */
  private hand(list: Sound[], from: number): null {
    if (!handTo) return null;
    const whole = (u: string) => new URL(u, document.baseURI).href;
    handTo({
      voices: voices(
        list.filter((s) => !s.map),
        from,
        (src) => whole(this.url(src)),
        this.streamOf && ((src) => (this.streamOf!(src) ? whole(this.streamOf!(src)!) : null)),
      ),
      at: Date.now(),
    });
    this.handed = true;
    return null;
  }
}
