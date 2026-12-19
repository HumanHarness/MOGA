// A node picked in the graph can be looked at alone (只看这一步, features/held-mapping.ts `toggleLook`): the pick
// toolbar's button holds the step over the file as written (`$look`, ops/engine-preview.ts `lookOnly`); the graph's
// header names it with × to let it go (graph-look.tsx), and it stays while other things are picked. In compositions/layers.tsx's `title`, its shadow.
// Pictures land in out/studio-nsh/graph-node-look-*.png.
// Against `moga serve --project <a copy of examples/tobs with engine/fixture/source/layers.tsx as compositions/layers.tsx>`
// on its default port: nsh test --target web test/graph-node-look.test.tsx
import { expect, open, test } from 'nsh/test';

const SERVER = process.env.MOGA_SERVER ?? 'http://127.0.0.1:8790';
const out = (name: string) => `../out/studio-nsh/${name}.png`;
const LAYOUT = JSON.stringify({
  layout: {
    t: 'split',
    id: 'root',
    axis: 'row',
    kids: [
      { t: 'stack', id: 'side', tabs: ['chat'] },
      {
        t: 'split',
        id: 'main',
        axis: 'col',
        kids: [
          { t: 'stack', id: 'top', tabs: ['preview'] },
          { t: 'stack', id: 'graph', tabs: ['graph'] },
        ],
      },
    ],
  },
  fronts: { graph: 'graph' },
  sizes: { root: [360, 1240], main: [380, 920] },
  homes: {},
  floating: [],
});

for (const colorScheme of ['light', 'dark'] as const)
  test(`a node picked in the graph is looked at alone (${colorScheme})`, async () => {
    const app = await open('./tsx-nodes-entry.tsx', {
      locale: 'zh-CN',
      width: 1600,
      height: 1100,
      colorScheme,
      network: 'live',
      storage: {
        'moga.server': SERVER,
        'moga.ask-analytics': 'off',
        'moga.settings': JSON.stringify({ ui: 'zh-CN' }),
        'moga.launcher': 'off',
        'moga.tabs': JSON.stringify({ width: 300 }),
        'moga.layout.v2': LAYOUT,
      },
    });
    await app.waitFor('id:rail-chat', { timeout: 60000 });
    await app.keyboard.press('f6');
    await app.waitFor('id:tsx-phase-ready', { timeout: 20000 });
    if (app.shows('id:error-notice-close')) await app.press('id:error-notice-close');
    await app.press('id:tsx-layer-title');
    await app.waitFor('id:graph-box-title-shadow');
    const on = () => !!app.accessibility('id:pick-look')?.selected;

    await app.press('id:graph-node-title-shadow');
    await app.waitFor('id:pick-look', { timeout: 5000 });
    expect(on()).toBe(false);
    expect(app.shows('id:graph-look')).toBe(false);
    await app.screenshot(out(`graph-node-look-pick-${colorScheme}`));

    // on: the graph names the step, and its boxes the picture leaves out are dimmed
    await app.press('id:pick-look');
    expect(on()).toBe(true);
    await app.waitFor('id:graph-look', { timeout: 3000 });
    await app.screenshot(out(`graph-node-look-on-${colorScheme}`));

    // another pick keeps it: the step stays named in the graph, and the button there looks at that node instead
    await app.press('id:graph-node-plate');
    await app.waitFor('id:pick-look', { timeout: 5000 });
    expect(on()).toBe(false);
    expect(app.shows('id:graph-look')).toBe(true);
    await app.keyboard.press('escape');
    await app.wait(300);
    expect(app.shows('id:graph-look')).toBe(true);
    await app.screenshot(out(`graph-node-look-kept-${colorScheme}`));

    // the chip's × shows the whole picture again
    await app.press('id:graph-look-end');
    await app.waitUntil(() => !app.shows('id:graph-look'), { timeout: 3000 });
  });
