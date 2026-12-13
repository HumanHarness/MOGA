// The selection toolbar's words row, corners and @ picker as a person meets them: send and the thumbs as tall as the
// words; a corner's bracket only while the pointer is near that corner; @ opens the picker, the arrows take the keys to
// the cards, Space checks the focused one, / goes back to the search field, Enter puts what is checked into the words
// as chips (icon and name). nsh test --target web test/toolbar-polish.test.tsx, against a freshly seeded demo
// (node scripts/studio-seed.ts); pictures in out/toolbar-polish/.
import { expect, open, test } from 'nsh/test';
import { pickOnFrame, SEEDED } from './place';

import { openWords } from './words';
const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/toolbar-polish/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const)
  test(`the toolbar's words, corners and @ picker (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
    });
    await app.waitFor('id:stage-ready', { timeout: 20000 });
    await pickOnFrame(app, SEEDED.headline);
    await openWords(app, 5000);
    await app.waitFor('id:selection-toolbar', { timeout: 5000 });
    await app.wait(800);

    // one row: the words, send and the thumbs, all one height
    const field = app.layout('id:toolbar-draft')!;
    for (const id of ['toolbar-send', 'toolbar-good', 'toolbar-bad']) expect(Math.abs(app.layout(`id:${id}`)!.height - field.height) <= 1).toBe(true);
    await app.screenshot(out(`words-${colorScheme}`));

    // no bracket until the pointer comes near a corner, then that corner's alone
    expect(app.shows('id:toolbar-corner-tl-bracket')).toBe(false);
    await app.hover('id:toolbar-corner-tl');
    await app.waitFor('id:toolbar-corner-tl-bracket', { timeout: 2000 });
    expect(app.shows('id:toolbar-corner-br-bracket')).toBe(false);
    await app.screenshot(out(`corner-${colorScheme}`));

    // @ opens the picker: no line of words about keys, Enter drawn on the insert button
    await app.type('id:toolbar-draft', '像 @');
    await app.waitFor('id:pick-head', { timeout: 5000 });
    await app.wait(1200);
    expect(app.shows('id:pick-confirm-key')).toBe(true);
    expect(app.shows('id:palette-input-key')).toBe(false);
    await app.screenshot(out(`picker-${colorScheme}`));

    // an arrow takes the keys to the cards: Space on the focused one, / on the field
    await app.keyboard.press('down');
    await app.wait(300);
    expect(app.shows('id:palette-input-key')).toBe(true);
    await app.keyboard.press('right');
    await app.keyboard.press('space');
    await app.wait(300);
    await app.screenshot(out(`picker-cards-${colorScheme}`));
    await app.waitFor('id:pick-tray >> text:sub', { timeout: 2000 });
    // / back to the field: its key goes, the words typed there are the search again
    await app.keyboard.press('/');
    await app.wait(300);
    expect(app.shows('id:palette-input-key')).toBe(false);
    await app.keyboard.press('enter');
    await app.waitUntil(() => !app.shows('id:pick-head'), { timeout: 3000 });
    await app.wait(600);

    // what was checked is a chip in the words, with its icon and name
    await app.waitFor('id:toolbar-draft >> id:draft-chip', { timeout: 3000 });
    await app.screenshot(out(`chips-${colorScheme}`));
  }, 90000);
