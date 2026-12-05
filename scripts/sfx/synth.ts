// A small deterministic synthesiser for MOGA's sound-effects library: no dependencies, no clocks, no Math.random.
// Everything works on Float32Array buffers (mono) or a pair of them (stereo, [left, right]); every random number comes
// from a seeded generator, so a recipe renders the same samples on every run and every machine. Times are seconds, so a
// recipe renders at any sample rate (filters clamp their cutoff below Nyquist).

export type Mono = Float32Array;
/** [left, right], the same length. */
export type Stereo = Float32Array[];
/** A value fixed, or a function of time in seconds (a pitch or cutoff sweep, a pan move). */
export type Curve = number | ((t: number) => number);
export type Rand = () => number;
export type Wave = 'sine' | 'saw' | 'square' | 'triangle';

const TAU = Math.PI * 2;
const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);
const value = (c: Curve, t: number): number => (typeof c === 'number' ? c : c(t));
export const dbToGain = (db: number): number => 10 ** (db / 20);
export const gainToDb = (g: number): number => (g > 0 ? 20 * Math.log10(g) : -Infinity);

// ---------------------------------------------------------------- random

/** A seeded PRNG (mulberry32): uniform in [0, 1). */
export function rng(seed: number): Rand {
  let a = seed >>> 0 || 0x9e3779b9;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A number between lo and hi. */
export const between = (rand: Rand, lo: number, hi: number): number => lo + (hi - lo) * rand();

// ---------------------------------------------------------------- buffers and curves

export const count = (sr: number, sec: number): number => Math.max(1, Math.round(sr * sec));
export const silence = (sr: number, sec: number): Mono => new Float32Array(count(sr, sec));
export const seconds = (x: Mono | Stereo, sr: number): number => (x instanceof Float32Array ? x.length : x[0].length) / sr;

/** A straight move from a to b over dur seconds, held after. */
export const line =
  (a: number, b: number, dur: number, from = 0): ((t: number) => number) =>
  (t) =>
    a + (b - a) * clamp((t - from) / dur, 0, 1);

/** An exponential move (equal ratios in equal times: right for pitch and cutoff) from a to b over dur seconds. */
export const expo =
  (a: number, b: number, dur: number, from = 0): ((t: number) => number) =>
  (t) =>
    a * (b / a) ** clamp((t - from) / dur, 0, 1);

/** Piecewise through [time, value] points; `ratio` moves exponentially between them (all values must be > 0). */
export function points(pts: [number, number][], ratio = false): (t: number) => number {
  return (t) => {
    if (t <= pts[0][0]) return pts[0][1];
    for (let i = 1; i < pts.length; i++) {
      const [t1, v1] = pts[i];
      if (t <= t1) {
        const [t0, v0] = pts[i - 1];
        const k = t1 > t0 ? (t - t0) / (t1 - t0) : 1;
        return ratio ? v0 * (v1 / v0) ** k : v0 + (v1 - v0) * k;
      }
    }
    return pts[pts.length - 1][1];
  };
}

/** Samples a curve into a buffer. */
export function sample(sr: number, dur: number, c: Curve): Mono {
  const out = silence(sr, dur);
  for (let i = 0; i < out.length; i++) out[i] = value(c, i / sr);
  return out;
}

// ---------------------------------------------------------------- oscillators

/** PolyBLEP: the band-limited step correction that keeps saw and square from aliasing. */
function blep(p: number, dt: number): number {
  if (p < dt) {
    const x = p / dt;
    return x + x - x * x - 1;
  }
  if (p > 1 - dt) {
    const x = (p - 1) / dt;
    return x * x + x + x + 1;
  }
  return 0;
}

/** An oscillator whose frequency (Hz) may sweep; `duty` is the square's pulse width. */
export function osc(sr: number, dur: number, wave: Wave, freq: Curve, opts: { phase?: number; duty?: number } = {}): Mono {
  const out = silence(sr, dur);
  const duty = opts.duty ?? 0.5;
  let p = opts.phase ?? 0;
  for (let i = 0; i < out.length; i++) {
    const f = clamp(value(freq, i / sr), 0, sr * 0.45);
    const dt = f / sr;
    let v: number;
    if (wave === 'sine') v = Math.sin(TAU * p);
    else if (wave === 'saw') v = 2 * p - 1 - blep(p, dt);
    else if (wave === 'square') {
      v = (p < duty ? 1 : -1) + blep(p, dt) - blep((p + 1 - duty) % 1, dt);
    } else v = 1 - 4 * Math.abs(((p + 0.25) % 1) - 0.5);
    out[i] = v;
    p += dt;
    if (p >= 1) p -= Math.floor(p);
  }
  return out;
}

/** Several detuned voices of one wave (cents apart), averaged: a wider, softer tone. */
export function unison(sr: number, dur: number, wave: Wave, freq: Curve, voices: number, cents: number, rand: Rand): Mono {
  const out = silence(sr, dur);
  for (let v = 0; v < voices; v++) {
    const d = voices > 1 ? (v / (voices - 1) - 0.5) * 2 * cents : 0;
    const r = 2 ** (d / 1200);
    add(
      out,
      osc(sr, dur, wave, (t) => value(freq, t) * r, { phase: rand() }),
      0,
      1 / voices,
    );
  }
  return out;
}

/** An FM bell: a sine carrier whose modulator (at `ratio` × the pitch) fades faster than the tone, so it strikes bright
 * and rings pure; `partials` add quiet inharmonic overtones that die first. */
export function fmBell(
  sr: number,
  dur: number,
  freq: number,
  opts: { ratio?: number; index?: number; decay?: number; indexDecay?: number; partials?: number[] } = {},
): Mono {
  const { ratio = 1.4, index = 3, decay = 0.9, indexDecay = decay * 0.3 } = opts;
  const out = silence(sr, dur);
  const partials = opts.partials ?? [];
  let pc = 0;
  let pm = 0;
  const pp = partials.map(() => 0);
  for (let i = 0; i < out.length; i++) {
    const t = i / sr;
    const m = Math.sin(TAU * pm) * index * Math.exp(-t / indexDecay);
    let v = Math.sin(TAU * pc + m) * Math.exp(-t / decay);
    for (let k = 0; k < partials.length; k++) {
      v += (0.25 / (k + 1)) * Math.sin(TAU * pp[k]) * Math.exp(-t / (decay * (0.35 / (k + 1))));
      pp[k] += (freq * partials[k]) / sr;
    }
    out[i] = v;
    pc += freq / sr;
    pm += (freq * ratio) / sr;
  }
  return out;
}

// ---------------------------------------------------------------- noise

/** White, pink (−3 dB/oct, Paul Kellet's filter) or brown (−6 dB/oct) noise, about ±1. */
export function noise(sr: number, dur: number, rand: Rand, color: 'white' | 'pink' | 'brown' = 'white'): Mono {
  const out = silence(sr, dur);
  let b0 = 0,
    b1 = 0,
    b2 = 0,
    b3 = 0,
    b4 = 0,
    b5 = 0,
    b6 = 0,
    last = 0;
  for (let i = 0; i < out.length; i++) {
    const w = rand() * 2 - 1;
    if (color === 'white') out[i] = w;
    else if (color === 'pink') {
      b0 = 0.99886 * b0 + w * 0.0555179;
      b1 = 0.99332 * b1 + w * 0.0750759;
      b2 = 0.969 * b2 + w * 0.153852;
      b3 = 0.8665 * b3 + w * 0.3104856;
      b4 = 0.55 * b4 + w * 0.5329522;
      b5 = -0.7616 * b5 - w * 0.016898;
      out[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11;
      b6 = w * 0.115926;
    } else {
      last = (last + 0.02 * w) / 1.02;
      out[i] = last * 3.5;
    }
  }
  return out;
}

/** Sparse random impulses (crackle, grains, a ratchet): about `rate` a second, each a random size. */
export function dust(sr: number, dur: number, rand: Rand, rate: Curve): Mono {
  const out = silence(sr, dur);
  for (let i = 0; i < out.length; i++) if (rand() < value(rate, i / sr) / sr) out[i] = (rand() * 2 - 1) * (0.4 + 0.6 * rand());
  return out;
}

// ---------------------------------------------------------------- envelopes

/** Attack, decay, sustain level, release: the release takes the last `r` seconds of `dur`. Curved segments. */
export function adsr(sr: number, dur: number, a: number, d: number, s: number, r: number): Mono {
  const out = silence(sr, dur);
  const rs = Math.max(0, dur - r);
  for (let i = 0; i < out.length; i++) {
    const t = i / sr;
    let v: number;
    if (t < a) v = Math.sin(((t / a) * Math.PI) / 2);
    else if (t < a + d) v = s + (1 - s) * (1 - (t - a) / d) ** 2;
    else v = s;
    if (t >= rs) v *= (1 - clamp((t - rs) / r, 0, 1)) ** 2;
    out[i] = v;
  }
  return out;
}

/** A quick rise over `attack` seconds, then an exponential decay with time constant `tau`. */
export function expEnv(sr: number, dur: number, attack: number, tau: number): Mono {
  const out = silence(sr, dur);
  for (let i = 0; i < out.length; i++) {
    const t = i / sr;
    out[i] = t < attack ? Math.sin(((t / attack) * Math.PI) / 2) : Math.exp(-(t - attack) / tau);
  }
  return out;
}

/** A swell: rises to 1 at `peak` seconds and falls to 0 at `dur`, with powers shaping each side (higher = later rise,
 * quicker fall). The body of a whoosh. */
export function swell(sr: number, dur: number, peak: number, rise = 2, fall = 2): Mono {
  const out = silence(sr, dur);
  for (let i = 0; i < out.length; i++) {
    const t = i / sr;
    out[i] = t < peak ? Math.sin(((t / peak) * Math.PI) / 2) ** rise : Math.cos((clamp((t - peak) / (dur - peak), 0, 1) * Math.PI) / 2) ** fall;
  }
  return out;
}

// ---------------------------------------------------------------- arithmetic

/** a × b, sample by sample (b a buffer or a curve of time); a new buffer the length of a. */
export function mul(sr: number, a: Mono, b: Mono | Curve): Mono {
  const out = new Float32Array(a.length);
  for (let i = 0; i < a.length; i++) out[i] = a[i] * (b instanceof Float32Array ? (b[i] ?? 0) : value(b, i / sr));
  return out;
}

export function scale(x: Mono, g: number): Mono {
  const out = new Float32Array(x.length);
  for (let i = 0; i < x.length; i++) out[i] = x[i] * g;
  return out;
}

/** Adds src × g into dst starting at sample `at` (what overruns dst is dropped). Returns dst. */
export function add(dst: Mono, src: Mono, at = 0, g = 1): Mono {
  for (let i = 0; i < src.length && at + i < dst.length; i++) if (at + i >= 0) dst[at + i] += src[i] * g;
  return dst;
}

/** Sum of buffers (each with a gain), as long as the longest. */
export function sum(...parts: [Mono, number][]): Mono {
  const out = new Float32Array(Math.max(...parts.map(([p]) => p.length)));
  for (const [p, g] of parts) add(out, p, 0, g);
  return out;
}

export const reverse = (x: Mono): Mono => x.slice().reverse();

/** Soft saturation (tanh), drive ≥ 1; level-matched so a quiet signal keeps its level. */
export function saturate(x: Mono, drive: number): Mono {
  const out = new Float32Array(x.length);
  for (let i = 0; i < x.length; i++) out[i] = Math.tanh(x[i] * drive) / drive;
  return out;
}

// ---------------------------------------------------------------- filters

/** A one-pole low- or high-pass (6 dB/oct) with a cutoff that may sweep. */
export function onePole(x: Mono, sr: number, mode: 'lp' | 'hp', cutoff: Curve): Mono {
  const out = new Float32Array(x.length);
  let y = 0;
  for (let i = 0; i < x.length; i++) {
    const fc = clamp(value(cutoff, i / sr), 1, sr * 0.45);
    const a = 1 - Math.exp((-TAU * fc) / sr);
    y += a * (x[i] - y);
    out[i] = mode === 'lp' ? y : x[i] - y;
  }
  return out;
}

export type BiquadType = 'lp' | 'hp' | 'bp' | 'peak' | 'notch';

/** An RBJ biquad (12 dB/oct; 'bp' has 0 dB peak gain) with cutoff and Q that may sweep: coefficients are recomputed
 * every 8 samples while they move. */
export function biquad(x: Mono, sr: number, type: BiquadType, cutoff: Curve, q: Curve = Math.SQRT1_2, gainDb = 0): Mono {
  const out = new Float32Array(x.length);
  let b0 = 0,
    b1 = 0,
    b2 = 0,
    a1 = 0,
    a2 = 0;
  let x1 = 0,
    x2 = 0,
    y1 = 0,
    y2 = 0;
  const moving = typeof cutoff !== 'number' || typeof q !== 'number';
  const coef = (t: number): void => {
    const f = clamp(value(cutoff, t), 10, sr * 0.45);
    const Q = Math.max(0.1, value(q, t));
    const w = (TAU * f) / sr;
    const cw = Math.cos(w);
    const alpha = Math.sin(w) / (2 * Q);
    const A = 10 ** (gainDb / 40);
    let n0: number, n1: number, n2: number, d0: number, d1: number, d2: number;
    if (type === 'lp') [n0, n1, n2] = [(1 - cw) / 2, 1 - cw, (1 - cw) / 2];
    else if (type === 'hp') [n0, n1, n2] = [(1 + cw) / 2, -(1 + cw), (1 + cw) / 2];
    else if (type === 'bp') [n0, n1, n2] = [alpha, 0, -alpha];
    else if (type === 'notch') [n0, n1, n2] = [1, -2 * cw, 1];
    else [n0, n1, n2] = [1 + alpha * A, -2 * cw, 1 - alpha * A];
    if (type === 'peak') [d0, d1, d2] = [1 + alpha / A, -2 * cw, 1 - alpha / A];
    else [d0, d1, d2] = [1 + alpha, -2 * cw, 1 - alpha];
    b0 = n0 / d0;
    b1 = n1 / d0;
    b2 = n2 / d0;
    a1 = d1 / d0;
    a2 = d2 / d0;
  };
  coef(0);
  for (let i = 0; i < x.length; i++) {
    if (moving && i % 8 === 0) coef(i / sr);
    const y = b0 * x[i] + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    x2 = x1;
    x1 = x[i];
    y2 = y1;
    y1 = y;
    out[i] = y;
  }
  return out;
}

/** A resonant body: the input excites several tuned band-passes ([Hz, Q, gain]) summed, as a struck shell or a key's
 * housing rings. */
export function body(x: Mono, sr: number, modes: [number, number, number][]): Mono {
  const out = new Float32Array(x.length);
  for (const [f, q, g] of modes) add(out, biquad(x, sr, 'bp', f, q), 0, g);
  return out;
}

// ---------------------------------------------------------------- space

/** A small Freeverb (8 damped combs and 4 allpasses per side, the right side's delays spread) returning a stereo tail
 * `tail` seconds longer than the input. `mix` is the wet level; the dry is kept at 1 − mix/2. */
export function reverb(
  x: Mono | Stereo,
  sr: number,
  opts: { room?: number; damp?: number; mix?: number; tail?: number; predelay?: number; width?: number } = {},
): Stereo {
  const { room = 0.7, damp = 0.4, mix = 0.25, tail = 0.8, predelay = 0.01, width = 1 } = opts;
  const [inL, inR] = x instanceof Float32Array ? [x, x] : x;
  const n = inL.length + count(sr, tail);
  const k = sr / 44100;
  const combs = [1116, 1188, 1277, 1356, 1422, 1491, 1557, 1617];
  const alls = [556, 441, 341, 225];
  const pre = Math.round(predelay * sr);
  const feedback = 0.7 + 0.28 * room;
  const side = (input: Mono, spread: number): Mono => {
    const out = new Float32Array(n);
    const cs = combs.map((d) => ({ buf: new Float32Array(Math.max(1, Math.round((d + spread) * k))), i: 0, store: 0 }));
    const as = alls.map((d) => ({ buf: new Float32Array(Math.max(1, Math.round((d + spread) * k))), i: 0 }));
    for (let s = 0; s < n; s++) {
      const src = s - pre;
      const v = src >= 0 && src < input.length ? input[src] * 0.015 : 0;
      let acc = 0;
      for (const c of cs) {
        const y = c.buf[c.i];
        c.store = y * (1 - damp) + c.store * damp;
        c.buf[c.i] = v + c.store * feedback;
        c.i = (c.i + 1) % c.buf.length;
        acc += y;
      }
      for (const a of as) {
        const b = a.buf[a.i];
        const y = -acc + b;
        a.buf[a.i] = acc + b * 0.5;
        a.i = (a.i + 1) % a.buf.length;
        acc = y;
      }
      out[s] = acc;
    }
    return out;
  };
  const wl = side(inL, 0);
  const wr = side(inR, 23);
  const L = new Float32Array(n);
  const R = new Float32Array(n);
  const w1 = (width + 1) / 2;
  const w2 = (1 - width) / 2;
  const dry = 1 - mix / 2;
  // the wet fades out over the second half of the tail, so `tail` is how long the sound rings on, never cut short
  const fs = inL.length + Math.floor((n - inL.length) / 2);
  for (let s = 0; s < n; s++) {
    const dl = s < inL.length ? inL[s] : 0;
    const dr = s < inR.length ? inR[s] : 0;
    const g = s < fs ? mix * 3 : mix * 3 * (0.5 + 0.5 * Math.cos((Math.PI * (s - fs)) / Math.max(1, n - fs)));
    L[s] = dl * dry + (wl[s] * w1 + wr[s] * w2) * g;
    R[s] = dr * dry + (wr[s] * w1 + wl[s] * w2) * g;
  }
  return [L, R];
}

/** A short feedback delay (an echo), mono in, mono out, `tail` seconds longer. */
export function echo(x: Mono, sr: number, time: number, feedback: number, mix: number, tail = 0.5, damp = 3000): Mono {
  const n = x.length + count(sr, tail);
  const d = count(sr, time);
  const out = new Float32Array(n);
  const line2 = new Float32Array(n);
  let lp = 0;
  const a = 1 - Math.exp((-TAU * Math.min(damp, sr * 0.45)) / sr);
  for (let i = 0; i < n; i++) {
    const dry = i < x.length ? x[i] : 0;
    const back = i >= d ? line2[i - d] : 0;
    lp += a * (back - lp);
    line2[i] = dry + lp * feedback;
    out[i] = dry + lp * mix;
  }
  return out;
}

// ---------------------------------------------------------------- lo-fi and rhythm

/** Quantises to `bits` bits (a bit-crush). */
export function crush(x: Mono, bits: number): Mono {
  const steps = 2 ** (bits - 1);
  const out = new Float32Array(x.length);
  for (let i = 0; i < x.length; i++) out[i] = Math.round(x[i] * steps) / steps;
  return out;
}

/** Holds each value for `factor` samples (a sample-rate reduce), `factor` ≥ 1 and may sweep. */
export function decimate(x: Mono, sr: number, factor: Curve): Mono {
  const out = new Float32Array(x.length);
  let hold = 0;
  let phase = 1;
  for (let i = 0; i < x.length; i++) {
    phase += 1 / Math.max(1, value(factor, i / sr));
    if (phase >= 1) {
      phase -= Math.floor(phase);
      hold = x[i];
    }
    out[i] = hold;
  }
  return out;
}

/** A rhythmic gate: open for `duty` of each cycle at `rate` Hz (which may sweep), with 2 ms edges so it never clicks. */
export function gate(x: Mono, sr: number, rate: Curve, duty = 0.5): Mono {
  const out = new Float32Array(x.length);
  const edge = 0.002 * sr;
  let p = 0;
  let open = 0;
  for (let i = 0; i < x.length; i++) {
    const target = p < duty ? 1 : 0;
    open += clamp(target - open, -1 / edge, 1 / edge);
    out[i] = x[i] * open;
    p += value(rate, i / sr) / sr;
    if (p >= 1) p -= Math.floor(p);
  }
  return out;
}

/** Repeats the slice [from, from + slice) `times` times (a stutter), each repeat faded at its edges (1.5 ms). */
export function stutter(x: Mono, sr: number, from: number, slice: number, times: number): Mono {
  const s0 = count(sr, from);
  const len = count(sr, slice);
  const piece = new Float32Array(len);
  piece.set(x.subarray(s0, s0 + len));
  const e = Math.min(count(sr, 0.0015), len >> 1);
  for (let i = 0; i < e; i++) {
    piece[i] *= i / e;
    piece[len - 1 - i] *= i / e;
  }
  const out = new Float32Array(len * times);
  for (let r = 0; r < times; r++) out.set(piece, r * len);
  return out;
}

// ---------------------------------------------------------------- stereo

/** Equal-power pan of a mono buffer; `pos` from −1 (left) to 1 (right) may move (a pan sweep). */
export function pan(x: Mono, sr: number, pos: Curve = 0): Stereo {
  const L = new Float32Array(x.length);
  const R = new Float32Array(x.length);
  for (let i = 0; i < x.length; i++) {
    const a = ((clamp(value(pos, i / sr), -1, 1) + 1) * Math.PI) / 4;
    L[i] = x[i] * Math.cos(a) * Math.SQRT2;
    R[i] = x[i] * Math.sin(a) * Math.SQRT2;
  }
  return [L, R];
}

export type Layer = { s: Mono | Stereo; at?: number; gain?: number; pan?: number };

/** Lays layers over each other, each at its time (seconds), gain and pan (a mono layer is panned; a stereo one is
 * balanced); as long as the latest end, or `dur` if longer. */
export function mix(sr: number, layers: Layer[], dur = 0): Stereo {
  let n = count(sr, dur);
  for (const l of layers) n = Math.max(n, count(sr, l.at ?? 0) + (l.s instanceof Float32Array ? l.s.length : l.s[0].length));
  const L = new Float32Array(n);
  const R = new Float32Array(n);
  for (const l of layers) {
    const at = Math.round((l.at ?? 0) * sr);
    const g = l.gain ?? 1;
    const [a, b] = l.s instanceof Float32Array ? pan(l.s, sr, l.pan ?? 0) : l.s;
    const p = clamp(l.pan ?? 0, -1, 1);
    const gl = l.s instanceof Float32Array ? 1 : Math.min(1, 1 - p);
    const gr = l.s instanceof Float32Array ? 1 : Math.min(1, 1 + p);
    add(L, a, at, g * gl);
    add(R, b, at, g * gr);
  }
  return [L, R];
}

// ---------------------------------------------------------------- finishing

/** Fades a stereo buffer in place: a raised-cosine fade-in and fade-out (seconds). Sample 0 is exactly 0. */
export function fade(x: Stereo, sr: number, fadeIn: number, fadeOut: number): Stereo {
  const n = x[0].length;
  const fi = Math.min(n, Math.max(1, Math.round(fadeIn * sr)));
  const fo = Math.min(n, Math.max(1, Math.round(fadeOut * sr)));
  for (const ch of x) {
    for (let i = 0; i < fi; i++) ch[i] *= 0.5 - 0.5 * Math.cos((Math.PI * i) / fi);
    for (let i = 0; i < fo; i++) ch[n - 1 - i] *= 0.5 - 0.5 * Math.cos((Math.PI * i) / fo);
  }
  return x;
}

/** The largest sample magnitude over both channels. */
export function peak(x: Stereo): number {
  let p = 0;
  for (const ch of x) for (let i = 0; i < ch.length; i++) p = Math.max(p, Math.abs(ch[i]));
  return p;
}

/** Root mean square over both channels. */
export function rms(x: Stereo): number {
  let s = 0;
  let n = 0;
  for (const ch of x) {
    for (let i = 0; i < ch.length; i++) s += ch[i] * ch[i];
    n += ch.length;
  }
  return Math.sqrt(s / Math.max(1, n));
}

/** Mean of both channels (a DC offset). */
export function dc(x: Stereo): number {
  let s = 0;
  for (const ch of x) for (let i = 0; i < ch.length; i++) s += ch[i];
  return s / (x.length * x[0].length);
}

/** Scales so the peak is `db` dBFS. */
export function normalize(x: Stereo, db = -1): Stereo {
  const p = peak(x);
  if (p === 0) return x;
  const g = dbToGain(db) / p;
  for (const ch of x) for (let i = 0; i < ch.length; i++) ch[i] *= g;
  return x;
}

/** Cuts the silent end: everything after the last sample above `db` (relative to the peak), plus `keep` seconds. */
export function trim(x: Stereo, sr: number, db = -60, keep = 0.01): Stereo {
  const lim = peak(x) * dbToGain(db);
  let last = 0;
  for (const ch of x) for (let i = ch.length - 1; i > last; i--) if (Math.abs(ch[i]) > lim) last = i;
  const n = Math.min(x[0].length, last + 1 + count(sr, keep));
  return x.map((ch) => ch.slice(0, n));
}

/** The loudest stretch: the highest RMS over any `win`-second window (hop win/4), both channels together, weighted
 * roughly as the ear hears (K-weighting's shape: lows below 60 Hz count less, the presence region a little more), so a
 * sub boom and a bright ding compare fairly. */
export function loudest(input: Stereo, sr: number, win = 0.4): number {
  const x = input.map((ch) => biquad(biquad(ch, sr, 'hp', 60, 0.5), sr, 'peak', 3000, 0.5, 4));
  const w = Math.min(x[0].length, count(sr, win));
  const hop = Math.max(1, w >> 2);
  let best = 0;
  for (let s = 0; s + w <= x[0].length; s += hop) {
    let e = 0;
    for (const ch of x) for (let i = s; i < s + w; i++) e += ch[i] * ch[i];
    best = Math.max(best, Math.sqrt(e / (w * x.length)));
  }
  return best;
}

export type MasterOpts = {
  fadeIn?: number;
  fadeOut?: number;
  peakDb?: number;
  trimDb?: number;
  maxDur?: number;
  minDur?: number;
  loudDb?: number;
};

/** The last step of every recipe: a 20 Hz high-pass; the tail cut where it falls `trimDb` below the peak (inaudible
 * under any mix); padded to `minDur`; raised-cosine fades in (≥ 2 ms, so sample 0 is 0) and out, with the mean taken out
 * under that window so no DC is left; the peak normalised to `peakDb` (−1 dBFS), then turned down if its loudest 400 ms (ear-weighted)
 * is above `loudDb` RMS, so a dense sound does not jump out of a library of sparse ones. */
export function master(x: Stereo, sr: number, opts: MasterOpts = {}): Stereo {
  const { fadeIn = 0.003, fadeOut = 0.05, peakDb = -1, trimDb = -50, maxDur = 8, minDur = 0.06, loudDb = -14 } = opts;
  let out = trim(
    x.map((ch) => onePole(ch, sr, 'hp', 20)),
    sr,
    trimDb,
  );
  const n = Math.max(count(sr, minDur), Math.min(out[0].length, Math.floor(maxDur * sr)));
  out = out.map((ch) => {
    const c = new Float32Array(n);
    c.set(ch.subarray(0, n));
    return c;
  });
  const fi = Math.max(1, Math.round(Math.max(0.002, fadeIn) * sr));
  const fo = Math.max(1, Math.round(Math.min(fadeOut, (n / sr) * 0.4) * sr));
  const w = new Float32Array(n).fill(1);
  for (let i = 0; i < Math.min(fi, n); i++) w[i] = 0.5 - 0.5 * Math.cos((Math.PI * i) / fi);
  for (let i = 0; i < Math.min(fo, n); i++) w[n - 1 - i] *= 0.5 - 0.5 * Math.cos((Math.PI * i) / fo);
  let sw = 0;
  for (let i = 0; i < n; i++) sw += w[i];
  for (const ch of out) {
    let m = 0;
    for (let i = 0; i < n; i++) m += ch[i] * w[i];
    m /= sw;
    for (let i = 0; i < n; i++) ch[i] = (ch[i] - m) * w[i];
  }
  normalize(out, peakDb);
  const loud = gainToDb(loudest(out, sr));
  if (loud > loudDb) for (const ch of out) for (let i = 0; i < n; i++) ch[i] *= dbToGain(loudDb - loud);
  return out;
}

/** A 24-bit PCM WAV file of a stereo buffer. */
export function wav(x: Stereo, sr: number): Buffer {
  const ch = x.length;
  const n = x[0].length;
  const bytes = n * ch * 3;
  const b = Buffer.alloc(44 + bytes);
  b.write('RIFF', 0);
  b.writeUInt32LE(36 + bytes, 4);
  b.write('WAVE', 8);
  b.write('fmt ', 12);
  b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20);
  b.writeUInt16LE(ch, 22);
  b.writeUInt32LE(sr, 24);
  b.writeUInt32LE(sr * ch * 3, 28);
  b.writeUInt16LE(ch * 3, 32);
  b.writeUInt16LE(24, 34);
  b.write('data', 36);
  b.writeUInt32LE(bytes, 40);
  let o = 44;
  for (let i = 0; i < n; i++) {
    for (let c = 0; c < ch; c++) {
      const v = Math.round(clamp(x[c][i], -1, 1) * 8388607);
      b.writeIntLE(v, o, 3);
      o += 3;
    }
  }
  return b;
}
