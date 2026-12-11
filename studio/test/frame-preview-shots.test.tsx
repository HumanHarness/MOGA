// Settings → General on macOS, light and dark, with the experimental frame preview switch off and on.
// nsh test --target web test/frame-preview-shots.test.tsx
import { open, test } from 'nsh/test';

const out = (name: string) => `../out/pr/frame-preview/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const)
  test(`frame preview switch ${colorScheme}`, async () => {
    const app = await open('./frame-preview-shots-entry.tsx', {
      platform: 'macos',
      width: 1280,
      height: 850,
      locale: 'zh-CN',
      colorScheme,
      network: { 'POST */api/ops/memory': { body: { ok: true, result: { cap: 0 } } } },
    });
    await app.waitFor('text:通用', { timeout: 15000 });
    await app.wait(600);
    await app.screenshot(out(`general-${colorScheme}`));
    if (!app.shows('id:settings-frame-preview')) return;
    await app.press('id:settings-frame-preview');
    await app.wait(600);
    await app.screenshot(out(`general-on-${colorScheme}`));
  });
