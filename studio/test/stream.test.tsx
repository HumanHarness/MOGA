// A live turn, streamed: needs `moga serve` on its default port with an agent available (OPENCODE_GO_API_KEY).
// nsh test --target web test/stream.test.tsx
import { open, test } from 'nsh/test';

// the Studio in Chinese: on the web target the browser's language would win
const ZH = JSON.stringify({ ui: 'zh-CN' });

test('a reply streams in: the operations the agent runs show before its answer', async () => {
  const app = await open('../App.tsx', {
    locale: 'zh-CN',
    width: 1440,
    height: 900,
    colorScheme: 'light',
    network: 'live',
    storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
  });
  await app.waitFor('id:stage', { timeout: 15000 });
  await app.press('id:new-chat');
  await app.type('id:composer', '用 elements_at 看一下 6.2 秒画面上有哪些组件，一句话告诉我。不要改任何东西。');
  await app.press('id:send');
  await app.waitFor('id:message-agent', { timeout: 10000 });
  await app.wait(1500);
  await app.screenshot('../out/studio-nsh/stream-running-light.png');
  // the send button comes back when the turn has ended
  await app.waitFor('id:send', { timeout: 100000 });
  await app.wait(800);
  await app.screenshot('../out/studio-nsh/stream-done-light.png');
}, 120000);
