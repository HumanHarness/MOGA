// The Enter that confirms what an input method composes is the method's: the composer neither sends nor starts a line.
// `compose` runs headless: nsh test test/composer-ime.test.tsx, against `moga serve` with the seeded project. The send
// key is Ctrl/⌘+Enter, so that a break shows as a split line and never as a message to an agent.
import { expect, open, test } from 'nsh/test';

test('Enter during a composition', async () => {
  const app = await open('../App.tsx', {
    locale: 'zh-CN',
    width: 1440,
    height: 900,
    network: 'live',
    storage: { 'moga.ask-analytics': 'off', 'moga.settings': JSON.stringify({ ui: 'zh-CN', send: 'mod-enter' }), 'moga.launcher': 'off' },
  });
  await app.waitFor('id:composer', { timeout: 20000 });
  await app.type('id:composer', '好');
  await app.compose('id:composer', 'nihao');
  await app.keyboard.press('enter');
  await app.wait(400);
  expect(app.texts().includes('好nihao')).toBe(true);
  await app.compose('id:composer', '');
  await app.type('id:composer', '呀');
  await app.wait(300);
  expect(app.texts().includes('好呀')).toBe(true);
}, 60000);
