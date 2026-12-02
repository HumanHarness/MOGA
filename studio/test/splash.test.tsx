// The launch: the mark plays the M3E loading indicator with the wordmark under it while the project loads, then the
// window zooms through the soft-burst into the app.
import { expect, open, test } from 'nsh/test';

// the Studio in Chinese: on the web target the browser's language would win
const ZH = JSON.stringify({ ui: 'zh-CN' });

const out = (name: string) => `../out/studio-nsh/${name}.png`;
for (const colorScheme of ['light', 'dark'] as const)
  test(`the launch zooms through the mark (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
    });
    await app.waitFor('id:splash-logo', { timeout: 10000 });
    const logo = app.layout('id:splash-logo')!;
    // the tile is in the very middle of the window, where the zoom goes through
    expect(Math.abs(logo.x + logo.width / 2 - 720)).toBeLessThan(1);
    expect(Math.abs(logo.y + logo.height / 2 - 450)).toBeLessThan(1);
    await app.wait(600);
    await app.screenshot(out(`splash-${colorScheme}`));
    for (let i = 0; i < 80 && app.shows('id:splash-logo'); i++) await app.wait(50);
    await app.wait(250);
    await app.screenshot(out(`splash-zoom-${colorScheme}`));
    for (let i = 0; i < 80 && app.shows('id:splash'); i++) await app.wait(50);
    expect(app.shows('id:splash')).toBe(false);
    await app.waitFor('id:panel-chat');
  }, 60000);
