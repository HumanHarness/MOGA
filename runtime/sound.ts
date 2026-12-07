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

/** One sound on the play clock (seconds since it started at the playhead): from `start`, `skip` seconds into its file,
 * for `len` seconds (to the file's end when left out); its level is `fade` times `gain`, each [clock seconds, level]
 * points joined by straight lines. */
export type Voice = { url: string; start: number; skip: number; len?: number; fade: [number, number][]; gain: [number, number][] };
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
}

/** Where the sounds go when the page may not play them itself (the host's app), or null. */
export function handSoundTo(to: ((m: HandOff) => void) | null) {
  handTo = to;
}

/** The sounds heard from `from` on, as voices on the play clock. */
export function voices(list: Sound[], from: number, url: (src: string) => string): Voice[] {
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
    out.push({ url: url(x.src), start, skip: (x.in ?? 0) + off, ...(Number.isFinite(dur) ? { len: dur } : {}), fade, gain });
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
  let node: AudioNode = src;
  for (const points of [v.fade, v.gain]) {
    const g = ctx.createGain();
    g.gain.setValueAtTime(levelAt(points, from - clock), from);
    for (const [t, l] of points) if (clock + t > from) g.gain.linearRampToValueAtTime(l, clock + t);
    node = node.connect(g);
  }
  node.connect(out);
  src.start(from, skip, len);
  return src;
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
  private audio: AudioContext | null = null;
  /** The listening volume's gain, between the sounds and the speakers. */
  private out: GainNode | null = null;
  private readonly buffers = new Map<string, Promise<AudioBuffer | null>>();
  private voices: AudioBufferSourceNode[] = [];
  /** Whether the sounds playing were handed to the app. */
  private handed = false;
  /** Turns a sound's src into what the page fetches. */
  private readonly url: (src: string) => string;
  constructor(url: (src: string) => string) {
    this.url = url;
  }

  stop() {
    for (const v of this.voices) v.stop();
    this.voices = [];
    if (this.handed) handTo?.({ stop: true });
    this.handed = false;
  }

  /** Forgets the decoded files (one may have changed on disk; another composition's are not this one's). */
  clear() {
    this.buffers.clear();
  }

  async start(list: Sound[], from: number): Promise<(() => number) | null> {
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
    const out = this.out;
    await Promise.race([ctx.resume().catch(() => {}), new Promise((r) => setTimeout(r, 300))]);
    if (ctx.state !== 'running') return this.hand(list, from);
    const plan = voices(list, from, this.url);
    const bufs = await Promise.all(
      plan.map((v) => {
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
    // scheduled a little ahead, so every sound starts on the same sample
    const t0 = ctx.currentTime + 0.05;
    plan.forEach((v, i) => {
      const src = bufs[i] && sing(ctx, v, bufs[i], t0, out);
      if (src) this.voices.push(src);
    });
    const late = (ctx.outputLatency || 0) + (ctx.baseLatency || 0);
    return () => ctx.currentTime - t0 - late;
  }

  /** Hands the sounds to the app (whole addresses: it fetches them from its own page); the page's own clock runs. */
  private hand(list: Sound[], from: number): null {
    if (!handTo) return null;
    handTo({ voices: voices(list, from, (src) => new URL(this.url(src), location.href).href), at: Date.now() });
    this.handed = true;
    return null;
  }
}
