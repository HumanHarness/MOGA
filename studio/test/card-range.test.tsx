// With only the preview on screen, a piece of feedback still gets its time: the selection toolbar shows a start chip,
// and an end once one is added. Each is dragged sideways to move it; the end stays after the start and goes by its ✕.
// nsh test --target web test/card-range.test.tsx, against a freshly seeded demo (node scripts/studio-seed.ts).
import { expect, open, test } from 'nsh/test';
import { quiet } from './place';

import { openWords } from './words';
// the Studio in Chinese: on the web target the browser's language would win
const ZH = JSON.stringify({ ui: 'zh-CN' });

const out = (name: string) => `../out/studio-nsh/${name}.png`;
for (const colorScheme of ['light', 'dark'] as const)
  test(`the toolbar's time chips set when (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      locale: 'zh-CN',
      // the toolbar kept at the window's top right, off the play bar
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off', 'moga.toolbar-at': JSON.stringify({ x: 4000, b: 4000 }) },
    });
    await app.waitFor('id:stage-ready', { timeout: 20000 });
    await quiet(app);
    await app.clear('id:clock');
    await app.type('id:clock', '6.2');
    await app.submit('id:clock');
    await app.keyboard.press('c');
    await openWords(app);
    await app.waitFor('id:toolbar-range-from', { timeout: 5000 });
    // a moment: the start alone, and a chip that adds an end
    const times = () =>
      app
        .texts()
        .filter((t) => /^\d+\.\d\d s$/.test(t))
        .map((t) => +t.slice(0, -2));
    expect(times()).toEqual([6.2]);
    expect(app.shows('id:toolbar-range-to')).toBe(false);
    // the start dragged right moves the moment whole
    await app.drag('id:toolbar-range-from', { x: 15 });
    await app.waitUntil(() => times()[0]! > 6.2, { timeout: 3000 });
    const from = times()[0]!;
    expect(times().length).toBe(1);
    // an end added: a second on at most, after the start
    await app.press('id:toolbar-range-add-end');
    await app.waitFor('id:toolbar-range-to', { timeout: 3000 });
    await app.waitUntil(() => times().length === 2, { timeout: 3000 });
    expect(times()[0]).toBe(from);
    expect(times()[1]! > from && times()[1]! <= from + 1.001).toBe(true);
    // the end dragged far left stops a frame after the start, never on it
    await app.drag('id:toolbar-range-to', { x: -300 });
    await app.wait(300);
    expect(times()[1]! > times()[0]!).toBe(true);
    // the end dragged right, then the start left
    const to = times()[1]!;
    await app.drag('id:toolbar-range-to', { x: 30 });
    await app.waitUntil(() => times()[1]! > to, { timeout: 3000 });
    await app.drag('id:toolbar-range-from', { x: -30 });
    await app.waitUntil(() => times()[0]! < from, { timeout: 3000 });
    // Only the two handles mark the selection, leaving playback and baked time visible between them.
    expect(app.shows('id:playbar-range')).toBe(false);
    expect(app.shows('id:note-span-from')).toBe(true);
    expect(app.shows('id:note-span-to')).toBe(true);
    // the end's handle dragged on the play bar moves the end (the preview follows it)
    const end = times()[1]!;
    await app.drag('id:note-span-to', { x: 40 });
    await app.waitUntil(() => times()[1]! > end, { timeout: 3000 });
    await app.wait(300);
    await app.screenshot(out(`card-range-${colorScheme}`));
    // the end's ✕: a moment again
    await app.press('id:toolbar-range-to-remove');
    await app.waitFor('id:toolbar-range-add-end', { timeout: 3000 });
    expect(times().length).toBe(1);
    expect(app.shows('id:playbar-range')).toBe(false);
    expect(app.shows('id:note-span-from')).toBe(true);
  }, 60000);
