// Heavy scenes for measuring the preview and baking on a desktop: a project whose every picture and clip is made here by
// ffmpeg's own test sources (no third-party media), so anyone can rebuild it on any machine. Each composition pushes one
// kind of cost the stage pays per frame:
//   stress-dof-wall      120 cards with pictures, at many depths, a dolly with depth of field (blur per card)
//   stress-blur-letters  200 letters flying with motion blur (a streak filter per letter)
//   stress-4k-clips      9 clips of 3840×2160 at 60 fps playing at once (video decode)
//   stress-big-images    100 pictures of 4000×3000 panning and zooming (texture upload and scaling)
//   stress-trails        40 long 3D lines drawing themselves while the camera flies (a layer per line piece)
//   stress-nested        a composition 5 deep, each level holding the next and its own blurred cards
//   stress-reel          all of them one after another
//   node scripts/stress-project.ts [<dir>]   (default out/stress; media is made once and kept)
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const REPO = path.resolve(import.meta.dirname, '..');
const dir = path.resolve(REPO, process.argv[2] ?? 'out/stress');
const media = path.join(dir, 'media');
const comps = path.join(dir, 'compositions');
fs.mkdirSync(media, { recursive: true });
fs.mkdirSync(comps, { recursive: true });
fs.writeFileSync(path.join(dir, 'moga.json'), JSON.stringify({ name: 'Stress', lang: 'en' }, null, 2) + '\n');

