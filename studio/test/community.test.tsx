// Settings › 社区: the marks stacked at the foot of the sections open a page of MOGA's places (X, Discord, Bilibili, the QQ group).
import { expect, open, test } from 'nsh/test';

const out = (name: string) => `../out/studio-nsh/${name}.png`;
for (const [ui, colorScheme] of [
  ['zh-CN', 'light'],
  ['zh-CN', 'dark'],
  ['en', 'light'],
  ['en', 'dark'],
] as const)
  test(`community: the stack opens the social links (${ui}, ${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: ui,
      width: 1440,
      height: 900,
      colorScheme,
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': JSON.stringify({ ui }), 'moga.launcher': 'off' },
    });
    await app.waitFor('id:rail-settings', { timeout: 20000 });
    await app.press('id:rail-settings');
    await app.waitFor('id:settings-nav-community');
    await app.wait(500);
    await app.screenshot(out(`community-nav-${ui}-${colorScheme}`));
    await app.press('id:settings-nav-community');
    await app.waitFor('id:social-links');
    for (const id of ['x', 'discord', 'bilibili']) expect(app.shows(`id:social-${id}-open`)).toBe(true);
    expect(app.shows('id:social-qq-copy')).toBe(true);
    await app.wait(1000);
    await app.screenshot(out(`community-${ui}-${colorScheme}`));
  }, 60000);
