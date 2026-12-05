// Clicks: tiny mechanical and interface clicks, for presses, toggles and selections.
import { blip, click } from '../kit.ts';
import { type Recipe, sfx } from '../recipe.ts';
import { add, mix, reverb } from '../synth.ts';

export const clicks: Recipe[] = [
  sfx(
    'click',
    'soft-ui',
    1,
    1401,
    ['Soft UI click', '柔和界面点击'],
    ['Soft, rounded interface click, 0.06 s, for a tap on a button or a cursor press', '柔和圆润的界面点击，0.06 秒，用于按钮轻点或光标按下'],
    ['soft', 'ui', 'tap', 'button', 'cursor'],
    (sr, r) =>
      mix(sr, [
        {
          s: click(sr, r, {
            modes: [
              [2200, 6, 1],
              [4100, 8, 0.4],
            ],
            decay: 0.006,
            thump: [180, 0.35],
            dur: 0.06,
          }),
        },
      ]),
  ),
  sfx(
    'click',
    'crisp',
    2,
    1402,
    ['Crisp click', '清脆点击'],
    ['Crisp, bright tick of a click, 0.06 s, for a precise selection or a small toggle', '清脆明亮的点击，0.06 秒，用于精确选中或小开关'],
    ['crisp', 'bright', 'select', 'precise', 'ui'],
    (sr, r) =>
      mix(sr, [
        {
          s: click(sr, r, {
            modes: [
              [3500, 10, 1],
              [6200, 12, 0.5],
            ],
            decay: 0.004,
            hp: 1500,
            dur: 0.05,
          }),
        },
      ]),
  ),
  sfx(
    'click',
    'mouse',
    3,
    1403,
    ['Mouse click', '鼠标点击'],
    ['Mouse button press and release, 0.09 s, for an on-screen pointer clicking', '鼠标按下与松开，0.09 秒，用于画面中的指针点击'],
    ['mouse', 'pointer', 'press', 'release', 'cursor'],
    (sr, r) =>
      mix(sr, [
        {
          s: click(sr, r, {
            modes: [
              [2600, 7, 1],
              [5200, 9, 0.4],
              [1200, 5, 0.3],
            ],
            decay: 0.005,
            thump: [220, 0.2],
            dur: 0.05,
          }),
        },
        {
          s: click(sr, r, {
            modes: [
              [3100, 7, 1],
              [5800, 9, 0.4],
            ],
            decay: 0.004,
            dur: 0.05,
          }),
          at: 0.07,
          gain: 0.45,
        },
      ]),
  ),
  sfx(
    'click',
    'toggle',
    4,
    1404,
    ['Toggle switch', '拨动开关'],
    ['Solid latching switch click, 0.07 s, for a toggle flipping on or a setting changing', '扎实的拨动开关卡扣声，0.07 秒，用于开关打开或设置切换'],
    ['toggle', 'switch', 'latch', 'setting', 'on'],
    (sr, r) =>
      mix(sr, [
        {
          s: click(sr, r, {
            modes: [
              [1300, 8, 1],
              [2700, 10, 0.6],
              [4800, 12, 0.25],
            ],
            decay: 0.008,
            thump: [140, 0.5],
            dur: 0.08,
          }),
        },
        { s: click(sr, r, { modes: [[3300, 12, 1]], decay: 0.003, hp: 2000, dur: 0.03 }), at: 0.012, gain: 0.3 },
      ]),
  ),
  sfx(
    'click',
    'wood',
    5,
    1405,
    ['Wooden click', '木质敲击'],
    ['Warm woodblock knock, 0.06 s, for a tactile, organic tap or a step in a sequence', '温暖的木鱼式敲击，0.06 秒，用于有触感的轻敲或序列中的一步'],
    ['wood', 'warm', 'knock', 'organic', 'step'],
    (sr, r) =>
      mix(sr, [
        {
          s: click(sr, r, {
            modes: [
              [680, 14, 1],
              [1260, 16, 0.5],
              [2350, 12, 0.25],
            ],
            decay: 0.022,
            hp: 200,
            dur: 0.12,
          }),
        },
      ]),
  ),
  sfx(
    'click',
    'glass',
    6,
    1406,
    ['Glass tap', '玻璃轻敲'],
    ['Light glassy tap with a short ring, 0.2 s, for a frosted card or a glass button', '带短暂余韵的玻璃轻敲，0.2 秒，用于磨砂卡片或玻璃按钮'],
    ['glass', 'light', 'ring', 'card', 'button'],
    (sr, r) =>
      reverb(
        click(sr, r, {
          modes: [
            [2950, 45, 1],
            [5300, 55, 0.5],
            [7900, 45, 0.25],
          ],
          decay: 0.035,
          hp: 1200,
          dur: 0.15,
        }),
        sr,
        {
          mix: 0.08,
          tail: 0.08,
          room: 0.3,
        },
      ),
  ),
  sfx(
    'click',
    'button-down',
    7,
    1407,
    ['Button press', '按钮按下'],
    ['Thick, satisfying button press, 0.09 s, for a primary call-to-action being pressed', '厚实有手感的按钮按下声，0.09 秒，用于主要操作按钮被按下'],
    ['button', 'press', 'thick', 'cta', 'confirm'],
    (sr, r) =>
      mix(sr, [
        {
          s: click(sr, r, {
            modes: [
              [900, 6, 1],
              [2100, 8, 0.6],
              [3800, 8, 0.2],
            ],
            decay: 0.01,
            thump: [120, 0.7],
            dur: 0.09,
          }),
        },
      ]),
  ),
  sfx(
    'click',
    'select',
    8,
    1408,
    ['Select click', '选中提示音'],
    ['Click with a tiny tonal blip, 0.08 s, for selecting an item in a list or a menu', '带细小音调的点击，0.08 秒，用于在列表或菜单中选中一项'],
    ['select', 'tonal', 'menu', 'list', 'ui'],
    (sr, r) => {
      const tap = click(sr, r, { modes: [[2400, 8, 1]], decay: 0.004, dur: 0.05 });
      return mix(sr, [{ s: add(blip(sr, { from: 1760, dur: 0.08, decay: 0.016, attack: 0.001 }), tap, 0, 0.6) }]);
    },
  ),
];
