// A message sent while the agent answers: Enter steers the turn (the bubble says it goes in at the next step, then that
// it went in), Alt+Enter queues it for after (it says so and can be taken back). Needs `moga serve` on its default port
// with the newest DeepSeek on OpenCode Go. nsh test --target web test/steer-shots.test.tsx
import { expect, open, test } from 'nsh/test';

const SETTINGS = JSON.stringify({ ui: 'zh-CN', engine: 'deepseek' });
const out = (name: string) => `../out/studio-nsh/steer-${name}.png`;

for (const colorScheme of ['light', 'dark'] as const)
  test(`a message sent while the agent answers steers it, or queues (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 1000,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': SETTINGS, 'moga.launcher': 'off', 'moga.review': JSON.stringify({ auto: true }) },
    });
    await app.waitFor('id:stage', { timeout: 15000 });
    if (!app.shows('id:composer')) await app.press('id:rail-chat');
    await app.waitFor('id:composer', { timeout: 15000 });
    await app.press('id:new-chat').catch(() => {});
    await app.type('id:composer', '先看一下 teaser 每一段都有什么，再把开头的小标题改成「团队协作」');
    await app.press('id:send');
    await app.waitFor('id:stop', { timeout: 30000 });
    await app.wait(1500);
    // Enter while it answers: into the turn
    await app.type('id:composer', '顺便把按钮上的字改成「马上开始」');
    await app.press('id:send');
    await app.waitFor('id:later-pending', { timeout: 10000 }).catch(() => {});
    // Alt+Enter: after it
    await app.type('id:composer', '都改完后告诉我一共改了哪几处');
    await app.keyboard.press('Alt+Enter');
    await app.waitFor('id:later-queued', { timeout: 10000 });
    await app.wait(500);
    await app.screenshot(out(`waiting-${colorScheme}`));
    // the steered one goes in, the queued one gets its own turn
    await app.waitFor('id:later-steered', { timeout: 180000 });
    await app.waitUntil(() => !app.shows('id:stop') && !app.shows('id:later-queued'), { timeout: 300000 });
    await app.wait(1500);
    await app.screenshot(out(`done-${colorScheme}`));
    expect(app.shows('id:later-steered')).toBe(true);
  }, 600000);
