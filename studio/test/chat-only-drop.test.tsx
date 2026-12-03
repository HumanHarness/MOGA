// The chat-only layout's ways in: a file dropped anywhere on the conversation (its list too, not only the composer)
// comes into the project's library and goes along as a chip; on the start screen, files dropped on 让 AI 做 are held
// as chips until the project they go into is made. Headless (dropping files): nsh test test/chat-only-drop.test.tsx,
// against a freshly seeded demo (node scripts/studio-seed.ts, on 8790).
import { open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
/** A file to drop: the studio's own mark. */
const MARK = new URL('../art/moga-mark.svg', import.meta.url).href.replace(/^asset:/, 'file://');

test('a file dropped on the conversation, away from the composer, is imported and referenced', async () => {
  const app = await open('../App.tsx', {
    locale: 'zh-CN',
    width: 1440,
    height: 900,
    network: 'live',
    platform: 'macos',
    storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
  });
  await app.waitFor('id:chat-pane', { timeout: 20000 });
  await app.dropFiles('id:messages', [MARK]);
  await app.waitUntil(() => app.count('id:composer >> id:draft-chip') === 1, { timeout: 10000 });
  await app.waitFor('label:引用 moga-mark.svg', { timeout: 3000 });
}, 60000);

test('files dropped on the start screen wait there for the new project', async () => {
  const app = await open('../App.tsx', {
    locale: 'zh-CN',
    width: 1440,
    height: 900,
    network: 'live',
    platform: 'macos',
    storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.onboarded': '1', 'moga.seen-version': '9.9.9' },
  });
  await app.waitFor('id:launch-look', { timeout: 20000 });
  await app.press('id:preset-chat');
  await app.press('id:launch-look-done');
  await app.waitUntil(() => !app.shows('id:launch-look'), { timeout: 3000 });
  await app.press('id:launch-ai');
  await app.waitFor('id:launch-ask', { timeout: 5000 });
  await app.dropFiles('id:launch-ask', [MARK]);
  await app.waitFor('id:launch-file-0', { timeout: 5000 });
  await app.waitFor('text:moga-mark.svg', { timeout: 3000 });
  // let go of it again
  await app.press('label:移除 moga-mark.svg');
  await app.waitUntil(() => !app.shows('id:launch-file-0'), { timeout: 3000 });
}, 60000);
