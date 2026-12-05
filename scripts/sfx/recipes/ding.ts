// Dings: bells and chimes, for notifications, success, errors and sparkle.
import { type Recipe, sfx } from '../recipe.ts';
import { type Layer, biquad, expEnv, fmBell, mix, mul, osc, reverb } from '../synth.ts';

/** A soft mallet note: a sine with a little FM, quick to strike and quick to settle (a marimba-like chime). */
const mallet = (sr: number, f: number, dur: number, decay: number) => fmBell(sr, dur, f, { ratio: 1, index: 1.2, decay, indexDecay: 0.03 });

export const dings: Recipe[] = [
  sfx(
    'ding',
    'notification',
    1,
    1601,
    ['Notification ding', '通知叮声'],
    ['Clear single bell ding, 1.3 s, for a notification, a message arriving or a highlight', '清亮的单声铃叮，1.3 秒，用于通知、消息到达或重点强调'],
    ['notification', 'bell', 'message', 'alert', 'highlight'],
    (sr) => reverb(fmBell(sr, 1.0, 1318.5, { ratio: 2, index: 1.6, decay: 0.32, indexDecay: 0.05, partials: [2.98] }), sr, { mix: 0.18, tail: 0.5, room: 0.6 }),
  ),
  sfx(
    'ding',
    'success',
    2,
    1602,
    ['Success chime', '成功提示音'],
    [
      'Two rising mallet notes, bright and friendly, 1.1 s, for a task done, a check mark or a saved state',
      '两个上行的木槌音，明亮友好，1.1 秒，用于任务完成、打勾或保存成功',
    ],
    ['success', 'done', 'check', 'confirm', 'positive'],
    (sr) =>
      reverb(
        mix(sr, [
          { s: mallet(sr, 1046.5, 0.5, 0.18), pan: -0.15 },
          { s: mallet(sr, 1568, 0.7, 0.26), at: 0.11, pan: 0.15 },
        ]),
        sr,
        { mix: 0.16, tail: 0.4, room: 0.55 },
      ),
  ),
  sfx(
    'ding',
    'soft-bell',
    3,
    1603,
    ['Soft bell', '柔和钟声'],
    ['Warm, gentle bell with a long soft ring, 2.2 s, for a calm reveal or the end of a section', '温暖柔和、余韵悠长的钟声，2.2 秒，用于平静的揭示或段落结束'],
    ['soft', 'warm', 'calm', 'reveal', 'ending'],
    (sr) => reverb(fmBell(sr, 1.8, 880, { ratio: 1.4, index: 1.4, decay: 0.55, indexDecay: 0.12, partials: [2.0, 3.01] }), sr, { mix: 0.22, tail: 0.7 }),
  ),
  sfx(
    'ding',
    'glass',
    4,
    1604,
    ['Glass ding', '玻璃叮声'],
    ['High crystal ding, 1.3 s, for a sparkle on a glass surface or a premium detail', '高亮的水晶叮声，1.3 秒，用于玻璃质感上的闪光或高级细节'],
    ['glass', 'crystal', 'high', 'sparkle', 'premium'],
    (sr) => reverb(fmBell(sr, 0.9, 2093, { ratio: 2.76, index: 0.9, decay: 0.25, indexDecay: 0.04, partials: [2.76, 5.4] }), sr, { mix: 0.2, tail: 0.5 }),
  ),
  sfx(
    'ding',
    'error',
    5,
    1605,
    ['Error tone', '错误提示音'],
    ['Two soft falling notes, 0.7 s, for an error, a wrong input or a gentle "no"', '两个柔和的下行音，0.7 秒，用于错误、输入有误或温和的否定'],
    ['error', 'wrong', 'negative', 'falling', 'warning'],
    (sr) => {
      const note = (f: number, dur: number) => mul(sr, biquad(osc(sr, dur, 'triangle', f), sr, 'lp', 2200), expEnv(sr, dur, 0.004, 0.09));
      return reverb(mix(sr, [{ s: note(659.3, 0.3) }, { s: note(493.9, 0.4), at: 0.14 }]), sr, { mix: 0.1, tail: 0.25, room: 0.4 });
    },
  ),
  sfx(
    'ding',
    'sparkle',
    6,
    1606,
    ['Sparkle chime', '闪烁风铃'],
    ['Quick rising run of tiny bells, 1.3 s, for a magic moment, stars or a shiny highlight', '一串快速上行的细小铃音，1.3 秒，用于魔法时刻、星光或闪亮的强调'],
    ['sparkle', 'magic', 'shimmer', 'stars', 'arpeggio'],
    (sr, r) => {
      const notes = [1568, 1760, 2093, 2349, 2637, 3136];
      const layers: Layer[] = notes.map((f, i) => ({
        s: fmBell(sr, 0.6, f, { ratio: 3.01, index: 0.8, decay: 0.16, indexDecay: 0.03 }),
        at: i * 0.055 + r() * 0.008,
        gain: 0.55 + 0.1 * i,
        pan: -0.6 + (1.2 * i) / (notes.length - 1),
      }));
      return reverb(mix(sr, layers), sr, { mix: 0.3, tail: 0.6, room: 0.7 });
    },
  ),
];
