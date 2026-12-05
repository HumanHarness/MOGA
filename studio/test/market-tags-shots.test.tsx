// Hot tags on the Marketplace, light and dark: the panel's row of hot tags under the type chips, one picked; then the
// start screen's 发现项目 with its own. Against a running `moga serve` whose MOGA_HUB_URL is a `pnpm hub:local` with
// tagged packages and projects published. Steps the Studio before hot tags does not have are skipped, so the same
// file takes the Before pictures. nsh test --target web test/market-tags-shots.test.tsx
import { open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const) {
  test(`market tags ${colorScheme}`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
    });
    await app.waitFor('id:stage', { timeout: 20000 });
    await app.press('id:rail-market');
    await app.waitFor('id:online-grid', { timeout: 15000 });
    await app.wait(1500);
    await app.screenshot(out(`market-tags-${colorScheme}`));
    if (app.shows('id:market-tags-data')) {
      await app.press('id:market-tags-data');
      await app.wait(1500);
      await app.screenshot(out(`market-tags-picked-${colorScheme}`));
    }
  }, 90000);

  test(`explore tags ${colorScheme}`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.onboarded': '1', 'moga.setup': 'done', 'moga.seen-version': '9.9.9' },
    });
    await app.waitFor('id:launcher', { timeout: 20000 });
    await app.waitFor('id:launch-explore', { timeout: 20000 });
    await app.wait(2500);
    await app.scroll('id:launcher-scroll', 2000);
    await app.wait(1000);
    await app.screenshot(out(`explore-tags-${colorScheme}`));
    if (app.shows('id:explore-tags-title')) {
      await app.press('id:explore-tags-title');
      await app.wait(1500);
      await app.screenshot(out(`explore-tags-picked-${colorScheme}`));
    }
  }, 90000);
}
