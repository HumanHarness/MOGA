// Settings › Diagnostics › Performance: after a film played, the last minute's frames and the stage's still share
// show, and 录 10 秒 records ten seconds of its own. Serve any project on the default port (`pnpm serve`), then run this.
import { expect, open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;
for (const colorScheme of ['light', 'dark'] as const)
  test(`diagnostics: performance of the last minute, and ten seconds recorded (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
    });
    await app.waitFor('id:stage-ready', { timeout: 20000 });
    await app.press('id:play');
    await app.wait(4000);
    await app.press('id:rail-settings');
    await app.press('id:settings-nav-diagnostics');
    await app.waitFor('id:diagnostics-perf-last', { timeout: 10000 });
    expect(app.shows('id:diagnostics-perf-last-frames')).toBe(true);
    await app.press('id:diagnostics-perf-record');
    await app.waitFor('id:diagnostics-perf-recorded', { timeout: 15000 });
    await app.wait(500);
    await app.screenshot(out(`diagnostics-perf-${colorScheme}`));
  }, 60000);
