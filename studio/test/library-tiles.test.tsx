// Folders sit among the library's items as one of them: in the list a folder is a row of the same height, icon and
// type as an item's, in the grid a card of the same size and cover. Light and dark, list and grid.
// nsh test --target web test/library-tiles.test.tsx, against a seeded project (scripts/studio-seed.ts) with a folder
// 片头 made at the top (make_folder).
import { expect, open, test } from 'nsh/test';
import { libraryBesideChat } from './place';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/library-tiles/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const)
  for (const view of ['list', 'grid'] as const)
    test(`library folders look like items (${view}, ${colorScheme})`, async () => {
      const app = await open('../App.tsx', {
        locale: 'zh-CN',
        width: 1440,
        height: 1000,
        colorScheme,
        network: 'live',
        storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off', 'moga.library-view': view },
      });
      await app.waitFor('id:stage-ready', { timeout: 30000 });
      await libraryBesideChat(app);
      await app.waitFor('id:folder-片头', { timeout: 10000 });
      await app.wait(800);
      // a folder takes an item's place: the same height in the list, the same card in the grid
      // (a card with no 好/不好 under it, as a folder has none)
      const item = app.layout(view === 'list' ? 'id:item-media-media/coffee.webp' : 'id:card-media-media/coffee.webp')!;
      const folder = app.layout('id:folder-片头')!;
      // (a 16:9 cover is a fraction of a pixel tall, which layout reports rounded where it lands)
      expect(Math.abs(folder.height - item.height) <= 1).toBe(true);
      if (view === 'grid') expect(folder.width).toBe(item.width);
      await app.screenshot(out(`${view}-${colorScheme}`));
    });
