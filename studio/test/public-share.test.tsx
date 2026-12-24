// The share dialog's line under the link: paused by an organization's policy says so (not the plan), and a link MOGA
// took down gives MOGA's reason, as the Hub answers them; the link is read in the window that opened the dialog.
// nsh test --target web test/public-share.test.tsx
import { expect, open, test } from 'nsh/test';
import { picture } from './pictures';

const out = (name: string) => `../out/studio-nsh/${name}.png`;

test('a link paused by its organization says the policy pauses it', async () => {
  const app = await open('./public-share-entry.tsx', { width: 900, height: 900 });
  await app.keyboard.press('f5');
  await app.waitFor('id:public-share-state');
  expect(app.texts()).toContain('editor/cloud_share_info/{"id":"pj_policy"}');
  expect(app.texts()).toContain('Paused: your organization does not allow you to share publicly.');
  await picture(app, out('public-share-paused-policy'));
});

test('a link MOGA took down gives MOGA’s reason', async () => {
  const app = await open('./public-share-entry.tsx', { width: 900, height: 900 });
  await app.keyboard.press('f6');
  await app.waitFor('id:public-share-state');
  expect(app.texts()).toContain('Taken down by MOGA: a copyright claim');
  await picture(app, out('public-share-taken-down'));
});
