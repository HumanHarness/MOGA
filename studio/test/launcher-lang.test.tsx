// The language picker the start screen and Settings share lists every language the Studio speaks.
import { expect, open, test } from 'nsh/test';
import { UI_LANGUAGES } from '../languages';

const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const)
  test(`start screen language picker (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': JSON.stringify({ ui: 'de' }), 'moga.onboarded': '1', 'moga.seen-version': '9.9.9' },
    });
    await app.waitFor('id:launch-look', { timeout: 20000 });
    await app.wait(2500); // the launch's zoom
    await app.press('id:launch-lang');
    for (const l of UI_LANGUAGES) await app.waitFor(`text:${l.title}`, { timeout: 3000 });
    expect(app.shows('text:Wie das Gerät')).toBe(true);
    await app.wait(400);
    await app.screenshot(out(`launcher-lang-${colorScheme}`));
  }, 60000);
