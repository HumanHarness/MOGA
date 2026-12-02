// The camera panel on the web target: off until Settings turns it on, then a panel with the camera's live picture,
// fitted to the panel whole at its own aspect. Light and dark pictures land in out/studio-nsh/camera-*.png.
// Against a running `moga serve` on its default port: nsh test --target web test/camera.test.tsx
import { expect, open, test } from 'nsh/test';
import { dragTo } from './place';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const) {
  test(`camera panel ${colorScheme}`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: { 'moga.settings': ZH, 'moga.launcher': 'off' },
    });
    await app.waitFor('id:rail', { timeout: 15000 });
    await app.press('id:rail-settings');
    await app.press('id:settings-nav-panels');
    await app.wait(500);
    await app.screenshot(out(`camera-setting-${colorScheme}`));
    await app.press('id:settings-camera-on');
    await app.waitFor('id:camera-feed', { timeout: 10000 });
    await app.waitFor('id:rail-camera', { timeout: 5000 });
    await app.wait(3000);
    await app.screenshot(out(`camera-panel-${colorScheme}`));
    // dragged by its handle to the window's right edge: a tall, narrow column, and the picture still whole in it
    const area = app.layout('id:layout')!;
    await dragTo(app, 'id:handle-camera', { x: area.x + area.width - 6, y: area.y + area.height / 2 });
    await app.wait(2000);
    const feed = app.layout('id:camera-feed')!;
    const room = app.layout('id:panel-camera')!;
    expect(feed.width).toBeLessThan(room.width + 1);
    expect(Math.round((feed.width / feed.height) * 3)).toBe(4);
    await app.screenshot(out(`camera-moved-${colorScheme}`));
  }, 60000);
}
