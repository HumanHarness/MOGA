// A comment's card over the preview is as wide as the preview allows: 60% of it, at least 280 and at most 480 points;
// in a preview too narrow for 280 with 12 points either side, as wide as the preview less those 12 points. Resized, it
// stays inside the preview. nsh test --target web test/said-card-width.test.tsx, against a freshly seeded demo
// (node scripts/studio-seed.ts).
import { expect, open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;
const NOTE = 'label:标题出现太慢';
/** The rule (playbar-ticks.tsx cardWidth), written out again as what the test expects. */
const expected = (area: number) => (area - 24 < 280 ? area - 24 : Math.round(Math.min(480, Math.max(280, area * 0.6))));
/** Window widths that give a preview about 300, 360, 640, 960 and 1440 points wide (the window less the rail, the
 * conversation and the tab column), with the preview width each is named by in the pictures. */
const WIDTHS = [
  { window: 1004, name: 300 },
  { window: 1064, name: 360 },
  { window: 1344, name: 640 },
  { window: 1664, name: 960 },
  { window: 2144, name: 1440 },
];

for (const colorScheme of ['light', 'dark'] as const)
  test(`a comment's card takes a width that fits the preview, and stays inside it when resized (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1920,
      height: 1080,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
    });
    await app.waitFor('id:stage-ready', { timeout: 20000 });
    await app.waitFor(`id:playbar-ticks >> ${NOTE}`, { timeout: 5000 });
    await app.press(`id:playbar-ticks >> ${NOTE}`);
    await app.waitFor('id:said-card >> id:note-focus', { timeout: 5000 });
    for (const w of WIDTHS) {
      await app.setViewport(w.window, 1000);
      await app.wait(500);
      const area = app.layout('id:preview-around')!;
      const card = app.layout('id:said-card')!;
      expect(Math.abs(card.width - expected(area.width))).toBeLessThanOrEqual(1);
      // inside the preview, and at first in its middle
      expect(card.x).toBeGreaterThanOrEqual(area.x);
      expect(card.x + card.width).toBeLessThanOrEqual(area.x + area.width);
      expect(Math.abs(card.x + card.width / 2 - (area.x + area.width / 2))).toBeLessThanOrEqual(1);
      await app.screenshot(out(`said-card-w${w.name}-${colorScheme}`));
    }
    // moved to the preview's right end, then the window narrowed: it comes along and stays inside
    await app.drag('id:said-when', { x: 3000, y: 0 });
    await app.setViewport(WIDTHS[1]!.window, 1000);
    await app.wait(500);
    const area = app.layout('id:preview-around')!;
    const card = app.layout('id:said-card')!;
    expect(card.x).toBeGreaterThanOrEqual(area.x);
    expect(card.x + card.width).toBeLessThanOrEqual(area.x + area.width);
    await app.press('id:said-close');
    await app.waitUntil(() => !app.shows('id:said-card'), { timeout: 3000 });
  }, 90000);
