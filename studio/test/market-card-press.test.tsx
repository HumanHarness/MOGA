// A Marketplace card is pressed whole: a package's card opens its page from its description line as from its cover,
// an item's card opens its own view from its padding, and its buttons keep their own presses. In an item's view, its
// package's link (属于素材包 …) opens that package's page, and 返回 goes back each step.
// Against `moga serve` on a seeded demo (node scripts/studio-seed.ts) with MOGA_HUB_URL a local Hub
// (node scripts/hub-local.ts) where @moga/industrial-ui is published (node scripts/official-package.ts industrial-ui
// --publish with MOGA_HUB_URL and MOGA_HUB_TOKEN=local). Desktop and iPad sizes, light and dark.
// nsh test --target web test/market-card-press.test.tsx
import { expect, open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/market-card-press/${name}.png`;
const PACK = '@moga/industrial-ui';
const ITEM = 'component-big-word';
const SIZES = [
  { name: 'desktop', width: 1440, height: 900 },
  { name: 'ipad', width: 1180, height: 820 },
];

for (const size of SIZES)
  for (const colorScheme of ['light', 'dark'] as const)
    test(`a Marketplace card opens from anywhere on it, and its package link and 返回 go where they say (${size.name}, ${colorScheme})`, async () => {
      const app = await open('../App.tsx', {
        locale: 'zh-CN',
        width: size.width,
        height: size.height,
        colorScheme,
        network: 'live',
        storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
      });
      await app.waitFor('id:rail-market', { timeout: 20000 });
      await app.press('id:rail-market');
      // a package's description line, under its cover and title, opens its page
      await app.waitFor(`id:online-description-${PACK}`, { timeout: 15000 });
      await app.press(`id:online-description-${PACK}`);
      await app.waitFor('id:market-detail-item-grid', { timeout: 15000 });
      await app.press('id:market-detail-back');
      await app.waitUntil(() => !app.shows('id:market-detail-back'), { timeout: 3000 });
      // its link button copies its page and opens nothing
      await app.press(`id:online-link-${PACK}`);
      await app.wait(300);
      expect(app.shows('id:market-detail-back')).toBe(false);

      // an item's card opens its own view from the padding at its bottom, under its publisher's name
      await app.press('id:market-kind-component');
      await app.waitFor(`id:items-grid >> id:item-${ITEM}`, { timeout: 15000 });
      await app.wait(500);
      const card = app.layout(`id:items-grid >> id:item-${ITEM}`)!;
      await app.press(`id:items-grid >> id:item-${ITEM}`, { position: { x: 30, y: card.height - 5 } });
      await app.waitFor('id:item-detail', { timeout: 10000 });
      await app.wait(800);
      await app.screenshot(out(`item-${size.name}-${colorScheme}`));
      // its package's link opens that package's page; 返回 there goes back to the list
      await app.press('id:item-detail-package');
      await app.waitFor('id:market-detail-item-grid', { timeout: 10000 });
      expect(app.shows('id:item-detail')).toBe(false);
      await app.wait(800);
      await app.screenshot(out(`package-${size.name}-${colorScheme}`));
      await app.press('id:market-detail-back');
      await app.waitUntil(() => !app.shows('id:market-detail-back'), { timeout: 3000 });
      // 返回 from an item's view goes back to the list it was opened from
      await app.press(`id:items-grid >> id:item-open-${ITEM}`);
      await app.waitFor('id:item-detail', { timeout: 10000 });
      await app.press('id:item-detail-back');
      await app.waitUntil(() => !app.shows('id:item-detail'), { timeout: 3000 });
      expect(app.shows(`id:items-grid >> id:item-${ITEM}`)).toBe(true);
    }, 120000);
