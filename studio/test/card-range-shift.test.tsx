// The selection toolbar's range slider: held with Shift, a handle moves by whole seconds (keys held down run headless only).
// nsh test test/card-range-shift.test.tsx (headless), against a freshly seeded demo (node scripts/studio-seed.ts).
import { open, test } from 'nsh/test';

// the Studio in Chinese: on the web target the browser's language would win
const ZH = JSON.stringify({ ui: 'zh-CN' });

test('held with Shift, an end moves by whole seconds', async () => {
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
  await app.type('id:clock', '6.2');
  await app.submit('id:clock');
  await app.keyboard.press('m');
  await app.waitFor('id:toolbar-range', { timeout: 5000 });
  await app.hover('id:toolbar-grip');
  await app.waitFor('id:selection-toolbar-more', { timeout: 3000 });
  const span = () => app.texts().find((t) => /^\d+\.\d\d( – \d+\.\d\d)? s$/.test(t)) ?? '';
  // held with Shift, an end moves by whole seconds
  await app.keyboard.down('Shift');
  await app.drag('id:toolbar-range-to', { x: 50 });
  await app.keyboard.up('Shift');
  await app.waitUntil(() => /– \d+\.00 s$/.test(span()), { timeout: 3000 });
}, 60000);
