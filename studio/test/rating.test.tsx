// Scoring a mark on the library's dimensions by dragging their chips on the selection toolbar, and tagging it.
// nsh test --target web test/rating.test.tsx (against the demo project: node scripts/studio-seed.ts)
import { open, test } from 'nsh/test';

// the Studio in Chinese: on the web target the browser's language would win
const ZH = JSON.stringify({ ui: 'zh-CN' });

const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const)
  test(`score and tag a mark (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
    });
    await app.waitFor('id:stage', { timeout: 15000 });
    await app.drag('id:inspector', { x: 260, y: 140 });
    await app.waitFor('id:selection-toolbar', { timeout: 5000 });
    await app.press('id:toolbar-bad');
    await app.type('id:toolbar-draft', '画面太简陋');
    // the dimensions and tags are in the toolbar's open part, while the pointer rests on it
    await app.hover('id:toolbar-grip');
    // dimensions start unscored; pressed and dragged sideways, each 20 points is one step from the middle (3)
    await app.waitFor('label:可读性 未评分，按住左右拖动打分', { timeout: 5000 });
    await app.drag('id:rate-可读性', { x: -24 });
    await app.waitFor('label:可读性 2，按住左右拖动打分', { timeout: 5000 });
    await app.drag('id:rate-节奏', { x: 24 });
    await app.waitFor('label:节奏 4，按住左右拖动打分', { timeout: 5000 });
    // tags say what it is, not how good: #word offers a known tag or a new one
    await app.type('id:toolbar-draft', ' #风格化');
    await app.hover('id:toolbar-grip');
    await app.press('id:tag-风格化');
    await app.waitFor('id:tagged-风格化', { timeout: 5000 });
    await app.wait(500);
    await app.screenshot(out(`rating-${colorScheme}`));
    // Alt+Enter: kept as a note (Enter would also send it to the agent)
    await app.keyboard.press('alt+enter');
    await app.wait(1500);
    await app.press('id:rail-settings');
    await app.press('id:settings-nav-rating');
    await app.waitFor('id:dimension-可读性', { timeout: 5000 });
    await app.wait(500);
    await app.screenshot(out(`dimensions-${colorScheme}`));
    await app.press('id:rail-settings');
  }, 90000);
