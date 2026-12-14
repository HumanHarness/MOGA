// Fresh Studio window on a disposable project containing just one TSX composition with four versions.
// See verify-moga/features/version-grid.md. The history button must work before any chat or preview refresh.
import { expect, open, test } from 'nsh/test';

test('the first press on History offers four saved versions on a TSX tab', async () => {
  const app = await open('../App.tsx', {
    locale: 'zh-CN',
    width: 1500,
    height: 920,
    colorScheme: 'dark',
    network: 'live',
    storage: { 'moga.ask-analytics': 'off', 'moga.settings': JSON.stringify({ ui: 'zh-CN' }), 'moga.launcher': 'off' },
  });
  await app.waitFor('id:history-open', { timeout: 30000 });
  await app.press('id:history-open');
  await app.waitFor('id:grid-pick', { timeout: 10000 });
  await app.press('id:grid-pick');
  await app.waitFor('id:grid-pick-3');
  for (const i of [3, 2, 1, 0]) await app.press('id:grid-pick-' + i);
  await app.press('id:grid-open');
  await app.waitFor('id:stage-grid-3', { timeout: 15000 });
  await app.waitFor('id:grid-progress', { timeout: 30000 });
  await app.press('id:diff-close');
  await app.press('id:history-open');
  await app.waitFor('id:grid-pick');
  expect(app.shows('id:grid-list')).toBe(false);
}, 100000);
