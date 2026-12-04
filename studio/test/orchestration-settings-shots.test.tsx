// Settings, Agent: the orchestrator is an experimental mode, off by default (no button for it in the chat header);
// turned on, its assignments' model and thinking show. Light and dark. Needs `moga serve` on its default port, with
// orchestration off in the MOGA home. nsh test --target web test/orchestration-settings-shots.test.tsx
import { expect, open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });

for (const colorScheme of ['light', 'dark'] as const)
  test(`the orchestrator is off until turned on in settings (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 1000,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
    });
    await app.waitFor('id:stage', { timeout: 15000 });
    await app.drag('id:rail-chat', { x: 0, y: 0 });
    await app.waitFor('id:composer', { timeout: 15000 });
    await app.wait(800);
    expect(app.shows('id:new-orchestrator')).toBe(false);
    await app.press('id:rail-settings');
    await app.waitFor('id:settings', { timeout: 5000 });
    await app.press('id:settings-nav-agent');
    await app.waitFor('id:settings-orchestrator', { timeout: 5000 });
    await app.wait(500);
    expect(app.shows('id:settings-assign-model')).toBe(false);
    await app.screenshot(`../out/studio-nsh/orchestration-off-${colorScheme}.png`);
    await app.press('id:settings-orchestrator');
    await app.waitFor('id:settings-assign-model', { timeout: 5000 });
    await app.wait(500);
    await app.screenshot(`../out/studio-nsh/orchestration-settings-${colorScheme}.png`);
    // back off, as it was
    await app.press('id:settings-orchestrator');
    await app.wait(500);
    expect(app.shows('id:settings-assign-model')).toBe(false);
  }, 60000);
