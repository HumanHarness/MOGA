// A reference video opened as a tab: one track of pixels; a stretch and a part of its frame marked good.
// nsh test --target web test/reference.test.tsx (against the demo project: node scripts/studio-seed.ts)
import { open, test } from 'nsh/test';
import { quiet } from './place';

// the Studio in Chinese: on the web target the browser's language would win
const ZH = JSON.stringify({ ui: 'zh-CN' });

const out = (name: string) => `../out/studio-nsh/${name}.png`;

test('mark a part of a reference video', async () => {
  const app = await open('../App.tsx', {
    locale: 'zh-CN',
    width: 1440,
    height: 900,
    colorScheme: 'light',
    network: 'live',
    storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
  });
  await app.waitFor('id:stage', { timeout: 15000 });
  await app.press('id:rail-library');
  // a double click opens a card
  await app.press('label:打开素材 reference');
  await app.press('label:打开素材 reference');
  await app.waitFor('label:视频 reference', { timeout: 10000 });
  await quiet(app);
  await app.clear('id:clock');
  await app.type('id:clock', '12');
  await app.wait(1500);
  await app.drag('id:inspector', { x: 300, y: 160 });
  await app.wait(800);
  await app.screenshot(out('reference-circle'));
  await app.press('id:toolbar-good');
  await app.type('id:toolbar-draft', '@agent 这里卡片进场的节奏可以照着做');
  // Alt+Enter: a note, quoted in the composer (Enter would also send it)
  await app.keyboard.press('alt+enter');
  await app.wait(1500);
  await app.screenshot(out('reference-marked'));
}, 90000);
