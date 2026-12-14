// The node search over a layer's graph (features/graph-search.tsx, graph-find.ts), on the web target: a wire let go on
// the background opens it there with only what takes that output, a kind chosen is written taking it and put where the
// wire was let go; the + button and Shift+A open it with every kind and the nodes to go to, narrowed by words and the
// type and new/already-there chips. Pictures land in out/studio-nsh/graph-find-*.png. Against `moga serve --project <a
// copy of examples/tobs with engine/fixture/source/layers.tsx as compositions/layers.tsx>` on its default port:
// nsh test --target web test/graph-find.test.tsx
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
/** Whether the search shows row `key`, highlighted or not. */
const row = (app: App, key: string) => app.shows(`id:graph-find-${key}`) || app.shows(`id:graph-find-${key}-hi`);
/** A picture without the preview's notice over it (this machine has no GPU for the preview). */
async function shot(app: App, name: string) {
  if (app.shows('id:error-notice-close')) await app.press('id:error-notice-close');
  await app.wait(200);
  await app.screenshot(out(name));
}

for (const colorScheme of ['light', 'dark'] as const)
  test(`the node search: from a wire let go on the background, the + button and Shift+A (${colorScheme})`, async () => {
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
    await shot(app, `graph-find-before-${colorScheme}`);

    // a wire from spark's output let go on the background: the search opens there, listing only what takes spark
    const s = app.layout('id:graph-surface-badge')!;
    const a = centre(app, 'id:graph-link-from-spark');
    const drop = { x: s.x + s.width - 380, y: s.y + s.height - 120 };
    await app.drag('id:graph-link-from-spark', { x: drop.x - a.x, y: drop.y - a.y });
    await app.waitFor('id:graph-find');
    expect(app.shows('id:graph-find-from')).toBe(true);
    expect(row(app, 'new-Repeat')).toBe(true);
    expect(row(app, 'new-Rect')).toBe(false);
    expect(row(app, 'wire-donut-in')).toBe(true);
    await shot(app, `graph-find-wire-${colorScheme}`);

    // narrowed by words, then by a chip: Repeat, chosen with Enter, is written taking spark and put where the wire was let go
    await app.type('id:graph-find-field', 'rep');
    await app.waitFor('id:graph-find-new-Repeat-hi');
    const adds = sent(app, 'write_tsx_nodes');
    const places = sent(app, 'place_nodes');
    await app.keyboard.press('enter');
    await app.waitFor('id:graph-node-repeat1-picked');
    await app.waitUntil(() => sent(app, 'place_nodes') > places);
    expect(sent(app, 'write_tsx_nodes') - adds).toBe(1);
    expect(app.shows('id:graph-find')).toBe(false);
    await app.waitFor('id:graph-wire-spark-repeat1-in');
    const r = app.layout('id:graph-box-repeat1')!;
    expect(Math.abs(r.x - drop.x)).toBeLessThan(4);
    await shot(app, `graph-find-added-${colorScheme}`);

    // the + button: every kind, and the nodes to go to; the 新建 chip leaves the new ones; Union needs an input first
    await app.press('id:graph-crumb-comp');
    await app.press('id:tsx-layer-badge');
    await app.waitFor('id:graph-box-donut');
    await app.press('id:graph-add');
    await app.waitFor('id:graph-find');
    expect(row(app, 'node-donut')).toBe(true);
    await app.press('id:graph-find-chip-new');
    await app.waitUntil(() => !row(app, 'node-donut'));
    expect(row(app, 'new-Union')).toBe(true);
    await app.press('id:graph-find-chip-Pixel');
    await app.waitFor('id:graph-find-none');
    await app.press('id:graph-find-chip-Pixel');
    await app.press('id:graph-find-chip-new');
    await app.press('id:graph-find-chip-here');
    await app.press('id:graph-find-chip-Pixel');
    await app.waitUntil(() => row(app, 'node-badge-draw'));
    await shot(app, `graph-find-chips-${colorScheme}`);
    await app.keyboard.press('escape');
    await app.waitUntil(() => !app.shows('id:graph-find'));

    // Shift+A over the graph opens it too; a node chosen there is picked
    await app.hover('id:graph-surface-badge');
    await app.keyboard.press('shift+a');
    await app.waitFor('id:graph-find');
    await app.type('id:graph-find-field', 'hole');
    await app.press('id:graph-find-node-hole-hi');
    await app.waitFor('id:graph-node-hole-picked');

    // a right click on the background opens it at that point
    await app.rightClick('id:graph-surface-badge');
    await app.waitFor('id:graph-find');
    expect(app.shows('id:graph-find-from')).toBe(false);
    await app.keyboard.press('escape');
    await app.waitUntil(() => !app.shows('id:graph-find'));

    // the file as it was: repeat1 deleted
    await app.press('id:graph-node-repeat1');
    await app.press('id:graph-delete');
    await app.waitUntil(() => !app.shows('id:graph-box-repeat1'));
  });
