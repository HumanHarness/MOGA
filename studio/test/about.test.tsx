// Settings › About: MOGA's code on GitHub with its star count, and every open-source project it is built on.
import { expect, open, test } from 'nsh/test';

const out = (name: string) => `../out/studio-nsh/${name}.png`;
for (const [ui, colorScheme] of [
  ['zh-CN', 'light'],
  ['zh-CN', 'dark'],
  ['en', 'light'],
  ['en', 'dark'],
] as const)
  test(`about MOGA: GitHub and the open-source credits (${ui}, ${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: ui,
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: { 'moga.timeline.open': '*', 'moga.ask-analytics': 'off', 'moga.settings': JSON.stringify({ ui }), 'moga.launcher': 'off' },
    });
    await app.waitFor('id:part-intro-kicker', { timeout: 20000 });
    await app.press('id:rail-settings');
    await app.waitFor('id:settings-screen');
    await app.press('id:settings-nav-about');
    await app.waitFor('id:about-github');
    await app.waitFor('id:credit-NSH');
    expect(app.shows('id:about-open-github')).toBe(true);
    expect(app.shows('id:credit-playwright')).toBe(true);
    await app.wait(1500);
    await app.screenshot(out(`about-${ui}-${colorScheme}`));
  }, 60000);
