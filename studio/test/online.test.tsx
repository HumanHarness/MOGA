// The library's 在线 section: MOGA Hub's packages beside the project's own, searched with the same field, imported with
// one press. Against `moga serve` started with MOGA_HUB_URL on `pnpm hub:local` (the example components, published).
// nsh test --target web test/online.test.tsx
import { expect, open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const)
  test(`online library ${colorScheme}`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off', 'moga.library-view': 'list' },
    });
    await app.waitFor('id:stage', { timeout: 20000 });
    await app.press('id:rail-library');
    await app.waitFor('id:scope-online');
    await app.press('id:scope-online');
    await app.waitFor('id:online-@moga/stat-tile', { timeout: 15000 });
    expect(app.texts()).toContain('Stat tile');
    await app.wait(1500);
    await app.screenshot(out(`online-${colorScheme}`));
  });
