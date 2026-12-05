// Building blocks the recipes share, made from synth.ts: an air whoosh, a mechanical click with a body, a blip, a
// struck hit, a tonal sweep. Each returns raw material; a recipe layers them and `master` finishes the sound.
import {
  type Curve,
  type Mono,
  type Rand,
  type Stereo,
  type Wave,
  add,
  biquad,
  body,
  expEnv,
  expo,
  mul,
  noise,
  onePole,
  osc,
  pan,
  silence,
  swell,
  unison,
} from './synth.ts';

export type WhooshOpts = {
  dur: number;
  /** When the swell peaks (s). */
  peak: number;
  /** Band-pass centre at the start/end and at the peak (Hz). */
  lo: number;
  hi: number;
  q?: number;
  color?: 'white' | 'pink' | 'brown';
  rise?: number;
  fall?: number;
  /** Pan from → to over the sound (−1..1). */
  from?: number;
  to?: number;
  /** Extra high air on top (0..1). */
  air?: number;
};

/** Air moving past: noise through a band-pass whose centre rises with the swell and falls after it (a Doppler-like
 * brightening at the pass), panned across. */
export function whoosh(sr: number, rand: Rand, o: WhooshOpts): Stereo {
  const { dur, peak, lo, hi, q = 0.9, color = 'pink', rise = 2, fall = 1.6, from = -0.5, to = 0.5, air = 0 } = o;
  const env = swell(sr, dur, peak, rise, fall);
  const at = (t: number): number => env[Math.min(env.length - 1, Math.floor(t * sr))];
  const n = noise(sr, dur, rand, color);
  let x = biquad(n, sr, 'bp', (t) => lo * (hi / lo) ** at(t), q);
  if (air > 0) {
    const a = biquad(noise(sr, dur, rand, 'white'), sr, 'hp', (t) => 3000 + 5000 * at(t), 0.7);
    x = add(x, a, 0, air * 0.25);
  }
  x = mul(sr, x, env);
  return pan(x, sr, (t) => from + (to - from) * Math.min(1, t / dur));
}

export type ClickOpts = {
  /** Length of the noise excitation (s). */
  burst?: number;
  /** Resonant modes of the body: [Hz, Q, gain]. */
  modes: [number, number, number][];
  /** How fast the click dies (time constant, s). */
  decay?: number;
  /** A low thump under it: [Hz, gain]. */
  thump?: [number, number];
  /** High-pass on the excitation (Hz): brighter, thinner. */
  hp?: number;
  dur?: number;
};

/** A mechanical click: a very short noise burst rings a few tuned modes (a switch, a key, a latch), with an optional low
 * thump for weight. Mono. */
export function click(sr: number, rand: Rand, o: ClickOpts): Mono {
  const { burst = 0.002, decay = 0.012, dur = 0.08, hp = 400 } = o;
  const ex = mul(sr, noise(sr, dur, rand), expEnv(sr, dur, 0.0004, burst));
  const hpEx = onePole(ex, sr, 'hp', hp);
  const ring = mul(sr, body(hpEx, sr, o.modes), expEnv(sr, dur, 0.0003, decay));
  const out = add(ring, hpEx, 0, 0.35);
  if (o.thump) {
    const [f, g] = o.thump;
    add(out, mul(sr, osc(sr, dur, 'sine', expo(f * 1.6, f, 0.01)), expEnv(sr, dur, 0.0008, decay * 1.4)), 0, g);
  }
  return out;
}

/** A pitched blip: a wave whose pitch glides from `from` to `to` over `glide` s, decaying with time constant `decay`. */
export function blip(
  sr: number,
  o: { from: number; to?: number; glide?: number; dur: number; decay: number; wave?: Wave; attack?: number; lp?: number },
): Mono {
  const { from, to = from, glide = 0.02, dur, decay, wave = 'sine', attack = 0.002 } = o;
  let x = osc(sr, dur, wave, expo(from, to, glide));
  if (o.lp) x = onePole(x, sr, 'lp', o.lp);
  return mul(sr, x, expEnv(sr, dur, attack, decay));
}

/** A struck low hit: a sine kick dropping from `from` to `to` Hz, a filtered noise crack at the front, and a band of
 * noisy body. Mono. */
export function hit(
  sr: number,
  rand: Rand,
  o: { from: number; to: number; drop: number; dur: number; decay: number; crack?: number; crackHz?: number; body?: number },
): Mono {
  const { from, to, drop, dur, decay, crack = 0.5, crackHz = 2500, body: bodyGain = 0.3 } = o;
  const kick = mul(sr, osc(sr, dur, 'sine', expo(from, to, drop)), expEnv(sr, dur, 0.001, decay));
  const cr = mul(sr, biquad(noise(sr, dur, rand), sr, 'bp', crackHz, 0.8), expEnv(sr, dur, 0.0005, 0.012));
  const bd = mul(sr, biquad(noise(sr, dur, rand, 'pink'), sr, 'lp', expo(1800, 200, decay)), expEnv(sr, dur, 0.002, decay * 0.5));
  const out = silence(sr, dur);
  add(out, kick, 0, 1);
  add(out, cr, 0, crack);
  add(out, bd, 0, bodyGain);
  return out;
}

/** A tonal sweep: detuned saws (or another wave) through a low-pass that follows `cutoff`, at pitch `freq`. Mono. */
export function sweepTone(
  sr: number,
  rand: Rand,
  o: { dur: number; freq: Curve; cutoff: Curve; wave?: Wave; voices?: number; cents?: number; q?: number },
): Mono {
  const { dur, freq, cutoff, wave = 'saw', voices = 5, cents = 18, q = 1.2 } = o;
  return biquad(unison(sr, dur, wave, freq, voices, cents, rand), sr, 'lp', cutoff, q);
}

/** A noise riser: noise through a band-pass sweeping up from `lo` to `hi` over `dur`, swelling to the end. */
export function noiseRise(sr: number, rand: Rand, o: { dur: number; lo: number; hi: number; q?: number; power?: number }): Mono {
  const { dur, lo, hi, q = 1.4, power = 2.2 } = o;
  const x = biquad(noise(sr, dur, rand, 'pink'), sr, 'bp', (t) => lo * (hi / lo) ** ((t / dur) ** 1.3), q);
  return mul(sr, x, (t) => Math.min(1, t / dur) ** power);
}

/** Paper or fabric: crackle (dense random grains) through a band-pass, shaped by an envelope. Mono. */
export function crinkle(sr: number, rand: Rand, o: { dur: number; rate: Curve; lo: number; hi: number; env: Mono }): Mono {
  const grains = silence(sr, o.dur);
  for (let i = 0; i < grains.length; i++) {
    const t = i / sr;
    const r = typeof o.rate === 'number' ? o.rate : o.rate(t);
    if (rand() < r / sr) {
      const len = Math.floor(sr * (0.0008 + rand() * 0.004));
      const g = (rand() * 2 - 1) * (0.3 + rand() * 0.7);
      for (let k = 0; k < len && i + k < grains.length; k++) grains[i + k] += g * (rand() * 2 - 1) * (1 - k / len);
    }
  }
  const x = biquad(onePole(grains, sr, 'hp', o.lo), sr, 'lp', o.hi, 0.7);
  return mul(sr, x, o.env);
}
