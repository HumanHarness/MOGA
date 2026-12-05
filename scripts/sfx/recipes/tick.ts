// Ticks: clock and counter ticks, for time passing, timers and numbers counting.
import { click } from '../kit.ts';
import { type Recipe, sfx } from '../recipe.ts';
import { type Layer, mix } from '../synth.ts';

export const ticks: Recipe[] = [
  sfx(
    'tick',
    'clock',
    1,
    1501,
    ['Clock tick-tock', '时钟滴答'],
    ['One tick and one tock of a small clock, 0.5 s, for a timer, a deadline or time passing', '小钟的一声滴一声答，0.5 秒，用于计时、截止时间或时间流逝'],
    ['clock', 'tick-tock', 'timer', 'time', 'deadline'],
    (sr, r) =>
      mix(sr, [
        {
          s: click(sr, r, {
            modes: [
              [3300, 18, 1],
              [5400, 22, 0.4],
              [1700, 10, 0.3],
            ],
            decay: 0.006,
            hp: 800,
            dur: 0.05,
          }),
          pan: -0.1,
        },
        {
          s: click(sr, r, {
            modes: [
              [2700, 18, 1],
              [4600, 22, 0.4],
              [1400, 10, 0.3],
            ],
            decay: 0.006,
            hp: 800,
            dur: 0.05,
          }),
          at: 0.5,
          gain: 0.85,
          pan: 0.1,
        },
      ]),
  ),
  sfx(
    'tick',
    'soft',
    2,
    1502,
    ['Soft tick', '轻柔滴答'],
    ['Single soft, dry tick, 0.06 s, for a step of a progress bar or a subtle beat', '单个轻柔干净的滴答，0.06 秒，用于进度条的一格或细微节拍'],
    ['soft', 'single', 'progress', 'beat', 'subtle'],
    (sr, r) =>
      mix(sr, [
        {
          s: click(sr, r, {
            modes: [
              [1900, 9, 1],
              [3600, 10, 0.3],
            ],
            decay: 0.004,
            hp: 900,
            dur: 0.05,
          }),
        },
      ]),
  ),
  sfx(
    'tick',
    'metronome',
    3,
    1503,
    ['Metronome tock', '节拍器敲击'],
    ['Woody metronome tock, 0.09 s, for a beat, a countdown step or a rhythmic cut', '木质节拍器敲击，0.09 秒，用于节拍、倒计时一步或节奏剪辑'],
    ['metronome', 'wood', 'beat', 'countdown', 'rhythm'],
    (sr, r) =>
      mix(sr, [
        {
          s: click(sr, r, {
            modes: [
              [1500, 22, 1],
              [2950, 22, 0.35],
              [800, 10, 0.3],
            ],
            decay: 0.012,
            thump: [260, 0.2],
            hp: 300,
            dur: 0.09,
          }),
        },
      ]),
  ),
  sfx(
    'tick',
    'counter',
    4,
    1504,
    ['Counter ticks', '计数滚动'],
    ['Fast run of ticks that speeds up then settles, 1.0 s, under a number counting up', '先加速后放缓的一串快速滴答，1.0 秒，衬在数字滚动增长之下'],
    ['counter', 'number', 'count-up', 'run', 'stat'],
    (sr, r) => {
      const layers: Layer[] = [];
      let t = 0;
      for (let i = 0; i < 22; i++) {
        const k = i / 21;
        const gap = 0.085 - 0.06 * Math.sin(k * Math.PI);
        const f = 2600 + 500 * r();
        layers.push({
          s: click(sr, r, {
            modes: [
              [f, 14, 1],
              [f * 1.9, 16, 0.3],
            ],
            decay: 0.003,
            hp: 1200,
            dur: 0.03,
          }),
          at: t,
          gain: 0.55 + 0.3 * r() + (i === 21 ? 0.3 : 0),
          pan: (r() - 0.5) * 0.3,
        });
        t += gap;
      }
      return mix(sr, layers);
    },
  ),
];
