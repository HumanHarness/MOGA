// The free layout: any number of columns and rows. A panel dragged by its handle (a header's icon and title, a tab,
// or its switch on the rail) lands where the window shows it would: on a header as a tab, at the spot between the
// tabs; on a place's left, right, top or bottom part, beside it; at the window's edge, a column or row of its own.
// The preview is a panel like the others, so it can sit in any column. One gap everywhere.
// Holding a drag needs the headless host: nsh test test/freelayout.test.tsx (no --target).
import { expect, open, test } from 'nsh/test';
import { closePanel } from './place';

// the Studio in Chinese: on the web target the browser's language would win
const ZH = JSON.stringify({ ui: 'zh-CN' });

type App = Awaited<ReturnType<typeof open>>;
const mid = (app: App, sel: string) => {
  const r = app.layout(sel)!;
  return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
};
/** Drags `sel` so the pointer ends at `to` (a point in the window). */
async function dragTo(app: App, sel: string, to: { x: number; y: number }) {
  const from = mid(app, sel);
  await app.drag(sel, { x: to.x - from.x, y: to.y - from.y });
  await app.wait(300);
}
const box = (app: App, sel: string) => app.layout(sel)!;

test('tabs keep their order; a tab comes out beside a place, and a column goes anywhere', async () => {
  const app = await open('../App.tsx', {
    locale: 'zh-CN',
    width: 1440,
    height: 900,
    network: 'live',
    platform: 'macos',
    storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
  });
  await app.waitFor('id:stage-frame', { timeout: 20000 });
  await app.waitFor('id:panel-chat');
  // the library from the rail: a tab beside the conversation, after it, in front
  await app.press('id:rail-library');
  await app.waitFor('id:panel-library');
  expect(box(app, 'id:handle-chat').x).toBeLessThan(box(app, 'id:handle-library').x);
  // the conversation to the front: the order stays, its name opens out and the library's folds to its icon
  await app.press('id:handle-chat');
  await app.waitFor('id:panel-chat');
  expect(box(app, 'id:handle-chat').x).toBeLessThan(box(app, 'id:handle-library').x);
  expect(box(app, 'id:handle-library').width).toBeLessThan(box(app, 'id:handle-chat').width);
  // dragged before the conversation in its own header: the order changes, a bar shows where it goes in
  const chat = box(app, 'id:handle-chat');
  await app.dragAndHold('id:handle-library', { x: chat.x + 4 - mid(app, 'id:handle-library').x, y: 0 });
  await app.waitFor('id:drop-bar', { timeout: 3000 });
  await app.waitFor('text:松开，素材换到这个位置');
  await app.drop();
  await app.wait(300);
  expect(box(app, 'id:handle-library').x).toBeLessThan(box(app, 'id:handle-chat').x);
  // the library's tab dragged onto the left part of the preview: a column of its own, between the two
  const stage = box(app, 'id:stage-frame');
  await app.dragAndHold('id:handle-library', {
    x: stage.x + 40 - mid(app, 'id:handle-library').x,
    y: stage.y + stage.height / 2 - mid(app, 'id:handle-library').y,
  });
  await app.waitFor('id:drop-left', { timeout: 3000 });
  await app.waitFor('text:松开，素材放在预览左边');
  await app.drop();
  await app.waitFor('id:panel-library');
  await app.wait(300);
  expect(box(app, 'id:panel-chat').x).toBeLessThan(box(app, 'id:panel-library').x);
  expect(box(app, 'id:panel-library').x).toBeLessThan(box(app, 'id:stage-frame').x);
  // the preview to the window's left edge: the preview first, the two columns after it
  const area = box(app, 'id:layout');
  await app.dragAndHold('id:handle-preview', { x: area.x + 6 - mid(app, 'id:handle-preview').x, y: 400 - mid(app, 'id:handle-preview').y });
  await app.waitFor('id:drop-window-left', { timeout: 3000 });
  await app.drop();
  await app.wait(500);
  expect(box(app, 'id:stage-frame').x).toBeLessThan(box(app, 'id:panel-chat').x);
  // the exports over the top part of the library: stacked above it
  const lib = box(app, 'id:panel-library');
  await dragTo(app, 'id:rail-exports', { x: lib.x + lib.width / 2, y: lib.y + 60 });
  await app.waitFor('id:panel-exports');
  expect(box(app, 'id:panel-exports').y).toBeLessThan(box(app, 'id:panel-library').y);
  expect(Math.abs(box(app, 'id:panel-exports').x - box(app, 'id:panel-library').x)).toBeLessThan(2);
  // history dragged off the rail onto the conversation's header: a tab there
  const head = box(app, 'id:header-chat');
  await dragTo(app, 'id:rail-history', { x: head.x + head.width - 40, y: head.y + head.height / 2 });
  await app.waitFor('id:panel-history');
  expect(app.shows('id:handle-chat')).toBe(true);
  // closed from its handle's menu (a press does nothing, so a quick second one cannot close it), it comes back where it was
  await app.press('id:handle-history');
  await app.wait(300);
  expect(app.shows('id:panel-history')).toBe(true);
  await app.rightClick('id:handle-history');
  await app.chooseMenuItem('关闭');
  await app.wait(300);
  expect(app.shows('id:panel-history')).toBe(false);
  await app.press('id:rail-history');
  await app.waitFor('id:panel-history');
  expect(app.shows('id:handle-chat')).toBe(true);
  // a right click puts it on the right of the preview
  await app.rightClick('id:handle-history');
  await app.chooseMenuItem('放在这个面板右边 > 预览');
  await app.wait(300);
  expect(box(app, 'id:panel-history').x).toBeGreaterThan(box(app, 'id:stage-frame').x);
}, 120000);

