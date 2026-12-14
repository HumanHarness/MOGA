// The parameter panel's two layouts (features/tsx-props.tsx, tsx-props-switch.tsx; issue 1244, nodes.md TB14), on the
// web target: A (the default) has a composition in TSX's layers, nodes and values under the preview's tabs; B moves the
// same rows to the properties panel, a column of its own at the right; the choice is kept on the device. Pictures land
// in out/studio-nsh/graph-props-*.png. Against `moga serve --project <a copy of examples/tobs with
// engine/fixture/source/layers.tsx as compositions/layers.tsx>` on its default port: nsh test --target web test/graph-props.test.tsx
import { expect, open, test, type App } from 'nsh/test';

const SERVER = process.env.MOGA_SERVER ?? 'http://127.0.0.1:8790';
const ZH = JSON.stringify({ ui: 'zh-CN' });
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

/** A picture without the preview's notice over it (this machine has no GPU for the preview). */
async function shot(app: App, name: string) {
  if (app.shows('id:error-notice-close')) await app.press('id:error-notice-close');
  await app.wait(200);
  await app.screenshot(out(name));
}

for (const colorScheme of ['light', 'dark'] as const)
  test(`layout A and B: the same rows under the tabs or in the properties panel, kept on the device (${colorScheme})`, async () => {
    const options = {
      locale: 'zh-CN',
      width: 1600,
      height: 1100,
      colorScheme,
      network: 'live' as const,
      storage: {
        'moga.server': SERVER,
        'moga.ask-analytics': 'off',
        'moga.settings': ZH,
        'moga.launcher': 'off',
        'moga.tabs': JSON.stringify({ width: 300 }),
        'moga.layout.v2': LAYOUT,
      } as Record<string, string>,
    };
    const start = async (storage: Record<string, string>) => {
      const app = await open('./tsx-nodes-entry.tsx', { ...options, storage });
      await app.waitFor('id:rail-chat', { timeout: 60000 });
      await app.keyboard.press('f6');
      await app.waitFor('id:tsx-phase-ready', { timeout: 20000 });
      if (app.shows('id:error-notice-close')) await app.press('id:error-notice-close');
      return app;
    };
    const props = (app: App) => (JSON.parse(app.storage()['moga.tabs'] ?? '{}') as { props?: string }).props ?? 'A';
    const inPanel = (app: App, sel: string) => {
      const p = app.layout('id:panel-properties');
      const l = app.layout(sel);
      return !!p && !!l && l.x >= p.x && l.x + l.width <= p.x + p.width + 1;
    };

    // layout A, the default: the layers under the preview's tabs, no properties panel
    const app = await start(options.storage);
    await app.waitFor('id:tsx-layer-title');
    expect(app.shows('id:panel-properties')).toBe(false);
    expect(app.shows('id:tsx-props-to-b')).toBe(true);
    await shot(app, `graph-props-a-${colorScheme}`);

    // to B: the properties panel opens as a column at the right with the same rows; the tab column keeps its tabs only
    await app.press('id:tsx-props-to-b');
    await app.waitFor('id:tsx-props');
    await app.waitFor('id:tsx-props-to-a');
    expect(inPanel(app, 'id:tsx-layer-title')).toBe(true);
    expect(app.layout('id:tab-column-below')?.height ?? 0).toBeLessThan(10);
    expect(props(app)).toBe('B');
    await app.press('id:tsx-layer-title');
    await app.waitFor('id:tsx-node-title-draw');
    expect(inPanel(app, 'id:tsx-node-title-draw')).toBe(true);
    await shot(app, `graph-props-b-${colorScheme}`);

    // the choice is the device's: opened again, B is still on
    const again = await start(app.storage());
    await again.waitFor('id:tsx-props');
    await again.waitFor('id:tsx-layer-title');
    expect(inPanel(again, 'id:tsx-layer-title')).toBe(true);

    // back to A: the panel closes and the rows are under the tabs again
    await again.press('id:tsx-props-to-a');
    await again.waitUntil(() => !again.shows('id:panel-properties'));
    await again.waitFor('id:tsx-layer-title');
    expect(again.shows('id:tsx-props-to-b')).toBe(true);
    expect(props(again)).toBe('A');
  });
