// Risers: tension that builds to a moment, for the run-up to a reveal, a drop or a cut.
import { noiseRise, sweepTone } from '../kit.ts';
import { type Recipe, sfx } from '../recipe.ts';
import { add, biquad, expo, gate, mix, mul, noise, osc, pan, reverb, silence } from '../synth.ts';

const RISER_END = { fadeOut: 0.012 };

export const risers: Recipe[] = [
  sfx(
    'riser',
    'noise',
    1,
    1701,
    ['Noise riser', '噪声上升'],
    ['Airy noise sweeping up to a sharp stop, 2.1 s, to build into a reveal or a hard cut', '向上扫频并骤停的气声，2.1 秒，用于推向揭示或硬切'],
    ['noise', 'build', 'sweep', 'reveal', 'cut'],
    (sr, r) => {
      const dur = 2.0;
      const x = noiseRise(sr, r, { dur, lo: 300, hi: 7500, q: 1.2 });
      return reverb(
        pan(x, sr, (t) => 0.3 * Math.sin(t * 5)),
        sr,
        { mix: 0.12, tail: 0.15 },
      );
    },
    RISER_END,
  ),
  sfx(
    'riser',
    'tonal',
    2,
    1702,
    ['Tonal riser', '音调上升'],
    [
      'Detuned synth tone gliding up and opening, 2.7 s, for a build before a title or logo lands',
      '失谐合成音滑升并逐渐打开，2.7 秒，用于标题或标志落定前的铺垫',
    ],
    ['tonal', 'synth', 'build', 'title', 'logo'],
    (sr, r) => {
      const dur = 2.5;
      const tone = sweepTone(sr, r, { dur, freq: expo(110, 440, dur), cutoff: expo(250, 7000, dur), voices: 6, cents: 22 });
      const env = (t: number): number => Math.min(1, t / dur) ** 1.8;
      const air = noiseRise(sr, r, { dur, lo: 800, hi: 9000, q: 0.8 });
      return reverb(mix(sr, [{ s: mul(sr, tone, env) }, { s: air, gain: 0.35 }]), sr, { mix: 0.15, tail: 0.2 });
    },
    RISER_END,
  ),
  sfx(
    'riser',
    'tension',
    3,
    1703,
    ['Tension pulse riser', '紧张脉冲上升'],
    ['Pulsing tone that speeds up and climbs, 3.2 s, for suspense before a big moment', '脉冲音越来越快、越来越高，3.2 秒，用于重要时刻前的悬念'],
    ['tension', 'pulse', 'suspense', 'accelerate', 'build'],
    (sr, r) => {
      const dur = 3.0;
      const tone = sweepTone(sr, r, { dur, freq: expo(146.8, 293.7, dur), cutoff: expo(500, 4000, dur), voices: 3, cents: 10 });
      const pulsed = gate(tone, sr, expo(3, 22, dur), 0.45);
      const env = (t: number): number => 0.15 + 0.85 * Math.min(1, t / dur) ** 1.5;
      return reverb(mul(sr, pulsed, env), sr, { mix: 0.14, tail: 0.2 });
    },
    RISER_END,
  ),
  sfx(
    'riser',
    'short',
    4,
    1704,
    ['Short riser', '短促上升'],
    ['Quick swell of air and tone, 1.0 s, to lift into the next shot or a pop-up', '空气与音调的快速增强，1.0 秒，用于抬升到下一个镜头或弹出元素'],
    ['short', 'quick', 'lift', 'swell', 'pop-up'],
    (sr, r) => {
      const dur = 1.0;
      const air = noiseRise(sr, r, { dur, lo: 600, hi: 8000, q: 1, power: 2.6 });
      const tone = mul(sr, sweepTone(sr, r, { dur, freq: expo(220, 660, dur), cutoff: expo(400, 6000, dur), voices: 4 }), (t) => (t / dur) ** 2.4);
      return mix(sr, [{ s: air }, { s: tone, gain: 0.5 }]);
    },
    RISER_END,
  ),
  sfx(
    'riser',
    'shepard',
    5,
    1705,
    ['Endless riser', '无限上升音'],
    ['Smooth, seemingly endless rising tone, 3.2 s, for a long build or an ascending camera move', '平滑而仿佛无止境上升的音调，3.2 秒，用于长铺垫或镜头上升'],
    ['shepard', 'endless', 'smooth', 'ascending', 'camera'],
    (sr) => {
      const dur = 3.0;
      const out = silence(sr, dur);
      const base = 55;
      for (let k = 0; k < 6; k++) {
        const oct = (t: number): number => (k + t / dur) % 6;
        const f = (t: number): number => base * 2 ** oct(t);
        const w = (t: number): number => Math.exp(-(((oct(t) - 3) / 1.3) ** 2));
        add(out, mul(sr, osc(sr, dur, 'sine', f), w), 0, 0.3);
      }
      const env = (t: number): number => 0.35 + 0.65 * Math.min(1, t / dur) ** 1.4;
      return reverb(mul(sr, out, env), sr, { mix: 0.2, tail: 0.25 });
    },
    RISER_END,
  ),
  sfx(
    'riser',
    'sub-swell',
    6,
    1706,
    ['Sub swell', '低频涌起'],
    ['Deep rumble swelling up under rising air, 2.0 s, to build into a drop or an impact', '低沉隆隆声在上升气流下涌起，2.0 秒，用于推向重拍或撞击'],
    ['sub', 'rumble', 'deep', 'build', 'drop'],
    (sr, r) => {
      const dur = 2.0;
      const sub = mul(sr, osc(sr, dur, 'sine', expo(38, 70, dur)), (t) => Math.min(1, t / dur) ** 1.6);
      const rumble = mul(sr, biquad(noise(sr, dur, r, 'brown'), sr, 'lp', expo(120, 600, dur)), (t) => Math.min(1, t / dur) ** 1.8);
      const air = noiseRise(sr, r, { dur, lo: 400, hi: 6000, q: 0.9, power: 3 });
      return mix(sr, [
        { s: sub, gain: 0.8 },
        { s: rumble, gain: 0.6 },
        { s: air, gain: 0.45 },
      ]);
    },
    RISER_END,
  ),
];
