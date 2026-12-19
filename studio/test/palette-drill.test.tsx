// @ goes down into a layer (features/palette-drill.tsx): in the words of a 批注, @ opens the palette to pick; → on the
// `title` layer of compositions/layers.tsx lists its nodes, → on its glow lists the glow's values, ← goes back up, and
// a node picked goes in as a chip whose mention names it (element:layers/title#node/title-glow), sent with the note.
// Pictures land in out/studio-nsh/palette-drill-*.png.
// Against `moga serve --project <a copy of examples/tobs with engine/fixture/source/layers.tsx as compositions/layers.tsx>`
// on its default port: nsh test --target web test/palette-drill.test.tsx
import { expect, open, test } from 'nsh/test';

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

for (const colorScheme of ['light', 'dark'] as const)
  test(`@ opens a layer's nodes and a node's values with the arrows (${colorScheme})`, async () => {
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
        'moga.palette-view': 'list',
        'moga.tabs': JSON.stringify({ width: 300 }),
        'moga.layout.v2': LAYOUT,
      },
    });
    await app.waitFor('id:rail-chat', { timeout: 60000 });
    await app.keyboard.press('f6');
    await app.waitFor('id:tsx-phase-ready', { timeout: 20000 });
    if (app.shows('id:error-notice-close')) await app.press('id:error-notice-close');
    // a 批注 on what the preview shows, and @ in its words
    await app.keyboard.press('c');
    await app.waitFor('id:toolbar-draft', { timeout: 5000 });
    await app.type('id:toolbar-draft', '@');
    await app.waitFor('id:palette-input', { timeout: 5000 });
    await app.type('id:palette-input', 'title');
    await app.wait(1500);
    await app.waitFor('id:palette-row-now:element:layers#title', { timeout: 5000 });
    await app.waitUntil(() => app.texts().some((t: string) => t.includes('→ 展开节点')), { timeout: 3000 });
    await app.screenshot(out(`palette-drill-layers-${colorScheme}`));

    // → on the layer (the highlighted card): its nodes
    for (let i = 0; i < 8 && !app.shows('id:palette-drill'); i++) {
      await app.keyboard.press('down');
      await app.keyboard.press('right');
    }
    await app.waitFor('id:palette-drill', { timeout: 3000 });
    await app.waitFor('id:palette-row-node:layers/title/title-glow');
    expect(app.shows('id:palette-row-node:layers/title/plate')).toBe(true);
    await app.screenshot(out(`palette-drill-nodes-${colorScheme}`));

    // → on the glow: its values; ← back to the nodes
    await app.type('id:palette-input', 'glow');
    await app.keyboard.press('down');
    await app.keyboard.press('right');
    await app.waitFor('id:palette-row-node:layers/title/title-glow/radius', { timeout: 3000 });
    await app.screenshot(out(`palette-drill-values-${colorScheme}`));
    await app.keyboard.press('left');
    await app.waitFor('id:palette-row-node:layers/title/title-glow', { timeout: 3000 });

    // the glow picked: a chip in the words, its mention sent with the note
    await app.type('id:palette-input', 'glow');
    await app.keyboard.press('enter');
    await app.waitUntil(() => !app.shows('id:palette-input'), { timeout: 3000 });
    await app.type('id:toolbar-draft', '这里太亮');
    const before = app.requests().filter((r) => r.url.includes('/api/ops/add_note')).length;
    await app.press('id:toolbar-send');
    await app.waitUntil(() => app.requests().filter((r) => r.url.includes('/api/ops/add_note')).length > before, { timeout: 5000 });
    const body = JSON.parse(
      String(
        app
          .requests()
          .filter((r) => r.url.includes('/api/ops/add_note'))
          .at(-1)!.body,
      ),
    );
    expect(body.mentions).toEqual(['element:layers/title#node/title-glow']);
  });
