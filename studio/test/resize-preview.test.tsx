import { expect, open, test } from 'nsh/test';
import { bakeScaleFor } from '../../core/bake-scale.ts';

for (const [handle, move, width, height] of [
  ['label:调整标签栏宽度', { x: -235, y: 0 }, 1100, 900],
  ['id:curve-grip', { x: 0, y: -175 }, 1440, 680],
] as const)
  test(`resizing the preview with ${handle} keeps its composition and its bake size`, async () => {
    const app = await open('./resize-preview-entry.tsx', { locale: 'zh-CN', width, height, storage: { 'moga.tabs': JSON.stringify({ width: 120 }) } });
    await app.waitFor(handle);
    await app.wait(200);
    await app.keyboard.press('f6');
    await app.drag(handle, move);
    await app.keyboard.press('f7');
    const after = JSON.parse(app.storage()['test.after']!);
    expect(after.loads).toBe(Number(app.storage()['test.before']));
    // Measured from the window when the composition opened: a resized preview bakes nothing again.
    expect(after.scale).toBe(after.initial);
    expect(after.samples).toBeGreaterThan(0);
    expect(after.heldWrongScale).toBe(false);
  });

test('preview quality shows the encoded size and explains the fitted pixels and selected resolution', async () => {
  const app = await open('./resize-preview-entry.tsx', { width: 1100, height: 900, locale: 'zh-CN' });
  await app.waitFor('id:preview-quality-size');
  // The small composition is enlarged to fill the preview: it bakes at twice its size, so it looks as sharp as the
  // live page; half halves that.
  await app.keyboard.press('f8');
  await app.waitFor('text:800 × 448');
  await app.keyboard.press('f9');
  // A tab with a tiny preview in the same window bakes at the same size.
  const [before, small, after] = JSON.parse(app.storage()['test.window-scales']!);
  expect(small).toBe(before);
  expect(after).toBe(before);
  await app.press('id:preview-quality');
  await app.waitFor('id:preview-bake-details');
  expect(app.texts().some((s) => s.includes('DPR') && s.includes('设备像素'))).toBe(true);
  await app.press('id:preview-resolution');
  await app.press('text:1/2');
  await app.waitFor('text:400 × 224');
  expect(app.texts().some((s) => s.includes('400 × 224 px') && s.includes('50%'))).toBe(true);
});

test('a 4K composition bakes at the share of it this window could show, up to the next bake scale', async () => {
  const app = await open('./resize-preview-entry.tsx', { width: 1100, height: 900, locale: 'zh-CN' });
  await app.waitFor('id:preview-quality-size');
  await app.keyboard.press('f10');
  const { scale, window, dpr } = JSON.parse(app.storage()['test.uhd']!);
  expect(scale).toBe(bakeScaleFor(Math.min(1, (window.width * dpr) / 3840, (window.height * dpr) / 2160)));
  expect(scale).toBeLessThan(1);
});
