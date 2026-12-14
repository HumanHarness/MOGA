// The graph view writing (features/graph-view.tsx, docs/decisions/nodes.md TB11), on the web target: a box dragged is
// written once as it is let go (place_nodes, with the places of the boxes laid out so far, so none moves) and stays
// where it was put; a wire drawn from an output to an input that does not take it writes nothing, to one that takes it
// writes one link (the web target cannot hold a drag to look at it midway: what is marked and said meanwhile is
// test/graph-gesture.test.ts's linkAsk); a wire picked
// is cut; a node added from the add row and deleted; a frame drawn around a box, moved with it, renamed and deleted; the
// view zoomed. Pictures land in out/studio-nsh/graph-edit-*.png.
// Against `moga serve --project <a copy of examples/tobs with engine/fixture/source/layers.tsx as compositions/layers.tsx>`
// on its default port (each run leaves the file as it found it; the places it moved stay in graph.json):
// nsh test --target web test/graph-edit.test.tsx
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

for (const colorScheme of ['light', 'dark'] as const)
  test(`the graph view writes: a box moved, wires drawn and cut, nodes added and deleted, frames (${colorScheme})`, async () => {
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

    // a box dragged: drawn under the hand, written once as it is let go, and it stays
    const bar0 = app.layout('id:graph-box-bar')!;
    const places0 = sent(app, 'place_nodes');
    await app.drag('id:graph-node-bar', { x: 260, y: 20 });
    await app.waitUntil(() => sent(app, 'place_nodes') > places0);
    await app.wait(800);
    expect(sent(app, 'place_nodes') - places0).toBe(1);
    const bar1 = app.layout('id:graph-box-bar')!;
    expect(Math.round(bar1.x - bar0.x)).toBe(260);
    expect(Math.round(bar1.y - bar0.y)).toBe(20);

    // a wire drawn from hole's output to bar, a Rect that takes nothing: nothing written when let go, said why
    const writes0 = sent(app, 'write_tsx_nodes');
    let a = centre(app, 'id:graph-link-from-hole');
    let b = centre(app, 'id:graph-node-bar');
    await app.drag('id:graph-link-from-hole', { x: b.x - a.x, y: b.y - a.y });
    await app.wait(600);
    expect(sent(app, 'write_tsx_nodes')).toBe(writes0);
    expect(app.shows('id:graph-link-refused')).toBe(false);

    // spark's output to donut, a Subtract that takes it: one link written as it is let go
    a = centre(app, 'id:graph-link-from-spark');
    b = centre(app, 'id:graph-node-donut');
    await app.drag('id:graph-link-from-spark', { x: b.x - a.x, y: b.y - a.y });
    await app.waitFor('id:graph-wire-spark-donut-in');
    expect(sent(app, 'write_tsx_nodes') - writes0).toBe(1);
    await app.screenshot(out(`graph-edit-link-${colorScheme}`));

    // the wire picked and cut
    const w = centre(app, 'id:graph-wire-spark-donut-in');
    const s = app.layout('id:graph-surface-badge')!;
    await app.press('id:graph-surface-badge', { position: { x: w.x - s.x, y: w.y - s.y } });
    await app.waitFor('id:graph-wire-spark-donut-in-picked');
    await app.press('id:graph-unlink');
    await app.waitUntil(() => !app.shows('id:graph-wire-spark-donut-in') && !app.shows('id:graph-wire-spark-donut-in-picked'));

    // a node added from the add row (picked once written), and deleted
    await app.press('id:graph-add');
    await app.waitFor('id:graph-find-new-Ellipse');
    await app.screenshot(out(`graph-edit-add-${colorScheme}`));
    await app.press('id:graph-find-new-Ellipse');
    await app.waitFor('id:graph-node-ellipse1-picked');
    await app.press('id:graph-delete');
    await app.waitUntil(() => !app.shows('id:graph-box-ellipse1'));

    if (app.shows('id:error-notice-close')) await app.press('id:error-notice-close');
    // a group drawn around the box picked (and picked itself), moved with it by its title chip, sized from its top left
    // corner, renamed, and deleted (the box stays); a press elsewhere unpicks it, and its corners go
    await app.press('id:graph-node-bar');
    await app.press('id:graph-frame-add');
    await app.waitFor('id:graph-frame-section1-picked');
    for (const c of ['nw', 'ne', 'sw', 'se']) expect(app.shows(`id:graph-frame-size-${c}-section1`)).toBe(true);
    const barIn = app.layout('id:graph-box-bar')!;
    await app.drag('id:graph-frame-move-section1', { x: 80, y: 0 });
    await app.waitUntil(() => Math.round(app.layout('id:graph-box-bar')!.x - barIn.x) === 80);
    const fr0 = app.layout('id:graph-frame-section1-picked')!;
    await app.drag('id:graph-frame-size-nw-section1', { x: -30, y: -20 });
    await app.waitUntil(() => Math.round(app.layout('id:graph-frame-section1-picked')!.width - fr0.width) === 30);
    expect(Math.round(app.layout('id:graph-frame-section1-picked')!.x - fr0.x)).toBe(-30);
    expect(Math.round(app.layout('id:graph-box-bar')!.x - barIn.x)).toBe(80);
    await app.clear('id:graph-frame-title-section1');
    await app.type('id:graph-frame-title-section1', '徽章');
    await app.submit('id:graph-frame-title-section1');
    await app.waitUntil(() => app.value('id:graph-frame-title-section1') === '徽章');
    await app.wait(600);
    await app.screenshot(out(`graph-edit-frame-${colorScheme}`));
    await app.press('id:graph-node-ring');
    await app.waitFor('id:graph-frame-section1');
    expect(app.shows('id:graph-frame-size-nw-section1')).toBe(false);
    await app.wait(300);
    await app.screenshot(out(`graph-edit-frame-unpicked-${colorScheme}`));
    await app.press('id:graph-frame-move-section1');
    await app.waitFor('id:graph-frame-section1-picked');
    await app.press('id:graph-frame-remove-section1');
    await app.waitUntil(() => !app.shows('id:graph-frame-section1'));
    expect(app.shows('id:graph-box-bar')).toBe(true);

    // bar put back where it started, by a drag (the next run starts from the same picture)
    const barEnd = app.layout('id:graph-box-bar')!;
    await app.drag('id:graph-node-bar', { x: bar0.x - barEnd.x, y: bar0.y - barEnd.y });
    await app.waitUntil(() => Math.round(app.layout('id:graph-box-bar')!.y) === Math.round(bar0.y));

    // zoomed out and back: the Studio's, never the file's
    const placesZoom = sent(app, 'place_nodes');
    await app.press('id:graph-zoom-out');
    await app.press('id:graph-zoom-out');
    await app.waitUntil(() => app.texts().includes('50%'));
    expect(sent(app, 'place_nodes')).toBe(placesZoom);
    await app.screenshot(out(`graph-edit-zoom-${colorScheme}`));
    await app.press('id:graph-zoom-in');
    await app.press('id:graph-zoom-in');
    await app.waitUntil(() => app.texts().includes('100%'));

    // the composition's graph: a wire from title's dot let go on dots asks parent or matte; parent sends one
    // set_tsx_attr, and the reference is drawn; picked and cut, it is taken away again (the file as it was)
    await app.press('id:graph-crumb-comp');
    await app.waitFor('id:graph-layer-title');
    const attrs0 = sent(app, 'set_tsx_attr');
    a = centre(app, 'id:graph-comp-from-title');
    b = centre(app, 'id:graph-layer-dots');
    await app.drag('id:graph-comp-from-title', { x: b.x - a.x, y: b.y - a.y });
    await app.waitFor('id:graph-comp-choice');
    expect(app.shows('id:graph-comp-set-parent')).toBe(true);
    expect(app.shows('id:graph-comp-set-matte')).toBe(true);
    await app.screenshot(out(`graph-edit-comp-choice-${colorScheme}`));
    await app.press('id:graph-comp-set-parent');
    await app.waitUntil(() => sent(app, 'set_tsx_attr') > attrs0);
    expect(app.shows('id:graph-comp-choice')).toBe(false);
    await app.waitFor('id:graph-ref-title-dots-parent');
    await app.wait(400);
    await app.screenshot(out(`graph-edit-comp-sent-${colorScheme}`));
    const r = centre(app, 'id:graph-ref-title-dots-parent');
    const cs = app.layout('id:graph-surface')!;
    await app.press('id:graph-surface', { position: { x: r.x - cs.x, y: r.y - cs.y } });
    await app.waitFor('id:graph-ref-title-dots-parent-picked');
    await app.press('id:graph-comp-unlink');
    await app.waitUntil(() => !app.shows('id:graph-ref-title-dots-parent') && !app.shows('id:graph-ref-title-dots-parent-picked'));
    expect(sent(app, 'set_tsx_attr') - attrs0).toBe(2);
  });
