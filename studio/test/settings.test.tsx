// Settings is a screen of its own over the panels: sections down the left, a page on the right. Its colour scheme is
// one of M3 Expressive's seed colours in one of its variants, and the whole window follows it.
import { expect, open, test } from 'nsh/test';

// the Studio in Chinese: on the web target the browser's language would win
const ZH = JSON.stringify({ ui: 'zh-CN' });

const out = (name: string) => `../out/studio-nsh/${name}.png`;
for (const colorScheme of ['light', 'dark'] as const)
  test(`settings over the panels, and a colour scheme of one's own (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: { 'moga.timeline.open': '*', 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
    });
    await app.waitFor('id:part-intro-kicker', { timeout: 20000 });
    await app.press('id:rail-settings');
    await app.waitFor('id:settings-screen');
    // it takes everything right of the rail
    const screen = app.layout('id:settings-screen')!,
      area = app.layout('id:layout')!;
    expect(screen.width).toBe(area.width);
    await app.wait(500);
    await app.screenshot(out(`settings-${colorScheme}`));
    // a seed colour and a variant: the window's tokens change with them
    await app.press('id:scheme-forest-green');
    await app.press('id:segment-vibrant');
    await app.wait(500);
    await app.screenshot(out(`settings-scheme-${colorScheme}`));
    // 通用: among others, what 发表 on a comment does unless the split button's arrow says otherwise
    await app.press('id:settings-nav-general');
    await app.waitFor('id:settings-after');
    await app.wait(300);
    await app.screenshot(out(`settings-general-${colorScheme}`));
    // the sections: each its own page
    await app.press('id:settings-nav-keys');
    await app.waitFor('id:key-play');
    // a rail switch goes back to the panels, as they were
    await app.press('id:rail-chat');
    await app.waitFor('id:panel-chat');
    expect(app.shows('id:settings-screen')).toBe(false);
    await app.wait(500);
    await app.screenshot(out(`scheme-panels-${colorScheme}`));
  }, 60000);
