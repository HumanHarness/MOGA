import { expect, open, test } from 'nsh/test';

test('the Log node follows the selected video or picture and exposes three keyable values', async () => {
  const app = await open('./layer-log-entry.tsx', { locale: 'en', width: 800, height: 600 });
  await app.waitFor('id:graph-log');
  for (const name of ['logEnabled', 'logPreset', 'logStrength']) expect(app.shows('id:graph-value-clip-' + name + '-key')).toBe(true);
  expect(app.shows('id:graph-value-clip-logEnabled-switch')).toBe(true);
  expect(app.shows('id:graph-value-clip-logPreset-choice')).toBe(true);
  await app.keyboard.press('f2');
  await app.waitFor('id:graph-value-still-logPreset-choice');
  expect(app.shows('id:graph-value-clip-logPreset-choice')).toBe(false);
  expect(app.shows('id:graph-value-still-logStrength-key')).toBe(true);
});
