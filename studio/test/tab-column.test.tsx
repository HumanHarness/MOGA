// The tab column, on the headless host (which can hold a drag): it starts down the preview's right side and goes to
// the left from a tab's menu or its side button; its handle makes it wider or narrower, narrow it folds its tabs to their icons; resting on the
// handle says it drags and folds, a click on it folds the column to its narrowest and the next opens it back; the width is kept. Alt and a number goes to the
// tab at that spot, the pinned ones counted first. Pinned tabs: pinned from a tab's right-click menu or dragged into the grid,
// they leave the list of open tabs and stay after their tab is closed; a press opens one, the grid fits more to a row
// as the column widens, and a pin dragged back over the list is an open tab again. nsh test test/tab-column.test.tsx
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
  await onlyTab(app, 'teaser');
  await openFromPalette(app, 'cyan.webp', 'media:media/cyan.webp');
  await app.waitFor(`id:tab-${B}`, { timeout: 10000 });
  await openFromPalette(app, 'teaser-slash', 'composition:teaser-slash');
  await app.waitFor(`id:tab-${C}`, { timeout: 10000 });
  await app.wait(500);
}
/** A click on the column's handle (a drag of no distance is a click there; the handle takes no press). */
const click = (app: App) => app.drag(HANDLE, { x: 0, y: 0 }, { hold: 0 });
/** How many pins share the first pin's row. */
const perRow = (app: App, ids: string[]) => {
  const y = box(app, `id:pin-${ids[0]}`).y;
  return ids.filter((id) => Math.abs(box(app, `id:pin-${id}`).y - y) < 2).length;
};

test('the column goes right, resizes, folds to icons and folds and opens on a click', async () => {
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

  // a click on the handle opens the folded column back to where it started, the next folds it again
  await click(app);
  await app.wait(600);
  expect(Math.abs(box(app, 'id:tab-column').width - w0)).toBeLessThan(4);
  expect(app.shows(`id:tab-name-${B}`)).toBe(true);
  await click(app);
  await app.wait(600);
  expect(box(app, 'id:tab-column').width).toBeLessThan(80);
  expect(app.shows(`id:tab-name-${B}`)).toBe(false);
  await click(app);
  await app.wait(600);
  expect(Math.abs(box(app, 'id:tab-column').width - w0)).toBeLessThan(4);
}, 90000);

test('resting on the handle says it drags and folds; a click folds and opens back to the width it had', async () => {
  const app = await launch();
  await threeTabs(app);
  expect(app.shows('id:tabs-handle-tip')).toBe(false);
  await app.hover(HANDLE);
  await app.wait(800);
  expect(app.shows('text:按住拖动调整宽度 · 点击收起')).toBe(true);
  const w0 = box(app, 'id:tab-column').width;
  await app.drag(HANDLE, { x: -60, y: 0 });
  await app.wait(500);
  const w1 = box(app, 'id:tab-column').width;
  expect(w1).toBeGreaterThan(w0 + 40);
  await click(app);
  await app.wait(600);
  expect(box(app, 'id:tab-column').width).toBeLessThan(60);
  expect(app.shows(`id:tab-name-${B}`)).toBe(false);
  // the pointer leaves the handle and comes back: the tooltip says a click opens it
  await app.hover('id:stage-frame');
  await app.wait(300);
  expect(app.shows('text:按住拖动调整宽度 · 点击收起')).toBe(false);
  await app.hover(HANDLE);
  await app.wait(800);
  expect(app.shows('text:按住拖动调整宽度 · 点击展开')).toBe(true);
  await click(app);
  await app.wait(600);
  expect(Math.abs(box(app, 'id:tab-column').width - w1)).toBeLessThan(4);
}, 60000);

test('Alt and a number goes to the tab at that spot, the pinned ones first', async () => {
  const app = await launch();
  await threeTabs(app);
  const front = (id: string, pin = false) => app.accessibility(`id:${pin ? 'pin' : 'tab'}-handle-${id}`)?.selected === true;
  await app.keyboard.press('alt+1');
  await app.wait(400);
  expect(front(A)).toBe(true);
  await app.keyboard.press('alt+3');
  await app.wait(400);
  expect(front(C)).toBe(true);
  // B pinned: it is first now, and A second
  await app.rightClick(`id:tab-handle-${B}`);
  await app.chooseMenuItem('固定');
  await app.waitFor(`id:pin-${B}`, { timeout: 3000 });
  await app.keyboard.press('alt+1');
  await app.wait(400);
  expect(front(B, true)).toBe(true);
  await app.keyboard.press('alt+2');
  await app.wait(400);
  expect(front(A)).toBe(true);
  // a spot with no tab does nothing
  await app.keyboard.press('alt+9');
  await app.wait(300);
  expect(front(A)).toBe(true);
}, 60000);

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
  expect(app.shows('text:cyan.webp')).toBe(false);
  await app.hover(`id:pin-handle-${B}`);
  await app.waitFor('text:cyan.webp', { timeout: 3000 });
  expect(app.shows(`id:peek-${B}`)).toBe(true);
  await click(app);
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
