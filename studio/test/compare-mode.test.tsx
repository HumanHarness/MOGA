// Compare is a mode of the composition's own tab, not a tab of its own: a change opened from the history shows before
// and after in the tab of the composition it changed. Another change takes the place of the one shown; the compare
// bar's ✕ takes the tab back to itself. The play bar lights up where the changes lie, and presses on the frames leave
// both in view.
// nsh test --target web test/compare-mode.test.tsx, against a freshly seeded demo (node scripts/studio-seed.ts).
import { expect, test } from 'nsh/test';
import { openVersion, quiet } from './place';
import { open, THEMES, type Studio } from './studio';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;
// the demo's agent remakes the teaser and its parts (examples/showcase), then changes one element of its button's part
const REMAKE = '换成实拍素材、纹理和光效，镜头慢推';
const PRESS = '按下只缩放，圆角不变';
const TEASER = 'id:tab-tsx-compositions/teaser.tsx';
const PART = 'id:tab-tsx-compositions/teaser/action-frame.tsx';

async function teaser(colorScheme: 'light' | 'dark') {
  const app = await open('../App.tsx', { locale: 'zh-CN', width: 1440, height: 900, colorScheme, storage: { 'moga.settings': ZH } });
  await app.film('teaser');
  await app.staged({ timeout: 30000 });
  await quiet(app);
  return app;
}
const lit = (app: Studio) => app.count('id:playbar-range');

for (const colorScheme of THEMES) {
  test(`changes open in the composition's tab, one in place of another (${colorScheme})`, async () => {
    const app = await teaser(colorScheme);
    // the button's part is a composition of its own: its tab comes to the front and compares
    await openVersion(app, PRESS);
    expect(app.count(PART)).toBe(1);
    expect(app.shows('id:compare-bar')).toBe(true);

    // a change that reached it among others: the same tab, the other change
    await openVersion(app, REMAKE);
    await app.waitFor('id:compare-composition-teaser', { timeout: 10000 });
    expect(app.count(PART)).toBe(1);
    expect(app.count(TEASER)).toBe(1);
    await app.screenshot(out(`compare-mode-${colorScheme}`));

    // ✕: the tab back to itself
    await app.press('id:diff-close');
    await app.waitUntil(() => !app.shows('id:stage-before'), { timeout: 5000 });
    expect(app.shows('id:compare-bar')).toBe(false);
    expect(app.count(PART)).toBe(1);
  }, 90000);

  test(`a whole version: the stretches lit, and both frames kept through presses on them (${colorScheme})`, async () => {
    const app = await teaser(colorScheme);
    await openVersion(app, REMAKE);
    await app.waitFor('id:compare-side', { timeout: 10000 });
    // several stretches lit, not one bar over the whole film
    await app.waitUntil(() => lit(app) > 1, { timeout: 10000 });
    await app.screenshot(out(`compare-mode-whole-${colorScheme}`));
    // the corner labels turn off, to see the frames' corners, and back on
    const words = () => app.texts().filter((t) => t.startsWith('改动前 · ')).length;
    expect(words()).toBe(1);
    await app.press('id:compare-labels');
    await app.waitUntil(() => words() === 0, { timeout: 3000 });
    await app.press('id:compare-labels');
    await app.waitUntil(() => words() === 1, { timeout: 3000 });
    // pressed or dragged across the frames: still side by side
    await app.drag('id:compare-frame-input >> nth=1', { x: -80, y: 0 });
    await app.wait(500);
    expect(app.shows('id:compare-side')).toBe(true);
    expect(app.count('id:compare-frame-input')).toBe(2);
    // back to itself, nothing lit
    await app.press('id:diff-close');
    await app.waitUntil(() => lit(app) === 0, { timeout: 5000 });
  }, 90000);
}
