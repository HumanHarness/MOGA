// The composer's context ring, where the approval picker was: how full the conversation's context is, and what it cost
// so far beside it; pressed, what fills the context, part by part, with every tool the agent called.
// Needs `moga serve` on its default port over a seeded demo (node scripts/studio-seed.ts) with a conversation the
// newest DeepSeek on OpenCode Go answered (OPENCODE_GO_API_KEY), titled 标题动效:
//   moga new_chat --engine deepseek --composition teaser --title 标题动效, then a chat_send or two in it.
// nsh test --target web test/context-ring-shots.test.tsx
import { expect, open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const)
  test(`how full the context is, and what fills it (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 1000,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
    });
    await app.waitFor('id:stage', { timeout: 20000 });
    await app.drag('id:rail-chat', { x: 0, y: 0 });
    if (!app.shows('id:session-list')) await app.press('id:sessions');
    await app.waitFor('id:session-list');
    await app.press('text:标题动效');
    await app.waitFor('id:context-ring');
    // the ring fills once the chat's context is read; the money beside it once any call cost something
    await app.waitFor('id:context-cost-chip', { timeout: 10000 });
    await app.wait(400);
    await app.screenshot(out(`context-ring-${colorScheme}`));
    await app.press('id:context-ring');
    await app.waitFor('id:context-breakdown');
    await app.wait(400);
    expect(app.shows('id:context-part-system')).toBe(true);
    expect(app.shows('id:context-part-tool-calls')).toBe(true);
    expect(app.shows('id:context-cost-total')).toBe(true);
    await app.screenshot(out(`context-breakdown-${colorScheme}`));
  }, 90000);
