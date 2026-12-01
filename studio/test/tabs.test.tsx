// Panels sharing one place: drop a panel on another's header and they become tabs in that header (as an editor's);
// a tab's handle brings it to the front, and dragged out to a side it has a place of its own again.
// Holding a drag needs the headless host: nsh test test/tabs.test.tsx (no --target).
import { expect, open, test } from 'nsh/test';

test('panels as tabs of one place', async () => {
  const app = await open('../App.tsx', { width: 1440, height: 900, network: 'live' });
  await app.waitFor('id:part-intro-kicker', { timeout: 20000 });
  // the library pinned beside the conversation: two places in the left column
  await app.press('id:rail-library');
  await app.press('id:pin-library');
  await app.press('id:rail-chat');
  await app.waitFor('id:panel-chat');
  expect(app.shows('id:panel-library')).toBe(true);
  // the library's handle over the conversation's header: that header lights and says so
  const from = app.layout('id:handle-library')!,
    to = app.layout('id:header-chat')!;
  await app.dragAndHold('id:handle-library', { x: to.x + to.width / 2 - (from.x + from.width / 2), y: to.y + to.height / 2 - (from.y + from.height / 2) });
  await app.waitFor('id:drop-tab', { timeout: 3000 });
  expect(app.shows('id:drop-left')).toBe(true);
  await app.drop();
  // one place, two tabs: the library in front
  await app.waitFor('id:panel-library');
  expect(app.shows('id:panel-chat')).toBe(false);
  expect(app.shows('id:handle-chat') && app.shows('id:handle-library')).toBe(true);
  // the other tab comes to the front
  await app.press('id:handle-chat');
  await app.waitFor('id:panel-chat');
  expect(app.shows('id:panel-library')).toBe(false);
  expect(app.shows('id:handle-library')).toBe(true);
  // the rail brings a tab to the front too
  await app.press('id:rail-library');
  await app.waitFor('id:panel-library');
  // dragged out to the right, it has its own place again
  await app.drag('id:handle-library', { x: 1100, y: 0 });
  await app.wait(300);
  expect(app.layout('id:panel-library')!.x).toBeGreaterThan(900);
  expect(app.shows('id:panel-chat')).toBe(true);
  await app.drag('id:handle-library', { x: -1100, y: 0 });
}, 90000);

test('a panel dragged off the rail, and moved by a right click', async () => {
  const app = await open('../App.tsx', { width: 1440, height: 900, network: 'live', platform: 'macos' });
  await app.waitFor('id:part-intro-kicker', { timeout: 20000 });
  await app.waitFor('id:panel-chat');
  // the history panel, hidden, dragged from the rail onto the conversation's header: a tab there, in front
  const from = app.layout('id:rail-history')!,
    to = app.layout('id:header-chat')!;
  await app.drag('id:rail-history', { x: to.x + to.width / 2 - (from.x + from.width / 2), y: to.y + to.height / 2 - (from.y + from.height / 2) });
  await app.waitFor('id:panel-history', { timeout: 3000 });
  expect(app.shows('id:handle-chat')).toBe(true);
  // the tab not in front is its icon alone, left of the one in front
  expect(app.layout('id:handle-chat')!.x).toBeLessThan(app.layout('id:handle-history')!.x);
  expect(app.layout('id:handle-chat')!.width).toBeLessThan(app.layout('id:handle-history')!.width);
  // a right click on its handle: a place of its own, on the right
  await app.rightClick('id:handle-history');
  await app.chooseMenuItem('移到右边');
  await app.wait(300);
  expect(app.layout('id:panel-history')!.x).toBeGreaterThan(900);
  expect(app.shows('id:panel-chat')).toBe(true);
  // and by a right click back into the conversation's place as a tab
  await app.rightClick('id:handle-history');
  await app.chooseMenuItem('放进这个面板当标签 > 对话');
  await app.waitFor('id:panel-history');
  expect(app.shows('id:panel-chat')).toBe(false);
  expect(app.layout('id:panel-history')!.x).toBeLessThan(600);
  // and out again to the left as its own place
  await app.rightClick('id:handle-history');
  await app.chooseMenuItem('单独占一个位置');
  await app.press('id:handle-history');
}, 90000);

test('a panel stacked above or below another, splitting its place top and bottom', async () => {
  const app = await open('../App.tsx', { width: 1440, height: 900, network: 'live' });
  await app.waitFor('id:part-intro-kicker', { timeout: 20000 });
  await app.waitFor('id:panel-chat');
  // the library off the rail, held over the top half of the conversation's body: that half lights
  const from = app.layout('id:rail-library')!,
    chat = app.layout('id:panel-chat')!;
  await app.dragAndHold('id:rail-library', {
    x: chat.x + chat.width / 2 - (from.x + from.width / 2),
    y: chat.y + chat.height * 0.3 - (from.y + from.height / 2),
  });
  await app.waitFor('id:drop-above', { timeout: 3000 });
  await app.drop();
  await app.waitFor('id:panel-library');
  const lib = app.layout('id:panel-library')!,
    below = app.layout('id:panel-chat')!;
  expect(lib.y).toBeLessThan(below.y);
  expect(Math.abs(lib.x - below.x)).toBeLessThan(4);
  // to a side of its own again
  await app.drag('id:handle-library', { x: 1100, y: 0 });
  await app.wait(300);
  expect(app.layout('id:panel-library')!.x).toBeGreaterThan(900);
  await app.drag('id:handle-library', { x: -1100, y: 0 });
}, 90000);
