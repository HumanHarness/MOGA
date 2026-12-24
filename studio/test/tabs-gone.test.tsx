// A deleted composition leaves the preview: deleted from the library (after asking), its tab closes and its pin goes;
// deleted by an agent (the operation, outside the library), its tab closes when the project says it is gone, and the
// tab left beside it comes to the front. Light and dark, on a desktop and an iPad's size; pictures in
// out/studio-nsh/tabs-gone-*.png. Against a running `moga serve` with the seeded project (node scripts/studio-seed.ts).
// nsh test --target web test/tabs-gone.test.tsx
import { expect, test } from 'nsh/test';
import { open, THEMES } from './studio';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/tabs-gone-${name}.png`;
const SIZES = { desktop: { width: 1440, height: 900 }, ipad: { width: 1180, height: 820 } } as const;

for (const [device, size] of Object.entries(SIZES))
  for (const colorScheme of THEMES)
    test(`a deleted composition's tab and pin close (${device}, ${colorScheme})`, async () => {
      const app = await open('./tabs-gone-entry.tsx', {
        locale: 'zh-CN',
        ...size,
        colorScheme,
        storage: { 'moga.settings': ZH, 'moga.library-view': 'list' },
      });
      await app.staged({ timeout: 30000 });
      // in a headless browser the page's first click only wakes it
      await app.drag('id:rail-chat', { x: 0, y: 0 });
      await app.keyboard.press('f6');
      await app.waitFor('id:tab-tsx-compositions/gone-b.tsx', { timeout: 10000 });
      await app.waitFor('id:pin-tsx-compositions/gone-a.tsx', { timeout: 10000 });
      await app.press('id:rail-library');
      await app.waitFor('id:item-composition-gone-a', { timeout: 10000 });
      await app.wait(1200);
      await app.screenshot(out(`before-${device}-${colorScheme}`));

      // from the library, after asking: its tab (pinned, so shown in the grid) and its pin go
      await app.choose('id:item-composition-gone-a', '删除…');
      await app.waitFor('id:ask-first', { timeout: 3000 });
      await app.press('id:ask-first-yes');
      await app.waitFor('id:tab-tsx-compositions/gone-a.tsx', { timeout: 10000, state: 'gone' });
      await app.wait(1200);
      expect(app.shows('id:pin-tsx-compositions/gone-a.tsx')).toBe(false);
      expect(app.shows('id:tab-tsx-compositions/gone-a.tsx')).toBe(false);
      expect(app.shows('id:tab-tsx-compositions/gone-b.tsx')).toBe(true);
      expect(app.shows('id:tab-tsx-compositions/teaser.tsx')).toBe(true);
      expect(JSON.parse(Object.entries(app.storage()).find(([k]) => k.startsWith('moga.pins.'))?.[1] ?? '[]')).toEqual([]);
      await app.screenshot(out(`library-${device}-${colorScheme}`));

      // by an agent: the tab in front closes and the one left beside it comes to the front
      await app.keyboard.press('f7');
      await app.waitFor('id:tab-tsx-compositions/gone-b.tsx', { timeout: 10000, state: 'gone' });
      expect(app.shows('id:tab-tsx-compositions/gone-b.tsx')).toBe(false);
      expect(app.shows('id:tab-tsx-compositions/teaser.tsx')).toBe(true);
      await app.staged({ timeout: 10000 });
      await app.wait(1200);
      // the stage was never asked to draw what is gone
      expect(app.shows('id:error-notice')).toBe(false);
      await app.screenshot(out(`agent-${device}-${colorScheme}`));
    }, 60000);
