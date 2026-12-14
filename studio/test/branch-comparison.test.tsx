// A disposable TSX project with branches A through D, each changing the one open composition.
// Confirming writes, so this journey stops at Cancel. Run with the desktop server and engine Wasm build.
import { expect, open, test } from 'nsh/test';

test('compare four local branches in pick order and cancel applying the second one', async () => {
  const app = await open('../App.tsx', {
    locale: 'zh-CN',
    width: 1500,
    height: 920,
    colorScheme: 'dark',
    network: 'live',
    storage: { 'moga.ask-analytics': 'off', 'moga.settings': JSON.stringify({ ui: 'zh-CN' }), 'moga.launcher': 'off' },
  });
  const shot = (name: string) => app.screenshot(`../out/studio-nsh/branches-${name}.png`);
  await app.waitFor('id:history-open', { timeout: 30000 });
  await app.press('id:history-open');
  await app.waitFor('id:branch-pick', { timeout: 10000 });
  await app.press('id:branch-pick');
  await app.waitFor('id:branch-pick-3');
  for (const i of [2, 0, 1, 3]) await app.press(`id:branch-pick-${i}`);
  await shot('pick');
  await app.press('id:branch-open');
  await app.waitFor('id:stage-grid-3', { timeout: 15000 });
  await app.waitFor('id:grid-clock-3');
  await app.waitUntil(() => app.texts().filter((s) => s === '0:00.0').length >= 4, { timeout: 40000 });
  const names = app.texts().filter((s) => /^[ABCD] · /.test(s));
  expect(names.map((s) => s.split(' · ')[0])).toEqual(['C', 'A', 'B', 'D']);
  await app.wait(800);
  await shot('grid');
  await app.press('id:grid-focus-1');
  await app.press('id:branch-use');
  await app.waitFor('id:branch-dialog');
  expect(app.shows('text:B · 选用工程分支「A」？')).toBe(true);
  await shot('confirm');
  await app.press('id:branch-cancel');
  await app.waitUntil(() => !app.shows('id:branch-dialog'));
  expect(app.shows('id:version-grid')).toBe(true);
}, 150000);
