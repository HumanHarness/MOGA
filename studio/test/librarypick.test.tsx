// Several library rows at once: ⌘/Ctrl click adds a row to what is picked (Shift picks a range: pick-mode.test.tsx), and the bar over the list cites them
// all in the conversation or moves them into a folder together. Holding keys needs the headless host:
// nsh test test/librarypick.test.tsx (no --target), against a freshly seeded demo.
import { expect, open, test } from 'nsh/test';

// the Studio in Chinese: on the web target the browser's language would win
const ZH = JSON.stringify({ ui: 'zh-CN' });

test('pick several library rows', async () => {
  const app = await open('../App.tsx', {
    locale: 'zh-CN',
    width: 1440,
    height: 900,
    network: 'live',
    storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off', 'moga.library-view': 'list' },
  });
  await app.waitFor('id:stage-ready', { timeout: 20000 });
  await app.press('id:rail-library');
  await app.waitFor('id:item-composition-teaser', { timeout: 5000 });
  await app.press('id:item-composition-teaser');
  // one picked: its own move button, no bar
  expect(app.shows('id:move-composition-teaser')).toBe(true);
  expect(app.shows('id:picked-bar')).toBe(false);
  await app.keyboard.down('mod');
  await app.press('id:item-asset-botCard');
  await app.keyboard.up('mod');
  await app.waitFor('text:选了 2 个', { timeout: 3000 });
  expect(app.shows('id:move-composition-teaser')).toBe(false);
  // cite both: they wait in the composer as references
  await app.press('id:picked-cite');
  await app.press('id:rail-chat');
  await app.waitFor('id:draft-chips >> text:botCard', { timeout: 5000 });
  expect(app.shows('id:draft-chips >> text:Tobs teaser') || app.shows('id:draft-chips >> text:teaser')).toBe(true);
  // a plain click picks one again
  await app.press('id:rail-library');
  await app.press('id:item-asset-botCard');
  await app.waitUntil(() => !app.shows('id:picked-bar'), { timeout: 3000 });
}, 90000);
