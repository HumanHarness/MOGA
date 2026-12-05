// Transitions: composite sounds made to sit across a cut, for scene changes, wipes and zooms.
import { blip, click, crinkle, hit, noiseRise, whoosh } from '../kit.ts';
import { type Recipe, sfx } from '../recipe.ts';
import { type Layer, biquad, crush, decimate, expo, fmBell, mix, mul, noise, osc, pan, reverb, silence, add, swell } from '../synth.ts';

export const transitions: Recipe[] = [
  sfx(
    'transition',
    'whoosh-hit',
    1,
    2201,
    ['Whoosh into hit', '呼啸接重击'],
    ['Fast whoosh that lands on a punchy hit, 1.2 s, for a hard scene change or a title smash cut', '快速呼啸后落在有力的打击上，1.2 秒，用于硬转场或标题猛切'],
    ['whoosh', 'hit', 'scene', 'smash-cut', 'title'],
    (sr, r) => {
      const air = whoosh(sr, r, { dur: 0.48, peak: 0.42, lo: 300, hi: 3500, rise: 2.6, fall: 0.8, air: 0.4, from: -0.7, to: 0.1 });
      const punch = hit(sr, r, { from: 150, to: 50, drop: 0.08, dur: 0.5, decay: 0.16, crack: 0.7, crackHz: 2800 });
      return reverb(
        mix(sr, [
          { s: air, gain: 0.8 },
          { s: punch, at: 0.44 },
        ]),
        sr,
        { mix: 0.14, tail: 0.35 },
      );
    },
  ),
  sfx(
    'transition',
    'swipe',
    2,
    2202,
    ['Swipe transition', '划动转场'],
    ['Sideways swoosh that ends in a soft click into place, 0.4 s, for a slide or push transition', '横向嗖声后轻轻咔哒到位，0.4 秒，用于滑动或推移转场'],
    ['swipe', 'slide', 'push', 'snap', 'ui'],
    (sr, r) => {
      const air = whoosh(sr, r, { dur: 0.38, peak: 0.22, lo: 600, hi: 3800, q: 1.1, from: 0.8, to: -0.6 });
      const land = click(sr, r, {
        modes: [
          [1600, 6, 1],
          [3200, 8, 0.4],
        ],
        decay: 0.006,
        thump: [160, 0.4],
        dur: 0.06,
      });
      return mix(sr, [{ s: air }, { s: land, at: 0.34, gain: 0.3, pan: -0.5 }]);
    },
  ),
  sfx(
    'transition',
    'zoom-in',
    3,
    2203,
    ['Zoom in', '推进放大'],
    [
      'Rising rush that punches through with a thump, 1.5 s, for a zoom-through or a push into the screen',
      '上升的冲刺声穿透并落下闷响，1.5 秒，用于穿越式变焦或推进屏幕',
    ],
    ['zoom', 'push', 'rush', 'through', 'camera'],
    (sr, r) => {
      const rush = noiseRise(sr, r, { dur: 0.8, lo: 300, hi: 6000, q: 1, power: 2.4 });
      const tone = mul(sr, osc(sr, 0.8, 'sine', expo(180, 720, 0.8)), (t) => (t / 0.8) ** 2.5);
      const out = whoosh(sr, r, { dur: 0.45, peak: 0.04, lo: 500, hi: 4500, rise: 1, fall: 1.6, from: 0, to: 0 });
      const thump = hit(sr, r, { from: 120, to: 48, drop: 0.08, dur: 0.4, decay: 0.12, crack: 0.3 });
      return reverb(mix(sr, [{ s: rush }, { s: tone, gain: 0.2 }, { s: out, at: 0.78, gain: 0.8 }, { s: thump, at: 0.8, gain: 0.8 }]), sr, {
        mix: 0.12,
        tail: 0.3,
      });
    },
  ),
  sfx(
    'transition',
    'zoom-out',
    4,
    2204,
    ['Zoom out', '拉远缩小'],
    ['Air pulling back and falling away, 1.3 s, for a pull-back reveal or zooming out of a screen', '气流后撤并下落远去，1.3 秒，用于后拉揭示或从屏幕中拉远'],
    ['zoom', 'pull-back', 'reveal', 'falling', 'camera'],
    (sr, r) => {
      const dur = 0.9;
      const air = mul(sr, biquad(noise(sr, dur, r, 'pink'), sr, 'bp', expo(5000, 300, dur), 1), swell(sr, dur, 0.08, 1, 1.4));
      const tone = mul(sr, osc(sr, dur, 'sine', expo(700, 160, dur)), swell(sr, dur, 0.06, 1, 2.2));
      return reverb(mix(sr, [{ s: air }, { s: tone, gain: 0.2 }]), sr, { mix: 0.22, tail: 0.4, width: 1 });
    },
  ),
  sfx(
    'transition',
    'glitch-cut',
    5,
    2205,
    ['Glitch cut', '故障转场'],
    ['Whoosh broken up by digital stutters, 0.6 s, for a glitch transition between tech scenes', '被数字卡顿切碎的呼啸，0.6 秒，用于科技场景间的故障转场'],
    ['glitch', 'cut', 'digital', 'tech', 'stutter'],
    (sr, r) => {
      const air = whoosh(sr, r, { dur: 0.6, peak: 0.3, lo: 500, hi: 4000, from: -0.6, to: 0.6 });
      const L = decimate(crush(air[0], 6), sr, (t) => (Math.floor(t * 25) % 2 ? 8 : 1));
      const R = decimate(crush(air[1], 6), sr, (t) => (Math.floor(t * 25 + 0.5) % 2 ? 8 : 1));
      const chirp = crush(blip(sr, { from: 2400, to: 600, glide: 0.05, dur: 0.08, decay: 0.03, wave: 'square' }), 5);
      return mix(sr, [{ s: [L, R] }, { s: chirp, at: 0.28, gain: 0.3, pan: 0.3 }, { s: chirp, at: 0.36, gain: 0.2, pan: -0.3 }]);
    },
  ),
  sfx(
    'transition',
    'page-turn',
    6,
    2206,
    ['Page turn', '翻页'],
    ['Paper page lifting and flipping over, 0.7 s, for a book, document or slide turning', '纸页掀起翻过，0.7 秒，用于书本、文档或幻灯片翻页'],
    ['page', 'paper', 'flip', 'book', 'document', 'foley'],
    (sr, r) => {
      const dur = 0.7;
      const rustle = crinkle(sr, r, {
        dur,
        rate: (t) => 400 + 3000 * Math.sin(Math.PI * Math.min(1, t / dur)) ** 2,
        lo: 1200,
        hi: 7000,
        env: swell(sr, dur, 0.38, 1.4, 1.2),
      });
      const air = whoosh(sr, r, { dur, peak: 0.42, lo: 500, hi: 2200, q: 0.6, from: 0.4, to: -0.4 });
      const flap = mul(sr, biquad(noise(sr, 0.05, r, 'pink'), sr, 'bp', 900, 1.2), (t) => Math.exp(-t / 0.012));
      return mix(sr, [
        { s: rustle, gain: 0.9 },
        { s: air, gain: 0.6 },
        { s: flap, at: 0.5, gain: 0.5, pan: -0.3 },
      ]);
    },
  ),
  sfx(
    'transition',
    'shutter',
    7,
    2207,
    ['Camera shutter', '相机快门'],
    [
      'Mechanical camera shutter, open and close, 0.2 s, for a snapshot, a freeze frame or a photo cut',
      '机械相机快门的开合声，0.2 秒，用于拍照、定格或照片转场',
    ],
    ['shutter', 'camera', 'photo', 'snapshot', 'freeze', 'foley'],
    (sr, r) => {
      const open = click(sr, r, {
        modes: [
          [2900, 10, 1],
          [5100, 12, 0.6],
          [1400, 6, 0.5],
        ],
        decay: 0.006,
        thump: [190, 0.35],
        dur: 0.06,
      });
      const curtain = mul(sr, biquad(noise(sr, 0.04, r), sr, 'bp', 4200, 1.5), (t) => Math.sin(Math.PI * Math.min(1, t / 0.04)));
      const close = click(sr, r, {
        modes: [
          [2300, 9, 1],
          [4300, 12, 0.5],
          [1100, 6, 0.6],
        ],
        decay: 0.009,
        thump: [150, 0.5],
        dur: 0.08,
      });
      const winder = mul(sr, biquad(osc(sr, 0.09, 'saw', 95), sr, 'bp', 1600, 2), (t) => Math.sin(Math.PI * Math.min(1, t / 0.09)) * 0.6);
      return mix(sr, [{ s: open }, { s: curtain, at: 0.008, gain: 0.25 }, { s: close, at: 0.07, gain: 0.9 }, { s: winder, at: 0.13, gain: 0.18 }]);
    },
  ),
  sfx(
    'transition',
    'reverse-cymbal',
    8,
    2208,
    ['Reverse cymbal', '反向镲片'],
    ['Shimmering cymbal swell sucked in to the cut, 1.6 s, to lead into a new scene or a drop', '闪烁的镲片渐强并在切点处吸入，1.6 秒，用于引入新场景或重拍'],
    ['reverse', 'cymbal', 'swell', 'lead-in', 'scene'],
    (sr, r) => {
      const dur = 1.5;
      const metal = fmBell(sr, dur, 420, { ratio: 2.37, index: 9, decay: 0.6, indexDecay: 0.9, partials: [3.91, 5.73, 7.13] });
      const hiss = biquad(noise(sr, dur, r), sr, 'hp', 5000);
      const forward = add(
        mul(sr, biquad(metal, sr, 'hp', 2500), (t) => Math.exp(-t / 0.5)),
        mul(sr, hiss, (t) => Math.exp(-t / 0.45)),
        0,
        0.7,
      );
      const swelled = forward.slice().reverse();
      return reverb(
        pan(swelled, sr, (t) => 0.3 * Math.sin(t * 3)),
        sr,
        { mix: 0.15, tail: 0.15 },
      );
    },
    { fadeOut: 0.012 },
  ),
  sfx(
    'transition',
    'magic',
    9,
    2209,
    ['Magic sparkle transition', '魔法闪光转场'],
    [
      'Airy whoosh with a cascade of tiny chimes, 1.7 s, for a magical reveal or a dreamy dissolve',
      '轻盈的呼啸伴随一串细小风铃，1.7 秒，用于魔法般的揭示或梦幻溶解',
    ],
    ['magic', 'sparkle', 'dreamy', 'dissolve', 'reveal'],
    (sr, r) => {
      const air = whoosh(sr, r, { dur: 1.0, peak: 0.45, lo: 900, hi: 5000, q: 0.7, air: 0.6, from: -0.7, to: 0.7 });
      const scale = [1760, 1975.5, 2217.5, 2637, 2960, 3520, 3951];
      const layers: Layer[] = [{ s: air, gain: 0.7 }];
      for (let i = 0; i < 12; i++) {
        layers.push({
          s: fmBell(sr, 0.5, scale[Math.floor(r() * scale.length)], { ratio: 3.01, index: 0.6, decay: 0.12, indexDecay: 0.03 }),
          at: 0.08 + i * 0.06 + r() * 0.03,
          gain: 0.2 + 0.15 * Math.sin((Math.PI * i) / 11),
          pan: -0.7 + (1.4 * i) / 11,
        });
      }
      return reverb(mix(sr, layers), sr, { mix: 0.3, tail: 0.6, room: 0.75 });
    },
  ),
  sfx(
    'transition',
    'slide-lock',
    10,
    2210,
    ['Slide and lock', '滑入锁定'],
    ['Short slide of air that locks into place with a latch, 0.7 s, for a panel or device snapping in', '短促滑动后以卡扣锁定到位，0.7 秒，用于面板或设备卡入'],
    ['slide', 'lock', 'latch', 'panel', 'snap'],
    (sr, r) => {
      const air = whoosh(sr, r, { dur: 0.42, peak: 0.3, lo: 400, hi: 2800, rise: 1.8, fall: 0.9, from: -0.6, to: 0 });
      const latch = click(sr, r, {
        modes: [
          [1200, 8, 1],
          [2600, 10, 0.7],
          [4700, 12, 0.3],
        ],
        decay: 0.01,
        thump: [130, 0.6],
        dur: 0.1,
      });
      const tick = click(sr, r, { modes: [[3400, 14, 1]], decay: 0.003, hp: 2000, dur: 0.03 });
      const body = silence(sr, 0.6);
      add(body, latch, Math.round(0.4 * sr), 0.45);
      add(body, tick, Math.round(0.43 * sr), 0.2);
      return reverb(mix(sr, [{ s: air, gain: 0.7 }, { s: body }]), sr, { mix: 0.08, tail: 0.15, room: 0.35 });
    },
  ),
];
