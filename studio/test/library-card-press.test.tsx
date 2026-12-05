// A library card is pressed whole: a click on its title, its detail line or its padding picks it as a click on its
// cover does, a double click there opens it, and its own buttons (@ cite, open) still do only their own thing.
// nsh test --target web test/library-card-press.test.tsx, against a freshly seeded
// demo (node scripts/studio-seed.ts). Desktop and iPad sizes, light and dark; pictures in out/library-card-press/.
import { expect, open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/library-card-press/${name}.png`;
const SIZES = [
  { name: 'desktop', width: 1440, height: 900 },
  { name: 'ipad', width: 1180, height: 820 },
];

for (const size of SIZES)
  for (const colorScheme of ['light', 'dark'] as const)
    test(`a library card is picked and opened from anywhere on it (${size.name}, ${colorScheme})`, async () => {
      const app = await open('../App.tsx', {
        locale: 'zh-CN',
        width: size.width,
        height: size.height,
        colorScheme,
        network: 'live',
        storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off', 'moga.library-view': 'grid' },
      });
      await app.waitFor('id:rail-library', { timeout: 30000 });
      await app.press('id:rail-library');
      await app.waitFor('id:card-asset-botCard', { timeout: 10000 });
      await app.waitFor('id:card-asset-cardLabel', { timeout: 10000 });
      const bg = (id: string) => app.viewStyle(`id:card-asset-${id}`)?.backgroundColor;
      const idle = bg('cardLabel');
      // a click on the title picks the card
      await app.press('id:card-asset-botCard >> text:botCard');
      await app.wait(300);
      const picked = bg('botCard');
      expect(picked !== idle).toBe(true);
      expect(bg('cardLabel')).toBe(idle);
      await app.screenshot(out(`picked-${size.name}-${colorScheme}`));
      // a click on another card's bottom padding, under every line of words, picks that one instead
      const card = app.layout('id:card-asset-cardLabel')!;
      await app.press('id:card-asset-cardLabel', { position: { x: card.width / 2, y: card.height - 4 } });
      await app.wait(300);
      expect(bg('cardLabel')).toBe(picked);
      expect(bg('botCard') !== picked).toBe(true);
      // the @ button cites its card and leaves what is picked as it was
      await app.press('id:cite-asset-botCard');
      await app.wait(300);
      expect(bg('cardLabel')).toBe(picked);
      expect(bg('botCard') !== picked).toBe(true);
      // a double click on the title opens the picture in its tab
      await app.waitFor('id:card-media-media/coffee.webp', { timeout: 10000 });
      await app.press('id:card-media-media/coffee.webp >> text:coffee.webp');
      await app.press('id:card-media-media/coffee.webp >> text:coffee.webp');
      await app.waitFor('id:media-image', { timeout: 5000 });
    }, 120000);
