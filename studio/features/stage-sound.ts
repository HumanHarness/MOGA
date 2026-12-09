// The composition's sounds played by the app, for a stage that may not start sound itself. A browser lets a page
// start sound only from a tap or key in that page, and the stage is a frame of its own the play button is not in:
// Safari on an iPad (and every iPhone browser) never lets the stage's AudioContext run, so its compositions played
// silent there while a sound in the library played. The app's own AudioContext is let run by the person's first tap
// or key here (`unlock`), and the stage hands it the sounds when it plays (runtime/host.ts "sound"), each a voice on
// the stage's clock, which it keeps (runtime/sound.ts). The desktop's stage plays its own sound and never hands any.
// Either way they go out through the listening volume (volume.tsx): here one gain, in the stage its own.

import { playStream, SoundStream } from '../../runtime/sound-stream';

/** As runtime/sound.ts Voice: a sound on the play clock (seconds since it started at the playhead). */
type Voice = { url: string; stream?: string; start: number; skip: number; len?: number; fade: [number, number][]; gain: [number, number][] };
export type SoundMsg = { voices?: Voice[]; at?: number; stop?: boolean };

let audio: AudioContext | null = null;
const buffers = new Map<string, Promise<AudioBuffer | null>>();
let playing: AudioBufferSourceNode[] = [];
/** the stops of sounds played as they are read */
let streams: (() => void)[] = [];
/** The listening volume's gain, between the voices and the speakers, and its level (0–1.5). */
let out: GainNode | null = null;
let level = 1;
/** Counts the hand-offs, so one stopped while its files were loading never starts. */
let gen = 0;

const can = () => typeof document !== 'undefined' && typeof AudioContext !== 'undefined';

/** Lets the app's AudioContext run: called from a tap or key, the only moment a browser allows it. */
function unlock() {
  if (audio?.state === 'running') return;
  audio ??= new AudioContext();
  void audio.resume().catch(() => {});
  // Safari lets a context run once it has started a sound inside the tap: one silent sample
  const src = audio.createBufferSource();
  src.buffer = audio.createBuffer(1, 1, audio.sampleRate);
  src.connect(audio.destination);
  src.start();
}

if (can()) for (const e of ['pointerup', 'touchend', 'click', 'keydown']) document.addEventListener(e, unlock, { capture: true, passive: true });

/** Sets how loud the handed sounds are heard (0 mutes them), at once, those playing included. */
export function setHandedVolume(v: number) {
  level = v;
  out?.gain.setTargetAtTime(level, out.context.currentTime, 0.015);
}

function outOf(ctx: AudioContext) {
  if (!out) {
    out = ctx.createGain();
    out.gain.value = level;
    out.connect(ctx.destination);
  }
  return out;
}

/** A stage's "sound" message: plays its voices, in step with its clock, or stops them. */
export function onStageSound(m: SoundMsg) {
  stopStageSound();
  if (!m.voices?.length || typeof m.at !== 'number' || !can()) return;
  const ctx = (audio ??= new AudioContext());
  // a composition's sound is a film's: heard with the ringer off, as a <video> is (set only now, as it stops the
  // music another app plays)
  const session = (navigator as { audioSession?: { type: string } }).audioSession;
  if (session && session.type !== 'playback') session.type = 'playback';
  const g = gen;
  const at = m.at;
  // a sound the desktop's stage server reads by window plays as it is read (runtime/sound-stream.ts); one it cannot is
  // decoded whole
  const opened = m.voices.map(async (v) => {
    const s = v.stream ? await SoundStream.open(ctx, v.stream) : null;
    if (s === 'silent') return null;
    if (!s) return load(ctx, v.url);
    await s.window(s.winOf(Math.round(v.skip * s.meta.rate)));
    return s;
  });
  void Promise.all(opened).then(async (bufs) => {
    // the tap that pressed play may still be letting the context run
    if (ctx.state !== 'running') await Promise.race([ctx.resume().catch(() => {}), new Promise((r) => setTimeout(r, 300))]);
    if (g !== gen || ctx.state !== 'running') return;
    // the stage's clock started at `at`, in this context's time, and each sound goes out early by what the sound card
    // holds back, so it is heard with its frame
    const late = (ctx.outputLatency || 0) + (ctx.baseLatency || 0);
    const clock = ctx.currentTime - (Date.now() - at) / 1000 - late;
    m.voices!.forEach((v, i) => {
      const o = bufs[i];
      if (o instanceof SoundStream) streams.push(playStream(ctx, o, v as Voice & { stream: string }, clock, levels(ctx, v, clock, outOf(ctx))));
      else {
        const src = o && sing(ctx, v, o, clock, outOf(ctx));
        if (src) playing.push(src);
      }
    });
  });
}

/** Stops what the app plays for a stage. */
export function stopStageSound() {
  gen++;
  for (const s of playing) s.stop();
  playing = [];
  for (const stop of streams) stop();
  streams = [];
}

function load(ctx: AudioContext, url: string) {
  if (!buffers.has(url))
    buffers.set(
      url,
      fetch(url)
        .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status)))))
        .then((b) => ctx.decodeAudioData(b))
        .catch(() => (buffers.delete(url), null)),
    );
  return buffers.get(url)!;
}

/** runtime/sound.ts sing (the Studio takes nothing from the stage's code): plays a voice whose play clock started at
 * `clock` (this context's time), from where it is now, out through `out`. */
function sing(ctx: BaseAudioContext, v: Voice, buf: AudioBuffer, clock: number, out: AudioNode): AudioBufferSourceNode | null {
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

/** runtime/sound.ts levels: a voice's fade and gain on the play clock, from now, into `out`. */
function levels(ctx: BaseAudioContext, v: Voice, clock: number, out: AudioNode): AudioNode {
  const from = Math.max(ctx.currentTime, clock + v.start);
  const gs = [v.fade, v.gain].map((points) => {
    const g = ctx.createGain();
    g.gain.setValueAtTime(levelAt(points, from - clock), from);
    for (const [t, l] of points) if (clock + t > from) g.gain.linearRampToValueAtTime(l, clock + t);
    return g;
  });
  gs[0]!.connect(gs[1]!).connect(out);
  return gs[0]!;
}

function levelAt(points: [number, number][], t: number): number {
  if (t <= points[0]![0]) return points[0]![1];
  for (let k = 1; k < points.length; k++) {
    const [b, vb] = points[k]!,
      [a, va] = points[k - 1]!;
    if (t <= b) return b > a ? va + ((vb - va) * (t - a)) / (b - a) : vb;
  }
  return points[points.length - 1]![1];
}
