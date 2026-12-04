// Where the open tabs sit: by default in a column down the preview's left side, every tab with its icon and name; the
// tab bar's own menu (or Settings › 面板) moves them along the preview's header, where a tab not in front shows only
// its icon and its name on hover, and Settings' 横向标签始终显示全名 shows every name. The choice is kept on this
// device. Light and dark pictures land in out/studio-nsh/tabs-*.png.
// Against a running `moga serve` on its default port: nsh test --target web test/tabs-place.test.tsx
import { expect, open, test } from 'nsh/test';

// the Studio in Chinese: on the web target the browser's language would win
const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;
const A = 'composition-teaser';
const B = 'asset-ctaButton';

type App = Awaited<ReturnType<typeof open>>;
const launch = (colorScheme: 'light' | 'dark', tabs?: { place: string; names?: boolean }) =>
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
/** The composition open and a second tab beside it, the asset in front. */
async function twoTabs(app: App) {
  await app.waitFor('id:stage-ready', { timeout: 30000 });
  // in a headless browser the page's first click only wakes it: spend it on the conversation's switch (it shows, so a
  // press that lands only flashes it)
  await app.drag('id:rail-chat', { x: 0, y: 0 });
  await app.keyboard.press('mod+k');
  await app.type('id:palette-input', 'ctaButton');
  await app.press('id:palette-row-asset:ctaButton');
  await app.waitFor(`id:tab-${B}`, { timeout: 10000 });
  await app.wait(1500);
}
const header = (app: App) => {
  const strip = app.layout('id:tab-strip')!,
    preview = app.layout('id:panel-preview')!,
    stage = app.layout('id:stage-frame')!;
  return strip.y >= preview.y && strip.y + strip.height < stage.y;
};

for (const colorScheme of ['light', 'dark'] as const) {
  test(`tabs stand in a column down the preview's side, and move to its header (${colorScheme})`, async () => {
    const app = await launch(colorScheme);
    await twoTabs(app);

    // down the left of the preview, beside the frame, each tab with its icon and its name
    expect(app.shows('id:tabs-vertical')).toBe(true);
    const column = app.layout('id:tab-column')!,
      stage = app.layout('id:stage-frame')!,
      preview = app.layout('id:panel-preview')!;
    expect(column.x).toBeLessThan(preview.x + 24);
    expect(column.x + column.width).toBeLessThan(stage.x);
    expect(app.layout(`id:tab-${A}`)!.y).toBeLessThan(app.layout(`id:tab-${B}`)!.y);
    expect(app.layout(`id:tab-${A}`)!.width).toBe(app.layout(`id:tab-${B}`)!.width);
    expect(app.shows(`id:tab-name-${A}`)).toBe(true);
    expect(app.shows(`id:tab-name-${B}`)).toBe(true);
    await app.screenshot(out(`tabs-vertical-${colorScheme}`));

    // the column's own menu lays them along the header
    await app.press('id:tabs-layout');
    await app.press('text:标签横排在顶栏');
    await app.waitFor('id:tabs-horizontal', { timeout: 5000 });
    await app.wait(800);
    expect(app.shows('id:tab-column')).toBe(false);
    expect(header(app)).toBe(true);
    // the tab in front shows its name, the other only its icon, with its name on hover
    expect(app.shows(`id:tab-name-${B}`)).toBe(true);
    expect(app.shows(`id:tab-name-${A}`)).toBe(false);
    expect(app.shows(`id:close-${A}`)).toBe(false);
    expect(app.layout(`id:tab-${A}`)!.width).toBeLessThan(app.layout(`id:tab-${B}`)!.width);
    await app.screenshot(out(`tabs-horizontal-${colorScheme}`));
    // the composition's title shows nowhere else on screen
    expect(app.shows('text:Tobs teaser')).toBe(false);
    await app.hover(`id:tab-handle-${A}`);
    await app.waitFor('text:Tobs teaser', { timeout: 3000 });
    // a card, as a browser's tab preview: the name over a picture of it
    await app.waitFor(`id:peek-${A}`, { timeout: 3000 });
    await app.wait(1500);
    await app.wait(300);
    await app.screenshot(out(`tabs-horizontal-hover-${colorScheme}`));

    // pressed, the other comes to the front and shows its name; the one left behind folds to its icon
    await app.press(`id:tab-handle-${A}`);
    await app.wait(500);
    expect(app.shows(`id:tab-name-${A}`)).toBe(true);
    expect(app.shows(`id:tab-name-${B}`)).toBe(false);

    // Settings: every name along the header, then back to the column
    await app.press('id:rail-settings');
    await app.press('id:settings-nav-panels');
    await app.waitFor('id:settings-tab-names', { timeout: 5000 });
    expect(app.shows('id:settings-tabs-top')).toBe(true);
    await app.wait(500);
    await app.screenshot(out(`tabs-settings-${colorScheme}`));
    await app.press('id:settings-tab-names');
    await app.press('id:settings-close');
    await app.wait(800);
    expect(app.shows(`id:tab-name-${A}`)).toBe(true);
    expect(app.shows(`id:tab-name-${B}`)).toBe(true);
    expect(app.shows(`id:close-${B}`)).toBe(true);
    await app.screenshot(out(`tabs-horizontal-names-${colorScheme}`));

    await app.press('id:rail-settings');
    await app.press('id:settings-nav-panels');
    await app.press('id:settings-tabs-left');
    await app.press('id:settings-close');
    await app.waitFor('id:tab-column', { timeout: 5000 });
  }, 90000);
}

test('the choice is kept on this device', async () => {
  // along the header with every name, as a person left it
  const app = await launch('light', { place: 'top', names: true });
  await twoTabs(app);
  expect(app.shows('id:tab-column')).toBe(false);
  expect(header(app)).toBe(true);
  expect(app.shows(`id:tab-name-${A}`)).toBe(true);
  // the tab's right-click menu offers the same move back to the column
  await app.rightClick(`id:tab-handle-${A}`);
  await app.wait(300);
  await app.press('text:标签竖排在左侧');
  await app.waitFor('id:tab-column', { timeout: 5000 });
}, 60000);
