// The version history: what changed, by whom, field by field; restore a version; take an agent's reply back.
// nsh test --target web test/history.test.tsx, against a freshly seeded demo (node scripts/studio-seed.ts).
import { open, test } from 'nsh/test';

const out = (name: string) => `../out/studio-nsh/${name}.png`;

test('see what the agent changed and go back (light)', async () => {
  const app = await open('../App.tsx', { width: 1440, height: 900, colorScheme: 'light', network: 'live' });
  await app.waitFor('id:stage', { timeout: 15000 });
  await app.wait(800);
  await app.press('label:历史');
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
  await app.press('label:历史');
  await app.waitFor('id:history', { timeout: 5000 });
  await app.wait(400);
  await app.screenshot(out('history-restored-light'));
}, 60000);

test('the whole project and a named version (dark)', async () => {
  const app = await open('../App.tsx', { width: 1440, height: 900, colorScheme: 'dark', network: 'live' });
  await app.waitFor('id:stage', { timeout: 15000 });
  await app.wait(800);
  await app.press('label:历史');
  await app.waitFor('id:history', { timeout: 10000 });
  await app.press('id:history-all');
  await app.press('id:snapshot');
  await app.type('id:snapshot-name', '改完 logo');
  await app.press('id:snapshot-save');
  await app.waitFor('text:改完 logo', { timeout: 5000 });
  await app.wait(400);
  await app.screenshot(out('history-dark'));
}, 60000);
