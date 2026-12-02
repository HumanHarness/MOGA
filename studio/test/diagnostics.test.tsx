// Settings › Diagnostics: the latest errors with their references, and the log packed for a report. Serve any project
// on the default port after making an error or two (`moga get-composition nope`), then run this.
import { expect, open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;
for (const colorScheme of ['light', 'dark'] as const)
  test(`diagnostics: recent errors with references, and an export (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: { 'moga.timeline.open': '*', 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
    });
    await app.waitFor('id:part-intro-kicker', { timeout: 20000 });
    await app.press('id:rail-settings');
    await app.press('id:settings-nav-diagnostics');
    await app.waitFor('id:diagnostics-errors', { timeout: 10000 });
    await app.wait(800);
    await app.screenshot(out(`diagnostics-${colorScheme}`));
    await app.press('id:diagnostics-export');
    await app.waitFor('id:diagnostics-saved', { timeout: 10000 });
    expect(app.shows('id:diagnostics-saved')).toBe(true);
    await app.wait(300);
    await app.screenshot(out(`diagnostics-exported-${colorScheme}`));
  });
