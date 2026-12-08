// 打开工程 on the start screen's 素材市场: the project downloads and opens in the window, the start screen gives way to it
// (it no longer stays on the Marketplace, to be opened again from 首页). Light and dark.
// Against a running `moga serve` whose MOGA_HUB_URL is `pnpm hub:local --projects` (@moga/launch published).
// nsh test --target web test/market-open-home.test.tsx
import { expect, open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const)
  test(`market open from home ${colorScheme}`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH },
    });
    await app.waitFor('id:home-nav-market', { timeout: 20000 });
    await app.press('id:home-nav-market');
    await app.waitFor('id:market-kind', { timeout: 10000 });
    await app.press('id:market-kind-project');
    await app.waitFor('id:online-open-@moga/launch', { timeout: 15000 });
    await app.wait(800);
    await app.screenshot(out(`market-home-before-open-${colorScheme}`));
    await app.press('id:online-open-@moga/launch');
    // the start screen gives way to the project: its stage shows, the Marketplace is gone
    await app.waitUntil(() => !app.shows('id:launcher'), { timeout: 60000 });
    await app.waitFor('id:stage', { timeout: 10000 });
    await app.wait(2500);
    expect(app.shows('id:online-open-@moga/launch')).toBe(false);
    await app.screenshot(out(`market-home-opened-${colorScheme}`));
  }, 120000);
