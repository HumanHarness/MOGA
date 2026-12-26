// The mouse on a row of the layer list: the preview outlines the element it names, as it does the one under the pointer
// on the frame, without picking it (#2994). An element not drawn on the frame shown has no outline; a picked one keeps
// its own alone. Needs a window, where the stage answers what it draws: against `moga serve` on a seeded demo,
// nsh test --target macos test/row-outline.test.tsx. Pictures land in out/studio-nsh/row-outline-*.png.
// Its compositions come from the entry of nested-ends.test.tsx (F6).
import { expect, test } from 'nsh/test';
import { open, THEMES } from './studio';

const HOVERED = 'id:hovered-box';

for (const colorScheme of THEMES)
  test(`the mouse on a layer row outlines its element on the preview (${colorScheme})`, async () => {
    const app = await open('./nested-ends-entry.tsx', {
      locale: 'zh-CN',
      width: 1600,
      height: 1000,
      colorScheme,
      storage: { 'moga.settings': JSON.stringify({ ui: 'zh-CN' }), 'moga.tabs': JSON.stringify({ width: 300 }) },
    });
    const shot = (what: string) => app.screenshot(`../out/studio-nsh/row-outline-${what}-${colorScheme}.png`);
    const outlined = (is: boolean) => app.waitUntil(() => app.shows(HOVERED) === is, { timeout: 5000 });
    await app.staged({ timeout: 30000 });
    await app.keyboard.press('f6');
    await app.waitFor('id:tsx-open-source-nest', { timeout: 10000 });

    // at 0 s the nested composition has not begun: its row outlines nothing
    await app.wait(1500);
    await app.hover('id:tsx-layer-nest');
    await app.wait(600);
    expect(app.shows(HOVERED)).toBe(false);

    await app.press('id:tsx-open-source-nest');
    await app.waitFor('id:tsx-layer-words', { timeout: 10000 });
    await app.wait(1500);
    await app.hover('id:tsx-layer-words');
    await outlined(true);
    const words = app.layout(HOVERED)!;
    await shot('words');
    // the icons at the end of the row are the row's too
    await app.hover('id:tsx-layer-card-properties');
    await app.waitUntil(() => app.shows(HOVERED) && app.layout(HOVERED)!.width > words.width, { timeout: 5000 });
    expect(app.shows('id:picked-box-card')).toBe(false);
    await shot('card');
    await app.hover('id:rail-library');
    await outlined(false);

    await app.press('id:tsx-layer-card');
    await app.waitFor('id:picked-box-card', { timeout: 5000 });
    await app.hover('id:tsx-layer-card');
    await app.wait(600);
    expect(app.shows(HOVERED)).toBe(false);
    // the other theme's window is a second one on the same project: it would show this pick as another person's
    await app.keyboard.press('escape');
    await app.waitUntil(() => !app.shows('id:picked-box-card'), { timeout: 5000 });
  }, 120000);
