import { expect, open, test } from 'nsh/test';

test('the macOS General switch defaults on and restores the device choice', async () => {
  const options = {
    platform: 'macos' as const,
    width: 1280,
    height: 850,
    locale: 'zh-CN',
    network: { 'POST */api/ops/memory': { body: { ok: true, result: { cap: 0 } } } },
  };
  const app = await open('./frame-preview-switch-entry.tsx', options);
  if (!app.shows('text:macos')) {
    await app.waitFor('text:frames disabled');
    expect(app.shows('id:settings-frame-preview')).toBe(false);
    return;
  }
  await app.waitFor('text:frames enabled');
  await app.press('id:settings-frame-preview');
  await app.waitFor('text:frames disabled');
  expect(app.storage()['moga.frame-preview']).toBe('false');
  const again = await open('./frame-preview-switch-entry.tsx', { ...options, storage: app.storage() });
  await again.waitFor('text:frames disabled');
  await again.press('id:settings-frame-preview');
  await again.waitFor('text:frames enabled');
  expect(again.storage()['moga.frame-preview']).toBe('true');
});
