// Follow mode: while a reply works, the preview goes where it looks and changes (the composition, the elements picked,
// playing from the change's start) and stops on its last change, paused, when the reply ends; a press of play by the
// person pauses following until their next message, with a chip to take it up again.
// Against `moga serve` with the seeded project and a stand-in model (scripts/follow-model.ts) that looks at teaser at 1.5 s, then changes headline,
// then logo, a few seconds apart (MOGA_AGENT_URL pointed at it, OPENCODE_GO_API_KEY set; the test picks DeepSeek, the
// engine that URL drives, so no other agent on the machine answers):
// nsh test --target web test/follow.test.tsx
import { expect, open, test } from 'nsh/test';

import { openWords } from './words';
const out = (name: string) => `../out/studio-nsh/${name}.png`;

const opened = async (colorScheme: 'light' | 'dark') => {
  const app = await open('../App.tsx', {
    locale: 'zh-CN',
    width: 1440,
    height: 900,
    colorScheme,
    network: 'live',
    storage: {
      'moga.ask-analytics': 'off',
      'moga.settings': JSON.stringify({ ui: 'zh-CN', engine: 'deepseek' }),
      'moga.launcher': 'off',
      'moga.library-view': 'list',
    },
  });
  await app.waitFor('id:messages', { timeout: 20000 });
  await app.waitFor('id:follow-toggle');
  await app.press('id:new-chat');
  await app.waitFor('id:composer');
  return app;
};
const send = async (app: Awaited<ReturnType<typeof opened>>, words: string) => {
  await app.type('id:composer', words);
  await app.keyboard.press('Enter');
};

for (const colorScheme of ['light', 'dark'] as const)
  test(`the preview follows the agent ${colorScheme}`, async () => {
    const app = await opened(colorScheme);
    await send(app, '跟随测试：改一下标题和 logo');
    // the look, then each change: picked in the preview, a picture of each step
    await openWords(app, 20000);
    await app.waitFor('id:selection-toolbar', { timeout: 20000 });
    for (let k = 0; k < 8; k++) {
      await app.screenshot(out(`follow-${colorScheme}-${String(k).padStart(2, '0')}`));
      await app.wait(900);
    }
    // the reply ends: stopped on its last change (logo, from 8 s), paused there
    await app.waitFor('text:改好了：标题和 logo。', { timeout: 30000 });
    await app.waitFor('text:0:08.00', { timeout: 10000 });
    await app.wait(1200);
    expect(app.shows('text:0:08.00')).toBe(true);
    expect(app.shows('id:follow-resume')).toBe(false);
    await app.screenshot(out(`follow-end-${colorScheme}`));
  }, 120000);

test('the person takes over: following pauses until their next message', async () => {
  const app = await opened('light');
  await send(app, '跟随测试：再来一次');
  await openWords(app, 20000);
  await app.waitFor('id:selection-toolbar', { timeout: 20000 });
  // the person presses play while the agent works: following pauses, and says so
  await app.press('id:play');
  await app.waitFor('id:follow-resume', { timeout: 5000 });
  await app.screenshot(out('follow-paused-light'));
  // the chip takes following up again
  await app.press('id:follow-resume');
  expect(app.shows('id:follow-resume')).toBe(false);
  // off: the toggle says so, kept on this device
  await app.press('id:follow-toggle');
  await app.waitUntil(() => app.storage()['moga.follow'] === 'off', { timeout: 3000 });
  await app.waitFor('text:改好了：标题和 logo。', { timeout: 30000 });
}, 120000);
