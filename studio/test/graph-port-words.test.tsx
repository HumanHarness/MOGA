// A port says in plain words what it takes or gives when a hand rests on it (features/graph-ports.tsx): in
// compositions/layers.tsx's `title`, the glow's in says it works on a picture, and the shadow's output says to drag a
// wire to the next step's in. Pictures land in out/studio-nsh/graph-port-words-*.png.
// Against `moga serve --project <a copy of examples/tobs with engine/fixture/source/layers.tsx as compositions/layers.tsx>`
// on its default port: nsh test --target web test/graph-port-words.test.tsx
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
  test(`a port says what it takes and gives (${colorScheme})`, async () => {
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
    await app.waitFor('id:graph-in-title-glow-in-hint');

    await app.hover('id:graph-in-title-glow-in-hint');
    await app.waitUntil(() => app.texts().some((t: string) => t.includes('in：这一步要处理的画面')), { timeout: 3000 });
    await app.screenshot(out(`graph-port-words-in-${colorScheme}`));

    await app.hover('id:graph-link-from-title-shadow');
    await app.waitUntil(() => app.texts().some((t: string) => t.includes('输出画面。从这里拖出一条线')), { timeout: 3000 });
    await app.screenshot(out(`graph-port-words-out-${colorScheme}`));
  });
