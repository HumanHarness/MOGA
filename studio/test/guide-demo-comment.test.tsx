// The comment the onboarding's demo writes is gone again however the guide is left: closed the moment it is sent, before
// it is saved, it does not stay in the person's film, where an agent would really make the change (what follows it, in
// every order: test/demo-comment.test.ts). On the web, against a real server, as guide.test.tsx: the demo comments on a
// drawn picture. MOGA_SERVER serves a project whose film draws quickly: without a GPU a film of full-frame effects answers
// no pick in time.
import { expect, test } from 'nsh/test';
import { open } from './studio';

test('the guide closed as its demo sends a comment: the comment does not stay', async () => {
  const app = await open('../App.tsx', {
    locale: 'zh-CN',
    storage: { 'moga.settings': JSON.stringify({ ui: 'zh-CN' }), 'moga.chat-agent-choice': 'mcp' },
    width: 1440,
    height: 900,
  });
  const asked = (op: string) => app.requests().filter((r) => r.url.endsWith(`/api/ops/${op}`)).length;
  await app.staged({ timeout: 30000 });
  await app.press('id:rail-settings');
  await app.waitFor('id:settings-screen');
  await app.press('id:settings-nav-general');
  await app.press('id:settings-guide');
  await app.press('id:guide-start');
  await app.waitFor('id:guide-step-comment', { timeout: 20000 });
  await app.press('id:guide-step-comment');
  await app.waitUntil(() => asked('mark_example') > 0, { timeout: 60000 });
  await app.press('id:guide-skip');
  expect(app.shows('id:guide')).toBe(false);
  await app.waitUntil(() => asked('remove_example') > 0, { timeout: 10000 });
  await app.wait(1500);
  expect(asked('mark_example')).toBe(1);
  expect(asked('remove_example')).toBe(1);
  expect(app.texts().some((t) => t.startsWith('交给 Agent ·'))).toBe(false);
}, 180000);
