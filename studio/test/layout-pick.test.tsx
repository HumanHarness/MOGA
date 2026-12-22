// The two layouts in Settings › 面板: 对话 + 预览 (MOGA's own agent beside the preview) and 对话 + 预览 + 时间线 (the
// timeline under the preview, for editing by hand). Both keep the conversation; the second adds the timeline, and 对话 +
// 预览 takes it away again.
// nsh test --target web test/layout-pick.test.tsx, against a freshly seeded demo (node scripts/studio-seed.ts, on 8790).
import { expect, open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const)
  test(`layout: chat + preview, or with the timeline under it (${colorScheme})`, async () => {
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
    // 对话 + 预览 + 时间线: the timeline under the preview, the conversation still beside them
    await app.press('id:preset-pro');
    await app.press('id:settings-close');
    await app.waitUntil(() => !app.shows('id:settings-screen'), { timeout: 5000 });
    await app.waitFor('id:panel-timeline', { timeout: 5000 });
    expect(app.shows('id:panel-chat')).toBe(true);
    expect(app.shows('id:panel-preview')).toBe(true);
    const preview = app.layout('id:panel-preview')!;
    const timeline = app.layout('id:panel-timeline')!;
    expect(timeline.y > preview.y).toBe(true);
    await app.wait(2500);
    await app.screenshot(out(`layout-pick-pro-${colorScheme}`));
    // 对话 + 预览: the timeline goes back to the rail
    await app.press('id:rail-settings');
    await app.press('id:settings-nav-panels');
    await app.press('id:preset-simple');
    await app.press('id:settings-close');
    await app.waitFor('id:panel-chat', { timeout: 5000 });
    expect(app.shows('id:panel-preview')).toBe(true);
    await app.waitUntil(() => !app.shows('id:panel-timeline'), { timeout: 5000 });
  }, 90000);
