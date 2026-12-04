// Reviewing an agent's reply element by element: the card under the reply lists what it touched, the compare tab
// shows it before and after (side by side, a wipe, onion skin), and an element is kept or taken back
// at once (✕ asks no reason).
// nsh test --target web test/review.test.tsx, against a freshly seeded demo (node scripts/studio-seed.ts).
import { expect, open, test } from 'nsh/test';
import { compareSetting } from './place';

// the Studio in Chinese: on the web target the browser's language would win
const ZH = JSON.stringify({ ui: 'zh-CN' });

const out = (name: string) => `../out/studio-nsh/${name}.png`;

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
    await app.waitFor('id:turn-changes-mdemo02', { timeout: 15000 });
    // past the launch zoom
    await app.wait(3000);
    await app.screenshot(out(`review-card-${colorScheme}`));
    // the logo the agent made bigger, before and after, side by side, then as a wipe and as onion skin
    await app.press('id:compare-c:teaser/endcard/logo');
    await app.waitFor('id:compare', { timeout: 10000 });
    await app.waitFor('id:stage-before', { timeout: 10000 });
    await compareSetting(app, 'look-side');
    await app.wait(2500);
    await app.screenshot(out(`review-side-${colorScheme}`));
    await compareSetting(app, 'look-wipe');
    await app.wait(2500);
    await app.screenshot(out(`review-wipe-${colorScheme}`));
    await compareSetting(app, 'look-onion');
    // what the frames show, in the same menu: the element alone
    await compareSetting(app, 'compare-scope-solo');
    await app.wait(2500);
    await app.screenshot(out(`review-onion-${colorScheme}`));
    await compareSetting(app, 'look-side');
    await compareSetting(app, 'compare-scope-frame');
    // ✕ takes the logo back at once, with no reason asked (once: both themes share one seeded demo)
    if (colorScheme === 'dark') return;
    await app.press('id:reject-c:teaser/endcard/logo');
    await app.waitUntil(() => app.texts().some((t) => t.startsWith('撤回了 ')), { timeout: 10000 });
    expect(app.shows('id:reject-reason')).toBe(false);
    await app.wait(400);
    await app.screenshot(out(`review-rolled-back-${colorScheme}`));
  }, 90000);
}
