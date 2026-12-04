// A preview tab dragged by its handle, on the headless host (which can hold a drag): while held, the bar shows where it
// goes in and the chip follows the pointer; let go, it lands there and the tab in front stays in front; a press still
// only switches tabs. Along the header and down the column at the preview's side alike. The pictures are
// tab-order.test.tsx's (web target). nsh test test/tab-drag.test.tsx
import { expect, open, test } from 'nsh/test';
import { closePanel } from './place';

// the Studio in Chinese: on the web target the browser's language would win
const ZH = JSON.stringify({ ui: 'zh-CN' });

type App = Awaited<ReturnType<typeof open>>;
const box = (app: App, sel: string) => app.layout(sel)!;
const mid = (app: App, sel: string) => {
  const r = box(app, sel);
  return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
};
const order = (app: App, ids: string[]) => [...ids].sort((a, b) => box(app, `id:tab-${a}`).x - box(app, `id:tab-${b}`).x);
const A = 'composition-teaser';
const B = 'asset-ctaButton';
const C = 'composition-teaser-slash';

async function openFromPalette(app: App, q: string, row: string) {
  await app.keyboard.press('mod+k');
  await app.type('id:palette-input', q);
  await app.press(`id:palette-row-${row}`);
}
const down = (app: App, ids: string[]) => [...ids].sort((a, b) => box(app, `id:tab-${a}`).y - box(app, `id:tab-${b}`).y);
/** Holds tab `id` by its handle over `x` in the strip (or `y` down the column), then lets go. */
async function dragTab(app: App, id: string, x: number, y?: number) {
  const from = mid(app, `id:tab-handle-${id}`);
  await app.dragAndHold(`id:tab-handle-${id}`, y === undefined ? { x: x - from.x, y: 0 } : { x: 0, y: y - from.y });
  await app.waitFor('id:drop-bar', { timeout: 3000 });
  await app.waitFor('id:drag-chip');
  expect(app.shows('id:drop-tab')).toBe(true);
  await app.drop();
  await app.wait(300);
  expect(app.shows('id:drop-bar')).toBe(false);
}

test('a tab dragged along the strip lands where it is let go', async () => {
  const app = await open('../App.tsx', {
    locale: 'zh-CN',
    width: 1440,
    height: 900,
    network: 'live',
    platform: 'macos',
    storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off', 'moga.tabs': JSON.stringify({ layout: 'horizontal' }) },
  });
  await app.waitFor(`id:tab-${A}`, { timeout: 20000 });
  // 反馈与历史 put away, so the three tabs show whole in the preview's header
  await closePanel(app, 'history');
  await openFromPalette(app, 'ctaButton', 'asset:ctaButton');
  await app.waitFor(`id:tab-${B}`, { timeout: 10000 });
  await openFromPalette(app, 'teaser-slash', 'composition:teaser-slash');
  await app.waitFor(`id:tab-${C}`, { timeout: 10000 });
  await app.wait(500);
  expect(order(app, [A, B, C])).toEqual([A, B, C]);

  // in the preview's header: the last tab over the first one's left half goes in first
  expect(box(app, 'id:tab-strip').y).toBeLessThan(box(app, 'id:stage-frame').y);
  await dragTab(app, C, box(app, `id:tab-${A}`).x + 8);
  expect(order(app, [A, B, C])).toEqual([C, A, B]);
  // let go where it was: nothing moves
  await dragTab(app, A, mid(app, `id:tab-${A}`).x + 6);
  expect(order(app, [A, B, C])).toEqual([C, A, B]);
  // a press still switches: the tab pressed comes to the front without moving
  await app.press(`id:tab-handle-${B}`);
  await app.wait(200);
  expect(order(app, [A, B, C])).toEqual([C, A, B]);

  // and to the end of the strip, back last
  const strip = box(app, 'id:tab-strip');
  await dragTab(app, C, strip.x + strip.width - 8);
  expect(order(app, [A, B, C])).toEqual([A, B, C]);
}, 90000);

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
  const x = mid(app, `id:tab-handle-${C}`).x;
  await dragTab(app, C, x, box(app, `id:tab-${A}`).y + 8);
  expect(down(app, [A, B, C])).toEqual([C, A, B]);
  // let go where it was: nothing moves
  await dragTab(app, A, x, mid(app, `id:tab-${A}`).y + 6);
  expect(down(app, [A, B, C])).toEqual([C, A, B]);
  // and to the foot of the column, back last
  await dragTab(app, C, x, box(app, `id:tab-${B}`).y + box(app, `id:tab-${B}`).height - 4);
  expect(down(app, [A, B, C])).toEqual([A, B, C]);
}, 90000);
