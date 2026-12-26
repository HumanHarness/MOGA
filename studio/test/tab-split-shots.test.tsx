// The tab column with many tabs open and an element's own tab in front, on the web target: the tabs on top and the
// values under them, each scrolling on its own, the line between them a drag away. Pictures for the PR land in out/studio-nsh/tab-split-*.png.
// Against a running `moga serve` on its default port: nsh test --target web test/tab-split-shots.test.tsx
import { expect, open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;
const MORE = [
  'media:media/aurora.webp',
  'media:media/coffee.webp',
  'media:media/cyan.webp',
  'media:media/violet.webp',
  'media:media/lime.webp',
  'composition:teaser-slash',
];

for (const colorScheme of ['light', 'dark'] as const)
  test(`many tabs and an element's values (${colorScheme})`, async () => {
    const app = await open('./params-entry.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 660,
      colorScheme,
      network: 'live',
      storage: {
        'moga.ask-analytics': 'off',
        'moga.settings': ZH,
        'moga.launcher': 'off',
        'moga.tabs': JSON.stringify({ width: 280 }),
      },
    });
    await app.waitFor('id:stage-ready', { timeout: 30000 });
    await app.drag('id:rail-chat', { x: 0, y: 0 });
    try {
      for (const row of MORE) {
        await app.keyboard.press('mod+k');
        await app.type('id:palette-input', row.split(':')[1]!);
        await app.waitFor(`id:palette-row-${row}`, { timeout: 10000 });
        await app.press(`id:palette-row-${row}`);
        await app.wait(300);
      }
      await app.keyboard.press('f6');
      await app.waitFor('id:tsx-value-spinner-param:angle', { timeout: 10000 });
      await app.wait(2000);
      // the values start in sight under the tabs
      const values = app.layout('id:tsx-rows')!;
      expect(values.y).toBeLessThan(500);
      await app.screenshot(out(`tab-split-${colorScheme}`));
      // they scroll on their own: the angle, below the fold, comes into sight and the tabs stay
      const tabs = app.layout('id:tab-column-tabs')!.y;
      await app.scroll('id:tsx-rows', 420);
      await app.wait(500);
      const angle = app.layout('id:tsx-value-spinner-param:angle')!;
      expect(angle.y + angle.height).toBeLessThan(660);
      expect(app.layout('id:tab-column-tabs')!.y).toBe(tabs);
      await app.screenshot(out(`tab-split-scrolled-${colorScheme}`));
      // resting on the column's handle: what dragging and a click do; a click folds the column
      await app.hover('label:调整标签栏宽度');
      await app.wait(900);
      await app.screenshot(out(`tab-handle-tip-${colorScheme}`));
      await app.drag('label:调整标签栏宽度', { x: 0, y: 0 });
      await app.wait(800);
      await app.screenshot(out(`tab-handle-folded-${colorScheme}`));
    } finally {
      await app.keyboard.press('f7');
      await app.wait(1500);
    }
  }, 120000);
