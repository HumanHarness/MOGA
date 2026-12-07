// Pictures of taking switches off the rail, light and dark, on the web target (which draws the menus): the library open,
// its switch's menu with 从控制栏隐藏, the rail and the window after (the library gone from both), and the blank space's
// menu listing every switch. Against a running `moga serve`. nsh test --target web test/rail-hide-shots.test.tsx
import { expect, open, test } from 'nsh/test';

const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const)
  test(`rail hide pictures (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: {
        'moga.ask-analytics': 'off',
        'moga.settings': JSON.stringify({ ui: 'zh-CN' }),
        'moga.launcher': 'off',
        'moga.onboarded': '1',
        'moga.setup': 'done',
        'moga.seen-version': '9.9.9',
      },
    });
    await app.waitFor('id:rail-preview', { timeout: 30000 });
    // in a headless browser the page's first click only wakes it
    await app.drag('id:rail-chat', { x: 0, y: 0 });
    await app.press('id:rail-library');
    await app.waitFor('id:panel-library', { timeout: 3000 });
    await app.wait(1200);
    await app.screenshot(out(`rail-hide-before-${colorScheme}`));

    await app.rightClick('id:rail-library');
    await app.waitFor('id:rail-off-library', { timeout: 3000 });
    await app.wait(300);
    await app.screenshot(out(`rail-hide-switch-menu-${colorScheme}`));
    await app.press('id:rail-off-library');
    await app.wait(800);
    expect(app.shows('id:rail-library')).toBe(false);
    expect(app.shows('id:panel-library')).toBe(false);
    await app.screenshot(out(`rail-hide-after-${colorScheme}`));

    await app.rightClick('id:rail-blank');
    await app.waitFor('id:rail-choice-library', { timeout: 3000 });
    await app.wait(300);
    await app.screenshot(out(`rail-hide-blank-menu-${colorScheme}`));
    await app.press('id:rail-choice-library');
    await app.wait(500);
    expect(app.shows('id:rail-library')).toBe(true);
  }, 90000);
