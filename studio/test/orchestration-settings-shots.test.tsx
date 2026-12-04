// Settings, Agent: the model an orchestrator's assignments answer with and how much they think, light and dark.
// Needs `moga serve` on its default port. nsh test --target web test/orchestration-settings-shots.test.tsx
import { expect, open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });

for (const colorScheme of ['light', 'dark'] as const)
  test(`settings choose the assignments' model and thinking (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 1000,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
    });
    await app.waitFor('id:stage', { timeout: 15000 });
    await app.press('id:rail-settings');
    await app.waitFor('id:settings', { timeout: 5000 });
    await app.press('id:settings-nav-agent');
    await app.waitFor('text:子任务思考程度', { timeout: 5000 });
    await app.wait(800);
    expect(app.shows('id:settings-assign-model')).toBe(true);
    await app.screenshot(`../out/studio-nsh/orchestration-settings-${colorScheme}.png`);
  }, 60000);
