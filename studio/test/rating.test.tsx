// Scoring a mark on the library's dimensions by dragging their chips, and saying it with feedback said before (picked, not retyped).
// nsh test --target web test/rating.test.tsx (against the demo project: node scripts/studio-seed.ts)
import { open, test } from 'nsh/test';

// the Studio in Chinese: on the web target the browser's language would win
const ZH = JSON.stringify({ ui: 'zh-CN' });

const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const)
  test(`score a mark and reuse a phrase (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
    });
    await app.waitFor('id:stage', { timeout: 15000 });
    // a pick no longer opens the 反馈与历史 panel: the card is in it
    if (!app.shows('id:history')) await app.press('id:rail-history');
    await app.drag('id:inspector', { x: 260, y: 140 });
    await app.wait(600);
    await app.press('id:card-bad');
    await app.type('id:feedback-draft', '简陋');
    await app.waitFor('id:phrase-画面太简陋', { timeout: 5000 });
    await app.press('id:phrase-画面太简陋');
    // dimensions start unscored; pressed and dragged sideways, each 20 points is one step from the middle (3)
    await app.waitFor('label:可读性 未评分，按住左右拖动打分', { timeout: 5000 });
    await app.drag('id:rate-可读性', { x: -24 });
    await app.waitFor('label:可读性 2，按住左右拖动打分', { timeout: 5000 });
    // a complaint that speaks to a dimension scores it low; dragging moves it from there
    await app.type('id:feedback-draft', '停太');
    await app.press('id:phrase-停太久');
    await app.waitFor('label:节奏 2，按住左右拖动打分', { timeout: 5000 });
    await app.drag('id:rate-节奏', { x: 24 });
    await app.waitFor('label:节奏 3，按住左右拖动打分', { timeout: 5000 });
    // tags say what it is, not how good: #word offers a known tag or a new one
    await app.type('id:feedback-draft', '#风格化');
    await app.press('id:tag-风格化');
    await app.waitFor('id:tagged-风格化', { timeout: 5000 });
    await app.wait(500);
    await app.screenshot(out(`rating-${colorScheme}`));
    await app.press('id:feedback-submit');
    await app.wait(1500);
    // the phrase is offered again on the next mark (linked, not copied)
    await app.drag('id:inspector', { x: 200, y: 100 });
    await app.wait(400);
    await app.press('id:card-bad');
    await app.waitFor('id:phrase-画面太简陋', { timeout: 5000 });
    await app.press('label:取消选中 >> nth=0');
    await app.press('id:rail-settings');
    await app.press('id:settings-nav-rating');
    await app.waitFor('id:dimension-可读性', { timeout: 5000 });
    await app.wait(500);
    await app.screenshot(out(`dimensions-${colorScheme}`));
    await app.press('id:rail-settings');
  }, 90000);
