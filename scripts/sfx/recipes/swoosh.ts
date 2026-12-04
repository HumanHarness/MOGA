// Swooshes: shorter, sharper cuts of air than a whoosh, for flicks, swipes and quick moves of small things.
import { whoosh } from '../kit.ts';
import { type Recipe, sfx } from '../recipe.ts';
import { biquad, expo, mix, mul, noise, pan, reverb, swell } from '../synth.ts';

export const swooshes: Recipe[] = [
  sfx(
    'swoosh',
    'quick-up',
    1,
    1201,
    ['Quick rising swoosh', '快速上扬嗖声'],
    ['Short swoosh that brightens as it goes, 0.3 s, for something flicked upward or popping open', '越来越亮的短促嗖声，0.3 秒，用于向上甩出或弹开'],
    ['quick', 'up', 'rising', 'flick', 'open'],
    (sr, r) => {
      const dur = 0.3;
      const x = mul(sr, biquad(noise(sr, dur, r), sr, 'bp', expo(900, 6500, dur), 1.4), swell(sr, dur, 0.22, 2.2, 1.2));
      return pan(x, sr, (t) => -0.2 + t);
    },
  ),
  sfx(
    'swoosh',
    'quick-down',
    2,
    1202,
    ['Quick falling swoosh', '快速下落嗖声'],
    ['Short swoosh that darkens as it falls, 0.3 s, for something dropping or closing', '越来越暗的短促下落嗖声，0.3 秒，用于下落或收起'],
    ['quick', 'down', 'falling', 'drop', 'close'],
    (sr, r) => {
      const dur = 0.32;
      const x = mul(sr, biquad(noise(sr, dur, r), sr, 'bp', expo(6000, 700, dur), 1.3), swell(sr, dur, 0.1, 1.6, 1.8));
      return pan(x, sr, (t) => 0.2 - t);
    },
  ),
  sfx(
    'swoosh',
    'whip',
    3,
    1203,
    ['Whip swoosh', '鞭甩嗖声'],
    ['Very fast whip of air, 0.4 s, for a whip pan or a snappy swap', '极快的鞭状气流，0.4 秒，用于甩镜或利落的切换'],
    ['whip', 'fast', 'snappy', 'whip-pan', 'swap'],
    (sr, r) =>
      reverb(whoosh(sr, r, { dur: 0.25, peak: 0.13, lo: 1400, hi: 7000, q: 1.2, air: 0.6, rise: 3, fall: 1.4, from: -0.9, to: 0.9 }), sr, {
        mix: 0.1,
        tail: 0.15,
      }),
  ),
  sfx(
    'swoosh',
    'cloth',
    4,
    1204,
    ['Cloth swish', '布料摆动声'],
    ['Soft fabric swish, 0.5 s, for a menu or a sheet sliding out', '柔软的布料摆动声，0.5 秒，用于菜单或面板滑出'],
    ['cloth', 'soft', 'fabric', 'menu', 'sheet'],
    (sr, r) => {
      const dur = 0.45;
      const n = noise(sr, dur, r, 'pink');
      const flutter = (t: number): number => 0.7 + 0.3 * Math.sin(t * 2 * Math.PI * 34 + Math.sin(t * 90));
      const x = mul(sr, biquad(n, sr, 'bp', expo(1100, 2600, dur), 0.6), (t) => flutter(t));
      return pan(mul(sr, x, swell(sr, dur, 0.18, 1.8, 1.6)), sr, (t) => -0.3 + t);
    },
  ),
  sfx(
    'swoosh',
    'swipe-soft',
    5,
    1205,
    ['Soft swipe', '轻柔划动'],
    ['Gentle finger-swipe swoosh, 0.4 s, for a carousel or a page swiping sideways', '轻柔的手指划动声，0.4 秒，用于轮播或页面横向滑动'],
    ['swipe', 'soft', 'carousel', 'page', 'ui'],
    (sr, r) => whoosh(sr, r, { dur: 0.4, peak: 0.16, lo: 700, hi: 2600, q: 0.8, rise: 1.6, fall: 2, from: 0.5, to: -0.5 }),
  ),
  sfx(
    'swoosh',
    'double-flick',
    6,
    1206,
    ['Double flick', '双击甩动'],
    ['Two tiny flicks in quick succession, 0.3 s, for a pair of items or a quick shake', '连续两下细小甩动，0.3 秒，用于成对元素或快速晃动'],
    ['double', 'flick', 'small', 'shake', 'pair'],
    (sr, r) =>
      mix(sr, [
        { s: whoosh(sr, r, { dur: 0.16, peak: 0.08, lo: 1500, hi: 6000, q: 1.3, from: -0.5, to: 0 }) },
        { s: whoosh(sr, r, { dur: 0.18, peak: 0.09, lo: 1300, hi: 5200, q: 1.3, from: 0, to: 0.5 }), at: 0.15, gain: 0.9 },
      ]),
  ),
];
