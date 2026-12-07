// One's own cloud project, opened from the Home, opens before its large media are in: its documents come first (the
// card's bar), the project opens, and the video comes after with its own bar in the library while the person already
// looks around. Light and dark, 3 s after the press and once in. Against `moga serve` signed in to a Hub
// (`node scripts/hub-local.ts --sign-in-as Vain`, behind a slow front so the bars can be seen) that keeps two cloud
// projects saved from another MOGA home, Tobs and Tobs Dark, each with a 30 MB video, with no folder of them here.
// nsh test --target web test/cloud-open-later-shots.test.tsx
import { open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;
const CARD = { light: 'label:从云端打开 Tobs', dark: 'label:从云端打开 Tobs Dark' };

for (const colorScheme of ['light', 'dark'] as const)
  test(`own cloud project opens before its media ${colorScheme}`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: {
        'moga.ask-analytics': 'off',
        'moga.settings': ZH,
        'moga.onboarded': '1',
        'moga.setup': 'done',
        'moga.seen-version': '9.9.9',
      },
    });
    const card = CARD[colorScheme];
    await app.waitFor('id:launcher', { timeout: 20000 });
    await app.waitFor(card, { timeout: 20000 });
    await app.wait(1500);
    await app.press(card);
    await app.wait(3000);
    await app.screenshot(out(`cloud-open-3s-${colorScheme}`));
    // in, it goes into the project; the video comes after it
    await app.waitFor('id:stage', { timeout: 150000 });
    await app.press('id:rail-library');
    await app.wait(4000);
    await app.screenshot(out(`cloud-open-in-${colorScheme}`));
  }, 240000);
