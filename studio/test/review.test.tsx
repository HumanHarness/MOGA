// Reviewing an agent's reply element by element: the card under the reply lists what it touched, the compare tab
// shows it before and after (side by side, a wipe, onion skin), and an element is kept or taken back with a reason.
// nsh test --target web test/review.test.tsx, against a freshly seeded demo (node scripts/studio-seed.ts).
import { open, test } from 'nsh/test';
import { pickFilter } from './place';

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
    await app.press('id:look-side');
    await app.wait(2500);
    await app.screenshot(out(`review-side-${colorScheme}`));
    await app.press('id:look-wipe');
    await app.wait(2500);
    await app.screenshot(out(`review-wipe-${colorScheme}`));
    await app.press('id:look-onion');
    await pickFilter(app, 'scope-solo');
    await app.wait(2500);
    await app.screenshot(out(`review-onion-${colorScheme}`));
    await app.press('id:look-side');
    await pickFilter(app, 'scope-frame');
    // take the logo back with a reason, from the compare tab (writing it changes nothing until it is sent, so each
    // theme starts from the same demo)
    await app.press('id:focus-reject-c:teaser/endcard/logo');
    await app.type('id:reject-reason', '太大了，压住了下面的标语');
    await app.wait(400);
    await app.screenshot(out(`review-reason-${colorScheme}`));
    // any step in the history opens before and after too
    await app.press('label:历史');
    await app.waitFor('id:history', { timeout: 10000 });
    await app.press('text:结尾 logo 放大到 200，看得清');
    await app.press('id:version-compare');
    await app.waitFor('id:stage-before', { timeout: 10000 });
    await app.wait(2500);
    await app.screenshot(out(`review-history-${colorScheme}`));
  }, 90000);
}
