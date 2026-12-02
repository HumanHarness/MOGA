// System notifications: Settings › General has a switch for them, on by default; turning it off sticks.
import { expect, open, test } from 'nsh/test';

const out = (name: string) => `../out/studio-nsh/${name}.png`;
for (const colorScheme of ['light', 'dark'] as const)
  test(`system notifications are on by default and turn off in Settings (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': JSON.stringify({ ui: 'zh-CN' }), 'moga.launcher': 'off' },
    });
    await app.waitFor('id:part-intro-kicker', { timeout: 20000 });
    await app.press('id:rail-settings');
    await app.press('id:settings-nav-general');
    await app.waitFor('id:settings-notify');
    await app.wait(400);
    await app.screenshot(out(`settings-notify-on-${colorScheme}`));
    await app.press('id:settings-notify');
    await app.wait(400);
    await app.screenshot(out(`settings-notify-off-${colorScheme}`));
    expect(app.storage()['moga.notify']).toBe('off');
  }, 60000);
