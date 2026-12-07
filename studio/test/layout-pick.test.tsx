// The two layouts in Settings › 面板: 对话 + 预览 (MOGA's own agent beside the preview) and 仅预览 (the preview alone,
// for a person who makes the film from Claude Code or another MCP client). 仅预览 leaves the preview and no conversation;
// 对话 + 预览 brings the conversation back beside it.
// nsh test --target web test/layout-pick.test.tsx, against a freshly seeded demo (node scripts/studio-seed.ts, on 8790).
import { expect, open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const)
  test(`layout: chat + preview, or the preview alone (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
    });
    await app.waitFor('id:panel-chat', { timeout: 20000 });
    await app.press('id:rail-settings');
    await app.press('id:settings-nav-panels');
    await app.waitFor('id:preset-simple', { timeout: 5000 });
    await app.wait(800);
    await app.screenshot(out(`layout-pick-settings-${colorScheme}`));
    // 仅预览: the preview alone
    await app.press('id:preset-preview');
    await app.press('id:settings-close');
    await app.waitUntil(() => !app.shows('id:settings-screen'), { timeout: 5000 });
    await app.waitFor('id:panel-preview', { timeout: 5000 });
    expect(app.shows('id:panel-chat')).toBe(false);
    await app.wait(2500);
    await app.screenshot(out(`layout-pick-preview-${colorScheme}`));
    // 对话 + 预览: the conversation comes back beside it
    await app.press('id:rail-settings');
    await app.press('id:settings-nav-panels');
    await app.press('id:preset-simple');
    await app.press('id:settings-close');
    await app.waitFor('id:panel-chat', { timeout: 5000 });
    expect(app.shows('id:panel-preview')).toBe(true);
  }, 90000);
