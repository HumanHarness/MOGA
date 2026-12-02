// Each change an agent makes names the feedback it answers: the reply's card and the review panel say which feedback
// each element is for. Keeping it records the change on that feedback; the person then marks the feedback resolved,
// and the comments say which change fixed it. The feedback and history panels are list cards with hover actions.
// nsh test --target web test/feedback-link.test.tsx, against a freshly seeded demo (node scripts/studio-seed.ts). It
// keeps a change, so seed again before each theme (--filter light, then --filter dark).
import { open, test } from 'nsh/test';

// the Studio in Chinese: on the web target the browser's language would win
const ZH = JSON.stringify({ ui: 'zh-CN' });

const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const) {
  test(`which feedback each change answers (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
    });
    await app.waitFor('id:stage', { timeout: 15000 });
    // the reply's card: the press was kept and its comment marked resolved, the logo waits and says which comment it is for
    await app.waitFor('id:messages', { timeout: 15000 });
    await app.press('id:sessions');
    await app.press('label:打开对话 这里按钮按下的时候形状来回变形，看着很晃');
    await app.waitFor('id:turn-changes-mdemo02', { timeout: 15000 });
    await app.waitFor('id:unit-chips-c:teaser/endcard/logo', { timeout: 15000 });
    await app.wait(1500);
    await app.screenshot(out(`feedback-link-card-${colorScheme}`));
    // the review panel beside the preview: Claude Code's change to the title names the comment it answers
    // what waits is counted in the 反馈与历史 panel's header
    if (!app.shows('id:history')) await app.press('id:rail-history');
    await app.waitFor('id:review-chip', { timeout: 15000 });
    await app.press('id:review-chip');
    await app.waitFor('id:history', { timeout: 5000 });
    await app.waitFor('id:unit-chips-c:teaser/intro/headline', { timeout: 5000 });
    await app.wait(800);
    await app.screenshot(out(`feedback-link-panel-${colorScheme}`));
    // the logo's step, opened in the list, offers to keep it once pending changes have loaded
    await app.waitFor('id:history >> text:结尾 logo 放大到 260，看得清', { timeout: 10000 });
    await app.press('id:history >> text:结尾 logo 放大到 260，看得清');
    await app.waitFor('id:history >> id:accept-c:teaser/endcard/logo', { timeout: 10000 });
    await app.press('id:history >> id:accept-c:teaser/endcard/logo >> nth=0');
    // kept, the logo's comment is not done until the person says so: the row offers 标记已解决
    await app.wait(2500);
    await app.screenshot(out(`feedback-link-accepted-${colorScheme}`));
    // the comments: a resolved one says which change fixed it, the logo's says its change is kept but not marked resolved
    await app.waitFor('id:history', { timeout: 10000 });
    await app.press('id:history-filter-feedback');
    await app.wait(1500);
    await app.screenshot(out(`feedback-link-comments-${colorScheme}`));
    // the pointer over a bad mark: its toolbar (make a rule, quote, resolve) floats over the row's top right
    await app.hover('label:不好：按钮按下的时候形状来回变形，看着很晃。');
    await app.wait(600);
    await app.screenshot(out(`feedback-link-comments-hover-${colorScheme}`));
    // the history: one agent run is one list card; the pointer over a step offers taking back that step alone
    await app.press('id:history-filter-changes');
    await app.hover('id:history >> text:结尾 logo 放大到 260，看得清 >> nth=1');
    await app.wait(600);
    await app.screenshot(out(`feedback-link-history-${colorScheme}`));
  }, 90000);
}
