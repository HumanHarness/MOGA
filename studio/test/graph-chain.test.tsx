// An effect's box let go over a wire of the chain from Draw to Output goes into the chain there (features/graph-view.tsx
// dropInto, features/graph-gesture.ts insertAsk; docs/decisions/graph-view.md): in compositions/layers.tsx's `title`,
// Draw → Shadow → Glow → Output, the glow dropped on the wire from Draw to the shadow sends one write_tsx_nodes and the
// glow then takes Draw and the shadow takes the glow. One undo restores the boxes and wires together.
// Against `moga serve --project <a copy of examples/tobs with engine/fixture/source/layers.tsx as compositions/layers.tsx>`
// on its default port: nsh test --target web test/graph-chain.test.tsx
import { expect, open, test, type App } from 'nsh/test';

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

const sent = (app: App, op: string) => app.requests().filter((r) => r.url.includes(`/api/ops/${op}`)).length;
const centre = (app: App, sel: string) => {
  const l = app.layout(sel)!;
  return { x: l.x + l.width / 2, y: l.y + l.height / 2 };
};

/** Drags the glow's header so its middle lands on the middle of `wire`. */
async function dropOn(app: App, wire: string) {
  const h = centre(app, 'id:graph-node-title-glow');
  const w = centre(app, `id:${wire}`);
  await app.drag('id:graph-node-title-glow', { x: w.x - h.x, y: w.y - h.y });
}

for (const colorScheme of ['light', 'dark'] as const)
  test(`an effect dropped on a wire of its chain moves there (${colorScheme})`, async () => {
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
    await app.waitFor('id:graph-box-title-glow');
    await app.waitFor('id:graph-wire-title-draw-title-shadow-in');
    await app.screenshot(out(`graph-chain-before-${colorScheme}`));

    const writes0 = sent(app, 'write_tsx_nodes');
    const places0 = sent(app, 'place_nodes');
    const before = centre(app, 'id:graph-node-title-glow');
    await dropOn(app, 'graph-wire-title-draw-title-shadow-in');
    await app.waitFor('id:graph-wire-title-draw-title-glow-in');
    await app.waitFor('id:graph-wire-title-glow-title-shadow-in');
    await app.waitFor('id:graph-wire-title-shadow-title-out-in');
    expect(sent(app, 'write_tsx_nodes') - writes0).toBe(1);
    expect(sent(app, 'place_nodes')).toBe(places0);
    await app.wait(400);
    const chain = ['draw', 'glow', 'shadow', 'out'].map((id) => app.layout(`id:graph-box-title-${id}`)!);
    expect(chain.every((b, i) => !i || chain[i - 1]!.x + chain[i - 1]!.width <= b.x)).toBe(true);
    await app.screenshot(out(`graph-chain-after-${colorScheme}`));

    await app.keyboard.press('mod+z');
    await app.waitFor('id:graph-wire-title-draw-title-shadow-in');
    await app.waitFor('id:graph-wire-title-shadow-title-glow-in');
    await app.waitFor('id:graph-wire-title-glow-title-out-in');
    expect(centre(app, 'id:graph-node-title-glow')).toEqual(before);
    expect(sent(app, 'write_tsx_nodes') - writes0).toBe(1);
  });
