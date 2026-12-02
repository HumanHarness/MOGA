// Each change an agent makes names the feedback it answers: the reply's card and the review panel say which feedback
// each element is for, and keeping it marks that feedback resolved, with the change kept as its fix in the comments.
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
      storage: { 'moga.settings': ZH, 'moga.launcher': 'off' },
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
    await app.waitFor('id:review-chip', { timeout: 15000 });
    await app.press('id:review-chip');
    await app.waitFor('id:review-side', { timeout: 5000 });
    await app.waitFor('id:unit-chips-c:teaser/intro/headline', { timeout: 5000 });
    await app.wait(800);
    await app.screenshot(out(`feedback-link-panel-${colorScheme}`));
    // keeping the logo resolves the comment it was made for
    await app.press('id:review-side >> id:accept-c:teaser/endcard/logo');
    // kept, the logo's comment is not done until the person says so: the row offers 标记已解决
    await app.wait(2500);
    await app.screenshot(out(`feedback-link-accepted-${colorScheme}`));
    // the comments: each resolved one says which change fixed it
    await app.press('id:rail-comments');
    await app.waitFor('id:comments', { timeout: 10000 });
    await app.press('id:comments-all');
    await app.wait(1500);
    await app.screenshot(out(`feedback-link-comments-${colorScheme}`));
  }, 90000);
}
