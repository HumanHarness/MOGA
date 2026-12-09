// Where the open tabs sit: in a column down the preview's side, the right by default, every tab with its icon and name.
// The button under the tabs (a press, no menu), a tab's right-click menu and Settings › 面板 move it to the other side.
// A side the person chose is kept on this device; one saved before it was chosen, or a strip along the header (`top`,
// gone), reads as the right side.
// Light and dark pictures land in out/studio-nsh/tabs-*.png.
// Against a running `moga serve` on its default port: nsh test --target web test/tabs-place.test.tsx
import { expect, open, test } from 'nsh/test';

// the Studio in Chinese: on the web target the browser's language would win
const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;
const A = 'composition-teaser';
const B = 'composition-teaser-slash';

type App = Awaited<ReturnType<typeof open>>;
const launch = (colorScheme: 'light' | 'dark', tabs?: { place: string; chosen?: boolean; names?: boolean }) =>
  open('../App.tsx', {
    locale: 'zh-CN',
    width: 1440,
    height: 900,
    colorScheme,
    network: 'live',
    storage: {
      'moga.ask-analytics': 'off',
      'moga.settings': ZH,
      'moga.launcher': 'off',
      ...(tabs ? { 'moga.tabs': JSON.stringify(tabs) } : {}),
    },
  });
/** The composition open and a second tab beside it, another composition, in front. */
async function twoTabs(app: App) {
  await app.waitFor('id:stage-ready', { timeout: 30000 });
  // in a headless browser the page's first click only wakes it: spend it on the conversation's switch (it shows, so a
  // press that lands only flashes it)
  await app.drag('id:rail-chat', { x: 0, y: 0 });
  await app.keyboard.press('mod+k');
  await app.type('id:palette-input', 'teaser-slash');
  // the first search of a fresh project waits for its index
  await app.waitFor('id:palette-row-composition:teaser-slash', { timeout: 10000 });
  await app.press('id:palette-row-composition:teaser-slash');
  await app.waitFor(`id:tab-${B}`, { timeout: 10000 });
  await app.wait(1500);
}
for (const colorScheme of ['light', 'dark'] as const) {
  test(`tabs stand in a column down the preview's side; its button moves it to the other side (${colorScheme})`, async () => {
    const app = await launch(colorScheme);
    await twoTabs(app);

    // down the right of the preview, beside the frame, each tab with its icon and its name
    expect(app.shows('id:tabs-vertical')).toBe(true);
    const preview = app.layout('id:panel-preview')!;
    let column = app.layout('id:tab-column')!,
      stage = app.layout('id:stage-frame')!;
    expect(column.x).toBeGreaterThan(stage.x + stage.width);
    expect(column.x + column.width).toBeGreaterThan(preview.x + preview.width - 24);
    expect(app.layout(`id:tab-${A}`)!.y).toBeLessThan(app.layout(`id:tab-${B}`)!.y);
    expect(app.layout(`id:tab-${A}`)!.width).toBe(app.layout(`id:tab-${B}`)!.width);
    expect(app.shows(`id:tab-name-${A}`)).toBe(true);
    expect(app.shows(`id:tab-name-${B}`)).toBe(true);
    // there is no strip along the header any more, nor a menu of places
    expect(app.shows('id:tabs-horizontal')).toBe(false);
    expect(app.shows('id:tabs-layout')).toBe(false);
    await app.screenshot(out(`tabs-right-${colorScheme}`));

    // a press on the side button moves the column to the left, no menu between, and it is kept on this device
    await app.press('id:tabs-side');
    await app.wait(800);
    expect(app.shows('id:tab-menu-side')).toBe(false);
    column = app.layout('id:tab-column')!;
    stage = app.layout('id:stage-frame')!;
    expect(column.x).toBeLessThan(preview.x + 24);
    expect(column.x + column.width).toBeLessThan(stage.x);
    expect(JSON.parse(app.storage()['moga.tabs']!)).toMatchObject({ place: 'left', chosen: true });
    await app.screenshot(out(`tabs-left-${colorScheme}`));
    // and back
    await app.press('id:tabs-side');
    await app.wait(800);
    expect(app.layout('id:tab-column')!.x).toBeGreaterThan(app.layout('id:stage-frame')!.x);
    expect(JSON.parse(app.storage()['moga.tabs']!).place).toBe('right');

    // Settings › 面板 offers the two sides, and nothing along the header
    await app.press('id:rail-settings');
    await app.press('id:settings-nav-panels');
    await app.waitFor('id:settings-tabs-left', { timeout: 5000 });
    expect(app.shows('id:settings-tabs-left')).toBe(true);
    expect(app.shows('id:settings-tabs-right')).toBe(true);
    expect(app.shows('id:settings-tabs-top')).toBe(false);
    expect(app.shows('id:settings-tab-names')).toBe(false);
    await app.wait(500);
    await app.screenshot(out(`tabs-settings-${colorScheme}`));
  }, 90000);
}

test('a side the person chose is kept on this device; one saved before, or a strip along the header, reads as the right', async () => {
  // the left side, as a person chose it
  let app = await launch('light', { place: 'left', chosen: true });
  await twoTabs(app);
  const column = app.layout('id:tab-column')!,
    stage = app.layout('id:stage-frame')!;
  expect(column.x + column.width).toBeLessThan(stage.x);
  // the tab's right-click menu offers the same move, to the other side
  await app.rightClick(`id:tab-handle-${A}`);
  await app.wait(300);
  await app.press('text:标签移到右侧');
  await app.wait(800);
  expect(app.layout('id:tab-column')!.x).toBeGreaterThan(app.layout('id:stage-frame')!.x);

  // `left`, saved when every save wrote the side the column started on, opens at the right, and is saved so
  app = await launch('light', { place: 'left' });
  await twoTabs(app);
  expect(app.layout('id:tab-column')!.x).toBeGreaterThan(app.layout('id:stage-frame')!.x);
  expect(JSON.parse(app.storage()['moga.tabs']!).place).toBe('right');

  // `top`, saved while there was a strip along the header, opens as the column at the right, and is saved so
  app = await launch('light', { place: 'top', names: true });
  await twoTabs(app);
  expect(app.shows('id:tab-column')).toBe(true);
  expect(app.shows('id:tabs-horizontal')).toBe(false);
  expect(app.layout('id:tab-column')!.x).toBeGreaterThan(app.layout('id:stage-frame')!.x);
  expect(app.shows(`id:tab-name-${A}`)).toBe(true);
  expect(JSON.parse(app.storage()['moga.tabs']!).place).toBe('right');
}, 90000);
