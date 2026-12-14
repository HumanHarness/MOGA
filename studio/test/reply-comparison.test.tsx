// Against a disposable project from node scripts/studio-seed.ts --plain --comparison.
// The agent made another change after the two versions it showed. Reopen its comparison from the saved reply.
import { expect, open, test } from 'nsh/test';

for (const colorScheme of ['light', 'dark'] as const)
  test(`reopen a comparison from a reply with its work folded (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': JSON.stringify({ ui: 'zh-CN' }), 'moga.launcher': 'off' },
    });
    const picture = (step: string) => app.screenshot(`../out/studio-nsh/reply-comparison-${colorScheme}-${step}.png`);
    await app.waitFor('id:messages', { timeout: 30000 });
    await app.press('id:sessions');
    await app.press('label:打开对话 这里按钮按下的时候形状来回变形，看着很晃');
    await app.waitFor('id:turn-changes-mdemo02', { timeout: 15000 });
    expect(app.shows('id:reply-steps')).toBe(false);
    await picture('reply');
    for (const step of ['grid', 'reopened']) {
      await app.press('id:reply-compare-mdemo02-0');
      await app.waitFor('id:stage-grid-1', { timeout: 15000 });
      await app.waitUntil(() => app.texts().filter((s) => s === '0:06.2').length >= 2, { timeout: 10000 });
      const labels = app.texts().filter((s) => /^(原版|只缩放) · teaser · /.test(s));
      expect(labels.map((s) => s.split(' · ')[0])).toEqual(['原版', '只缩放']);
      expect(app.shows('id:stage-grid-2')).toBe(false);
      await app.wait(1500);
      await picture(step);
      await app.press('id:diff-close');
      await app.waitUntil(() => !app.shows('id:version-grid'), { timeout: 5000 });
    }
  }, 90000);
