// With the chat off the rail, the person's notes wait in a batch for their own agent (MCP, the CLI): 交给 Agent · n by
// 批注 counts them, and a press hands them over at once (wait_feedback returns the batch).
// nsh test --target web test/hand-feedback.test.tsx, against a freshly seeded demo (node scripts/studio-seed.ts).
import { expect, open, test } from 'nsh/test';
import { quiet } from './place';

const ZH = JSON.stringify({ ui: 'zh-CN', send: 'enter' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;
const RUN = Date.now().toString(36);

for (const colorScheme of ['light', 'dark'] as const)
  test(`notes wait in a batch, handed to the agent at once (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      locale: 'zh-CN',
      storage: {
        'moga.ask-analytics': 'off',
        'moga.settings': ZH,
        'moga.launcher': 'off',
        'moga.rail-hidden': JSON.stringify(['chat']),
        'moga.toolbar-at': JSON.stringify({ x: 4000, b: 4000 }),
      },
    });
    await app.waitFor('id:stage-ready', { timeout: 20000 });
    await quiet(app);
    expect(app.shows('id:hand-feedback')).toBe(false);
    await app.screenshot(out(`hand-feedback-none-${colorScheme}`));
    for (const [i, t] of ['1.2', '3'].entries()) {
      await app.clear('id:clock');
      await app.type('id:clock', t);
      await app.submit('id:clock');
      await app.keyboard.press('c');
      await app.waitFor('id:toolbar-draft', { timeout: 5000 });
      await app.type('id:toolbar-draft', `第 ${i + 1} 条 ${colorScheme} ${RUN}`);
      await app.press('id:toolbar-send');
      await app.waitUntil(() => app.texts().includes(`交给 Agent · ${i + 1}`), { timeout: 5000 });
      await app.keyboard.press('escape');
    }
    await app.wait(300);
    await app.screenshot(out(`hand-feedback-${colorScheme}`));
    await app.press('id:hand-feedback');
    await app.waitUntil(() => !app.shows('id:hand-feedback'), { timeout: 5000 });
  }, 60000);
