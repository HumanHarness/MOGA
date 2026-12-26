// A preview tab dragged by its handle down the column at the preview's side, on the headless host (which can hold a
// drag): while held, the bar shows where it goes in and the chip follows the pointer; let go, it lands there and the tab
// in front stays in front; a press still only switches tabs. With a mouse and on an iPad's touch screen alike: pressed
// and moved past the rail's small slop, at once (no long press first). The pictures are tab-order.test.tsx's.
// node scripts/studio-ui.ts studio/test/tab-drag.test.tsx
import { expect, test } from 'nsh/test';
import { onlyTab } from './place';
import { open } from './studio';

// the Studio in Chinese: on the web target the browser's language would win
const ZH = JSON.stringify({ ui: 'zh-CN' });

type App = Awaited<ReturnType<typeof open>>;
const box = (app: App, sel: string) => app.layout(sel)!;
const mid = (app: App, sel: string) => {
  const r = box(app, sel);
  return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
};
const A = 'tsx-compositions/teaser.tsx';
const B = 'media-media/cyan.webp';
const C = 'tsx-compositions/teaser-slash.tsx';

async function openFromPalette(app: App, q: string, row: string) {
  await app.keyboard.press('mod+k');
  await app.type('id:palette-input', q);
  // the first search of a fresh project waits for its index
  await app.waitFor(`id:palette-row-${row}`, { timeout: 10000 });
  await app.press(`id:palette-row-${row}`);
}
const down = (app: App, ids: string[]) => [...ids].sort((a, b) => box(app, `id:tab-${a}`).y - box(app, `id:tab-${b}`).y);
/** Holds tab `id` by its handle over `y` down the column, then lets go; `hold` is how long the finger rests first. */
async function dragTab(app: App, id: string, y: number, hold?: number) {
  const from = mid(app, `id:tab-handle-${id}`);
  await app.dragAndHold(`id:tab-handle-${id}`, { x: 0, y: y - from.y }, hold === undefined ? undefined : { hold });
  await app.waitFor('id:drop-bar', { timeout: 3000 });
  await app.waitFor('id:drag-chip');
  expect(app.shows('id:drop-tab')).toBe(true);
  await app.drop();
  await app.wait(300);
  expect(app.shows('id:drop-bar')).toBe(false);
}

test('a tab dragged down the column lands where it is let go', async () => {
  const app = await open('../App.tsx', {
    locale: 'zh-CN',
    width: 1440,
    height: 900,
    platform: 'macos',
    storage: { 'moga.settings': ZH },
  });
  await onlyTab(app, 'teaser');
  await openFromPalette(app, 'cyan.webp', 'media:media/cyan.webp');
  await app.waitFor(`id:tab-${B}`, { timeout: 10000 });
  await openFromPalette(app, 'teaser-slash', 'composition:teaser-slash');
  await app.waitFor(`id:tab-${C}`, { timeout: 10000 });
  await app.wait(500);
  // the column at the preview's side, top to bottom in the order they opened
  expect(app.shows('id:tab-column')).toBe(true);
  expect(down(app, [A, B, C])).toEqual([A, B, C]);

  // the last tab over the first one's top half goes in first
  await dragTab(app, C, box(app, `id:tab-${A}`).y + 8);
  expect(down(app, [A, B, C])).toEqual([C, A, B]);
  // let go where it was: nothing moves
  await dragTab(app, A, mid(app, `id:tab-${A}`).y + 6);
  expect(down(app, [A, B, C])).toEqual([C, A, B]);
  // and to the foot of the column, back last
  await dragTab(app, C, box(app, `id:tab-${B}`).y + box(app, `id:tab-${B}`).height - 4);
  expect(down(app, [A, B, C])).toEqual([A, B, C]);
}, 90000);

// The headless host opens "ios" in the phone's layout at any size (rail-scroll.test.tsx meets the same), so this runs
// with the mouse: a press moved at once, with no rest first, as a finger on an iPad does. The finger's own rule (only an
// up-or-down move starts it) is the DragHandle's `axis`, the rail's own pan settings turned on their side.
test('a tab pressed and moved at once is dragged, no long press first; a tap opens it, its × closes it', async () => {
  const app = await open('../App.tsx', {
    locale: 'zh-CN',
    width: 1180,
    height: 820,
    platform: 'macos',
    storage: { 'moga.settings': ZH },
  });
  await onlyTab(app, 'teaser');
  await openFromPalette(app, 'cyan.webp', 'media:media/cyan.webp');
  await app.waitFor(`id:tab-${B}`, { timeout: 10000 });
  await openFromPalette(app, 'teaser-slash', 'composition:teaser-slash');
  await app.waitFor(`id:tab-${C}`, { timeout: 10000 });
  await app.wait(500);
  expect(down(app, [A, B, C])).toEqual([A, B, C]);

  // no rest before the move: pressed and moved up, the last tab goes in first
  await dragTab(app, C, box(app, `id:tab-${A}`).y + 8, 0);
  expect(down(app, [A, B, C])).toEqual([C, A, B]);
  // and back to the foot of the column
  await dragTab(app, C, box(app, `id:tab-${B}`).y + box(app, `id:tab-${B}`).height - 4, 0);
  expect(down(app, [A, B, C])).toEqual([A, B, C]);

  // a tap opens a tab without moving it
  await app.press(`id:tab-handle-${A}`);
  await app.wait(300);
  expect(app.shows('id:drag-chip')).toBe(false);
  expect(down(app, [A, B, C])).toEqual([A, B, C]);
  expect(app.viewStyle(`id:tab-${A}`)?.backgroundColor).not.toBe(app.viewStyle(`id:tab-${B}`)?.backgroundColor);
  // its × closes it
  await app.press(`id:close-${B}`);
  await app.wait(300);
  expect(app.shows(`id:tab-${B}`)).toBe(false);
  expect(down(app, [A, C])).toEqual([A, C]);
}, 120000);
