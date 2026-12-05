// The tab column, on the headless host (which can hold a drag): it starts down the preview's right side and goes to
// the left from a tab's menu or its side button; its handle makes it wider or narrower, narrow it folds its tabs to their icons, and a double click on the
// handle puts it back; the width is kept. Pinned tabs: pinned from a tab's right-click menu or dragged into the grid,
// they leave the list of open tabs and stay after their tab is closed; a press opens one, the grid fits more to a row
// as the column widens, and a pin dragged back over the list is an open tab again. nsh test test/tab-column.test.tsx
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
const HANDLE = 'label:调整标签栏宽度';

const launch = (storage: Record<string, string> = {}) =>
  open('../App.tsx', {
    locale: 'zh-CN',
    width: 1440,
    height: 900,
    network: 'live',
    platform: 'macos',
    storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off', ...storage },
  });
async function openFromPalette(app: App, q: string, row: string) {
  await app.keyboard.press('mod+k');
  await app.type('id:palette-input', q);
  // the first search of a fresh project waits for its index
  await app.waitFor(`id:palette-row-${row}`, { timeout: 10000 });
  await app.press(`id:palette-row-${row}`);
}
async function threeTabs(app: App) {
  await app.waitFor(`id:tab-${A}`, { timeout: 20000 });
  await openFromPalette(app, 'ctaButton', 'asset:ctaButton');
  await app.waitFor(`id:tab-${B}`, { timeout: 10000 });
  await openFromPalette(app, 'teaser-slash', 'composition:teaser-slash');
  await app.waitFor(`id:tab-${C}`, { timeout: 10000 });
  await app.wait(500);
}
/** Two clicks on the column's handle (a drag of no distance is a click there; the handle takes no press). */
async function doubleClick(app: App) {
  await app.drag(HANDLE, { x: 0, y: 0 }, { hold: 0 });
  await app.drag(HANDLE, { x: 0, y: 0 }, { hold: 0 });
}
/** How many pins share the first pin's row. */
const perRow = (app: App, ids: string[]) => {
  const y = box(app, `id:pin-${ids[0]}`).y;
  return ids.filter((id) => Math.abs(box(app, `id:pin-${id}`).y - y) < 2).length;
};

test('the column goes right, resizes, folds to icons and comes back on a double click', async () => {
  const app = await launch();
  await threeTabs(app);
  const stage = () => box(app, 'id:stage-frame');
  // down the right side to start with
  expect(box(app, 'id:tab-column').x).toBeGreaterThan(stage().x + stage().width);
  expect(box(app, 'id:tab-column').width).toBeGreaterThan(180);

  // to the left from a tab's right-click menu
  await app.rightClick(`id:tab-handle-${B}`);
  await app.chooseMenuItem('标签移到左侧');
  await app.wait(500);
  expect(box(app, 'id:tab-column').x).toBeLessThan(stage().x);
  // the side button under the tabs: back down the right side, and again to the left
  await app.press('id:tabs-side');
  await app.wait(500);
  expect(box(app, 'id:tab-column').x).toBeGreaterThan(stage().x + stage().width);
  await app.press('id:tabs-side');
  await app.wait(500);
  expect(box(app, 'id:tab-column').x).toBeLessThan(stage().x);

  // wider by its handle, and kept that wide
  const w0 = box(app, 'id:tab-column').width;
  await app.drag(HANDLE, { x: 80, y: 0 });
  await app.wait(500);
  expect(box(app, 'id:tab-column').width).toBeGreaterThan(w0 + 60);
  expect(app.shows(`id:tab-name-${B}`)).toBe(true);

  // narrow: the tabs fold to their icons (no names, no ×), each still a press away
  await app.drag(HANDLE, { x: -260, y: 0 });
  await app.wait(500);
  expect(box(app, 'id:tab-column').width).toBeLessThan(80);
  expect(app.shows(`id:tab-name-${B}`)).toBe(false);
  expect(app.shows(`id:close-${B}`)).toBe(false);
  expect(app.shows(`id:tab-handle-${B}`)).toBe(true);
  await app.press(`id:tab-handle-${A}`);
  await app.wait(300);

  // a double click on the handle: back to where it started
  await doubleClick(app);
  await app.wait(600);
  expect(Math.abs(box(app, 'id:tab-column').width - w0)).toBeLessThan(4);
  expect(app.shows(`id:tab-name-${B}`)).toBe(true);
}, 90000);

