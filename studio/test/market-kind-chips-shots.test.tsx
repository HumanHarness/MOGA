// The Marketplace's cards and a bundle's page with the kinds of what a package holds as icon-and-count chips (素材包,
// 5 个组件, 1 个技能 as hints), light and dark, in 简体中文, 日本語 and English, where the words were longest. Against a
// running `moga serve` with MOGA_HUB_URL=https://hub.trymoga.app (the official bundles).
// nsh test --target web test/market-kind-chips-shots.test.tsx
import { expect, open, test } from 'nsh/test';

const out = (name: string) => `../out/studio-nsh/${name}.png`;
const PACK = '@moga/industrial-ui';

for (const ui of ['zh-CN', 'ja', 'en'] as const)
  for (const colorScheme of ['light', 'dark'] as const)
    test(`market kind chips ${ui} ${colorScheme}`, async () => {
      const app = await open('../App.tsx', {
        locale: ui,
        width: 1440,
        height: 900,
        colorScheme,
        network: 'live',
        storage: { 'moga.ask-analytics': 'off', 'moga.settings': JSON.stringify({ ui }), 'moga.launcher': 'off' },
      });
      await app.waitFor('id:stage', { timeout: 20000 });
      await app.press('id:rail-market');
      await app.waitFor('id:online-grid', { timeout: 15000 });
      await app.press('id:market-kind-bundle');
      await app.waitFor(`id:online-contents-${PACK}`, { timeout: 15000 });
      await app.wait(2000);
      await app.screenshot(out(`kind-chips-market-${ui}-${colorScheme}`));
      await app.press(`id:online-details-${PACK}`);
      await app.waitFor('id:market-detail-contents', { timeout: 15000 });
      await app.wait(2000);
      await app.screenshot(out(`kind-chips-detail-${ui}-${colorScheme}`));
      expect(app.shows('id:market-detail-contents')).toBe(true);
    }, 90000);
