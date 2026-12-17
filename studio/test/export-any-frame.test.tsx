// Any frame as a picture, light and dark: the Export dialog's 图片 opens on the playhead's frame, shows that frame, and a
// drag along the bar picks another, drawn once the bar rests; 回到播放头 brings the playhead's frame back.
// nsh test --target web test/export-any-frame.test.tsx, against a running `moga serve` on a project whose first
// composition is longer than one frame (examples/kinetic-type).
import { expect, open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const) {
  test(`export any frame ${colorScheme}`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
    });
    await app.waitFor('id:stage', { timeout: 15000 });
    await app.press('id:rail-exports');
    await app.waitFor('id:exports-render', { timeout: 10000 });
    await app.press('id:exports-render');
    await app.waitFor('id:export-kind-image', { timeout: 5000 });
    await app.press('id:export-kind-image');
    // the playhead's frame, the first here, drawn in the dialog
    await app.waitFor('id:export-frame-bar', { timeout: 5000 });
    await app.waitFor('id:export-frame-picture', { timeout: 60000 });
    expect(app.shows('text:第 1 帧 · 00:00:00:00')).toBe(true);
    await app.wait(800);
    await app.screenshot(out(`export-any-frame-start-${colorScheme}`));

    // a drag along the bar moves to a later frame, and its picture follows once the bar rests
    await app.drag('id:export-frame-handle', { x: 240 });
    await app.wait(3000);
    expect(app.shows('text:第 1 帧 · 00:00:00:00')).toBe(false);
    await app.screenshot(out(`export-any-frame-dragged-${colorScheme}`));

    await app.press('id:export-frame-playhead');
    await app.wait(400);
    expect(app.shows('text:第 1 帧 · 00:00:00:00')).toBe(true);
  }, 180000);
}
