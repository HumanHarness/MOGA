// 引用 on a node picked in the graph (or several picked together) quotes them in their layer (features/feedback.ts quoteSelection): the composer's
// chip says layer › node, and the agent reads the node with its own lines on the layer it cites (agent/tsx-pointed.ts,
// test/chat-tsx.test.ts). In compositions/layers.tsx's `title`, its shadow. Pictures land in
// out/studio-nsh/node-quote-*.png. Against `moga serve --project <a copy of examples/tobs with
// engine/fixture/source/layers.tsx as compositions/layers.tsx>` on its default port: nsh test --target web test/node-quote.test.tsx
import { open, test } from 'nsh/test';
// MOGA's own keys on track compositions, which these steps press (剪映's are the default)
const MOGA_KEYS = JSON.stringify({ tracks: 'moga' });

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
  test(`引用 on a node quotes the node in its layer (${colorScheme})`, async () => {
    const app = await open('./tsx-nodes-entry.tsx', {
      locale: 'zh-CN',
      width: 1600,
      height: 1100,
      colorScheme,
      network: 'live',
      storage: {
        'moga.keys.presets': MOGA_KEYS,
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
    await app.waitFor('id:pick-quote', { timeout: 5000 });
    await app.press('id:pick-quote');
    await app.waitUntil(() => app.texts().some((x) => x.startsWith('title › title-shadow')), { timeout: 5000 });
    await app.screenshot(out(`node-quote-${colorScheme}`));

    // the graph is not on the clock: a node's quote is at the playhead wherever it is then, not where it was picked
    const go = async (t: string) => {
      await app.clear('id:clock');
      await app.type('id:clock', t);
      await app.keyboard.press('enter');
    };
    await go('1');
    await app.press('id:pick-quote');
    await app.waitUntil(() => app.texts().some((x) => x === 'title › title-shadow · 0:01'), { timeout: 5000 });
    // I and O give it a stretch, and the node stays picked
    await app.keyboard.press('i');
    await go('2');
    await app.keyboard.press('o');
    await app.waitFor('id:pick-quote', { timeout: 5000 });
    await app.press('id:pick-quote');
    await app.waitUntil(() => app.texts().some((x) => x.startsWith('title › title-shadow · 0:01') && x.includes('–')), { timeout: 5000 });
    await app.screenshot(out(`node-quote-range-${colorScheme}`));

    // nodes picked together, by a box drawn from the middle of the graph's background to the glow, over it and the shadow: the quote is
    // about both (Shift on a press adds one too; the web target cannot hold a key)
    const sf = app.layout('id:graph-surface-title')!;
    const glow = app.layout('id:graph-box-title-glow')!;
    const from = { x: sf.x + sf.width / 2, y: sf.y + sf.height / 2 };
    await app.drag('id:graph-surface-title', { x: glow.x + glow.width / 2 - from.x, y: glow.y + glow.height / 2 - from.y });
    await app.waitFor('id:graph-node-title-glow-picked', { timeout: 3000 });
    await app.waitFor('id:pick-quote', { timeout: 5000 });
    await app.press('id:pick-quote');
    await app.waitUntil(() => app.texts().some((x) => /^title › title-(shadow|glow)、title-(shadow|glow)/.test(x)), { timeout: 5000 });
    await app.screenshot(out(`node-quote-many-${colorScheme}`));
  });
