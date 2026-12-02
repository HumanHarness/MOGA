// The Control Rail scrolls when its switches are taller than the window (an iPad held sideways with the keyboard up,
// a short window). On a touch screen a swipe up or down on a switch scrolls the rail; only a sideways drag takes the
// panel out. Touch needs the headless host as an iPad: nsh test test/rail-scroll.test.tsx (no --target).
import { expect, open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });

type App = Awaited<ReturnType<typeof open>>;
const box = (app: App, sel: string) => app.layout(sel)!;

const openShort = () =>
  open('../App.tsx', {
    locale: 'zh-CN',
    width: 1180,
    height: 420,
    network: 'live',
    platform: 'ios',
    storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
  });

test('a finger swiping up the rail scrolls it, and does not drag a panel out', async () => {
  const app = await openShort();
  await app.waitFor('id:panel-chat', { timeout: 20000 });
  const rail = box(app, 'id:rail');
  // Settings sits below the window's edge, reached by scrolling
  expect(box(app, 'id:rail-settings').y + box(app, 'id:rail-settings').height).toBeGreaterThan(rail.y + rail.height);
  const search = box(app, 'id:rail-search').y;
  const layout = app.shows('id:panel-library');

  await app.drag('id:rail-history', { y: -400 });
  await app.wait(300);
  // it scrolled, no drag started, and the layout is as it was
  expect(box(app, 'id:rail-search').y).toBeLessThan(search - 40);
  expect(app.shows('id:drag-chip')).toBe(false);
  expect(app.shows('id:panel-library')).toBe(layout);
  const settings = box(app, 'id:rail-settings');
  expect(settings.y + settings.height).toBeLessThanOrEqual(rail.y + rail.height + 1);

  // a tap still shows a panel from the scrolled rail
  await app.press('id:rail-settings');
  await app.waitFor('id:settings');
}, 120000);

test('a finger dragging a switch sideways still takes its panel out', async () => {
  const app = await openShort();
  await app.waitFor('id:panel-chat', { timeout: 20000 });
  const head = box(app, 'id:header-chat');
  const from = box(app, 'id:rail-history');
  await app.drag('id:rail-history', {
    x: head.x + head.width - 40 - (from.x + from.width / 2),
    y: head.y + head.height / 2 - (from.y + from.height / 2),
  });
  await app.wait(300);
  await app.waitFor('id:panel-history');
  expect(app.shows('id:handle-chat')).toBe(true);
}, 120000);
