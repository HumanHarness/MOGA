// In the library a Shift click picks every row from the last one clicked to it, in the order shown, and ⌘/Ctrl adds or
// takes out one (features/assets-library.ts pressPick), as in Finder and Explorer. Keys are held only headless:
// nsh test test/library-range.test.tsx, against a running `moga serve` (port 8790) on the demo project
// (node scripts/studio-seed.ts).
import { open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });

test('a Shift click in the library picks a range', async () => {
  const app = await open('../App.tsx', {
    locale: 'zh-CN',
    // headless the app believes it is on an iPad unless told: a desktop, with a mouse and keys
    platform: 'macos',
    network: 'live',
    storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off', 'moga.library-view': 'list' },
  });
  await app.waitFor('id:rail-library', { timeout: 30000 });
  await app.press('id:rail-library');
  await app.waitFor('id:item-composition-badge', { timeout: 10000 });
  // 徽章, then Shift on 片尾: 徽章, 片头 and 片尾
  await app.press('id:item-composition-badge');
  await app.keyboard.down('shift');
  await app.press('id:item-composition-outro');
  await app.keyboard.up('shift');
  await app.waitFor('text:选了 3 个', { timeout: 3000 });
  // ⌘/Ctrl takes 片头 out of them
  await app.keyboard.down('mod');
  await app.press('id:item-composition-intro');
  await app.keyboard.up('mod');
  await app.waitFor('text:选了 2 个', { timeout: 3000 });
}, 120000);
