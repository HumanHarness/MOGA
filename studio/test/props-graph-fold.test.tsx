// The node graph is the properties panel's other state (issue 1394): a layout saved with the old node graph panel opens
// with the properties panel where it was, showing the graph; the header's switch goes to the rows and back, and the
// state is kept on this device (`moga.tabs` view). nsh test --target web test/props-graph-fold.test.tsx
import { expect, open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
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
          { t: 'stack', id: 'low', tabs: ['graph'] },
        ],
      },
    ],
  },
  fronts: { low: 'graph' },
  sizes: {},
  homes: {},
  floating: [],
});

test('a layout with the old node graph panel shows the properties panel on its graph', async () => {
  const storage = { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off', 'moga.layout.v2': LAYOUT };
  const app = await open('../App.tsx', { locale: 'zh-CN', width: 1180, height: 820, network: 'live', storage });
  await app.waitFor('id:panel-properties', { timeout: 20000 });
  await app.waitFor('id:graph-pane');
  // one switch on the rail for the two
  expect(app.shows('id:rail-properties')).toBe(true);
  expect(app.shows('id:rail-graph')).toBe(false);
  await app.press('id:props-view-props');
  await app.waitFor('id:tsx-props-in-column');
  const view = (JSON.parse(app.storage()['moga.tabs'] ?? '{}') as { view?: string }).view;
  expect(view).toBe('props');
}, 90000);
