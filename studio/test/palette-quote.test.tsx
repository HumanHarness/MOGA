// The palette without keys: the grid/list switch is as tall as the field beside it; each card's quote button puts it
// into the message as Shift+Enter does (shown while hovered or highlighted on the desktop); a held press (or a right
// click) opens its menu with 预览 and 引用到对话; a tap still previews. Light and dark, at an iPad's size and a desktop's.
// Headless (the desktop's own menu): nsh test test/palette-quote.test.tsx, against `moga serve` on the demo project
// (node scripts/studio-seed.ts). The pictures, and the web's drawn menu: palette-quote-shots.test.tsx.
import { expect, open, test, type App } from 'nsh/test';

const storage = { 'moga.ask-analytics': 'off', 'moga.settings': JSON.stringify({ ui: 'zh-CN' }), 'moga.launcher': 'off' };
const chips = 'id:composer >> id:draft-chip';
const TEASER = 'composition:teaser';

async function find(app: App, words: string) {
  await app.keyboard.press('mod+k');
  await app.waitFor('id:palette', { timeout: 3000 });
  await app.type('id:palette-input', words);
  await app.waitFor(`id:palette-row-${TEASER}`, { timeout: 5000 });
}
const closed = (app: App) => app.waitUntil(() => !app.shows('id:palette'), { timeout: 3000 });

const SIZES = [
  { name: 'ipad', width: 1180, height: 820 },
  { name: 'desktop', width: 1440, height: 900 },
] as const;

for (const size of SIZES)
  for (const colorScheme of ['light', 'dark'] as const)
    test(`the palette quotes without keys, and its switch is as tall as its field (${size.name}, ${colorScheme})`, async () => {
      const app = await open('../App.tsx', {
        locale: 'zh-CN',
        platform: 'macos',
        width: size.width,
        height: size.height,
        colorScheme,
        network: 'live',
        storage,
      });
      await app.waitFor('id:stage', { timeout: 20000 });
      await app.keyboard.press('mod+k');
      await app.waitFor('id:palette-grid', { timeout: 3000 });

      // the switch stands beside the field at its height, on one centre line
      const field = app.layout('id:palette-input')!;
      const bar = app.layout('id:palette-view-bar')!;
      expect(bar.height).toBe(field.height);
      expect(bar.y + bar.height / 2).toBe(field.y + field.height / 2);

      await app.type('id:palette-input', 'teaser');
      await app.waitFor(`id:palette-row-${TEASER}`, { timeout: 5000 });
      await app.waitFor(`id:palette-cover-${TEASER}`, { timeout: 5000 });
      // the highlighted card shows its quote button; another, not hovered, keeps it hidden in its place
      expect(app.viewStyle(`id:palette-quote-${TEASER}`)?.effectiveOpacity).toBe(1);
      expect(app.viewStyle('id:palette-quote-composition:teaser-slash')?.effectiveOpacity).toBe(0);
      await app.hover('id:palette-row-composition:teaser-slash');
      await app.waitUntil(() => app.viewStyle('id:palette-quote-composition:teaser-slash')?.effectiveOpacity === 1, { timeout: 2000 });
      // the list: the same button on each row, the switch still as tall as the field
      await app.press('id:palette-view-list');
      await app.waitFor(`id:palette-quote-${TEASER}`, { timeout: 3000 });
      expect(app.layout('id:palette-view-bar')!.height).toBe(app.layout('id:palette-input')!.height);
      await app.press('id:palette-view-grid');

      // the quote button puts it into the message and closes the palette, as Shift+Enter does
      expect(app.count(chips)).toBe(0);
      await app.press(`id:palette-quote-${TEASER}`);
      await closed(app);
      await app.waitUntil(() => app.count(chips) === 1, { timeout: 5000 });

      // a held press opens its menu: preview, quote, then the library's own (on teaser-slash: the message holds each
      // thing once)
      await find(app, 'teaser');
      await app.longPress('id:palette-row-composition:teaser-slash');
      const labels = (app.menu() ?? []).map((m) => m.label);
      expect(labels.slice(0, 2)).toEqual(['预览', '引用到对话']);
      expect(labels).toContain('把这个合成导出为视频…');
      await app.chooseMenuItem('引用到对话');
      await closed(app);
      await app.waitUntil(() => app.count(chips) === 2, { timeout: 5000 });

      // a right click opens the same menu
      await find(app, 'teaser');
      await app.rightClick(`id:palette-row-${TEASER}`);
      expect((app.menu() ?? []).map((m) => m.label).slice(0, 2)).toEqual(['预览', '引用到对话']);
      await app.closeMenu();

      // a tap still previews: the palette closes on the composition's tab (teaser-slash, not open yet), and nothing
      // more goes into the message
      expect(app.shows('id:tab-composition-teaser-slash')).toBe(false);
      await app.press('id:palette-row-composition:teaser-slash');
      await closed(app);
      await app.waitFor('id:tab-composition-teaser-slash', { timeout: 5000 });
      expect(app.count(chips)).toBe(2);
    }, 120000);
