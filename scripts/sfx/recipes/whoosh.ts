// Whooshes: air moving past the camera, for things that slide, fly or sweep across the frame.
import { whoosh } from '../kit.ts';
import { type Recipe, sfx } from '../recipe.ts';
import { add, biquad, mix, mul, noise, osc, pan, points, reverb, swell } from '../synth.ts';

export const whooshes: Recipe[] = [
  sfx(
    'whoosh',
    'fast-soft',
    1,
    1101,
    ['Fast soft whoosh', '快速柔和呼啸'],
    ['Short airy whoosh, 0.8 s, for a slide-in or a card entering', '短促轻柔的风声，0.8 秒，用于滑入或卡片进场'],
    ['fast', 'soft', 'slide', 'enter', 'card'],
    (sr, r) => reverb(whoosh(sr, r, { dur: 0.6, peak: 0.3, lo: 320, hi: 1900, from: -0.6, to: 0.6 }), sr, { mix: 0.12, tail: 0.25 }),
  ),
  sfx(
    'whoosh',
    'fast-bright',
    2,
    1102,
    ['Fast bright whoosh', '快速明亮呼啸'],
    ['Crisp bright whoosh with airy top, 0.7 s, for a quick title fly-in', '清脆明亮、带高频气声的呼啸，0.7 秒，用于标题快速飞入'],
    ['fast', 'bright', 'title', 'fly-in'],
    (sr, r) =>
      reverb(whoosh(sr, r, { dur: 0.5, peak: 0.24, lo: 700, hi: 4800, q: 1.1, air: 0.7, from: -0.7, to: 0.7 }), sr, {
        mix: 0.1,
        tail: 0.2,
      }),
  ),
  sfx(
    'whoosh',
    'slow-airy',
    3,
    1103,
    ['Slow airy whoosh', '缓慢空气呼啸'],
    ['Slow breathy pass of air, 1.8 s, for a gentle camera move or a large panel drifting in', '缓慢的气流掠过，1.8 秒，用于轻柔的镜头移动或大面板缓缓移入'],
    ['slow', 'airy', 'camera', 'drift', 'gentle'],
    (sr, r) =>
      reverb(whoosh(sr, r, { dur: 1.4, peak: 0.8, lo: 260, hi: 2300, q: 0.7, air: 0.5, rise: 1.6, fall: 1.4, from: -0.8, to: 0.8 }), sr, {
        mix: 0.18,
        tail: 0.4,
      }),
  ),
  sfx(
    'whoosh',
    'deep',
    4,
    1104,
    ['Deep whoosh', '低沉呼啸'],
    ['Low, full-bodied whoosh, 1.3 s, for a big shape or a full-screen panel sweeping past', '低沉饱满的呼啸，1.3 秒，用于大图形或整屏面板扫过'],
    ['deep', 'low', 'heavy', 'panel', 'sweep'],
    (sr, r) => {
      const body = whoosh(sr, r, { dur: 1.0, peak: 0.5, lo: 110, hi: 750, q: 0.8, from: -0.4, to: 0.4 });
      return reverb(body, sr, { mix: 0.15, tail: 0.35 });
    },
  ),
  sfx(
    'whoosh',
    'short-tight',
    5,
    1105,
    ['Short tight whoosh', '短促紧致呼啸'],
    ['Tight, close whoosh, 0.4 s, for a snappy UI element sliding into place', '紧凑贴耳的短呼啸，0.4 秒，用于界面元素利落地滑到位'],
    ['short', 'tight', 'ui', 'snap', 'slide'],
    (sr, r) => whoosh(sr, r, { dur: 0.35, peak: 0.18, lo: 500, hi: 3200, q: 1.3, rise: 2.4, fall: 1.8, from: -0.3, to: 0.3 }),
  ),
  sfx(
    'whoosh',
    'double',
    6,
    1106,
    ['Double whoosh', '往返双呼啸'],
    ['Two quick passes, there and back, 1.1 s, for an element that swings out and returns', '一去一回两次快速掠过，1.1 秒，用于元素甩出又回位'],
    ['double', 'back-and-forth', 'swing', 'return'],
    (sr, r) =>
      reverb(
        mix(sr, [
          { s: whoosh(sr, r, { dur: 0.42, peak: 0.2, lo: 400, hi: 2600, from: -0.7, to: 0.5 }) },
          { s: whoosh(sr, r, { dur: 0.45, peak: 0.22, lo: 360, hi: 2300, from: 0.6, to: -0.6 }), at: 0.38, gain: 0.85 },
        ]),
        sr,
        { mix: 0.12, tail: 0.25 },
      ),
  ),
  sfx(
    'whoosh',
    'reverse',
    7,
    1107,
    ['Reverse whoosh', '反向吸入呼啸'],
    ['Air that swells and is sucked in to a sharp stop, 1.1 s, to lead into a cut or a reveal', '气流渐强后被骤然吸入停止，1.1 秒，用于引向剪切点或揭示'],
    ['reverse', 'suck', 'build', 'cut', 'reveal'],
    (sr, r) =>
      reverb(whoosh(sr, r, { dur: 1.0, peak: 0.93, lo: 250, hi: 3800, q: 0.9, air: 0.4, rise: 3, fall: 0.8, from: 0.6, to: -0.1 }), sr, {
        mix: 0.08,
        tail: 0.12,
      }),
    { fadeOut: 0.015 },
  ),
  sfx(
    'whoosh',
    'tonal',
    8,
    1108,
    ['Tonal whoosh', '带音高的呼啸'],
    ['Whoosh with a soft Doppler tone in it, 1.1 s, for an icon or logo flying past', '带柔和多普勒音调的呼啸，1.1 秒，用于图标或标志飞过'],
    ['tonal', 'doppler', 'fly-by', 'logo', 'icon'],
    (sr, r) => {
      const dur = 0.8;
      const air = whoosh(sr, r, { dur, peak: 0.4, lo: 380, hi: 2600, from: -0.8, to: 0.8 });
      const tone = mul(
        sr,
        osc(
          sr,
          dur,
          'triangle',
          points(
            [
              [0, 520],
              [0.4, 640],
              [0.8, 380],
            ],
            true,
          ),
        ),
        swell(sr, dur, 0.4, 2.5, 2),
      );
      const t = pan(biquad(tone, sr, 'lp', 1800), sr, (s) => -0.8 + (1.6 * s) / dur);
      return reverb(mix(sr, [{ s: air }, { s: t, gain: 0.22 }]), sr, { mix: 0.14, tail: 0.3 });
    },
  ),
  sfx(
    'whoosh',
    'heavy',
    9,
    1109,
    ['Heavy whoosh', '厚重呼啸'],
    ['Weighty whoosh with a sub layer, 1.5 s, for a big headline or a scene swinging in', '带低频层的厚重呼啸，1.5 秒，用于大标题或场景整体甩入'],
    ['heavy', 'sub', 'big', 'headline', 'scene'],
    (sr, r) => {
      const dur = 1.1;
      const air = whoosh(sr, r, { dur, peak: 0.55, lo: 90, hi: 1300, q: 0.8, air: 0.25, from: -0.6, to: 0.6 });
      const sub = mul(
        sr,
        osc(
          sr,
          dur,
          'sine',
          points(
            [
              [0, 55],
              [0.55, 75],
              [1.1, 45],
            ],
            true,
          ),
        ),
        swell(sr, dur, 0.55, 2, 2),
      );
      return reverb(mix(sr, [{ s: air }, { s: sub, gain: 0.35 }]), sr, { mix: 0.15, tail: 0.4 });
    },
  ),
  sfx(
    'whoosh',
    'wind-pass',
    10,
    1110,
    ['Wind pass', '风声掠过'],
    ['Long soft gust of wind, 2.2 s, under a slow pan across a landscape or a long scroll', '悠长柔和的一阵风，2.2 秒，衬在缓慢横摇或长滚动之下'],
    ['wind', 'long', 'soft', 'pan', 'scroll', 'ambient'],
    (sr, r) => {
      const dur = 1.8;
      const env = swell(sr, dur, 0.8, 1.5, 1.3);
      const n = noise(sr, dur, r, 'pink');
      const wob = (t: number): number => 1 + 0.25 * Math.sin(t * 7.1) + 0.15 * Math.sin(t * 13.3 + 1);
      const x = add(
        biquad(
          n,
          sr,
          'bp',
          (t) =>
            points(
              [
                [0, 300],
                [0.8, 1400],
                [1.8, 380],
              ],
              true,
            )(t) * wob(t),
          0.6,
        ),
        biquad(noise(sr, dur, r), sr, 'bp', (t) => 2600 * wob(t + 0.4), 2),
        0,
        0.12,
      );
      return reverb(
        pan(mul(sr, x, env), sr, (t) => -0.8 + (1.6 * t) / dur),
        sr,
        { mix: 0.2, tail: 0.4 },
      );
    },
  ),
];
