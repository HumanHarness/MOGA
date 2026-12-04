// The launch ends either way (Settings → 外观 → 启动动画): 滑入, the loading tile gliding onto the start screen's
// tile, or 推进, the zoom. Either way the start screen is left with its own tile showing, the launch's size.
import { expect, open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const READY = { 'moga.ask-analytics': 'off', 'moga.onboarded': '1', 'moga.seen-version': '9.9.9', 'moga.settings': ZH };

for (const launch of ['glide', 'zoom'] as const)
  test(`the launch ends on the start screen (${launch})`, async () => {
    const app = await open('../App.tsx', { locale: 'zh-CN', width: 1440, height: 900, network: 'live', storage: { ...READY, 'moga.launch': launch } });
    await app.waitFor('id:launch-sample', { timeout: 20000 });
    await app.waitUntil(() => !app.shows('id:splash'), { timeout: 10000 });
    const logo = app.layout('id:launch-logo')!;
    expect(Math.round(logo.width)).toBe(80);
    expect(app.viewStyle('id:launch-logo')?.opacity ?? 1).toBe(1);
  }, 60000);

// The start screen's tile takes over the moment the gliding one lands, not once its spring has come to rest about a
// second later: until then the start screen could be scrolled while the gliding tile, drawn over the window, stayed put
// over the title. (Following the page scrolled mid-flight shows in the recordings: headless views report no transforms.)
test('a glide hands over to the start screen the moment it lands', async () => {
  const app = await open('../App.tsx', { locale: 'zh-CN', width: 1440, height: 900, network: 'live', storage: { ...READY, 'moga.launch': 'glide' } });
  await app.waitFor('id:launch-sample', { timeout: 20000 });
  const start = Date.now();
  await app.waitUntil(() => !app.shows('id:splash'), { timeout: 10000 });
  expect(Date.now() - start).toBeLessThan(800);
  expect(app.viewStyle('id:launch-logo')?.opacity ?? 1).toBe(1);
}, 60000);
