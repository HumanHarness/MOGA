// The app icon setting on the desktop host where the icon can change (`nsh test --target macos --foreground`, or
// `--target windows`), against a running `moga serve`. Without --foreground the macOS test app stays out of the Dock.
// Settings → Appearance shows the picker, and each pick reaches the Dock or the taskbar. The pictures land in
// out/app-icon/; each pick logs `app-icon <name>` and holds 4 s, so a screen capture of the Dock or the taskbar taken
// then shows it.
import { open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/app-icon/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const) {
  test(`app icon ${colorScheme}`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1280,
      height: 820,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
    });
    await app.waitFor('id:stage', { timeout: 20000 });
    await app.press('id:rail-settings');
    await app.waitFor('id:settings', { timeout: 5000 });
    // the row shows once the app's Rust took the first icon
    await app.waitFor('id:app-icon-theme', { timeout: 10000 });
    const hold = async (name: string) => {
      console.log(`app-icon ${name}-${colorScheme}`);
      await app.wait(4000);
    };
    await app.screenshot(out(`settings-${colorScheme}`));
    await hold('theme');
    for (const choice of ['vivid', 'graphite', 'onyx', 'porcelain', 'chrome', 'paper', 'glass'] as const) {
      await app.press(`id:app-icon-${choice}`);
      await hold(choice);
    }
    await app.screenshot(out(`settings-glass-${colorScheme}`));
    // following the theme: a new theme colour takes its icon
    await app.press('id:app-icon-theme');
    await app.press('id:scheme-forest-green');
    await app.wait(400);
    await app.screenshot(out(`settings-forest-${colorScheme}`));
    await hold('theme-forest-green');
    await app.press('id:scheme-classic-blue');
  }, 180000);
}
