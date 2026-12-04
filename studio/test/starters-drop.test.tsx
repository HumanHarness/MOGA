// A starter that needs the person's own files shows a place to drop them; a file let go on the composer comes into the
// project and goes along as a chip, and the place to drop goes away. Headless (dropping files): nsh test
// test/starters-drop.test.tsx, against a freshly seeded demo (node scripts/studio-seed.ts).
import { expect, open, test } from 'nsh/test';

// the Studio in Chinese: on the web target the browser's language would win
const ZH = JSON.stringify({ ui: 'zh-CN' });

/** A file to drop: the studio's own mark. */
const MARK = new URL('../art/moga-mark.svg', import.meta.url).href.replace(/^asset:/, 'file://');

test('a file dropped for a starter is imported and referenced', async () => {
  const app = await open('../App.tsx', {
    locale: 'zh-CN',
    width: 1440,
    height: 900,
    network: 'live',
    platform: 'macos',
    storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off', 'moga.onboarded': '1', 'moga.seen-version': '99.0.0' },
  });
  await app.waitFor('id:composer', { timeout: 20000 });
  if (!app.shows('id:new-chat')) await app.press('id:rail-chat');
  await app.press('id:new-chat');
  await app.waitFor('id:starters-try', { timeout: 10000 });
  await app.press('id:starters-try');
  await app.waitFor('id:starters', { timeout: 5000 });
  await app.press('id:starter-assets');
  await app.waitFor('id:composer-drop-zone', { timeout: 5000 });
  await app.dropFiles('id:composer-area', [MARK]);
  await app.waitFor('id:composer >> label:引用 moga-mark.svg', { timeout: 10000 });
  await app.waitUntil(() => !app.shows('id:composer-drop-zone'), { timeout: 3000 });
  expect(app.texts().some((t) => t.includes('用这些素材做一支短片'))).toBe(true);
}, 60000);
