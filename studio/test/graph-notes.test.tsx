// Notes and groups written in the TSX (graph-note.tsx, graph-frame.tsx; graph-view.md "Notes in the graph", "Groups
// in the TSX"), on the web target: a note added about the box picked is a <Note> drawn above it with a dashed line to
// it, its text edited and written, and deleted; a group drawn round the box picked is a <Section> holding it, and moving
// the group moves the box. Pictures land in out/studio-nsh/graph-notes-*.png.
// Against `moga serve --project <a copy of examples/tobs with engine/fixture/source/layers.tsx as compositions/layers.tsx>`
// on its default port (each run leaves the file as it found it; the places it moved stay in graph.json):
// nsh test --target web test/graph-notes.test.tsx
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

/** A picture without the preview's notice over it (this machine has no GPU for the preview). */
async function shot(app: App, name: string) {
  if (app.shows('id:error-notice-close')) await app.press('id:error-notice-close');
  await app.wait(200);
  await app.screenshot(out(name));
}

for (const colorScheme of ['light', 'dark'] as const)
  test(`notes and groups in the TSX (${colorScheme})`, async () => {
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

    if (app.shows('id:error-notice-close')) await app.press('id:error-notice-close');
    await shot(app, `graph-notes-before-${colorScheme}`);
    // a note about donut: a <Note about={[ref("donut")]}> written, picked, drawn above donut
    await app.press('id:graph-node-donut');
    const edits0 = sent(app, 'write_tsx_nodes');
    await app.press('id:graph-note-add');
    await app.waitFor('id:graph-note-note1-picked');
    expect(sent(app, 'write_tsx_nodes') - edits0).toBe(1);
    const note = app.layout('id:graph-note-note1-picked')!;
    const donut = app.layout('id:graph-box-donut')!;
    const apart = note.y + note.height <= donut.y || note.y >= donut.y + donut.height || note.x >= donut.x + donut.width || note.x + note.width <= donut.x;
    expect(apart).toBe(true);
    await app.clear('id:graph-note-field-note1');
    await app.type('id:graph-note-field-note1', 'donut 是中间挖空的圆');
    await app.press('id:graph-node-bar');
    await app.waitUntil(() => app.texts().includes('donut 是中间挖空的圆'));
    expect(sent(app, 'write_tsx_nodes') - edits0).toBe(2);

    // linked to hole too, by a line from the note's dot let go on hole; then unlinked from hole by its chip's ×
    const dot = app.layout('id:graph-note-bind-note1')!;
    const hole = app.layout('id:graph-box-hole')!;
    await app.drag('id:graph-note-bind-note1', { x: hole.x + hole.width / 2 - (dot.x + dot.width / 2), y: hole.y + 20 - (dot.y + dot.height / 2) });
    await app.waitUntil(() => sent(app, 'write_tsx_nodes') - edits0 === 3);
    await app.waitFor('id:graph-note-about-note1-hole');
    expect(app.shows('id:graph-note-about-note1-donut')).toBe(true);
    await shot(app, `graph-notes-about-${colorScheme}`);
    await app.press('id:graph-note-unbind-note1-hole');
    await app.waitUntil(() => !app.shows('id:graph-note-about-note1-hole'));
    expect(sent(app, 'write_tsx_nodes') - edits0).toBe(4);

    // a group round bar: a <Section of={[ref("bar")]}>; held by its chip and moved, bar goes with it
    await app.press('id:graph-frame-add');
    await app.waitFor('id:graph-frame-section1-picked');
    expect(sent(app, 'write_tsx_nodes') - edits0).toBe(5);
    const bar0 = app.layout('id:graph-box-bar')!;
    await app.drag('id:graph-frame-move-section1', { x: 60, y: 30 });
    await app.waitUntil(() => Math.round(app.layout('id:graph-box-bar')!.x - bar0.x) === 60);
    await app.wait(400);
    await shot(app, `graph-notes-after-${colorScheme}`);

    // both deleted: the file is as it was (bar put back)
    await app.press('id:graph-frame-remove-section1');
    await app.waitUntil(() => !app.shows('id:graph-frame-section1'));
    // nothing picked (a press on empty background), so F fits everything, the note too
    const sf = app.layout('id:graph-surface-badge')!;
    await app.press('id:graph-surface-badge', { position: { x: sf.width - 24, y: sf.height - 24 } });
    await app.press('id:graph-fit');
    await app.wait(300);
    await app.press('id:graph-note-note1');
    await app.waitFor('id:graph-note-note1-picked');
    await app.press('id:graph-note-remove-note1');
    await app.waitUntil(() => !app.shows('id:graph-note-note1'));
    const barEnd = app.layout('id:graph-box-bar')!;
    await app.drag('id:graph-node-bar', { x: bar0.x - barEnd.x, y: bar0.y - barEnd.y });
    await app.waitUntil(() => Math.abs(app.layout('id:graph-box-bar')!.x - bar0.x) <= 1.5);
  });
