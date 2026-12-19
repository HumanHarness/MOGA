// A node picked in the graph view is a pick like an element on the frame (features/node-pick.ts,
// docs/decisions/feedback.md#pick-toolbar): the pick toolbar shows with 批注 and 引用 (not the layer's own hide, focus,
// crop or 调整), 批注 opens the same words with the node's path (layer › node) as what they are about, and what is sent
// is one add_note whose targets are the layer and then the node. In compositions/layers.tsx's `title`, its glow.
// Pictures land in out/studio-nsh/graph-node-note-*.png.
// Against `moga serve --project <a copy of examples/tobs with engine/fixture/source/layers.tsx as compositions/layers.tsx>`
// on its default port: nsh test --target web test/graph-node-note.test.tsx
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
  test(`a node picked in the graph takes a 批注 about it (${colorScheme})`, async () => {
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

    // pressed: the shared pick toolbar, with what a node takes (批注, 引用) and not its layer's own actions
    await app.press('id:graph-node-title-glow');
    await app.waitFor('id:pick-toolbar', { timeout: 5000 });
    expect(app.shows('id:pick-comment')).toBe(true);
    expect(app.shows('id:pick-quote')).toBe(true);
    expect(app.shows('id:pick-focus')).toBe(false);
    await app.screenshot(out(`graph-node-note-pick-${colorScheme}`));

    // 批注: the same words, about the layer › the node
    await app.press('id:pick-comment');
    await app.waitFor('id:selection-toolbar', { timeout: 5000 });
    await app.waitFor('id:level-node', { timeout: 5000 });
    expect(app.texts('id:level-node').join(' ')).toContain('title-glow');
    expect(app.shows('id:toolbar-focus')).toBe(false);
    const text = `光太散 ${colorScheme}`;
    await app.type('id:toolbar-draft', text);
    await app.screenshot(out(`graph-node-note-words-${colorScheme}`));
    const notes0 = sent(app, 'add_note');
    await app.press('id:toolbar-send');
    await app.waitUntil(() => sent(app, 'add_note') > notes0, { timeout: 5000 });

    // one add_note about the layer, and the node in it
    const body =
      app
        .requests()
        .filter((r) => r.url.includes('/api/ops/add_note'))
        .at(-1)?.body ?? '';
    expect(JSON.parse(String(body))).toMatchObject({ composition: 'layers', element: 'title', node: 'title-glow', text });
    await app.wait(400);
    await app.screenshot(out(`graph-node-note-sent-${colorScheme}`));
  });
