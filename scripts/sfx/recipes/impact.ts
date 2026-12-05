// Impacts: hits, booms and thuds, for things landing, logos stamping and cuts with weight.
import { click, hit } from '../kit.ts';
import { type Recipe, sfx } from '../recipe.ts';
import { add, biquad, expEnv, expo, fmBell, mix, mul, noise, onePole, reverb, saturate } from '../synth.ts';

export const impacts: Recipe[] = [
  sfx(
    'impact',
    'boom',
    1,
    1901,
    ['Deep boom', '低沉轰鸣'],
    [
      'Deep round boom with a short room tail, 1.6 s, for a title slamming in or a big reveal',
      '深沉圆润的轰鸣，带短暂空间尾音，1.6 秒，用于标题重重砸入或大揭示',
    ],
    ['boom', 'deep', 'title', 'reveal', 'big'],
    (sr, r) => reverb(hit(sr, r, { from: 110, to: 42, drop: 0.25, dur: 1.2, decay: 0.42, crack: 0.35, crackHz: 1800 }), sr, { mix: 0.18, tail: 0.6 }),
  ),
  sfx(
    'impact',
    'punchy',
    2,
    1902,
    ['Punchy hit', '有力打击'],
    ['Tight, punchy hit, 0.6 s, for a cut on the beat or a word landing', '紧实有力的打击，0.6 秒，用于卡点剪辑或文字落定'],
    ['punchy', 'tight', 'beat', 'cut', 'word'],
    (sr, r) =>
      reverb(saturate(hit(sr, r, { from: 170, to: 55, drop: 0.07, dur: 0.45, decay: 0.14, crack: 0.8, crackHz: 3000 }), 1.6), sr, {
        mix: 0.1,
        tail: 0.2,
        room: 0.4,
      }),
  ),
  sfx(
    'impact',
    'soft-thud',
    3,
    1903,
    ['Soft thud', '柔和闷响'],
    ['Muffled soft thud, 0.4 s, for a card, photo or panel settling onto the page', '沉闷柔和的闷响，0.4 秒，用于卡片、照片或面板落在页面上'],
    ['soft', 'thud', 'land', 'card', 'settle'],
    (sr, r) =>
      mix(sr, [{ s: onePole(hit(sr, r, { from: 130, to: 62, drop: 0.05, dur: 0.35, decay: 0.08, crack: 0.15, crackHz: 900, body: 0.5 }), sr, 'lp', 900) }]),
  ),
  sfx(
    'impact',
    'metal',
    4,
    1904,
    ['Metal hit', '金属撞击'],
    [
      'Struck metal plate with a ringing tail, 1.6 s, for an industrial title or a hard-edged logo',
      '敲击金属板并带鸣响尾音，1.6 秒，用于工业风标题或硬朗的标志',
    ],
    ['metal', 'clang', 'ring', 'industrial', 'logo'],
    (sr, r) => {
      const dur = 1.5;
      const ring = fmBell(sr, dur, 196, { ratio: 1.41, index: 5, decay: 0.45, indexDecay: 0.05, partials: [2.32, 3.73, 5.12] });
      const strike = hit(sr, r, { from: 140, to: 70, drop: 0.05, dur: 0.4, decay: 0.08, crack: 1, crackHz: 3500 });
      return reverb(mix(sr, [{ s: biquad(ring, sr, 'hp', 150) }, { s: strike, gain: 0.7 }]), sr, { mix: 0.16, tail: 0.5 });
    },
  ),
  sfx(
    'impact',
    'cinematic',
    5,
    1905,
    ['Cinematic hit', '电影感重击'],
    [
      'Huge layered hit with a long hall tail, 3.4 s, for a trailer title card or the climax of a film',
      '巨大的多层重击，带悠长大厅尾音，3.4 秒，用于预告片标题卡或影片高潮',
    ],
    ['cinematic', 'trailer', 'huge', 'climax', 'title'],
    (sr, r) => {
      const dur = 2.2;
      const low = hit(sr, r, { from: 90, to: 34, drop: 0.4, dur, decay: 0.75, crack: 0.5, crackHz: 1500, body: 0.6 });
      const blast = mul(sr, biquad(noise(sr, dur, r, 'pink'), sr, 'lp', expo(6000, 300, 0.6)), expEnv(sr, dur, 0.002, 0.18));
      const metal = fmBell(sr, dur, 110, { ratio: 1.73, index: 3, decay: 0.6, indexDecay: 0.08 });
      const dry = mix(sr, [{ s: saturate(low, 1.4) }, { s: blast, gain: 0.45 }, { s: metal, gain: 0.18 }]);
      return reverb(dry, sr, { mix: 0.2, tail: 1.4, room: 0.88, damp: 0.5 });
    },
    { fadeOut: 0.25 },
  ),
  sfx(
    'impact',
    'slam',
    6,
    1906,
    ['Slam', '猛力砸下'],
    ['Wooden door-like slam in a small room, 0.8 s, for a panel snapping shut or a hard stop', '小房间里木门般的猛力关闭声，0.8 秒，用于面板猛然合上或急停'],
    ['slam', 'door', 'wood', 'shut', 'stop'],
    (sr, r) => {
      const low = hit(sr, r, { from: 95, to: 52, drop: 0.04, dur: 0.6, decay: 0.12, crack: 0.9, crackHz: 2200, body: 0.6 });
      const wood = click(sr, r, {
        modes: [
          [420, 6, 1],
          [880, 8, 0.6],
          [1650, 8, 0.3],
        ],
        decay: 0.04,
        burst: 0.004,
        hp: 150,
        dur: 0.3,
      });
      return reverb(mix(sr, [{ s: low }, { s: wood, gain: 0.8 }]), sr, { mix: 0.18, tail: 0.35, room: 0.45, damp: 0.6 });
    },
  ),
  sfx(
    'impact',
    'logo-sting',
    7,
    1907,
    ['Logo sting', '标志定格'],
    ['Bright hit with a shimmering bell chord, 2.3 s, for a logo reveal or an end card', '明亮的打击伴随闪烁的钟和弦，2.3 秒，用于标志揭示或片尾卡'],
    ['logo', 'sting', 'bright', 'chord', 'end-card'],
    (sr, r) => {
      const dur = 1.8;
      const strike = hit(sr, r, { from: 150, to: 50, drop: 0.12, dur: 0.8, decay: 0.2, crack: 0.6, crackHz: 3000 });
      const chord = [523.25, 659.25, 783.99, 1046.5].map((f, i) => ({
        s: fmBell(sr, dur, f, { ratio: 2, index: 1.3, decay: 0.6, indexDecay: 0.08 }),
        gain: 0.28,
        pan: -0.4 + i * 0.27,
      }));
      return reverb(mix(sr, [{ s: strike, gain: 0.9 }, ...chord]), sr, { mix: 0.28, tail: 0.9, room: 0.8 });
    },
    { fadeOut: 0.2 },
  ),
  sfx(
    'impact',
    'stamp',
    8,
    1908,
    ['Stamp', '盖章'],
    [
      'Short firm stamp on a desk, 0.5 s, for a seal, an "approved" badge or a word stamped on screen',
      '在桌面上短促有力的盖章声，0.5 秒，用于印章、“已批准”徽标或文字盖印上屏',
    ],
    ['stamp', 'firm', 'seal', 'badge', 'approved'],
    (sr, r) => {
      const thud = hit(sr, r, { from: 150, to: 75, drop: 0.03, dur: 0.35, decay: 0.07, crack: 0.6, crackHz: 1300, body: 0.5 });
      const slap = click(sr, r, {
        modes: [
          [1100, 3, 1],
          [2600, 4, 0.5],
        ],
        decay: 0.008,
        burst: 0.004,
        dur: 0.1,
        hp: 500,
      });
      return reverb(add(thud, slap, 0, 0.6), sr, { mix: 0.08, tail: 0.15, room: 0.3 });
    },
  ),
];
