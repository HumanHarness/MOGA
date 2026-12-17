// A part circled on a picture is drawn as an edge alone, nothing over it, so the colours inside are seen as they are
// (features/picture-region.tsx; the preview's marquee, lasso and crop box are drawn the same way). Light and dark.
// nsh test --target web test/region-box-shots.test.tsx, against a seeded demo (node scripts/studio-seed.ts) served on
// 8790, with media/poster.png added to it (as item-notes.test.tsx needs).
import { expect, open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const)
  test(`a circled part of a picture is an edge with nothing inside (${colorScheme})`, async () => {
    const app = await open('./item-notes-entry.tsx', {
      locale: 'zh-CN',
      width: 1600,
      height: 1000,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off', 'moga.toolbar-at': JSON.stringify({ x: 4000, b: 4000 }) },
    });
    // the picture's tab needs no preview stage
    await app.waitFor('id:rail-chat', { timeout: 30000 });
    await app.keyboard.press('F7');
    await app.waitFor('id:picture-region', { timeout: 10000 });
    await app.wait(800);
    await app.drag('id:picture-region', { x: 200, y: 120 });
    await app.waitFor('id:picked-region', { timeout: 5000 });
    expect(app.shows('id:picked-region')).toBe(true);
    await app.wait(400);
    await app.screenshot(out(`region-box-${colorScheme}`));
  }, 90000);
