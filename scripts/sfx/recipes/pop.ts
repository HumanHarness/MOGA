// Pops: short round pitched plosives, for things that appear, burst or bubble up.
import { blip, click } from '../kit.ts';
import { type Recipe, sfx } from '../recipe.ts';
import { add, biquad, expEnv, expo, mix, mul, noise, osc, reverb } from '../synth.ts';

export const pops: Recipe[] = [
  sfx(
    'pop',
    'soft',
    1,
    1301,
    ['Soft pop', '柔和啵声'],
    ['Round, soft mouth-like pop, 0.15 s, for a dot, badge or icon appearing', '圆润柔和的啵声，0.15 秒，用于圆点、徽标或图标出现'],
    ['soft', 'round', 'appear', 'badge', 'icon'],
    (sr) => mix(sr, [{ s: blip(sr, { from: 340, to: 760, glide: 0.028, dur: 0.15, decay: 0.035, attack: 0.003 }) }]),
  ),
  sfx(
    'pop',
    'bright',
    2,
    1302,
    ['Bright pop', '明亮啵声'],
    ['Small bright pop with a touch of room, 0.2 s, for a notification dot or a sticker landing', '带一点空间感的明亮小啵声，0.2 秒，用于提示红点或贴纸落下'],
    ['bright', 'small', 'notification', 'sticker'],
    (sr) =>
      reverb(blip(sr, { from: 700, to: 1650, glide: 0.018, dur: 0.12, decay: 0.022, wave: 'triangle', lp: 4000 }), sr, {
        mix: 0.12,
        tail: 0.12,
        room: 0.4,
      }),
  ),
  sfx(
    'pop',
    'bubble',
    3,
    1303,
    ['Bubble pop', '气泡啵声'],
    [
      'Wet bubble pop with a quick upward bloop, 0.18 s, for a bubble, a chat message or a playful entrance',
      '湿润的气泡啵声，带快速上扬，0.18 秒，用于气泡、聊天消息或俏皮的入场',
    ],
    ['bubble', 'playful', 'chat', 'message', 'wet'],
    (sr) => {
      const dur = 0.18;
      const f = (t: number): number => expo(280, 1250, 0.05)(t) * (1 + 0.04 * Math.sin(t * 2 * Math.PI * 38));
      const x = mul(sr, osc(sr, dur, 'sine', f), expEnv(sr, dur, 0.003, 0.04));
      return mix(sr, [{ s: x }]);
    },
  ),
  sfx(
    'pop',
    'low',
    4,
    1304,
    ['Low pop', '低沉啵声'],
    ['Deep, plump pop, 0.2 s, for a large button or a shape scaling in', '低沉饱满的啵声，0.2 秒，用于大按钮或图形放大出现'],
    ['low', 'deep', 'button', 'scale-in', 'shape'],
    (sr, r) => {
      const tone = blip(sr, { from: 150, to: 360, glide: 0.035, dur: 0.2, decay: 0.05, attack: 0.003 });
      const tap = click(sr, r, { modes: [[900, 3, 1]], decay: 0.006, dur: 0.05 });
      return mix(sr, [{ s: tone }, { s: tap, gain: 0.25 }]);
    },
  ),
  sfx(
    'pop',
    'trio',
    5,
    1305,
    ['Pop trio', '三连啵声'],
    ['Three soft pops rising in pitch, 0.4 s, for three items appearing in a stagger', '音高递升的三个柔和啵声，0.4 秒，用于三个元素依次出现'],
    ['trio', 'stagger', 'sequence', 'list', 'appear'],
    (sr) =>
      mix(sr, [
        { s: blip(sr, { from: 380, to: 620, glide: 0.022, dur: 0.14, decay: 0.03 }), pan: -0.3 },
        { s: blip(sr, { from: 480, to: 780, glide: 0.022, dur: 0.14, decay: 0.03 }), at: 0.1, pan: 0 },
        { s: blip(sr, { from: 600, to: 980, glide: 0.022, dur: 0.16, decay: 0.035 }), at: 0.2, pan: 0.3 },
      ]),
  ),
  sfx(
    'pop',
    'cork',
    6,
    1306,
    ['Cork pop', '瓶塞啵声'],
    ['Hollow cork-like pop, 0.18 s, for a reveal that opens or a lid coming off', '空洞的瓶塞啵声，0.18 秒，用于打开式揭示或盖子弹开'],
    ['cork', 'hollow', 'open', 'reveal', 'lid'],
    (sr, r) => {
      const dur = 0.2;
      const air = mul(sr, biquad(noise(sr, dur, r), sr, 'bp', expo(1400, 700, 0.06), 6), expEnv(sr, dur, 0.001, 0.02));
      const tone = blip(sr, { from: 820, to: 430, glide: 0.04, dur, decay: 0.03, attack: 0.002 });
      return mix(sr, [{ s: add(tone, air, 0, 0.6) }]);
    },
  ),
];