test('a narrow column is kept narrow', async () => {
  const app = await launch({ 'moga.tabs': JSON.stringify({ place: 'right', width: 60 }) });
  await threeTabs(app);
  expect(box(app, 'id:tab-column').x).toBeGreaterThan(box(app, 'id:stage-frame').x);
  expect(box(app, 'id:tab-column').width).toBeLessThan(80);
  expect(app.shows(`id:tab-name-${A}`)).toBe(false);
}, 60000);

test('pinned tabs stay at the top of the column, a grid as wide as it is', async () => {
  // on the left, where its handle widens it to the right
  const app = await launch({ 'moga.tabs': JSON.stringify({ place: 'left', chosen: true }) });
  await threeTabs(app);
  // nothing pinned yet: the block at the top says where a tab goes to be pinned
  expect(app.shows('id:pin-empty')).toBe(true);
  expect(box(app, 'id:pin-grid').y).toBeLessThan(box(app, `id:tab-${A}`).y);

  // pinned from its right-click menu: it leaves the list for the grid
  await app.rightClick(`id:tab-handle-${B}`);
  await app.chooseMenuItem('固定');
  await app.waitFor(`id:pin-${B}`, { timeout: 3000 });
  expect(app.shows(`id:tab-${B}`)).toBe(false);
  expect(app.shows('id:pin-empty')).toBe(false);

  // dragged up into the grid: pinned there, before the first pin
  const from = mid(app, `id:tab-handle-${C}`);
  const cell = box(app, `id:pin-${B}`);
  await app.dragAndHold(`id:tab-handle-${C}`, { x: cell.x + 6 - from.x, y: cell.y + cell.height / 2 - from.y });
  await app.waitFor('id:drop-bar', { timeout: 3000 });
  await app.drop();
  await app.wait(400);
  expect(app.shows(`id:pin-${C}`)).toBe(true);
  expect(app.shows(`id:tab-${C}`)).toBe(false);
  expect(box(app, `id:pin-${C}`).x).toBeLessThan(box(app, `id:pin-${B}`).x);
  await app.rightClick(`id:tab-handle-${A}`);
  await app.chooseMenuItem('固定');
  await app.waitFor(`id:pin-${A}`, { timeout: 3000 });
  const all = [C, B, A];

  // a responsive grid: three to a row at the column's first width, more when it is wider, one when it is narrow
  const first = perRow(app, all);
  expect(first).toBeGreaterThan(1);
  await app.drag(HANDLE, { x: 120, y: 0 });
  await app.wait(500);
  expect(perRow(app, all)).toBeGreaterThanOrEqual(first);
  await app.drag(HANDLE, { x: -320, y: 0 });
  await app.wait(500);
  expect(perRow(app, all)).toBe(1);
  expect(app.shows(`id:pin-name-${C}`)).toBe(false);
  // narrow, the icon alone: its name shows on hover
  expect(app.shows('text:ctaButton')).toBe(false);
  await app.hover(`id:pin-handle-${B}`);
  await app.waitFor('text:ctaButton', { timeout: 3000 });
  expect(app.shows(`id:peek-${B}`)).toBe(true);
  await doubleClick(app);
  await app.wait(600);

  // each pin shows its icon over its name (two lines at most)
  expect(app.shows(`id:pin-name-${C}`)).toBe(true);

  // a press opens one; closing its tab leaves the pin
  await app.press(`id:pin-handle-${B}`);
  await app.wait(300);
  await app.rightClick(`id:pin-handle-${B}`);
  await app.chooseMenuItem('取消固定');
  await app.waitFor(`id:tab-${B}`, { timeout: 3000 });
  await app.rightClick(`id:tab-handle-${B}`);
  await app.chooseMenuItem('固定');
  await app.waitFor(`id:pin-${B}`, { timeout: 3000 });
  // pinned, it stands in the grid, not in the list
  expect(app.shows(`id:pin-${B}`)).toBe(true);
  expect(app.shows(`id:tab-${B}`)).toBe(false);

  // a pin dragged over the open tabs: an open tab again, where it was let go (first)
  const p = mid(app, `id:pin-handle-${C}`);
  const top = box(app, 'id:tab-strip');
  await app.dragAndHold(`id:pin-handle-${C}`, { x: top.x + 40 - p.x, y: top.y + 4 - p.y });
  await app.waitFor('id:drop-bar', { timeout: 3000 });
  await app.drop();
  await app.wait(400);
  expect(app.shows(`id:pin-${C}`)).toBe(false);
  expect(app.shows(`id:tab-${C}`)).toBe(true);
}, 120000);
