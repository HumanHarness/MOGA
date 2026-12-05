// Typewriter: synthesised mechanical keys (a click exciting the housing's resonances, a type bar striking the platen),
// for typing text, captions and terminal reveals. Foley is hard to synthesise: these may later give way to recordings.
import { click, crinkle } from '../kit.ts';
import { type Recipe, sfx } from '../recipe.ts';
import { type Layer, type Mono, type Rand, add, expEnv, fmBell, mix, silence } from '../synth.ts';

/** One key: the key top's click, the type bar hitting the platen 12 ms later, and the key's return. `k` scales the
 * resonances so no two keys sound alike. */
function key(sr: number, r: Rand, k = 1, weight = 1): Mono {
  const out = silence(sr, 0.16);
  add(
    out,
    click(sr, r, {
      modes: [
        [1750 * k, 6, 1],
        [3300 * k, 8, 0.5],
        [720 * k, 4, 0.6],
      ],
      decay: 0.007,
      thump: [150 * k, 0.35 * weight],
      dur: 0.08,
    }),
    0,
    1,
  );
  const strike = click(sr, r, {
    modes: [
      [2500 * k, 30, 0.6],
      [4300 * k, 35, 0.35],
      [1150 * k, 12, 0.5],
    ],
    decay: 0.012,
    burst: 0.001,
    hp: 900,
    dur: 0.08,
  });
  add(out, strike, Math.round(0.012 * sr), 0.9);
  add(out, click(sr, r, { modes: [[2100 * k, 8, 1]], decay: 0.004, hp: 1200, dur: 0.04 }), Math.round(0.075 * sr), 0.25);
  return out;
}

export const typewriters: Recipe[] = [
  sfx(
    'typewriter',
    'key',
    1,
    2101,
    ['Typewriter key', '打字机按键'],
    ['One mechanical typewriter key strike, 0.09 s, for a single letter or a word appearing', '一次机械打字机按键敲击，0.09 秒，用于单个字母或词语出现'],
    ['key', 'mechanical', 'letter', 'text', 'foley'],
    (sr, r) => mix(sr, [{ s: key(sr, r) }]),
  ),
  sfx(
    'typewriter',
    'typing',
    2,
    2102,
    ['Typing run', '连续打字'],
    ['A short run of typewriter keys at a natural pace, 1.5 s, under a line of text typing on', '自然节奏的一串打字机按键声，1.5 秒，衬在一行文字逐字打出之下'],
    ['typing', 'run', 'text', 'caption', 'type-on', 'foley'],
    (sr, r) => {
      const layers: Layer[] = [];
      let t = 0;
      for (let i = 0; i < 11; i++) {
        layers.push({ s: key(sr, r, 0.93 + 0.14 * r(), 0.8 + 0.4 * r()), at: t, gain: 0.7 + 0.3 * r(), pan: (r() - 0.5) * 0.5 });
        t += 0.09 + 0.07 * r() + (i === 4 ? 0.08 : 0);
      }
      return mix(sr, layers);
    },
  ),
  sfx(
    'typewriter',
    'carriage-return',
    3,
    2103,
    ['Carriage return', '回车换行'],
    [
      'Margin bell, ratchet and carriage thunk, 0.9 s, for the end of a typed line or a new paragraph',
      '页边铃声、棘轮声与滑架撞击，0.9 秒，用于打字行尾或新段落',
    ],
    ['carriage', 'bell', 'ratchet', 'line', 'paragraph', 'foley'],
    (sr, r) => {
      const bell = fmBell(sr, 0.9, 2350, { ratio: 2.9, index: 1.2, decay: 0.25, indexDecay: 0.03 });
      const layers: Layer[] = [{ s: bell, gain: 0.45, pan: 0.3 }];
      let t = 0.16;
      for (let i = 0; i < 9; i++) {
        layers.push({
          s: click(sr, r, {
            modes: [
              [2800, 12, 1],
              [5200, 14, 0.4],
            ],
            decay: 0.003,
            hp: 1500,
            dur: 0.03,
          }),
          at: t,
          gain: 0.45,
          pan: 0.2 - i * 0.07,
        });
        t += 0.042 - i * 0.002;
      }
      const slide = crinkle(sr, r, { dur: 0.35, rate: 1200, lo: 1500, hi: 6000, env: expEnv(sr, 0.35, 0.05, 0.12) });
      layers.push({ s: slide, at: 0.18, gain: 0.25 });
      layers.push({
        s: click(sr, r, {
          modes: [
            [600, 5, 1],
            [1400, 6, 0.6],
            [2600, 8, 0.3],
          ],
          decay: 0.02,
          thump: [110, 0.8],
          dur: 0.2,
        }),
        at: t + 0.04,
        gain: 1,
        pan: -0.4,
      });
      return mix(sr, layers);
    },
  ),
  sfx(
    'typewriter',
    'space-bar',
    4,
    2104,
    ['Space bar', '空格键'],
    ['Deeper, hollow space-bar thunk, 0.12 s, for a pause between typed words or a soft confirm', '更低沉空洞的空格键闷响，0.12 秒，用于打字词间停顿或轻确认'],
    ['space-bar', 'thunk', 'hollow', 'pause', 'foley'],
    (sr, r) =>
      mix(sr, [
        {
          s: click(sr, r, {
            modes: [
              [420, 4, 1],
              [1100, 6, 0.6],
              [2300, 8, 0.3],
            ],
            decay: 0.014,
            thump: [100, 0.8],
            burst: 0.003,
            dur: 0.12,
          }),
        },
        { s: click(sr, r, { modes: [[1900, 8, 1]], decay: 0.004, hp: 1200, dur: 0.04 }), at: 0.07, gain: 0.25 },
      ]),
  ),
];
