// A frame as a picture, light and dark: a one-frame composition opens the Export dialog on 图片, with
// PNG and its background left out; the picture is written and listed in the Exports panel. Then a new composition
// made one frame long with the format dialog's 一帧（封面）.
// nsh test --target web test/export-frame.test.tsx, against a running `moga serve` on a project whose first composition
// is compositions/cover.tsx, one frame long (duration={0.033366} at fps={29.97}).
import { open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const) {
  test(`export frame ${colorScheme}`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
    });
    await app.waitFor('id:stage', { timeout: 15000 });
    await app.waitFor('id:export-video', { timeout: 15000 });
    await app.wait(2000);

    await app.press('id:export-video');
    await app.waitFor('id:export-image-format', { timeout: 5000 });
    await app.wait(600);
    await app.screenshot(out(`export-frame-dialog-${colorScheme}`));

    await app.press('id:export-image-transparent');
    await app.press('id:export-image-format-webp');
    await app.wait(400);
    await app.screenshot(out(`export-frame-webp-${colorScheme}`));

    await app.press('id:export-image-format-png');
    await app.press('id:export-start');
    await app.waitFor('text:cover.png', { timeout: 60000 });
    await app.wait(800);
    await app.screenshot(out(`export-frame-done-${colorScheme}`));

    await app.press('id:new-composition');
    await app.waitFor('id:format-dialog', { timeout: 5000 });
    await app.press('id:format-one-frame');
    await app.wait(400);
    await app.screenshot(out(`export-frame-new-cover-${colorScheme}`));
  }, 120000);
}
