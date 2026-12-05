// Downers: falling pitch and energy, for exits, endings, power-downs and landings.
import { sweepTone } from '../kit.ts';
import { type Recipe, sfx } from '../recipe.ts';
import { biquad, expEnv, expo, mix, mul, noise, osc, pan, reverb, silence, add } from '../synth.ts';

export const downers: Recipe[] = [
  sfx(
    'downer',
    'pitch-drop',
    1,
    1801,
    ['Pitch drop', '音调下坠'],
    ['Synth tone sliding down and closing, 1.5 s, for an exit, a collapse or a scene winding down', '合成音下滑并逐渐收暗，1.5 秒，用于退场、收拢或场景收尾'],
    ['drop', 'falling', 'exit', 'collapse', 'synth'],
    (sr, r) => {
      const dur = 1.2;
      const tone = sweepTone(sr, r, { dur, freq: expo(440, 70, dur), cutoff: expo(5000, 250, dur), voices: 5 });
      return reverb(
        mul(sr, tone, (t) => (1 - t / dur) ** 1.2),
        sr,
        { mix: 0.15, tail: 0.3 },
      );
    },
  ),
  sfx(
    'downer',
    'power-down',
    2,
    1802,
    ['Power down', '断电关机'],
    [
      'Tape-stop power-down, the tone slowing to nothing, 1.0 s, for switching off or a screen going dark',
      '磁带停转式的断电声，音调减速至无，1.0 秒，用于关闭或屏幕变黑',
    ],
    ['power-down', 'tape-stop', 'off', 'shutdown', 'dark'],
    (sr) => {
      const dur = 1.0;
      const slow = (t: number): number => Math.max(0, 1 - t / dur) ** 1.8;
      const chord = silence(sr, dur);
      for (const [f, g] of [
        [220, 1],
        [330, 0.6],
        [440, 0.4],
      ] as const)
        add(
          chord,
          osc(sr, dur, 'saw', (t) => f * slow(t) + 1),
          0,
          g,
        );
      const x = biquad(chord, sr, 'lp', (t) => 200 + 3500 * slow(t), 1.1);
      return mix(sr, [{ s: mul(sr, x, (t) => slow(t) ** 0.3) }]);
    },
  ),
  sfx(
    'downer',
    'noise-fall',
    3,
    1803,
    ['Falling air', '下落气流'],
    [
      'Air that falls in pitch and fades, 1.5 s, for something dropping out of frame or a fade to black',
      '音高下落并渐弱的气流，1.5 秒，用于元素掉出画面或淡出到黑',
    ],
    ['noise', 'falling', 'fade', 'drop', 'exit'],
    (sr, r) => {
      const dur = 1.2;
      const x = mul(sr, biquad(noise(sr, dur, r, 'pink'), sr, 'bp', expo(6000, 180, dur), 1.2), (t) => Math.min(1, t / 0.08) * (1 - t / dur) ** 1.5);
      return reverb(
        pan(x, sr, (t) => 0.5 - t * 0.8),
        sr,
        { mix: 0.15, tail: 0.3 },
      );
    },
  ),
  sfx(
    'downer',
    'sub-drop',
    4,
    1804,
    ['Sub drop', '低频下坠'],
    ['Deep sine bass dropping away, 1.5 s, for a heavy landing or the beat after a build', '深沉的正弦低音向下坠落，1.5 秒，用于重落地或铺垫后的重拍'],
    ['sub', 'bass', 'drop', 'landing', 'beat'],
    (sr) => {
      const dur = 1.5;
      const x = mul(sr, osc(sr, dur, 'sine', expo(150, 32, 1.2)), expEnv(sr, dur, 0.004, 0.45));
      const harm = mul(sr, osc(sr, dur, 'sine', expo(300, 64, 1.2)), expEnv(sr, dur, 0.004, 0.2));
      return mix(sr, [{ s: x }, { s: harm, gain: 0.25 }]);
    },
  ),
];
