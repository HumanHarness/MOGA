// Reviewing an agent's reply: the one line under the reply opens its change in compare mode on the composition's own
// tab, its edits listed one by one; one edit pressed shows that edit before and after (side by side, a wipe, onion
// skin, the element alone), and going back to before it takes it back at once, asking no reason.
// nsh test --target web test/review.test.tsx, against a freshly seeded demo (node scripts/studio-seed.ts).
import { expect, open, test } from 'nsh/test';
import { compareSetting } from './place';

// the Studio in Chinese: on the web target the browser's language would win
const ZH = JSON.stringify({ ui: 'zh-CN' });

const out = (name: string) => `../out/studio-nsh/${name}.png`;
// the reply's edit that made the end logo bigger
const LOGO = '结尾 logo 放大到 260，看得清';

for (const colorScheme of ['light', 'dark'] as const) {
  test(`the changes of a reply, before and after (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
    });
    await app.waitFor('id:stage', { timeout: 15000 });
    // the conversation is open at launch; pressing its switch would close it
    await app.waitFor('id:messages', { timeout: 15000 }).catch(() => app.press('label:对话'));
    // the demo's conversation, whichever one is open
    await app.press('id:sessions');
    await app.waitFor('label:打开对话 这里按钮按下的时候形状来回变形，看着很晃', { timeout: 10000 });
    await app.wait(500);
    await app.press('label:打开对话 这里按钮按下的时候形状来回变形，看着很晃');
    await app.waitFor('id:turn-changes-mdemo02', { timeout: 15000 });
    // past the launch zoom
    await app.wait(3000);
    await app.screenshot(out(`review-card-${colorScheme}`));
    // the reply's change in compare mode, its edits listed; the logo's edit alone, side by side, a wipe, onion skin
    await app.press('id:turn-changes-mdemo02');
    await app.waitFor('id:compare-edits', { timeout: 10000 });
    await app.press(`id:compare-edits >> text:${LOGO}`);
    await app.waitFor('id:compare', { timeout: 10000 });
    await app.waitFor('id:stage-before', { timeout: 10000 });
    await compareSetting(app, 'look-side');
    await app.wait(2500);
    await app.screenshot(out(`review-side-${colorScheme}`));
    await compareSetting(app, 'look-wipe');
    await app.wait(2500);
    await app.screenshot(out(`review-wipe-${colorScheme}`));
    await compareSetting(app, 'look-onion');
    // what the frames show, in the same bar: the element alone (an edit of one element is looked at on it)
    await compareSetting(app, 'compare-scope-solo');
    await app.wait(2500);
    await app.screenshot(out(`review-onion-${colorScheme}`));
    await compareSetting(app, 'look-side');
    await compareSetting(app, 'compare-scope-frame');
    // back to before the logo's edit at once, with no reason asked (once: both themes share one seeded demo)
    if (colorScheme === 'dark') return;
    await app.press('id:compare-revert');
    await app.press('id:history-open');
    await app.waitFor('id:history-popup', { timeout: 10000 });
    await app.waitUntil(() => app.texts().some((t) => t.startsWith(`回到「${LOGO}」之前`)), { timeout: 10000 });
    expect(app.shows('id:reject-reason')).toBe(false);
    await app.wait(400);
    await app.screenshot(out(`review-rolled-back-${colorScheme}`));
  }, 90000);
}
