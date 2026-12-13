// Picking several boxes in a layer's graph (features/graph-select.ts, issue 1246), on the web target: a box drawn on the background picks what it touches; the boxes picked move together in
// one place_nodes; the hand scrolls instead; a right-click on an output wires it through a menu. Pictures land in
// out/studio-nsh/graph-select-*.png. Against `moga serve --project <a copy of examples/tobs with
// engine/fixture/source/layers.tsx as compositions/layers.tsx>` on its default port (each run leaves the file as it found it):
// nsh test --target web test/graph-select.test.tsx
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
  test(`picking several boxes, the hand, a wire from the right-click menu (${colorScheme})`, async () => {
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

    const box = (n: string) => app.layout(`id:graph-box-${n}`)!;
    const picked = (n: string) => app.shows(`id:graph-node-${n}-picked`);
    await shot(app, `graph-select-before-${colorScheme}`);

    // (Shift and ⌘/Ctrl on a press are checked in test/graph-gesture.test.ts: the web target cannot hold a key)
    // a box drawn on the background from its middle (empty) up and left to the middle of hole picks what it touches:
    // those boxes, and no other
    const sf = app.layout('id:graph-surface-badge')!;
    const from = { x: sf.x + sf.width / 2, y: sf.y + sf.height / 2 };
    const to = centre(app, 'id:graph-box-hole');
    const NODES = ['hole', 'donut', 'bar', 'spark', 'badge-draw', 'badge-out'];
    const touched = NODES.filter((n) => {
      const b = box(n);
      return b.x < Math.max(from.x, to.x) && b.x + b.width > Math.min(from.x, to.x) && b.y < Math.max(from.y, to.y) && b.y + b.height > Math.min(from.y, to.y);
    });
    expect(touched.includes('hole')).toBe(true);
    await app.drag('id:graph-surface-badge', { x: to.x - from.x, y: to.y - from.y });
    await app.waitFor('id:graph-node-hole-picked');
    for (const n of NODES) expect(picked(n)).toBe(touched.includes(n));
    expect(app.shows('id:graph-marquee')).toBe(false);
    await shot(app, `graph-select-picked-${colorScheme}`);

    // hole held moves every box picked with it: one place_nodes, each moved the same; then back
    const places0 = sent(app, 'place_nodes');
    const at0 = Object.fromEntries(touched.map((n) => [n, box(n)]));
    await app.drag('id:graph-node-hole-picked', { x: 0, y: 60 });
    await app.waitUntil(() => sent(app, 'place_nodes') === places0 + 1);
    await app.waitUntil(() => touched.every((n) => Math.round(box(n).y - at0[n]!.y) === 60));
    await app.wait(300);
    await shot(app, `graph-select-moved-${colorScheme}`);
    await app.drag('id:graph-node-hole-picked', { x: 0, y: -60 });
    await app.waitUntil(() => touched.every((n) => Math.round(box(n).y - at0[n]!.y) === 0));
    expect(sent(app, 'place_nodes')).toBe(places0 + 2);

    // with the hand (Space held, or its button), a drag on the background scrolls, and picks nothing
    await app.press('id:graph-hand-tool');
    await app.waitFor('id:graph-surface-badge-hand');
    expect(app.shows('id:graph-marquee')).toBe(false);
    const d0 = box('donut');
    await app.drag('id:graph-surface-badge-hand', { x: 0, y: -40 });
    await app.wait(300);
    for (const n of NODES) expect(picked(n)).toBe(touched.includes(n));
    expect(Math.round(box('donut').y - d0.y) <= 0).toBe(true);
    await app.press('id:graph-hand-tool-on');
    await app.waitFor('id:graph-surface-badge');

    // right-click on spark's output: donut → in writes the wire, as a drag would; then it is cut again
    const w0 = sent(app, 'write_tsx_nodes');
    await app.rightClick('id:graph-link-from-spark');
    await app.waitFor('id:graph-wire-to-donut-in');
    await shot(app, `graph-select-menu-${colorScheme}`);
    await app.press('id:graph-wire-to-donut-in');
    await app.waitFor('id:graph-wire-spark-donut-in');
    expect(sent(app, 'write_tsx_nodes')).toBe(w0 + 1);
    await app.wait(300);
    await shot(app, `graph-select-wired-${colorScheme}`);
    await app.press('id:graph-surface-badge', { position: { x: sf.width - 24, y: sf.height - 24 } });
    const wl = app.layout('id:graph-wire-spark-donut-in')!;
    await app.press('id:graph-surface-badge', { position: { x: wl.x - sf.x, y: wl.y - sf.y } });
    await app.press('id:graph-unlink');
    await app.waitUntil(() => !app.shows('id:graph-wire-spark-donut-in'));
  });