/** A seeded random number in [0, 1): the same scenes on every machine. */
let seed = 7;
const rnd = () => (seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31;
const pick = <T>(xs: T[]) => xs[Math.floor(rnd() * xs.length)]!;
const r = (a: number, b: number) => +(a + rnd() * (b - a)).toFixed(1);

function ffmpeg(out: string, args: string[]) {
  if (fs.existsSync(out)) return;
  execFileSync('ffmpeg', ['-v', 'error', '-y', ...args, out], { stdio: 'inherit' });
}
const SOURCES = ['testsrc2', 'smptehdbars', 'mandelbrot', 'rgbtestsrc', 'cellauto', 'life'];
const source = (i: number, size: string, rate = 1) => {
  const s = SOURCES[i % SOURCES.length]!;
  const extra = s === 'cellauto' || s === 'life' ? '' : '';
  return `${s}=size=${size}:rate=${rate}${extra}`;
};
const hues = (i: number) => `hue=h=${(i * 47) % 360}`;

console.log('making pictures and clips (once) …');
for (let i = 0; i < 24; i++)
  ffmpeg(path.join(media, `card-${i}.jpg`), ['-f', 'lavfi', '-i', source(i, '800x600'), '-vf', hues(i), '-frames:v', '1', '-q:v', '3']);
for (let i = 0; i < 100; i++)
  ffmpeg(path.join(media, `big-${i}.jpg`), ['-f', 'lavfi', '-i', source(i, '4000x3000'), '-vf', hues(i), '-frames:v', '1', '-q:v', '4']);
for (let i = 0; i < 9; i++)
  ffmpeg(path.join(media, `clip4k-${i}.mp4`), [
    '-f',
    'lavfi',
    '-i',
    source(i, '3840x2160', 60),
    '-vf',
    hues(i),
    '-t',
    '8',
    '-c:v',
    'libx264',
    '-preset',
    'ultrafast',
    '-crf',
    '28',
    '-pix_fmt',
    'yuv420p',
    '-g',
    '60',
  ]);

const COLORS = ['{md.sys.color.primary}', '{md.sys.color.secondary}', '{md.sys.color.tertiary}', '{md.sys.color.on-surface}'];
const ease = (dur: number) => ({ curve: 'inOutCubic', dur });
type El = Record<string, unknown>;
const comp = (title: string, duration: number, elements: El[], extra: El = {}, fps = 30) => ({
  version: 2,
  meta: { title, width: 1920, height: 1080, fps, duration, theme: 'dark' },
  ...extra,
  elements,
});
const write = (name: string, c: object) => fs.writeFileSync(path.join(comps, `${name}.json`), JSON.stringify(c, null, 2) + '\n');
const busy = { overlap: 'a stress scene: crowded on purpose', crowded: 'a stress scene', overflow: 'a stress scene' };

// 120 cards at depth, a dolly with a wide aperture: each card blurred by its distance from focus
const wall = Array.from({ length: 120 }, (_, i) => ({
  id: `card${i}`,
  type: 'image',
  props: { src: `/media/card-${i % 24}.jpg`, x: r(-800, 2700), y: r(-500, 1600), z: r(-4000, 600), w: 480, h: 360, radius: 24 },
  allow: busy,
}));
write(
  'stress-dof-wall',
  comp('stress-dof-wall', 8, wall, {
    camera: {
      props: { lens: 1200, aperture: 40, focus: -800 },
      anim: [
        { prop: 'z', at: 0, dur: 8, from: 0, to: -2600, ease: ease(8) },
        { prop: 'x', at: 0, dur: 8, from: 700, to: 1200, ease: ease(8) },
        { prop: 'focus', at: 0, dur: 8, from: -800, to: -3200, ease: ease(8) },
      ],
    },
  }),
);

// 200 letters flying in and out with motion blur
const letters = Array.from({ length: 200 }, (_, i) => {
  const at = +(i * 0.02).toFixed(2);
  return {
    id: `l${i}`,
    type: 'text',
    motionBlur: 360,
    props: { text: String.fromCharCode(65 + (i % 26)), x: r(100, 1820), y: r(100, 980), fontSize: r(60, 180), color: pick(COLORS) },
    anim: [
      { prop: 'x', at, dur: 1.2, from: r(-400, 2300), ease: ease(1.2) },
      { prop: 'y', at, dur: 1.2, from: r(-300, 1400), ease: ease(1.2) },
      { prop: 'rotate', at, dur: 1.2, from: r(-180, 180), to: 0, ease: ease(1.2) },
      { prop: 'x', at: +(at + 4).toFixed(2), dur: 1.2, to: r(-400, 2300), ease: ease(1.2) },
      { prop: 'y', at: +(at + 4).toFixed(2), dur: 1.2, to: r(-300, 1400), ease: ease(1.2) },
    ],
    allow: busy,
  };
});
write('stress-blur-letters', comp('stress-blur-letters', 8, letters));

// nine 4K60 clips in a 3 × 3 grid
const clips = Array.from({ length: 9 }, (_, i) => ({
  id: `clip${i}`,
  type: 'video',
  props: { src: `/media/clip4k-${i}.mp4`, x: 320 + (i % 3) * 640, y: 180 + Math.floor(i / 3) * 360, w: 640, h: 360 },
  allow: busy,
}));
write('stress-4k-clips', comp('stress-4k-clips', 8, clips, {}, 60));

// 100 big pictures, each panning and zooming, ten on screen at a time
const big = Array.from({ length: 100 }, (_, i) => {
  const start = +((i * 0.08) % 7).toFixed(2);
  return {
    id: `big${i}`,
    type: 'image',
    start,
    end: Math.min(8, start + 1.5),
    props: { src: `/media/big-${i}.jpg`, x: r(300, 1620), y: r(200, 880), w: 800, h: 600 },
    anim: [
      { prop: 'scale', at: 0, dur: 1.5, from: 0.6, to: 1.4, ease: ease(1.5) },
      { prop: 'x', at: 0, dur: 1.5, to: r(300, 1620), ease: ease(1.5) },
    ],
    allow: busy,
  };
});
write('stress-big-images', comp('stress-big-images', 8, big));

// 40 long 3D lines drawing themselves while the camera flies past
const trails = Array.from({ length: 40 }, (_, i) => {
  const pts: number[][] = [];
  let x = r(-600, 2400),
    y = r(-300, 1300),
    z = r(-3000, 0);
  for (let k = 0; k < 60; k++) pts.push([+(x += r(-80, 80)).toFixed(0), +(y += r(-60, 60)).toFixed(0), +(z += r(-40, 80)).toFixed(0)]);
  return {
    id: `trail${i}`,
    type: 'shape',
    props: { points: pts, stroke: pick(COLORS), strokeWidth: r(4, 14), draw: 0 },
    anim: [{ prop: 'draw', at: r(0, 2), dur: 4, to: 1, ease: ease(4) }],
    allow: busy,
  };
});
write(
  'stress-trails',
  comp('stress-trails', 8, trails, {
    camera: {
      props: { lens: 1200, aperture: 20, focus: -1200 },
      anim: [
        { prop: 'z', at: 0, dur: 8, from: 600, to: -1800, ease: ease(8) },
        { prop: 'x', at: 0, dur: 8, from: 600, to: 1300, ease: ease(8) },
      ],
    },
  }),
);

// five compositions, each holding the next at 70 % and its own six blurred, turning cards
for (let level = 5; level >= 1; level--) {
  const own = Array.from({ length: 6 }, (_, i) => ({
    id: `n${level}c${i}`,
    type: 'image',
    props: { src: `/media/card-${(level * 6 + i) % 24}.jpg`, x: r(200, 1720), y: r(150, 930), w: 360, h: 270, blur: r(0, 12), radius: 20 },
    anim: [{ prop: 'rotate', at: 0, dur: 8, from: r(-30, 0), to: r(0, 30), ease: ease(8) }],
    allow: busy,
  }));
  const inner =
    level < 5
      ? [
          {
            id: `inner${level}`,
            type: 'composition',
            props: { composition: `stress-nested-${level + 1}`, x: 960, y: 540, w: 1920, h: 1080, scale: 0.7 },
            anim: [{ prop: 'rotate', at: 0, dur: 8, from: -6, to: 6, ease: ease(8) }],
            allow: busy,
          },
        ]
      : [];
  write(level === 1 ? 'stress-nested' : `stress-nested-${level}`, comp(`stress-nested-${level}`, 8, [...own, ...inner]));
}

// everything, one after another
const scenes = ['stress-dof-wall', 'stress-blur-letters', 'stress-4k-clips', 'stress-big-images', 'stress-trails', 'stress-nested'];
write(
  'stress-reel',
  comp(
    'stress-reel',
    scenes.length * 8,
    scenes.map((s, i) => ({ id: s, type: 'composition', start: i * 8, end: (i + 1) * 8, props: { composition: s, x: 960, y: 540, w: 1920, h: 1080 } })),
  ),
);
console.log(`stress project in ${path.relative(REPO, dir)}: ${fs.readdirSync(comps).length} compositions, ${fs.readdirSync(media).length} media files`);