test('one gap everywhere: between columns, between rows, by the rail and at the window edge', async () => {
  const app = await open('../App.tsx', {
    // a desktop: the conversation closes from its header's right-click menu
    platform: 'macos',
    locale: 'zh-CN',
    width: 1440,
    height: 900,
    network: 'live',
    storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
  });
  await app.waitFor('id:stage-frame', { timeout: 20000 });
  await app.waitFor('id:panel-chat');
  const rail = box(app, 'id:rail'),
    chat = box(app, 'id:panel-chat'),
    preview = box(app, 'id:panel-preview'),
    history = box(app, 'id:panel-history');
  const gap = rail.x;
  expect(gap).toBeGreaterThan(0);
  expect(rail.y).toBe(gap);
  expect(chat.x - (rail.x + rail.width)).toBe(gap);
  expect(preview.x - (chat.x + chat.width)).toBe(gap);
  expect(history.x - (preview.x + preview.width)).toBe(gap);
  expect(1440 - (history.x + history.width)).toBe(gap);
  expect(900 - (preview.y + preview.height)).toBe(gap);
  // a row: the library under the preview, one gap between them
  const p = box(app, 'id:panel-preview');
  await dragTo(app, 'id:rail-library', { x: p.x + p.width / 2, y: p.y + p.height - 40 });
  await app.waitFor('id:panel-library');
  expect(box(app, 'id:panel-library').y - (box(app, 'id:panel-preview').y + box(app, 'id:panel-preview').height)).toBe(gap);
  // with the conversation away (closed from its header), the rail and the preview are one gap apart too
  await closePanel(app, 'chat');
  expect(box(app, 'id:panel-preview').x - (rail.x + rail.width)).toBe(gap);
}, 60000);

test('dropped where two places meet, a panel takes a new column (or row) right there', async () => {
  const app = await open('../App.tsx', {
    platform: 'macos',
    locale: 'zh-CN',
    width: 1440,
    height: 900,
    network: 'live',
    storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
  });
  await app.waitFor('id:stage-frame', { timeout: 20000 });
  await app.waitFor('id:panel-chat');
  // the gap between the conversation and the preview: a column between them
  const chat = box(app, 'id:panel-chat'),
    preview = box(app, 'id:panel-preview');
  const between = { x: (chat.x + chat.width + preview.x) / 2, y: 300 };
  const from = mid(app, 'id:rail-history');
  await app.dragAndHold('id:rail-history', { x: between.x - from.x, y: between.y - from.y });
  await app.waitFor('id:drop-gap', { timeout: 3000 });
  await app.waitFor('text:松开，历史在这里插入一列');
  await app.drop();
  await app.waitFor('id:panel-history');
  await app.wait(300);
  expect(box(app, 'id:panel-chat').x).toBeLessThan(box(app, 'id:panel-history').x);
  expect(box(app, 'id:panel-history').x).toBeLessThan(box(app, 'id:panel-preview').x);
  expect(box(app, 'id:panel-history').height).toBeGreaterThan(800);
  // the library under the preview, then the gap between the two: a row between them, in that column
  const p = box(app, 'id:panel-preview');
  await dragTo(app, 'id:rail-library', { x: p.x + p.width / 2, y: p.y + p.height - 40 });
  await app.waitFor('id:panel-library');
  const q = box(app, 'id:panel-preview'),
    l = box(app, 'id:panel-library');
  await dragTo(app, 'id:rail-exports', { x: q.x + q.width / 2, y: (q.y + q.height + l.y) / 2 });
  await app.waitFor('id:panel-exports');
  await app.wait(300);
  const c = box(app, 'id:panel-exports');
  expect(c.y).toBeGreaterThan(box(app, 'id:panel-preview').y);
  expect(c.y).toBeLessThan(box(app, 'id:panel-library').y);
  expect(Math.abs(c.x - box(app, 'id:panel-preview').x)).toBeLessThan(2);
}, 90000);
