// The card that says something about a picked stretch: quoting sits with looking (apart from saying), good and bad are
// one green and red split button, the comment field is open from the start and 发表 shows once there is something to
// post, and the tags and dimensions row starts with a + that turns into a chip to type a new tag or dimension into.
// nsh test --target web test/feedback-card.test.tsx (against the demo project: node scripts/studio-seed.ts)
import { expect, open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const)
  test(`say something about a picked stretch (${colorScheme})`, async () => {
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
    await app.waitFor('id:feedback-draft', { timeout: 5000 });
    await app.wait(600);
    // open from the start: nothing to post yet, so no 发表
    expect(app.shows('id:feedback-submit')).toBe(false);
    expect(app.shows('id:create-open')).toBe(true);
    await app.screenshot(out(`card-empty-${colorScheme}`));
    await app.hover('id:card-good');
    await app.wait(500);
    await app.screenshot(out(`card-hover-${colorScheme}`));
    await app.press('id:card-bad');
    await app.type('id:feedback-draft', '按下时形状来回变形');
    await app.waitFor('id:feedback-submit', { timeout: 3000 });
    await app.wait(400);
    await app.screenshot(out(`card-bad-${colorScheme}`));
    await app.press('id:create-open');
    await app.waitFor('id:create-input', { timeout: 3000 });
    await app.type('id:create-input', '弹性动效');
    await app.wait(400);
    await app.screenshot(out(`card-create-${colorScheme}`));
    await app.press('id:create-submit');
    await app.waitFor('id:tagged-弹性动效', { timeout: 3000 });
    await app.wait(400);
    await app.screenshot(out(`card-created-${colorScheme}`));
  }, 90000);
