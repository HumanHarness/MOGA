// The MOGA logo heads the control rail: the soft-burst on its container tile, in both themes.
import { expect, open, test } from 'nsh/test';

// the Studio in Chinese: on the web target the browser's language would win
const ZH = JSON.stringify({ ui: 'zh-CN' });

for (const colorScheme of ['light', 'dark'] as const)
  test(`the logo heads the rail (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
    });
    await app.waitFor('id:rail-logo', { timeout: 20000 });
    const logo = app.layout('id:rail-logo')!,
      rail = app.layout('id:rail')!;
    expect(logo.y).toBeLessThan(app.layout('id:rail-chat')!.y);
    expect(Math.abs(logo.x + logo.width / 2 - (rail.x + rail.width / 2))).toBeLessThan(2);
    // as much room above it as on either side
    expect(Math.abs(logo.y - rail.y - (logo.x - rail.x))).toBeLessThan(1);
    await app.wait(1500);
    await app.screenshot(`../out/studio-nsh/rail-logo-${colorScheme}.png`);
    // hovered, it plays the M3E loading indicator: it is mid-morph a moment later
    await app.hover('id:rail-logo');
    await app.wait(900);
    await app.screenshot(`../out/studio-nsh/rail-logo-hover-${colorScheme}.png`);
    // let go, it settles back on the soft-burst
    await app.hover('id:rail-chat');
    await app.wait(1200);
    await app.screenshot(`../out/studio-nsh/rail-logo-rest-${colorScheme}.png`);
  }, 60000);
