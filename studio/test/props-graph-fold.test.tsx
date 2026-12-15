// Preserve independent graph panels in saved layouts.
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

test('a saved graph stays independent of Properties', async () => {
  const storage = { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off', 'moga.layout.v2': LAYOUT };
  const app = await open('../App.tsx', { locale: 'zh-CN', width: 1180, height: 820, network: 'live', storage });
  await app.waitFor('id:panel-graph', { timeout: 20000 });
  await app.waitFor('id:graph-pane');
  expect(app.shows('id:panel-properties')).toBe(false);
  await app.press('id:rail-properties');
  await app.waitFor('id:tsx-props');
  expect(app.shows('id:graph-pane')).toBe(true);
}, 90000);
