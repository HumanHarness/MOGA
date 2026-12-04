// An orchestrator: the person writes to it, it hands the work to assignments that run at once (cards in the
// conversation, and under the person's message the ones it went to), their reports come back as one line, and each assignment opens as its own conversation under it.
// Needs `moga serve` on its default port with the newest DeepSeek on OpenCode Go (OPENCODE_GO_API_KEY), on a seeded
// project (node scripts/studio-seed.ts), with the orchestrator turned on (moga set_orchestration --on true). nsh test --target web test/orchestrate-shots.test.tsx
import { expect, open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/orchestrate-${name}.png`;

for (const colorScheme of ['light', 'dark'] as const)
  test(`an orchestrator hands out and reports (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 1000,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off', 'moga.review': JSON.stringify({ auto: true }) },
    });
    await app.waitFor('id:stage', { timeout: 15000 });
    await app.drag('id:rail-chat', { x: 0, y: 0 });
    await app.press('id:new-orchestrator');
    await app.waitFor('id:chat-empty', { timeout: 15000 });
    await app.wait(800);
    await app.type(
      'id:composer',
      colorScheme === 'light'
        ? '把结尾卡上的网址往上移 40 像素，再把开头的小标题改成「团队协作」'
        : '把结尾卡上的网址往下移 40 像素，再把按钮上的字改成「马上开始」',
    );
    await app.press('id:send');
    await app.waitFor('id:assignments', { timeout: 120000 });
    // under the person's message, the assignments it went to
    await app.waitFor('id:routed-to', { timeout: 15000 });
    await app.wait(800);
    await app.screenshot(out(`working-${colorScheme}`));
    await app.waitFor('id:reports', { timeout: 300000 });
    // the orchestrator's answer to the reports
    await app.waitFor('id:reply-stats', { timeout: 120000 }).catch(() => {});
    await app.wait(1500);
    await app.screenshot(out(`reported-${colorScheme}`));
    // an assignment opens as a conversation of its own, with the way back and its mode above it
    await app.press('id:report-0');
    await app.waitFor('id:assignment-bar', { timeout: 15000 });
    await app.wait(600);
    await app.screenshot(out(`assignment-${colorScheme}`));
    expect(app.shows('id:back-to-orchestrator')).toBe(true);
    // the list keeps each assignment under its orchestrator
    await app.press('id:sessions');
    await app.wait(800);
    await app.screenshot(out(`list-${colorScheme}`));
  }, 600000);
