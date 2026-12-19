// 引用 on nodes picked together in the graph (Shift adds one) quotes them all in their layer; holding a key runs headless (features/feedback.ts quoteSelection): the composer's
// chip says layer › node, and the agent reads the node with its own lines on the layer it cites (agent/tsx-pointed.ts,
// test/chat-tsx.test.ts). In compositions/layers.tsx's `title`, its shadow. Pictures land in
// out/studio-nsh/node-quote-many-*.png. Against `moga serve --project <a copy of examples/tobs with
// engine/fixture/source/layers.tsx as compositions/layers.tsx>` on its default port: nsh test test/node-quote-many.test.tsx
import { open, test } from 'nsh/test';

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
  test(`引用 on nodes picked together quotes them all (${colorScheme})`, async () => {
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
    await app.waitFor('id:graph-box-title-shadow');
    await app.press('id:graph-node-title-shadow');
    await app.keyboard.down('shift');
    await app.press('id:graph-node-title-glow');
    await app.keyboard.up('shift');
    await app.waitFor('id:pick-quote', { timeout: 5000 });
    await app.press('id:pick-quote');
    await app.waitUntil(() => app.texts().some((x) => x.startsWith('title › title-shadow、title-glow')), { timeout: 5000 });
    await app.screenshot(out(`node-quote-many-${colorScheme}`));
  });
