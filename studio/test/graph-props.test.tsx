// The tab column always owns navigation. The independent panel and preview placement can coexist.
// Pictures land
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
      { t: 'stack', id: 'top', tabs: ['preview'] },
    ],
  },
  fronts: {},
  sizes: { root: [360, 1240] },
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
  test(`the inspector follows selection without taking over navigation (${colorScheme})`, async () => {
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
    const inPanel = (app: App, sel: string) => {
      const p = app.layout('id:panel-properties');
      const l = app.layout(sel);
      return !!p && !!l && l.x >= p.x && l.x + l.width <= p.x + p.width + 1;
    };

    const app = await start(options.storage);
    await app.waitFor('id:tsx-layer-title');
    await shot(app, `graph-props-a-${colorScheme}`);
    await app.press('id:preview-properties');
    await app.press('id:rail-properties');
    await app.waitFor('id:tsx-global');
    // In a narrow three-panel window the column can fold to icons. The
    // inspector remains available. Make room for the navigation tree again.
    if (!app.shows('id:tsx-layer-title')) {
      expect(app.shows('id:pin-grid')).toBe(true);
      await app.keyboard.press('f2');
      await app.waitUntil(() => !app.shows('id:panel-chat'));
      if (!app.shows('id:tsx-layer-title')) await app.drag('label:调整面板宽度', { x: 440, y: 0 });
    }
    await app.waitFor('id:tsx-layer-title');
    expect(inPanel(app, 'id:tsx-layer-title')).toBe(false);
    await app.press('id:tsx-layer-title');
    await app.waitFor('id:tsx-node-title-draw');
    expect(inPanel(app, 'id:tsx-node-title-draw')).toBe(false);
    expect(inPanel(app, 'id:tsx-value-title-scale-key')).toBe(true);
    await app.press('id:tsx-node-title-draw');
    await app.waitFor('id:tsx-values-title-draw');
    expect(inPanel(app, 'id:tsx-values-title-draw')).toBe(true);
    await shot(app, `graph-props-b-${colorScheme}`);
    const again = await start(app.storage());
    await again.waitFor('id:tsx-global');
    await again.keyboard.press('f1');
    await again.waitUntil(() => !again.shows('id:panel-properties'));
    await again.waitFor('id:tsx-layer-title');
    await again.press('id:tsx-layer-title');
    expect(again.shows('id:tsx-value-title-scale-key')).toBe(false);
    await again.press('id:preview-properties');
    await again.press('id:tsx-layer-title-properties');
    await again.waitFor('id:tsx-value-title-scale-key');
  });
