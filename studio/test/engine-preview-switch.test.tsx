// Settings › General: "Preview with the MOGA engine (beta)" starts off and keeps the device's choice
// (studio/features/stage-page.ts picks the stage page from it).
import { expect, open, test } from 'nsh/test';

const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const)
  test(`the engine preview switch starts off and keeps the choice (${colorScheme})`, async () => {
    const options = {
      platform: 'macos' as const,
      width: 1280,
      height: 850,
      colorScheme,
      locale: 'zh-CN',
      network: { 'POST */api/ops/memory': { body: { ok: true, result: { cap: 0 } } } },
    };
    const app = await open('./engine-preview-switch-entry.tsx', options);
    await app.waitFor('text:engine off');
    expect(app.shows('id:settings-engine-preview')).toBe(true);
    await app.press('id:settings-engine-preview');
    await app.waitFor('text:engine on');
    expect(app.storage()['moga.engine-preview']).toBe('true');
    await app.screenshot(out(`engine-preview-switch-${colorScheme}`));
    const again = await open('./engine-preview-switch-entry.tsx', { ...options, storage: app.storage() });
    await again.waitFor('text:engine on');
  });
