// The chat-only layout while tuning: whatever kind of element a change touched (a keyframe's speed curve, footage,
// a picture, a code layer), it is picked in 反馈与历史 and its before/after frames stay pinned over the list while a
// value under them is dragged, the after side redrawn as it moves.
// nsh test --target web test/chat-only-tune.test.tsx, against a seeded demo (node scripts/studio-seed.ts) given these
// steps over HTTP: patch_composition "结尾 logo 缓出放大进场" (logo anim scale 0.6→1, ease bezier 0.05,0.7,0.1,1),
// "开场实拍放大一点" (intro-footage scale 1.35, rate 0.6), "开场光晕调淡" (intro-glow opacity 0.35), add_code orbit into
// intro, then "code 层挪小一点、半透明" (orbit w 320, opacity 0.6).
import { open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;
const CHAT_ONLY = JSON.stringify({
  layout: {
    t: 'split',
    id: 'root',
    axis: 'row',
    kids: [
      { t: 'stack', id: 'a', tabs: ['chat'] },
      { t: 'stack', id: 'b', tabs: ['history'] },
    ],
  },
});
const el = (scene: string, id: string) => `/elements/${scene}/elements/${id}`;
const CASES = [
  {
    name: 'curve',
    step: '结尾 logo 缓出放大进场',
    unit: 'c:teaser/endcard/logo',
    knob: `tune-curve-${el('endcard', 'logo')}/anim/0/ease/bezier-plot`,
    drag: { x: 40, y: -20 },
  },
  {
    name: 'video',
    step: '开场实拍放大一点',
    unit: 'c:teaser/intro/intro-footage',
    knob: `tune-slider-${el('intro', 'intro-footage')}/props/scale`,
    drag: { x: 80 },
  },
  { name: 'image', step: '开场光晕调淡', unit: 'c:teaser/intro/intro-glow', knob: `tune-slider-${el('intro', 'intro-glow')}/props/opacity`, drag: { x: 120 } },
  { name: 'code', step: 'code 层挪小一点、半透明', unit: 'c:teaser/intro/orbit', knob: `tune-slider-${el('intro', 'orbit')}/props/w`, drag: { x: 120 } },
];

for (const colorScheme of ['light', 'dark'] as const)
  for (const c of CASES)
    test(`chat only: ${c.name} tuned, before/after in the history (${colorScheme})`, async () => {
      const app = await open('../App.tsx', {
        locale: 'zh-CN',
        width: 1440,
        height: 900,
        colorScheme,
        network: 'live',
        storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off', 'moga.layout.v2': CHAT_ONLY },
      });
      await app.waitFor(`id:history >> text:${c.step}`, { timeout: 20000 });
      await app.press(`id:history >> text:${c.step}`);
      await app.waitFor('id:compare-inline', { timeout: 10000 });
      // a step of one element opens on it, its knobs under the frames
      await app.waitFor(`id:${c.knob}`, { timeout: 5000 });
      await app.wait(3000);
      await app.screenshot(out(`tune-${c.name}-${colorScheme}`));
      await app.drag(`id:${c.knob}`, c.drag);
      await app.wait(1500);
      // the frames stayed in view over the list while the value moved
      if (!app.shows('id:stage-after')) throw new Error('the after frame left the panel while tuning');
      await app.screenshot(out(`tune-${c.name}-dragged-${colorScheme}`));
    }, 90000);
