// The selection toolbar is sized by its corners (features/toolbar-size.tsx): a corner dragged out makes it wider and
// taller, the opposite corner staying put; the height becomes more rows of the 已选/附近 cards, snapped to whole rows;
// the size is kept on this device and comes back when the toolbar opens again; a double press on a corner forgets it.
// Before anyone sizes it, a big window gets a wider toolbar with two rows. Pictures land in out/studio-nsh/toolbar-size-*.png.
// nsh test --target web test/toolbar-size.test.tsx, against a freshly seeded demo (node scripts/studio-seed.ts).
import { expect, open, test } from 'nsh/test';
import { pickOnFrame, SEEDED } from './place';

import { openWords } from './words';
const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;
const BASE = { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' };

/** Elements the seeded demo draws around its headline at 1.2 s. */
const SEEN = ['headline', 'kicker', 'sub', 'intro-glow', 'intro-grain', 'intro-footage', 'frame-br'];
/** How many rows of cards the toolbar shows: the distinct tops of its cards. */
const rowsOf = (app: Awaited<ReturnType<typeof open>>) => {
  const tops = new Set<number>();
  for (const id of SEEN) {
    const l = app.layout(`id:toolbar-selected-${id}`) ?? app.layout(`id:toolbar-nearby-${id}`);
    if (l) tops.add(Math.round(l.y));
  }
  return tops.size;
};

for (const colorScheme of ['light', 'dark'] as const)
  test(`the toolbar is sized by its corners, and keeps its size (${colorScheme})`, async () => {
    const app = await open('../App.tsx', { locale: 'zh-CN', width: 1440, height: 900, colorScheme, network: 'live', storage: BASE });
    await app.waitFor('id:stage-ready', { timeout: 20000 });
    await pickOnFrame(app, SEEDED.headline);
    await openWords(app, 5000);
    await app.waitFor('id:selection-toolbar', { timeout: 5000 });
    await app.wait(2000);
    const bar = () => app.layout('id:selection-toolbar')!;
    const start = bar();
    // a third of a 1440 pt window, one row
    expect(start.width).toBe(490);
    expect(rowsOf(app)).toBe(1);
    await app.screenshot(out(`toolbar-size-default-${colorScheme}`));

    // the top-left corner, out and up: the bottom-right corner stays where it was
    await app.drag('id:toolbar-corner-tl', { x: -220, y: -260 });
    await app.wait(800);
    const big = bar();
    expect(big.width).toBe(start.width + 220);
    expect(big.x + big.width).toBe(start.x + start.width);
    expect(big.y + big.height).toBe(start.y + start.height);
    expect(rowsOf(app)).toBeGreaterThan(1);
    await app.screenshot(out(`toolbar-size-big-${colorScheme}`));
    // kept on this device
    const kept = JSON.parse(app.storage()['moga.toolbar-size']);
    expect(kept.w).toBe(big.width);

    // closed and picked again: the same size
    await app.press('id:toolbar-close');
    await pickOnFrame(app, SEEDED.headline);
    await openWords(app, 5000);
    await app.waitFor('id:selection-toolbar', { timeout: 5000 });
    await app.wait(800);
    expect(bar().width).toBe(big.width);
    // and, with as many cards as before, the same height: the height dragged out is the most it takes, and it is
    // that tall while the cards fill it
    expect(Math.abs(bar().height - big.height) <= 1).toBe(true);

    // a double press on a corner: back to the default
    await app.drag('id:toolbar-corner-br', { x: 0, y: 0 });
    await app.drag('id:toolbar-corner-br', { x: 0, y: 0 });
    await app.wait(800);
    expect(bar().width).toBe(start.width);
    expect(app.storage()['moga.toolbar-size']).toBeUndefined();
  });

for (const colorScheme of ['light', 'dark'] as const)
  test(`a big window starts with a wider toolbar and two rows (${colorScheme})`, async () => {
    const app = await open('../App.tsx', { locale: 'zh-CN', width: 2560, height: 1440, colorScheme, network: 'live', storage: BASE });
    await app.waitFor('id:stage-ready', { timeout: 20000 });
    await pickOnFrame(app, SEEDED.headline);
    await openWords(app, 5000);
    await app.waitFor('id:selection-toolbar', { timeout: 5000 });
    await app.wait(2000);
    expect(app.layout('id:selection-toolbar')!.width).toBe(720);
    expect(rowsOf(app)).toBe(2);
    await app.screenshot(out(`toolbar-size-big-window-${colorScheme}`));
  });
