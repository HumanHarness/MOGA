// The Control Rail on a window too short for every switch (an iPad held sideways with the keyboard up, a short window;
// issue 1394): the logo and the bottom group (cloud sync, Search, Settings) stay in view, and the switches at the bottom
// of the rail's order go into 更多, a list beside the rail. Its list shows their panels; one dragged along the rail
// refolds at once. A switch dragged sideways still takes its panel out. Pictures land in out/studio-nsh/rail-more-*.png.
// nsh test --target web test/rail-scroll.test.tsx
import { expect, open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });

type App = Awaited<ReturnType<typeof open>>;
const box = (app: App, sel: string) => app.layout(sel)!;
const out = (name: string) => `../out/studio-nsh/${name}.png`;

const openShort = (height: number, colorScheme: 'light' | 'dark' = 'light') =>
  open('../App.tsx', {
    locale: 'zh-CN',
    width: 1180,
    height,
    colorScheme,
    network: 'live',
    storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
  });

for (const colorScheme of ['light', 'dark'] as const)
  test(`a short window keeps Settings in view and folds the last switches into 更多 (${colorScheme})`, async () => {
    const app = await openShort(620, colorScheme);
    await app.waitFor('id:panel-chat', { timeout: 20000 });
    await app.waitFor('id:rail-more', { timeout: 5000 });
    const rail = box(app, 'id:rail');
    // the bottom group is in view
    for (const id of ['rail-settings', 'rail-search', 'rail-cloud']) {
      const b = box(app, `id:${id}`);
      expect(b.y + b.height).toBeLessThanOrEqual(rail.y + rail.height + 1);
    }
    // the first switches stay, the properties panel (last in the default order) is folded
    expect(app.shows('id:rail-chat')).toBe(true);
    expect(app.shows('id:rail-properties')).toBe(false);
    await app.wait(500);
    await app.screenshot(out(`rail-more-${colorScheme}`));

    // 更多 lists the folded panels; one pressed shows, and 更多 is selected while it shows
    await app.press('id:rail-more');
    await app.waitFor('id:rail-more-properties');
    await app.wait(400);
    await app.screenshot(out(`rail-more-list-${colorScheme}`));
    await app.press('id:rail-more-properties');
    await app.waitFor('id:panel-properties');
    await app.waitUntil(() => !app.shows('id:rail-more-list'));

    // the panel's header switches its two states, the rows and the node graph
    await app.press('id:props-view-graph');
    await app.waitFor('id:graph-pane');
    await app.wait(400);
    await app.screenshot(out(`rail-more-graph-${colorScheme}`));
    await app.press('id:props-view-props');
    await app.waitFor('id:tsx-props-in-column');
  }, 120000);

test('a tall window shows every switch and no 更多', async () => {
  const app = await openShort(1000);
  await app.waitFor('id:panel-chat', { timeout: 20000 });
  await app.waitFor('id:rail-properties', { timeout: 5000 });
  expect(app.shows('id:rail-more')).toBe(false);
  expect(app.shows('id:rail-graph')).toBe(false);
}, 120000);

test('dragging a switch sideways still takes its panel out', async () => {
  const app = await openShort(620);
  await app.waitFor('id:panel-chat', { timeout: 20000 });
  const head = box(app, 'id:header-chat');
  const from = box(app, 'id:rail-library');
  await app.drag('id:rail-library', {
    x: head.x + head.width - 40 - (from.x + from.width / 2),
    y: head.y + head.height / 2 - (from.y + from.height / 2),
  });
  await app.wait(300);
  await app.waitFor('id:panel-library');
}, 120000);
