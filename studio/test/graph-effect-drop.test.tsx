// An effect card carried from the palette and let go on a wire of a layer's chain from Draw to Output goes into the
// chain there, after the picture the wire comes from (features/graph-effect-drop.ts): in compositions/layers.tsx's
// `title`, Draw → Shadow → Glow → Output, a neon glow let go on the wire from Draw to the shadow is written in one
// write_tsx_nodes, taking Draw, and the shadow takes it; one undo takes it out. Pictures land in
// out/studio-nsh/graph-effect-drop-*.png. Against `moga serve --project <a copy of examples/tobs with
// engine/fixture/source/layers.tsx as compositions/layers.tsx>` on its default port:
// nsh test --target web test/graph-effect-drop.test.tsx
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

for (const colorScheme of ['light', 'dark'] as const)
  test(`an effect card let go on a wire of a graph goes into the chain there (${colorScheme})`, async () => {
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
    await app.waitFor('id:graph-wire-title-draw-title-shadow-in');

    // the card let go on the wire from Draw to the shadow: one write, the new glow taking Draw and the shadow taking it
    await app.press('id:rail-search');
    await app.type('id:palette-input', '霓虹');
    await app.waitFor('id:palette-row-effect:glow-neon', { timeout: 5000 });
    const writes0 = sent(app, 'write_tsx_nodes');
    const places0 = sent(app, 'place_nodes');
    await app.drag('id:palette-row-effect:glow-neon', 'id:graph-wire-title-draw-title-shadow-in');
    await app.waitFor('id:graph-wire-title-draw-glow1-in', { timeout: 10000 });
    await app.waitFor('id:graph-wire-glow1-title-shadow-in');
    expect(sent(app, 'write_tsx_nodes') - writes0).toBe(1);
    expect(sent(app, 'place_nodes')).toBe(places0);
    expect(app.texts().some((t: string) => t.includes('已给 1 个图层加上「霓虹光」'))).toBe(true);
    await app.wait(400);
    await app.screenshot(out(`graph-effect-drop-${colorScheme}`));
    // one undo takes it out again
    await app.keyboard.press('mod+z');
    await app.waitFor('id:graph-wire-title-draw-title-shadow-in', { timeout: 5000 });
  });
