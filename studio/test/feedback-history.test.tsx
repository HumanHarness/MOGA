// 反馈与历史, end to end: every change the agent made is kept by itself, so a step shows without a chip of how sure it
// was; a step opens before and after, with how to look at the two at the head of the panel (the preview has no panel
// of its own); a step takes feedback that goes to the agent; a tag picked on the feedback card shows in the primary
// colour.
// nsh test --target web test/feedback-history.test.tsx, against a freshly seeded demo (node scripts/studio-seed.ts).
import { expect, open, test } from 'nsh/test';

// the Studio in Chinese: on the web target the browser's language would win
const ZH = JSON.stringify({ ui: 'zh-CN' });

const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const) {
  test(`feedback and history, from a kept step to feedback on it (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
    });
    await app.waitFor('id:stage-ready', { timeout: 20000 });
    // every change keeps itself: none waits, and none says how sure the agent was
    if (!app.shows('id:history')) await app.press('id:rail-history');
    await app.waitFor('id:history', { timeout: 5000 });
    await app.waitFor('id:history >> text:结尾 logo 放大到 260，看得清', { timeout: 15000 });
    await app.wait(1200);
    expect(app.shows('text:低置信')).toBe(false);
    expect(app.shows('text:高置信')).toBe(false);
    // the head of the panel: comment, quote, good or bad on the frame at the playhead, one press each
    expect(app.shows('id:feedback-comment')).toBe(true);
    expect(app.shows('id:feedback-quote')).toBe(true);
    await app.screenshot(out(`fh-history-${colorScheme}`));
    // a step opens before and after; how to look at the two is at the head of the panel, not beside the picture
    await app.press('id:history >> text:结尾 logo 放大到 260，看得清');
    await app.waitFor('id:review-current', { timeout: 10000 });
    expect(app.shows('id:review-side')).toBe(false);
    await app.waitFor('id:stage-before', { timeout: 10000 });
    await app.wait(3000);
    await app.screenshot(out(`fh-compare-${colorScheme}`));
    // feedback on the step: the box at the foot of the panel says which step, and sends it to the agent
    await app.press('id:version-feedback');
    await app.waitFor('id:step-feedback', { timeout: 3000 });
    await app.type('id:step-feedback-text', 'logo 大了，但压到网址了');
    await app.wait(400);
    await app.screenshot(out(`fh-step-feedback-${colorScheme}`));
    await app.press('id:step-feedback-cancel');
  }, 180000);

  test(`a tag picked on the feedback card is primary (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
    });
    await app.waitFor('id:stage', { timeout: 15000 });
    // 好 at the head of the panel opens the card on the frame at the playhead, judged good
    if (!app.shows('id:history')) await app.press('id:rail-history');
    await app.waitFor('id:feedback-good', { timeout: 10000 });
    await app.press('id:feedback-good');
    await app.waitFor('id:feedback-draft', { timeout: 5000 });
    // apart from the ones offered, a tag picked is in the primary colour
    await app.press('id:create-open');
    await app.type('id:create-input', '弹性动效');
    await app.press('id:create-submit');
    await app.waitFor('id:tagged-弹性动效', { timeout: 3000 });
    await app.wait(400);
    await app.screenshot(out(`fh-tag-${colorScheme}`));
  }, 60000);
}
