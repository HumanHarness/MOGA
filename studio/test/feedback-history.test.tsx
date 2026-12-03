// 反馈与历史, end to end: a change waits for a look when the agent was less sure of it than the threshold; the preview's
// chip opens the panel on what waits; a step opens before and after, with how to look at the two at the head of the
// panel (the preview has no panel of its own); a step takes feedback that goes to the agent; the threshold has four
// steps; a tag picked on the feedback card shows in the primary colour.
// nsh test --target web test/feedback-history.test.tsx, against a freshly seeded demo (node scripts/studio-seed.ts).
import { expect, open, test } from 'nsh/test';

// the Studio in Chinese: on the web target the browser's language would win
const ZH = JSON.stringify({ ui: 'zh-CN' });

const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const) {
  test(`feedback and history, from waiting to feedback on a step (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
    });
    await app.waitFor('id:stage-ready', { timeout: 20000 });
    // under the default threshold only what the agent was sure of keeps itself: the two low-confidence changes wait
    // what waits is counted in the 反馈与历史 panel's header
    if (!app.shows('id:history')) await app.press('id:rail-history');
    await app.waitFor('id:review-chip', { timeout: 15000 });
    await app.press('id:review-chip');
    await app.waitFor('id:history', { timeout: 5000 });
    await app.wait(1200);
    expect(app.shows('id:history >> text:结尾 logo 放大到 260，看得清')).toBe(true);
    // nothing picked, the panel is the history alone: no buttons or frame line at its head
    expect(app.shows('id:feedback-comment')).toBe(false);
    expect(app.shows('id:feedback-hint')).toBe(false);
    // what waits is counted on each step's badge, kept or taken back by its ✓✓ | ✕, and all of it in one press
    expect(app.shows('id:keep-all')).toBe(true);
    expect(app.shows('label:全部同意（1 处）')).toBe(true);
    expect(app.texts().includes('待看')).toBe(false);
    // no confidence anywhere
    expect(app.texts().some((t) => t.includes('置信') && !t.includes('自动接受'))).toBe(false);
    await app.screenshot(out(`fh-waiting-${colorScheme}`));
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
    // the threshold: four steps, by how sure the agent was
    await app.press('id:approval-pick');
    await app.wait(400);
    await app.screenshot(out(`fh-threshold-${colorScheme}`));
    await app.press('text:高置信自动接受');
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
    // M comments on the frame at the playhead: with the panel open, its card is there to write in
    if (!app.shows('id:history')) await app.press('id:rail-history');
    await app.keyboard.press('m');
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
