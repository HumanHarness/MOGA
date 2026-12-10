import { expect, open, test } from 'nsh/test';

for (const [handle, move, width, height] of [
  ['label:调整标签栏宽度', { x: -235, y: 0 }, 1100, 900],
  ['id:curve-grip', { x: 0, y: -175 }, 1440, 680],
] as const)
  test(`resizing the preview with ${handle} keeps its composition and bake size through release`, async () => {
    const app = await open('./resize-preview-entry.tsx', { locale: 'zh-CN', width, height, storage: { 'moga.tabs': JSON.stringify({ width: 120 }) } });
    await app.waitFor(handle);
    await app.waitFor('id:preview-quality-size');
    await app.keyboard.press('f6');
    await app.drag(handle, move);
    await app.keyboard.press('f7');
    const after = JSON.parse(app.storage()['test.after']!);
    expect(after.loads).toBe(Number(app.storage()['test.before']));
    expect(after.scale).toBe(after.initial);
    expect(after.samples).toBeGreaterThan(0);
    expect(after.heldWrongScale).toBe(false);
  });

test('preview quality shows the encoded size and explains the fitted pixels and selected resolution', async () => {
  const app = await open('./resize-preview-entry.tsx', { width: 1100, height: 900, locale: 'zh-CN' });
  await app.waitFor('id:preview-quality-size');
  // The small composition is enlarged to fill the preview. Full and half still refer to the composition.
  await app.keyboard.press('f8');
  await app.waitFor('text:400 × 224');
  await app.press('id:preview-quality');
  await app.waitFor('id:preview-bake-details');
  expect(app.texts().some((s) => s.includes('DPR') && s.includes('设备像素'))).toBe(true);
  await app.press('id:preview-resolution');
  await app.press('text:1/2');
  await app.waitFor('text:200 × 112');
  expect(app.texts().some((s) => s.includes('200 × 112 px') && s.includes('50%'))).toBe(true);
});

test('a portrait composition waits for layout and keeps its tier across zoom, playback, projects and a fresh Studio', async () => {
  const entry = './resize-preview-entry.tsx';
  const app = await open(entry, { width: 1100, height: 900 });
  await app.waitFor('id:preview-quality-size');
  await app.keyboard.press('f9'); // open portrait in a zero-size panel
  expect(app.shows('id:preview-quality-size')).toBe(false);
  await app.keyboard.press('f1');
  expect(app.storage()['test.load-scales']).toBe('[]');
  await app.keyboard.press('f10'); // 1000 × 500: height limits the initial fit
  await app.waitFor('text:270 × 480');
  await app.keyboard.press('f1');
  expect(app.storage()['test.load-scales']).toBe('[[0.25,0.25]]');
  await app.keyboard.press('f12');
  await app.keyboard.press('f2');
  await app.keyboard.press('f3');
  expect(app.shows('text:270 × 480')).toBe(true);
  await app.keyboard.press('f3');
  await app.press('id:preview-quality');
  await app.press('id:preview-resolution');
  await app.press('text:1/8');
  await app.waitFor('text:136 × 240');
  await app.keyboard.press('f11'); // same name in another project, with room for Full
  await app.waitFor('text:1080 × 1920');
  await app.keyboard.press('f4');
  await app.waitFor('text:136 × 240');
  await app.keyboard.press('f8');
  await app.waitFor('text:400 × 224');
  const reopened = await open(entry, { width: 1100, height: 900, storage: app.storage() });
  await reopened.waitFor('id:preview-quality-size');
  await reopened.keyboard.press('f9');
  await reopened.keyboard.press('f12');
  await reopened.waitFor('text:136 × 240');
});

test('an older device-wide choice seeds a composition without overwriting its own choice', async () => {
  const app = await open('./resize-preview-entry.tsx', { width: 1100, height: 900, storage: { 'moga.preview-resolution': 'quarter' } });
  await app.keyboard.press('f8');
  await app.waitFor('text:100 × 56');
  await app.press('id:preview-quality');
  await app.press('id:preview-resolution');
  await app.press('text:1/2');
  await app.waitFor('text:200 × 112');
  await app.keyboard.press('f11');
  await app.waitFor('text:100 × 56');
  await app.keyboard.press('f4');
  await app.waitFor('text:200 × 112');
});
