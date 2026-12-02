// The version history: what changed, by whom, field by field; restore a version; take an agent's reply back.
// nsh test --target web test/history.test.tsx, against a freshly seeded demo (node scripts/studio-seed.ts).
import { open, test } from 'nsh/test';

// the Studio in Chinese: on the web target the browser's language would win
const ZH = JSON.stringify({ ui: 'zh-CN' });

const out = (name: string) => `../out/studio-nsh/${name}.png`;

test('see what the agent changed and go back (light)', async () => {
  const app = await open('../App.tsx', {
    locale: 'zh-CN',
    width: 1440,
    height: 900,
    colorScheme: 'light',
    network: 'live',
    storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
  });
  await app.waitFor('id:stage', { timeout: 15000 });
  await app.wait(800);
  await app.press('id:rail-history');
  await app.press('id:history-filter-all');
  await app.waitFor('id:history', { timeout: 10000 });
  await app.press('text:结尾 logo 放大到 200，看得清');
  await app.waitFor('id:version-restore', { timeout: 5000 });
  await app.waitFor('text:endcard › logo › props.fontSize', { timeout: 5000 });
  await app.wait(400);
  await app.screenshot(out('history-light'));
  // the reply in the conversation takes back everything it changed, and that can be undone
  await app.press('label:对话');
  await app.waitFor('id:before-mdemo02', { timeout: 10000 });
  await app.press('id:before-mdemo02');
  await app.waitFor('text:撤销回退', { timeout: 5000 });
  await app.wait(400);
  await app.screenshot(out('history-before-light'));
  await app.press('id:rail-history');
  await app.press('id:history-filter-all');
  await app.waitFor('id:history', { timeout: 5000 });
  await app.wait(400);
  await app.screenshot(out('history-restored-light'));
}, 60000);

test('the whole project and a named version (dark)', async () => {
  const app = await open('../App.tsx', {
    locale: 'zh-CN',
    width: 1440,
    height: 900,
    colorScheme: 'dark',
    network: 'live',
    storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
  });
  await app.waitFor('id:stage', { timeout: 15000 });
  await app.wait(800);
  await app.press('id:rail-history');
  await app.press('id:history-filter-all');
  await app.waitFor('id:history', { timeout: 10000 });
  await app.press('id:history-all');
  await app.press('id:snapshot');
  await app.type('id:snapshot-name', '改完 logo');
  await app.press('id:snapshot-save');
  await app.waitFor('text:改完 logo', { timeout: 5000 });
  await app.wait(400);
  await app.screenshot(out('history-dark'));
}, 60000);

test('a comment is a thread: what the agent changed, and the person says fixed or not yet (light)', async () => {
  const app = await open('../App.tsx', {
    locale: 'zh-CN',
    width: 1440,
    height: 900,
    colorScheme: 'light',
    network: 'live',
    storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
  });
  await app.waitFor('id:stage', { timeout: 15000 });
  await app.wait(800);
  // the logo comment waits for the person's look
  await app.press('label:批注：logo 再大一点，手机上看不清');
  await app.waitFor('id:note-thread', { timeout: 5000 });
  await app.waitFor('id:review-accept', { timeout: 5000 });
  await app.wait(400);
  await app.screenshot(out('thread-waiting-light'));
  await app.press('id:review-reject');
  await app.waitFor('id:ask-options', { timeout: 5000 });
  await app.wait(300);
  await app.screenshot(out('thread-why-light'));
  await app.type('id:note-follow', '还是小，再大一点');
  await app.press('id:note-follow-send');
  await app.waitFor('text:还是小，再大一点', { timeout: 5000 });
  await app.wait(400);
  await app.screenshot(out('thread-reopened-light'));
}, 60000);

test('an accepted fix says what it keeps (dark)', async () => {
  const app = await open('../App.tsx', {
    locale: 'zh-CN',
    width: 1440,
    height: 900,
    colorScheme: 'dark',
    network: 'live',
    storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
  });
  await app.waitFor('id:stage', { timeout: 15000 });
  await app.wait(800);
  // settled comments leave the track, like resolved comments in a document, until asked for
  await app.wait(300);
  await app.screenshot(out('comments-hidden-dark'));
  await app.press('id:show-resolved');
  await app.press('label:批注：按钮按下的时候形状来回变形');
  await app.waitFor('id:review-accepted', { timeout: 5000 });
  await app.wait(400);
  await app.screenshot(out('thread-accepted-dark'));
}, 60000);
