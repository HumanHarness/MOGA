// Agreeing by default answers the agent's questions too: a read outside the project goes ahead without 允许.
// Needs `moga serve` on its default port with the newest DeepSeek on OpenCode Go (OPENCODE_GO_API_KEY).
// nsh test --target web test/auto-approve.test.tsx
import { expect, open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });

for (const colorScheme of ['light', 'dark'] as const)
  test(`auto-approve lets the agent go on without asking (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off', 'moga.review': JSON.stringify({ auto: true }) },
    });
    await app.waitFor('id:stage', { timeout: 15000 });
    await app.press('id:new-chat');
    await app.type('id:composer', '用 ls 工具列出 / 目录（项目外面），一句话告诉我有几项。不要改任何东西。');
    await app.press('id:send');
    await app.waitFor('id:message-agent', { timeout: 10000 });
    // the question shows already answered: 你允许了, never 允许 / 不行
    await app.waitFor('text:你允许了', { timeout: 100000 });
    expect(app.shows('id:ask-allow')).toBe(false);
    await app.waitFor('id:send', { timeout: 100000 });
    await app.wait(800);
    await app.screenshot(`../out/studio-nsh/auto-approve-${colorScheme}.png`);
    expect(app.shows('id:ask-allow')).toBe(false);
  }, 240000);
