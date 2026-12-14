// The graph view (features/graph-view.tsx, docs/decisions/nodes.md TB10), on the web target, for each pick of nodes.md
// §7 it draws: nothing (the composition's graph, a box per layer), one layer (its boxes, Draw's stacking, typed ports and
// a wire per reference), one node (its box marked, and the same row lit in the tab column), and one wire (marked). A press
// in the graph picks everywhere, and the tab column's presses pick in the graph. Pictures land in
// out/studio-nsh/graph-*.png.
// Against `moga serve --project <a copy of examples/tobs with engine/fixture/source/layers.tsx as compositions/layers.tsx>`
// on its default port: nsh test --target web test/graph-view.test.tsx
import { expect, open, test } from 'nsh/test';

const SERVER = process.env.MOGA_SERVER ?? 'http://127.0.0.1:8790';
const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;
/** The conversation beside the preview, and the graph view under it, given most of the height. */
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
  sizes: { root: [360, 1240], main: [480, 820] },
  homes: {},
  floating: [],
});

for (const colorScheme of ['light', 'dark'] as const)
  test(`the graph view: the composition, a layer, a node and a wire (${colorScheme})`, async () => {
    const app = await open('./tsx-nodes-entry.tsx', {
      locale: 'zh-CN',
      width: 1600,
      height: 1100,
      colorScheme,
      network: 'live',
      storage: {
        'moga.server': SERVER,
        'moga.ask-analytics': 'off',
        'moga.settings': ZH,
        'moga.launcher': 'off',
        'moga.tabs': JSON.stringify({ width: 300 }),
        'moga.layout.v2': LAYOUT,
      },
    });
    await app.waitFor('id:rail-chat', { timeout: 60000 });
    await app.waitFor('id:graph-empty');
    await app.keyboard.press('f6');
    await app.waitFor('id:tsx-phase-ready', { timeout: 20000 });
    // a browser with no WebGPU says the engine preview could not start: out of the pictures' way
    if (app.shows('id:error-notice-close')) await app.press('id:error-notice-close');

    // nothing picked: the composition's graph, a box per layer
    await app.waitFor('id:graph-layer-badge');
    for (const id of ['badge', 'title', 'dots']) expect(app.shows(`id:graph-layer-${id}`)).toBe(true);
    await app.screenshot(out(`graph-comp-${colorScheme}`));

    // a layer's box opens its graph (here from the tab column, whose press picks in the graph as well): a box per node,
    // Draw's stacking one port with a count, a wire per reference
    await app.press('id:tsx-layer-badge');
    await app.waitFor('id:graph-box-donut');
    await app.screenshot(out(`graph-layer-${colorScheme}`));
    for (const id of ['hole', 'donut', 'bar', 'spark', 'badge-draw', 'badge-out']) expect(app.layout(`id:graph-box-${id}`)).not.toBe(null);
    for (const w of ['hole-donut-in', 'donut-badge-draw-in', 'bar-badge-draw-in', 'spark-badge-draw-in', 'badge-draw-badge-out-in'])
      expect(app.layout(`id:graph-wire-${w}`)).not.toBe(null);
    // ports in their type's colour: a shape with no fill is a Path, with one a Vector; Draw gives a Pixel
    expect(app.accessibility('id:graph-out-hole')?.name).toBe('Path');
    expect(app.accessibility('id:graph-out-bar')?.name).toBe('Vector');
    expect(app.accessibility('id:graph-out-badge-draw')?.name).toBe('Pixel');
    expect(app.shows('id:graph-in-badge-draw-in')).toBe(true);
    expect(app.shows('id:graph-count-badge-draw-in')).toBe(true);
    expect(app.accessibility('id:graph-node-hole')?.name).toContain('被使用');
    expect(app.accessibility('id:tsx-layer-badge')?.selected).toBe(true);
    await app.screenshot(out(`graph-layer-${colorScheme}`));

    // a box picks its node, and the column opens and lights its row
    await app.press('id:graph-node-donut');
    await app.waitFor('id:graph-node-donut-picked');
    await app.waitFor('id:tsx-node-donut');
    expect(app.accessibility('id:tsx-node-donut')?.selected).toBe(true);
    await app.screenshot(out(`graph-node-${colorScheme}`));

    // a press on a wire picks it
    const wire = app.layout('id:graph-wire-bar-badge-draw-in')!;
    const surface = app.layout('id:graph-surface-badge')!;
    await app.press('id:graph-surface-badge', { position: { x: wire.x + wire.width / 2 - surface.x, y: wire.y + wire.height / 2 - surface.y } });
    await app.waitFor('id:graph-wire-bar-badge-draw-in-picked');
    expect(app.shows('id:graph-node-donut-picked')).toBe(false);
    await app.screenshot(out(`graph-wire-${colorScheme}`));

    // a press in the column picks there and here
    await app.press('id:tsx-node-spark');
    await app.waitFor('id:graph-node-spark-picked');

    // a layer with effects: Draw, then each effect taking the picture before it, then Output
    await app.press('id:graph-crumb-comp');
    await app.waitFor('id:graph-layer-title');
    expect(app.accessibility('id:tsx-layer-badge')?.selected).toBe(false);
    await app.press('id:graph-layer-title');
    await app.waitFor('id:graph-box-title-glow');
    for (const w of ['title-draw-title-shadow-in', 'title-shadow-title-glow-in', 'title-glow-title-out-in'])
      expect(app.layout(`id:graph-wire-${w}`)).not.toBe(null);
    expect(app.accessibility('id:graph-out-title-glow')?.name).toBe('Pixel');
  });
