// The graph view's tools (features/graph-tools.ts, graph-view.md "How the graph looks and is handled"), on the web
// target: the cut tool's stroke across a wire cuts it with one write; laying out again writes one place_nodes and
// leaves no two boxes over each other; fit puts everything in view. Pictures land in out/studio-nsh/graph-edit-*.png.
// Against `moga serve --project <a copy of examples/tobs with engine/fixture/source/layers.tsx as compositions/layers.tsx>`
// on its default port (each run leaves the file as it found it; the places it moved stay in graph.json):
// nsh test --target web test/graph-tools.test.tsx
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

const sent = (app: App, op: string) => app.requests().filter((r) => r.url.includes(`/api/ops/${op}`)).length;
const centre = (app: App, sel: string) => {
  const l = app.layout(sel)!;
  return { x: l.x + l.width / 2, y: l.y + l.height / 2 };
};

/** A picture without the preview's notice over it (this machine has no GPU for the preview). */
async function shot(app: App, name: string) {
  if (app.shows('id:error-notice-close')) await app.press('id:error-notice-close');
  await app.wait(200);
  await app.screenshot(out(name));
}

for (const colorScheme of ['light', 'dark'] as const)
  test(`the graph view's tools: the cut tool, laying out again, fit (${colorScheme})`, async () => {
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
    await app.keyboard.press('f6');
    await app.waitFor('id:tsx-phase-ready', { timeout: 20000 });
    if (app.shows('id:error-notice-close')) await app.press('id:error-notice-close');
    await app.press('id:tsx-layer-badge');
    await app.waitFor('id:graph-box-donut');

    // the cut tool (K, or the scissors): spark wired into donut again, then a stroke across that wire cuts it
    const a = centre(app, 'id:graph-link-from-spark');
    const b = centre(app, 'id:graph-node-donut');
    await app.drag('id:graph-link-from-spark', { x: b.x - a.x, y: b.y - a.y });
    await app.waitFor('id:graph-wire-spark-donut-in');
    await app.wait(300);
    await shot(app, `graph-tools-before-cut-${colorScheme}`);
    await app.press('id:graph-cut-tool');
    await app.waitFor('id:graph-cut-tool-on');
    expect(app.shows('id:graph-surface-badge-cutting')).toBe(true);
    const writesCut = sent(app, 'write_tsx_nodes');
    await app.drag('id:graph-wire-spark-donut-in', { x: 40, y: 40 });
    await app.waitUntil(() => !app.shows('id:graph-wire-spark-donut-in'));
    expect(sent(app, 'write_tsx_nodes') - writesCut).toBe(1);
    expect(app.shows('id:graph-wire-hole-donut-in')).toBe(true);
    await app.wait(300);
    await shot(app, `graph-tools-cut-${colorScheme}`);
    await app.press('id:graph-cut-tool-on');
    await app.waitFor('id:graph-surface-badge');

    // laid out again (L, or the crumb row): one place_nodes, and no two boxes overlap
    // scattered first (bar far right and low), so laying out has something to do
    await app.drag('id:graph-node-bar', { x: 420, y: 160 });
    await app.wait(500);
    await shot(app, `graph-tools-before-layout-${colorScheme}`);
    const placesLaid = sent(app, 'place_nodes');
    await app.press('id:graph-layout');
    await app.waitUntil(() => sent(app, 'place_nodes') === placesLaid + 1);
    await app.wait(400);
    const rects = ['hole', 'donut', 'bar', 'spark', 'badge-draw', 'badge-out'].map((n) => ({ n, r: app.layout(`id:graph-box-${n}`)! }));
    for (const p of rects)
      for (const q of rects)
        if (p.n < q.n) {
          const over = p.r.x < q.r.x + q.r.width && q.r.x < p.r.x + p.r.width && p.r.y < q.r.y + q.r.height && q.r.y < p.r.y + p.r.height;
          expect(over).toBe(false);
        }
    await shot(app, `graph-edit-layout-${colorScheme}`);
    await app.press('id:graph-fit');
    await app.wait(300);
    await shot(app, `graph-edit-fit-${colorScheme}`);
  });
