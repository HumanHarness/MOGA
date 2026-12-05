// Pictures of the palette's quote button and its menu, light and dark, at an iPad's size and a desktop's: the grid with
// a card hovered, the list, and the menu a held finger opens (the web draws it: 预览, 引用到对话). The behaviour itself is
// palette-quote.test.tsx. nsh test --target web test/palette-quote-shots.test.tsx, against `moga serve` on the demo
// project (node scripts/studio-seed.ts); pictures in out/studio-nsh/palette-quote-*.png.
import { expect, open, test } from 'nsh/test';

const storage = { 'moga.ask-analytics': 'off', 'moga.settings': JSON.stringify({ ui: 'zh-CN' }), 'moga.launcher': 'off' };
const out = (name: string) => `../out/studio-nsh/${name}.png`;

const SIZES = [
  { name: 'ipad', width: 1180, height: 820 },
  { name: 'desktop', width: 1440, height: 900 },
] as const;

for (const size of SIZES)
  for (const colorScheme of ['light', 'dark'] as const)
    test(`the palette's quote button and menu (${size.name}, ${colorScheme})`, async () => {
      const app = await open('../App.tsx', { locale: 'zh-CN', width: size.width, height: size.height, colorScheme, network: 'live', storage });
      await app.waitFor('id:stage-ready', { timeout: 20000 });
      await app.keyboard.press('mod+k');
      await app.waitFor('id:palette-grid', { timeout: 3000 });
      await app.type('id:palette-input', 'teaser');
      await app.waitFor('id:palette-cover-composition:teaser', { timeout: 5000 });
      await app.waitFor('id:palette-cover-composition:teaser-slash', { timeout: 5000 });
      const field = app.layout('id:palette-input')!;
      const bar = app.layout('id:palette-view-bar')!;
      expect(bar.height).toBe(field.height);
      await app.hover('id:palette-row-composition:teaser-slash');
      await app.wait(1500);
      await app.screenshot(out(`palette-quote-grid-${size.name}-${colorScheme}`));

      // the menu a held finger opens, drawn on the web
      await app.longPress('id:palette-row-composition:teaser-slash');
      await app.waitFor('id:palette-menu-cite', { timeout: 3000 });
      expect(app.shows('id:palette-menu-open')).toBe(true);
      await app.wait(400);
      await app.screenshot(out(`palette-quote-menu-${size.name}-${colorScheme}`));
      await app.press('id:palette-menu-cite');
      await app.waitUntil(() => !app.shows('id:palette'), { timeout: 3000 });
      await app.waitFor('id:composer >> id:draft-chip', { timeout: 5000 });

      await app.keyboard.press('mod+k');
      await app.press('id:palette-view-list');
      await app.type('id:palette-input', 'teaser');
      await app.waitFor('id:palette-quote-composition:teaser', { timeout: 5000 });
      await app.hover('id:palette-row-composition:teaser-slash');
      await app.wait(1200);
      await app.screenshot(out(`palette-quote-list-${size.name}-${colorScheme}`));
    }, 120000);
