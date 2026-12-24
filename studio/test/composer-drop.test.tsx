// Files dropped on the composer come into the project and go along with the message as chips; Enter on the @ list
// takes the highlighted row. Headless (dropping files and the desktop's keys): nsh test test/composer-drop.test.tsx,
// against a freshly seeded demo (node scripts/studio-seed.ts).
import { test } from 'nsh/test';
import { open } from './studio';

// the Studio in Chinese: on the web target the browser's language would win
const ZH = JSON.stringify({ ui: 'zh-CN' });

const chips = 'id:composer >> id:draft-chip';
/** A file to drop: the studio's own mark. */
const MARK = new URL('../art/moga-mark.svg', import.meta.url).href.replace(/^asset:/, 'file://');

test('a file dropped on the composer is imported and referenced', async () => {
  const app = await open('../App.tsx', {
    locale: 'zh-CN',
    width: 1440,
    height: 900,
    storage: { 'moga.settings': ZH },
  });
  // the project's last conversation is there, so its feedback, which the @ list below offers, is read or about to be
  await app.waitFor('id:messages', { timeout: 20000 });
  await app.dropFiles('id:composer-area', [MARK]);
  await app.waitUntil(() => app.count(chips) === 1, { timeout: 10000 });
  await app.waitFor('label:引用 moga-mark.svg', { timeout: 3000 });
  // the @ list: Enter takes the highlighted row, in place of the typed @query
  await app.type('id:composer', '和 @cta');
  await app.waitFor('id:suggestions', { timeout: 5000 });
  await app.keyboard.press('Enter');
  await app.waitUntil(() => app.count(chips) === 2 && !app.shows('id:suggestions'), { timeout: 3000 });
}, 60000);
