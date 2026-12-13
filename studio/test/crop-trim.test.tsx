// A composition element cropped and trimmed on the web target: picked on the preview, the toolbar's crop switch shows a
// rectangle over the part of its picture that shows; a corner dragged in crops it (its box shrinks around what stays),
// and its stretch's start dragged on the play bar trims its head. Pictures land in out/studio-nsh/crop-trim-*.png.
// Against a running `moga serve` on its default port whose project's `main` nests a 640×640 `tiles` at the frame's
// centre, uncropped and from 0 s (each test undoes its two edits): nsh test --target web test/crop-trim.test.tsx
import { expect, open, test } from 'nsh/test';

import { openWords } from './words';
const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;
for (const colorScheme of ['light', 'dark'] as const)
  test(`crop and trim a composition element (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1920,
      height: 1080,
      colorScheme,
      network: 'live',
      // the toolbar kept at the window's top, out of the play bar's way (clamped inside the window)
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off', 'moga.toolbar-at': JSON.stringify({ x: 0, b: 4000 }) },
    });
    await app.waitFor('id:stage-ready', { timeout: 30000 });
    await app.drag('id:rail-chat', { x: 0, y: 0 });
    // the middle of the frame, a second in: the nested composition is what is drawn there
    await app.clear('id:clock');
    await app.type('id:clock', '1');
    await app.submit('id:clock');
    await app.wait(400);
    await app.drag('id:inspector', { x: 0, y: 0 });
    await openWords(app);
    await app.waitFor('id:toolbar-crop', { timeout: 5000 });
    await app.waitFor('id:trim-start', { timeout: 5000 });
    await app.press('id:toolbar-crop');
    await app.waitFor('id:crop-br', { timeout: 5000 });
    await app.wait(600);
    await app.screenshot(out(`crop-trim-on-${colorScheme}`));

    // the bottom-right corner dragged up and left: only the top-left tile stays, where it was
    const r = app.layout('id:crop-rect')!;
    await app.drag('id:crop-br', { x: -r.width / 2, y: -r.height / 2 });
    await app.wait(1500);
    // the rectangle is the part that stays: half as wide, its top-left corner where it was
    const after = app.layout('id:crop-rect')!;
    expect(Math.abs(after.width - r.width / 2)).toBeLessThan(12);
    expect(Math.abs(after.x - r.x)).toBeLessThan(4);
    await app.screenshot(out(`crop-trim-cropped-${colorScheme}`));

    // its start dragged right on the play bar: it starts later, and plays from as far into itself
    const bar = app.layout('id:trim-bar')!;
    await app.drag('id:trim-start', { x: bar.width / 6 });
    await app.wait(1500);
    expect(app.layout('id:trim-start')!.x).toBeGreaterThan(bar.x + bar.width / 8);
    await app.screenshot(out(`crop-trim-trimmed-${colorScheme}`));

    // both are steps of the history like any edit: undone, the element is whole and from 0 s again
    await app.keyboard.press('escape');
    await app.keyboard.press('mod+z');
    await app.wait(800);
    await app.keyboard.press('mod+z');
    await app.wait(1500);
  }, 120000);
