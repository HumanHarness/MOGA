// The language, picked from the start screen before any project is open: its gear opens Settings, whose 通用 page lists
// every language the Studio speaks.
import { expect, open, test } from 'nsh/test';
import { UI_LANGUAGES } from '../languages';

const out = (name: string) => `../out/studio-nsh/${name}.png`;

/** The start screen's gear, Settings' 通用 page, and its language picker opened. */
async function openLanguage(app: Awaited<ReturnType<typeof open>>) {
  await app.press('id:launch-settings');
  await app.waitFor('id:settings-screen');
  await app.press('id:settings-nav-general');
  await app.waitFor('id:settings-ui-lang');
  await app.press('id:settings-ui-lang');
}

for (const colorScheme of ['light', 'dark'] as const)
  test(`start screen language picker (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': JSON.stringify({ ui: 'de' }), 'moga.onboarded': '1', 'moga.seen-version': '9.9.9' },
    });
    await app.waitFor('id:launch-settings', { timeout: 20000 });
    await app.wait(2500); // the launch's zoom
    // the gear at the top right, level with the logo's top edge
    await app.screenshot(out(`launcher-home-${colorScheme}`));
    await openLanguage(app);
    for (const l of UI_LANGUAGES) await app.waitFor(`text:${l.title}`, { timeout: 3000 });
    expect(app.shows('text:Wie das Gerät')).toBe(false);
    await app.wait(400);
    await app.screenshot(out(`launcher-lang-${colorScheme}`));
  }, 60000);

// With no language picked, the picker names the device's language itself, not "follow device".
for (const colorScheme of ['light', 'dark'] as const)
  test(`start screen language picker shows the device's language (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: {
        'moga.ask-analytics': 'off',
        'moga.onboarded': '1',
        'moga.seen-version': '9.9.9',
      },
    });
    await app.waitFor('id:launch-settings', { timeout: 20000 });
    await app.wait(2500); // the launch's zoom
    await app.press('id:launch-settings');
    await app.waitFor('id:settings-screen');
    await app.press('id:settings-nav-general');
    await app.waitFor('id:settings-ui-lang');
    // the web target's device language is the browser's, so any of them may show, but one does
    expect(UI_LANGUAGES.some((l) => app.shows(`text:${l.title}`))).toBe(true);
    expect(app.shows('text:Follow device')).toBe(false);
    await app.screenshot(out(`launcher-lang-device-${colorScheme}`));
    await app.press('id:settings-ui-lang');
    for (const l of UI_LANGUAGES) await app.waitFor(`text:${l.title}`, { timeout: 3000 });
    expect(app.shows('text:Follow device')).toBe(false);
    await app.wait(400);
    await app.screenshot(out(`launcher-lang-device-open-${colorScheme}`));
  }, 60000);
