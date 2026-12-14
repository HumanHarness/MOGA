// The composition's own notes and sections in its graph (features/graph-comp-extras.tsx, issue 1252), on the web
// target: a note written straight in the composition, its text edited, bound to a layer by its dot and unbound by its
// chip's ×; a section drawn round the layers its dot takes in, renamed; both deleted, the file as it was. Pictures land
// in out/studio-nsh/graph-comp-notes-*.png. Against `moga serve --project <a copy of examples/tobs with
// engine/fixture/source/layers.tsx as compositions/layers.tsx>` on its default port:
// nsh test --target web test/graph-comp-notes.test.tsx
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
  test(`the composition's own notes and sections in its graph (${colorScheme})`, async () => {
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
    await app.waitFor('id:graph-layer-title');
    const w0 = sent(app, 'write_tsx_nodes');
    await shot(app, `graph-comp-notes-before-${colorScheme}`);

    // a note straight in the composition: added, its text written, bound to title by its dot, unbound by the chip's ×
    await app.press('id:graph-comp-note-add');
    await app.waitFor('id:graph-note-note1-picked');
    expect(sent(app, 'write_tsx_nodes') - w0).toBe(1);
    await app.clear('id:graph-note-field-note1');
    await app.type('id:graph-note-field-note1', '标题层压在最上面');
    const sf = app.layout('id:graph-surface')!;
    await app.press('id:graph-surface', { position: { x: sf.width - 24, y: sf.height - 24 } });
    await app.waitUntil(() => app.texts().includes('标题层压在最上面'));
    expect(sent(app, 'write_tsx_nodes') - w0).toBe(2);
    const dot = centre(app, 'id:graph-note-bind-note1');
    const title = centre(app, 'id:graph-layer-title');
    await app.drag('id:graph-note-bind-note1', { x: title.x - dot.x, y: title.y - dot.y });
    await app.waitFor('id:graph-note-about-note1-title');
    expect(sent(app, 'write_tsx_nodes') - w0).toBe(3);

    // a section: added holding nothing, then title and badge taken in by its dot; renamed
    await app.press('id:graph-comp-section-add');
    await app.waitFor('id:graph-comp-section-section1-picked');
    expect(sent(app, 'write_tsx_nodes') - w0).toBe(4);
    for (const l of ['title', 'badge']) {
      const d = centre(app, 'id:graph-comp-section-bind-section1');
      const t = centre(app, `id:graph-layer-${l}`);
      await app.drag('id:graph-comp-section-bind-section1', { x: t.x - d.x, y: t.y - d.y });
      await app.wait(300);
    }
    await app.waitUntil(() => sent(app, 'write_tsx_nodes') - w0 === 6);
    // drawn round both layers
    const sec = app.layout('id:graph-comp-section-section1-picked')!;
    for (const l of ['title', 'badge']) {
      const b = app.layout(`id:graph-layer-${l}`)!;
      expect(b.x >= sec.x && b.x + b.width <= sec.x + sec.width && b.y >= sec.y && b.y + b.height <= sec.y + sec.height).toBe(true);
    }
    await app.clear('id:graph-comp-section-title-section1');
    await app.type('id:graph-comp-section-title-section1', '主体');
    await app.submit('id:graph-comp-section-title-section1');
    await app.waitUntil(() => sent(app, 'write_tsx_nodes') - w0 === 7);
    await app.press('id:graph-note-note1');
    await app.waitFor('id:graph-note-note1-picked');
    await shot(app, `graph-comp-notes-after-${colorScheme}`);

    // both deleted: the file is as it was
    await app.press('id:graph-note-unbind-note1-title');
    await app.waitUntil(() => !app.shows('id:graph-note-about-note1-title'));
    await app.press('id:graph-note-remove-note1');
    await app.waitUntil(() => !app.shows('id:graph-note-note1'));
    await app.press('id:graph-comp-section-chip-section1');
    await app.press('id:graph-comp-section-remove-section1');
    await app.waitUntil(() => !app.shows('id:graph-comp-section-section1') && !app.shows('id:graph-comp-section-section1-picked'));
    expect(sent(app, 'write_tsx_nodes') - w0).toBe(10);
  });
