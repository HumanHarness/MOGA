// History, kept short: a version that only changed code (a package imported, a component's files changed outside MOGA)
// is left out until asked for, and each row names the compositions its version changed as chips under its title.
// nsh test --target web test/history-compact.test.tsx, against a seeded demo (node scripts/studio-seed.ts) with packages
// imported into it (moga import_package --as …).
import { expect, open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;
const SIZES = { desktop: { width: 1440, height: 900 }, ipad: { width: 1024, height: 1366 } } as const;

for (const [device, size] of Object.entries(SIZES))
  for (const colorScheme of ['light', 'dark'] as const)
    test(`history rows name their compositions, code-only versions left out (${device}, ${colorScheme})`, async () => {
      const app = await open('../App.tsx', {
        locale: 'zh-CN',
        ...size,
        colorScheme,
        network: 'live',
        storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
      });
      await app.waitFor('id:stage', { timeout: 15000 });
      if (!app.shows('id:history')) await app.press('id:rail-history');
      await app.waitFor('id:history >> text:结尾 logo 放大到 260，看得清', { timeout: 15000 });
      await app.wait(1200);
      // a row's compositions, as chips under its title
      expect(app.count('id:history >> text:Tobs teaser') > 0).toBe(true);
      // importing a package changed only code: not listed, but counted, and listed when asked for
      expect(app.texts().some((t) => t.startsWith('import_package'))).toBe(false);
      await app.waitFor('id:history-quiet', { timeout: 5000 });
      await app.screenshot(out(`history-compact-${device}-${colorScheme}`));
      await app.press('id:history-quiet');
      await app.waitUntil(() => app.texts().some((t) => t.startsWith('import_package')), { timeout: 5000 });
      await app.press('id:history-quiet');
      await app.waitUntil(() => !app.texts().some((t) => t.startsWith('import_package')), { timeout: 5000 });
    }, 60000);
