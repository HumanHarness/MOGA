// The selection toolbar's time chips: held with Shift, a drag moves an end ten frames a step (keys held down run
// headless only). nsh test test/card-range-shift.test.tsx (headless), against a freshly seeded demo (node scripts/studio-seed.ts).
import { expect, open, test } from 'nsh/test';

import { openWords } from './words';
// the Studio in Chinese: on the web target the browser's language would win
const ZH = JSON.stringify({ ui: 'zh-CN' });

test('held with Shift, an end moves ten frames a step', async () => {
  const app = await open('../App.tsx', {
    width: 1440,
    height: 900,
    network: 'live',
    platform: 'macos',
    locale: 'zh-CN',
    storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
  });
  // headless draws no stage (it is a web view): the clock is enough to work the toolbar
  await app.waitFor('id:clock', { timeout: 20000 });
  await app.clear('id:clock');
  await app.type('id:clock', '2');
  await app.submit('id:clock');
  await app.keyboard.press('c');
  await openWords(app);
  await app.waitFor('id:toolbar-range-from', { timeout: 5000 });
  const times = () =>
    app
      .texts()
      .filter((t) => /^\d+\.\d\d s$/.test(t))
      .map((t) => +t.slice(0, -2));
  await app.press('id:toolbar-range-add-end');
  await app.waitUntil(() => times().length === 2, { timeout: 3000 });
  const to = times()[1]!;
  // 6 points are two steps: held with Shift, twenty frames
  await app.keyboard.down('Shift');
  await app.drag('id:toolbar-range-to', { x: 6 });
  await app.keyboard.up('Shift');
  await app.waitUntil(() => times()[1]! > to, { timeout: 3000 });
  expect(times()[1]! - to > 0.5).toBe(true);
}, 60000);
