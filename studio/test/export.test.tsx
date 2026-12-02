// Export, light and dark: the button in the preview header, the settings dialog, and the Exports panel while two
// videos are in the queue (one exporting, one waiting), then when they are done; two languages make the two videos.
// nsh test --target web test/export.test.tsx, against a running `moga serve` (the example project).
import { open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const) {
  test(`export ${colorScheme}`, async () => {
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
    await app.screenshot(out(`export-button-${colorScheme}`));

    await app.press('id:export-video');
    await app.waitFor('id:export-dialog', { timeout: 5000 });
    await app.press('id:export-lang-en');
    await app.wait(600);
    await app.screenshot(out(`export-dialog-${colorScheme}`));
    // advanced: the settings behind the quality, here H.265 at CRF 22
    await app.press('id:export-advanced');
    await app.waitFor('id:export-advanced-body', { timeout: 3000 });
    await app.press('id:export-codec-h265');
    await app.wait(600);
    await app.screenshot(out(`export-advanced-${colorScheme}`));
    await app.press('id:export-start');

    // two videos: the source language exporting, English waiting; the Exports panel opens beside the conversation
    await app.waitFor('id:export-progress', { timeout: 10000 });
    await app.wait(2500);
    await app.screenshot(out(`export-queue-${colorScheme}`));
    // both done: each row offers to show its file
    await app.waitFor('id:export-show-1', { timeout: 180000 });
    await app.waitFor('id:export-show-2', { timeout: 180000 });
    await app.wait(600);
    await app.screenshot(out(`export-done-${colorScheme}`));
  });
}
