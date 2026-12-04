// The rail's order: a switch dragged along the rail goes in where it is let go (the bar and the chip show where while
// it is held), its right-click menu moves it a spot up or down, the order is kept, and Ctrl/⌘ with a number presses the
// switch at that spot, as a click does: a hidden panel opens, a showing one flashes. Search and Settings stay at the
// bottom. On the headless host, which can hold a drag (the pictures are rail-order-shots.test.tsx's, on the web target).
// nsh test test/rail-order.test.tsx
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
const IDS = ['chat', 'library', 'history', 'exports', 'market', 'preview'];
/** The rail's switches top to bottom, of those named. */
const order = (app: App) => IDS.filter((id) => app.shows(`id:rail-${id}`)).sort((a, b) => box(app, `id:rail-${a}`).y - box(app, `id:rail-${b}`).y);

async function boot(saved?: string[]) {
  const app = await open('../App.tsx', {
    locale: 'zh-CN',
    width: 1440,
    height: 900,
    network: 'live',
    // the headless host, which can hold a drag; the menus are the system's
    platform: 'macos',
    storage: {
      'moga.ask-analytics': 'off',
      'moga.settings': ZH,
      'moga.launcher': 'off',
      'moga.onboarded': '1',
      'moga.setup': 'done',
      'moga.seen-version': '9.9.9',
      ...(saved ? { 'moga.rail-order': JSON.stringify(saved) } : {}),
    },
  });
  await app.waitFor('id:rail-preview', { timeout: 30000 });
  await app.wait(800);
  return app;
}

test('rail: a switch dragged along the rail goes in where it is let go', async () => {
  const app = await boot();
  const first = order(app);
  expect(first[0]).toBe('chat');
  expect(first[first.length - 1]).toBe('preview');

  // the preview held over the conversation's top half: the bar shows it goes in first, the chip follows
  const from = mid(app, 'id:rail-preview');
  const chat = box(app, 'id:rail-chat');
  await app.dragAndHold('id:rail-preview', { x: 0, y: chat.y + 6 - from.y });
  await app.waitFor('id:drop-rail', { timeout: 3000 });
  await app.waitFor('id:drop-bar');
  await app.waitFor('id:drag-chip');
  expect(box(app, 'id:drop-bar').y).toBeLessThan(chat.y + 4);
  await app.drop();
  await app.wait(400);
  expect(app.shows('id:drop-bar')).toBe(false);
  expect(order(app)).toEqual(['preview', ...first.filter((id) => id !== 'preview')]);
  // Search and Settings stay under every panel
  expect(box(app, 'id:rail-search').y).toBeGreaterThan(Math.max(...IDS.filter((id) => app.shows(`id:rail-${id}`)).map((id) => box(app, `id:rail-${id}`).y)));
  expect(box(app, 'id:rail-settings').y).toBeGreaterThan(box(app, 'id:rail-search').y);

  // let go where it was: nothing moves
  await app.dragAndHold('id:rail-library', { x: 0, y: 6 });
  await app.waitFor('id:drop-rail', { timeout: 3000 });
  await app.drop();
  await app.wait(300);
  expect(order(app)).toEqual(['preview', ...first.filter((id) => id !== 'preview')]);

  // the right-click menu moves a switch a spot down, and up
  await app.rightClick('id:rail-chat');
  await app.wait(200);
  await app.chooseMenuItem('下移');
  await app.wait(300);
  expect(order(app).indexOf('chat')).toBe(2);
  await app.rightClick('id:rail-chat');
  await app.wait(200);
  await app.chooseMenuItem('上移');
  await app.wait(300);
  expect(order(app).indexOf('chat')).toBe(1);
}, 90000);

test('rail: the order is kept, and Ctrl/⌘ with a number presses the switch at that spot', async () => {
  // as saved by an earlier session: the library, the preview, the conversation, in that order; a panel the saved order
  // does not name keeps its place after the one before it at first (the market, the history and exports after the library)
  const app = await boot(['library', 'preview', 'chat']);
  const now = order(app);
  expect(now).toEqual(['library', ...now.slice(1, -2), 'preview', 'chat']);
  const key = `mod+${now.indexOf('chat') + 1}`;

  // a hidden panel: its number opens it
  await closePanel(app, 'chat');
  expect(app.shows('id:panel-chat')).toBe(false);
  await app.keyboard.press(key);
  await app.waitFor('id:panel-chat', { timeout: 3000 });
  // a showing one: its number flashes it where it is, as its switch does, and it stays
  await app.keyboard.press(key);
  await app.waitFor('id:flash-chat');
  await app.wait(1000);
  expect(app.shows('id:panel-chat')).toBe(true);

  // from Settings, a number goes back to the panels with that one showing
  await app.press('id:rail-settings');
  await app.waitFor('id:rail-settings >> text:关闭', { timeout: 3000 });
  await app.keyboard.press(key);
  await app.wait(400);
  expect(app.shows('id:rail-settings >> text:关闭')).toBe(false);
  expect(app.shows('id:panel-chat')).toBe(true);

  // while typing in the composer too: the library opens
  await app.type('id:composer', 'hello');
  await app.keyboard.press('mod+1');
  await app.waitFor('id:panel-library', { timeout: 3000 });
  // a number past the last switch does nothing
  await app.keyboard.press('mod+9');
  await app.wait(200);
  expect(app.shows('id:panel-library')).toBe(true);
}, 90000);
