// A project opened from a project package that the Marketplace has a newer version of: the window says so once, and
// offers to open that version beside it. Against a running `moga serve` on such a project, with MOGA_HUB_URL pointing at
// a Hub that has the newer version (scripts/hub-local.ts):
// nsh test --target web test/newer-version.test.tsx
import { open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });

for (const colorScheme of ['light', 'dark'] as const) {
  test(`newer version notice ${colorScheme}`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
    });
    await app.waitFor('id:stage', { timeout: 20000 });
    await app.waitFor('text:素材市场有这个工程的新版本（1.0.1）', { timeout: 15000 });
    await app.waitFor('text:打开新版副本', { timeout: 2000 });
    await app.wait(400);
    await app.screenshot(`../out/studio-nsh/newer-version-${colorScheme}.png`);
    if (colorScheme === 'dark') return;
    // pressed, the newer version opens as a project of its own and the window moves to it; the old copy stays
    await app.press('text:打开新版副本');
    await app.waitFor('id:stage', { timeout: 30000 });
    await app.wait(3000);
    await app.screenshot(`../out/studio-nsh/newer-version-opened-${colorScheme}.png`);
  });
}
