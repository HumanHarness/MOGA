// Glitches: digital errors, bit-crushed bursts and stutters, for tech looks, broken signals and data.
import { blip } from '../kit.ts';
import { type Recipe, sfx } from '../recipe.ts';
import {
  type Layer,
  type Mono,
  type Rand,
  biquad,
  crush,
  decimate,
  dust,
  expo,
  gate,
  mix,
  mul,
  noise,
  osc,
  pan,
  silence,
  stutter,
  sum,
  unison,
} from '../synth.ts';

/** A random on/off envelope: segments `min`–`max` seconds long, each on (at a random level) or off, with 1 ms ramps so
 * no step clicks. */
function chop(sr: number, dur: number, rand: Rand, min: number, max: number, on = 0.6): Mono {
  const out = silence(sr, dur);
  const ramp = 0.001 * sr;
  let level = 0;
  let target = 0;
  let next = 0;
  for (let i = 0; i < out.length; i++) {
    if (i >= next) {
      target = rand() < on ? 0.4 + 0.6 * rand() : 0;
      next = i + Math.round((min + (max - min) * rand()) * sr);
    }
    level += Math.max(-1 / ramp, Math.min(1 / ramp, target - level));
    out[i] = level;
  }
  return out;
}

export const glitches: Recipe[] = [
  sfx(
    'glitch',
    'crush-burst',
    1,
    2001,
    ['Bit-crushed burst', '比特破碎爆音'],
    [
      'Short crunchy burst of crushed noise and tone, 0.4 s, for a glitchy cut or a corrupted frame',
      '短促粗糙的破碎噪声与音调，0.4 秒，用于故障剪切或损坏画面',
    ],
    ['crush', 'burst', 'digital', 'corrupt', 'cut'],
    (sr, r) => {
      const dur = 0.4;
      const src = sum([biquad(noise(sr, dur, r), sr, 'bp', 2500, 0.7), 0.7], [osc(sr, dur, 'square', 180), 0.25]);
      const x = mul(sr, decimate(crush(src, 4), sr, 6), chop(sr, dur, r, 0.015, 0.05, 0.7));
      return pan(biquad(x, sr, 'lp', 9000), sr, (t) => (Math.sin(t * 60) > 0 ? 0.4 : -0.4));
    },
  ),
  sfx(
    'glitch',
    'stutter',
    2,
    2002,
    ['Stutter', '卡顿重复'],
    ['A synth chord that stutters and skips, 0.4 s, for a frame-stutter effect or a buffering moment', '合成和弦卡顿跳帧，0.4 秒，用于画面卡顿效果或缓冲时刻'],
    ['stutter', 'skip', 'repeat', 'buffer', 'synth'],
    (sr, r) => {
      const chord = sum(
        [unison(sr, 0.3, 'saw', 330, 3, 12, r), 1],
        [unison(sr, 0.3, 'saw', 415.3, 3, 12, r), 0.7],
        [unison(sr, 0.3, 'saw', 494, 3, 12, r), 0.6],
      );
      const tone = biquad(chord, sr, 'lp', 3200, 0.9);
      const a = stutter(tone, sr, 0.02, 0.028, 6);
      const b = stutter(tone, sr, 0.06, 0.014, 8);
      const tail = mul(sr, tone.slice(0, Math.round(0.14 * sr)), (t) => 1 - t / 0.14);
      return mix(sr, [
        { s: a, pan: -0.2 },
        { s: b, at: 0.168, pan: 0.25, gain: 0.9 },
        { s: tail, at: 0.28 },
      ]);
    },
  ),
  sfx(
    'glitch',
    'data-chirps',
    3,
    2003,
    ['Data chirps', '数据啁啾'],
    ['Scattered high digital chirps, 0.5 s, for data loading, a HUD or numbers scrambling', '零散的高频数字啁啾，0.5 秒，用于数据加载、HUD 或数字乱码'],
    ['data', 'chirp', 'hud', 'scramble', 'tech'],
    (sr, r) => {
      const layers: Layer[] = [];
      for (let i = 0; i < 14; i++) {
        const f = 1200 + 3200 * r();
        layers.push({
          s: crush(blip(sr, { from: f, to: f * (0.6 + 0.9 * r()), glide: 0.02, dur: 0.04, decay: 0.012, wave: 'square', attack: 0.001 }), 6),
          at: i * 0.038 + r() * 0.012,
          gain: 0.25 + 0.3 * r(),
          pan: r() * 1.4 - 0.7,
        });
      }
      return mix(sr, layers);
    },
  ),
  sfx(
    'glitch',
    'static',
    4,
    2004,
    ['Static burst', '静电爆音'],
    ['Crackling burst of radio static, 0.4 s, for a signal dropping or a channel switching', '噼啪作响的无线电静电声，0.4 秒，用于信号中断或频道切换'],
    ['static', 'radio', 'signal', 'channel', 'noise'],
    (sr, r) => {
      const dur = 0.35;
      const hiss = biquad(noise(sr, dur, r), sr, 'bp', 3000, 0.5);
      const crackle = biquad(dust(sr, dur, r, 900), sr, 'hp', 1500);
      const x = mul(sr, sum([hiss, 0.5], [crackle, 1.2]), chop(sr, dur, r, 0.01, 0.04, 0.8));
      return pan(x, sr, 0);
    },
  ),
  sfx(
    'glitch',
    'digital-sweep',
    5,
    2005,
    ['Digital sweep', '数字扫频'],
    [
      'Square tone sweeping up as its resolution falls apart, 0.5 s, for a tech wipe or a pixelated reveal',
      '方波向上扫频同时分辨率崩坏，0.5 秒，用于科技擦除或像素化揭示',
    ],
    ['digital', 'sweep', 'pixel', 'tech', 'wipe'],
    (sr) => {
      const dur = 0.5;
      const x = decimate(osc(sr, dur, 'square', expo(200, 3200, dur), { duty: 0.3 }), sr, expo(1, 24, dur));
      const shaped = mul(sr, biquad(crush(x, 5), sr, 'lp', 8000), (t) => Math.sin(Math.PI * Math.min(1, t / dur)) ** 0.6);
      return pan(shaped, sr, (t) => -0.5 + (2 * t) / dur);
    },
  ),
  sfx(
    'glitch',
    'error-buzz',
    6,
    2006,
    ['Error buzz', '错误蜂鸣'],
    ['Low gated digital buzz, 0.4 s, for a denied action, a system error or a warning flash', '低沉断续的数字蜂鸣，0.4 秒，用于操作被拒、系统错误或警告闪烁'],
    ['error', 'buzz', 'denied', 'warning', 'system'],
    (sr) => {
      const dur = 0.4;
      const tone = sum([osc(sr, dur, 'square', 110), 1], [osc(sr, dur, 'saw', 116.5), 0.5]);
      const x = gate(biquad(crush(tone, 5), sr, 'lp', 2400, 1.2), sr, 18, 0.6);
      return pan(
        mul(sr, x, (t) => (t < dur - 0.05 ? 1 : (dur - t) / 0.05)),
        sr,
        0,
      );
    },
  ),
  sfx(
    'glitch',
    'tape-wobble',
    7,
    2007,
    ['Tape wobble', '磁带抖动'],
    [
      'Warbling tone with dropouts like a damaged tape, 0.7 s, for a retro glitch or a memory flashback',
      '像受损磁带一样颤动并断续的音调，0.7 秒，用于复古故障或回忆闪回',
    ],
    ['tape', 'wobble', 'retro', 'vhs', 'flashback'],
    (sr, r) => {
      const dur = 0.7;
      const wob = (t: number): number => 1 + 0.035 * Math.sin(t * 2 * Math.PI * 6.5) + 0.02 * Math.sin(t * 2 * Math.PI * 1.3);
      const tone = sum([osc(sr, dur, 'triangle', (t) => 392 * wob(t)), 1], [osc(sr, dur, 'triangle', (t) => 587 * wob(t)), 0.5]);
      const drop = chop(sr, dur, r, 0.03, 0.1, 0.8);
      const hiss = biquad(noise(sr, dur, r), sr, 'hp', 4000);
      const x = sum([mul(sr, biquad(tone, sr, 'lp', 2500), drop), 1], [hiss, 0.05]);
      return pan(
        mul(sr, x, (t) => Math.min(1, t / 0.02, (dur - t) / 0.12)),
        sr,
        0,
      );
    },
  ),
  sfx(
    'glitch',
    'micro',
    8,
    2008,
    ['Micro glitch', '微小故障'],
    ['Tiny cluster of digital ticks, 0.12 s, for a subtle text flicker or a cursor glitch', '细小的一簇数字滴答，0.12 秒，用于文字轻微闪烁或光标故障'],
    ['micro', 'subtle', 'flicker', 'text', 'tick'],
    (sr, r) => {
      const layers: Layer[] = [];
      for (let i = 0; i < 5; i++) {
        const f = 2000 + 4000 * r();
        layers.push({
          s: crush(blip(sr, { from: f, dur: 0.02, decay: 0.004, wave: 'square', attack: 0.0005 }), 4),
          at: i * 0.024 + r() * 0.008,
          gain: 0.5 + 0.5 * r(),
          pan: r() - 0.5,
        });
      }
      return mix(sr, layers, 0.15);
    },
  ),
];
