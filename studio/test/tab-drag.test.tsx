// A preview tab dragged by its handle down the column at the preview's side, on the headless host (which can hold a
// drag): while held, the bar shows where it goes in and the chip follows the pointer; let go, it lands there and the tab
// in front stays in front; a press still only switches tabs. With a mouse and on an iPad's touch screen alike: pressed
// and moved past the rail's small slop, at once (no long press first). The pictures are tab-order.test.tsx's.
// nsh test test/tab-drag.test.tsx
import { expect, open, test } from 'nsh/test';

// the Studio in Chinese: on the web target the browser's language would win
const ZH = JSON.stringify({ ui: 'zh-CN' });

type App = Awaited<ReturnType<typeof open>>;
const box = (app: App, sel: string) => app.layout(sel)!;
const mid = (app: App, sel: string) => {
  const r = box(app, sel);
  return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
};
const A = 'composition-teaser';
const B = 'asset-ctaButton';
const C = 'composition-teaser-slash';

async function openFromPalette(app: App, q: string, row: string) {
  await app.keyboard.press('mod+k');
  await app.type('id:palette-input', q);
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
    network: 'live',
    platform: 'macos',
    storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
  });
  await app.waitFor(`id:tab-${A}`, { timeout: 20000 });
  await openFromPalette(app, 'ctaButton', 'asset:ctaButton');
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

test('on an iPad, a finger pressed on a tab and moved up or down drags it at once; a tap opens it, its × closes it', async () => {
  const app = await open('../App.tsx', {
    locale: 'zh-CN',
    network: 'live',
    platform: 'ios',
    storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
  });
  // the headless host keeps its own size: an iPad held sideways
  await app.setViewport(1180, 820);
  await app.waitFor(`id:tab-${A}`, { timeout: 20000 });
  await openFromPalette(app, 'ctaButton', 'asset:ctaButton');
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
