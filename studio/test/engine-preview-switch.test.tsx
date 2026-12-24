// Settings › General: "Preview with the MOGA engine (beta)" starts off and keeps the device's choice where the preview is
// a page (studio/features/stage-page.ts picks the stage page from it); a desktop always draws with the engine, natively,
// and has no switch.
import { expect, open, test } from 'nsh/test';
import { THEMES } from './pictures';

for (const colorScheme of THEMES)
  test(`the engine preview switch starts off and keeps the choice (${colorScheme})`, async () => {
    const options = {
      platform: 'ios' as const,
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
    const again = await open('./engine-preview-switch-entry.tsx', { ...options, storage: app.storage() });
    await again.waitFor('text:engine on');
  });

test('a desktop has no engine preview switch: its preview is always the engine, drawn natively', async () => {
  const app = await open('./engine-preview-switch-entry.tsx', {
    platform: 'macos',
    width: 1280,
    height: 850,
    locale: 'zh-CN',
    network: { 'POST */api/ops/memory': { body: { ok: true, result: { cap: 0 } } } },
  });
  await app.waitFor('text:engine off');
  expect(app.shows('id:settings-engine-preview')).toBe(false);
});
