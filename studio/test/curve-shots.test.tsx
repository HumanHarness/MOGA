// A keyframe's speed curve in the tune panel: the agent keyframed the end logo's scale on an ease-out bezier, and the
// panel under it draws that curve with its two handles, the four numbers, and curves to start from. A handle dragged and
// a curve picked follow on the after side.
// nsh test --target web test/curve-shots.test.tsx, against a seeded demo with that change waiting for a look.
import { expect, open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;
const LOGO = 'c:teaser/endcard/logo';
const CURVE = 'tune-curve-/elements/endcard/elements/logo/anim/0/ease/bezier';

for (const colorScheme of ['light', 'dark'] as const)
  test(`a keyframe's speed curve, drawn and dragged (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
    });
    await app.waitFor('id:stage-ready', { timeout: 20000 });
    if (!app.shows('id:history')) await app.press('id:rail-history');
    await app.waitFor('id:history >> text:结尾 logo 缓出放大进场', { timeout: 15000 });
    await app.press('id:history >> text:结尾 logo 缓出放大进场');
    await app.waitFor(`id:review-unit-${LOGO}`, { timeout: 10000 });
    await app.press(`id:review-unit-${LOGO}`);
    await app.waitFor(`id:${CURVE}`, { timeout: 5000 });
    expect(app.texts()).toContain('0.05, 0.7, 0.1, 1');
    await app.wait(800);
    await app.screenshot(out(`curve-${colorScheme}`));
    // pressed in the middle of the square, the nearer handle (the start's) moves with the finger: no longer the curve given
    await app.drag(`id:${CURVE}-plot`, { x: 40, y: -20 });
    await app.waitUntil(() => !app.texts().includes('0.05, 0.7, 0.1, 1'), { timeout: 3000 });
    await app.wait(600);
    await app.screenshot(out(`curve-dragged-${colorScheme}`));
    // a curve to start from
    await app.press(`id:${CURVE}-in_out`);
    await app.waitUntil(() => app.texts().includes('0.2, 0, 0, 1'), { timeout: 3000 });
    await app.wait(800);
    await app.screenshot(out(`curve-picked-${colorScheme}`));
    // kept with the person's curve, as a step of the person's own
    await app.press(`id:focus-accept-${LOGO}`);
    await app.waitUntil(() => app.texts().some((t) => t.startsWith('微调 ')), { timeout: 10000 });
  }, 90000);
