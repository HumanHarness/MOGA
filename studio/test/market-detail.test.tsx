// A Marketplace package's detail view and its link, light and dark: a card's cover opens the detail (cover, title,
// publisher, version, downloads, description, 导入 and 分享), 导入 brings it in, 分享 copies the package's page on trymoga.app, 返回
// goes back to the list where it was scrolled, and a card's own link button copies the same page.
// Against a running `moga serve --project <a copy of examples/sample>` whose MOGA_HUB_URL is `pnpm hub:local`.
// nsh test --target web test/market-detail.test.tsx
import { expect, open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;
const NAME = '@moga/stat-tile';
const LINK = 'https://trymoga.app/market/moga/stat-tile';

for (const colorScheme of ['light', 'dark'] as const)
  test(`market detail ${colorScheme}`, async () => {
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
    await app.waitFor(`id:online-details-${NAME}`, { timeout: 15000 });
    await app.wait(1500);
    await app.screenshot(out(`market-list-${colorScheme}`));

    // a card's link button copies the package's page and says so
    await app.press(`id:online-link-${NAME}`);
    await app.waitFor('id:notice >> text:已复制 Stat tile 的链接', { timeout: 5000 });
    expect(app.clipboard()).toBe(LINK);
    // the notice goes before the next copy
    await app.waitUntil(() => !app.shows('id:notice'), { timeout: 8000 });

    // the cover opens the detail view over the list
    await app.scroll('id:market-list', 200);
    await app.press(`id:online-details-${NAME}`);
    await app.waitFor('id:market-detail', { timeout: 5000 });
    expect(app.shows('id:market-detail-downloads')).toBe(true);
    expect(app.shows(`id:online-import-${NAME}`) || app.shows(`id:online-imported-${NAME}`)).toBe(true);
    await app.wait(1200);
    await app.screenshot(out(`market-detail-${colorScheme}`));

    // 分享 copies the same page
    await app.press('id:market-detail-share');
    await app.waitFor('id:notice >> text:已复制 Stat tile 的链接', { timeout: 5000 });
    expect(app.clipboard()).toBe(LINK);
    await app.wait(300);
    await app.screenshot(out(`market-detail-shared-${colorScheme}`));

    // 导入 from the detail view comes in and says so, on the detail view and on its card
    // (the first run imports it; the second finds it in)
    if (app.shows(`id:market-detail >> id:online-import-${NAME}`)) await app.press(`id:market-detail >> id:online-import-${NAME}`);
    await app.waitFor(`id:market-detail >> id:online-imported-${NAME}`, { timeout: 15000 });

    // 返回: the list again, as it was scrolled
    await app.press('id:market-detail-back');
    await app.waitUntil(() => !app.shows('id:market-detail'), { timeout: 5000 });
    expect(app.shows(`id:online-details-${NAME}`)).toBe(true);
    expect(app.shows(`id:online-imported-${NAME}`)).toBe(true);
    await app.wait(400);
    await app.screenshot(out(`market-back-${colorScheme}`));
  }, 120000);
