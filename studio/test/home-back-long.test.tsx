// The way back to a project whose name is long (回到 用 extract-taste + MOGA 复刻一支宣传片…) stays inside the Home's
// sidebar: its label ends in … rather than running past the sidebar's edge. Against `moga serve` on a copy of
// examples/tobs whose moga.json name is long.
// nsh test --target web test/home-back-long.test.tsx
import { expect, open, test } from 'nsh/test';
const ZH = JSON.stringify({ ui: 'zh-CN' });
for (const colorScheme of ['light', 'dark'] as const)
  test(`long back ${colorScheme}`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: {
        'moga.ask-analytics': 'off',
        'moga.settings': ZH,
        'moga.launcher': 'off',
        'moga.onboarded': '1',
        'moga.setup': 'done',
        'moga.seen-version': '9.9.9',
      },
    });
    await app.waitFor('id:stage-ready', { timeout: 40000 });
    await app.wait(2000);
    await app.press('id:rail-home');
    await app.waitFor('id:launch-back');
    await app.wait(1500);
    const back = app.layout('id:launch-back')!;
    // the label, cut short, starts and ends inside its button (centred and too long, it ran out on both sides)
    const label = app.layout('text:回到 用 extract-taste + MOGA 复刻一支宣传片：从参考视频到成片')!;
    expect(label.x).toBeGreaterThanOrEqual(back.x);
    expect(label.x + label.width).toBeLessThanOrEqual(back.x + back.width);
    await app.screenshot(`../out/studio-nsh/home-back-long-${colorScheme}.png`);
    await app.press('id:launch-back');
    await app.waitUntil(() => !app.shows('id:launcher'), { timeout: 3000 });
  }, 90000);
