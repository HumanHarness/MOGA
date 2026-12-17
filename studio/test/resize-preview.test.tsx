import { expect, open, test } from 'nsh/test';

for (const [handle, move, width, height] of [
  ['label:调整标签栏宽度', { x: -235, y: 0 }, 1100, 900],
  ['id:curve-grip', { x: 0, y: -175 }, 1440, 680],
] as const)
  test(`resizing the preview with ${handle} keeps its composition loaded`, async () => {
    const app = await open('./resize-preview-entry.tsx', { locale: 'zh-CN', width, height, storage: { 'moga.tabs': JSON.stringify({ width: 120 }) } });
    await app.waitFor(handle);
    await app.wait(200);
    await app.keyboard.press('f6');
    await app.drag(handle, move);
    await app.keyboard.press('f7');
    const after = JSON.parse(app.storage()['test.after']!);
    expect(after.loads).toBe(Number(app.storage()['test.before']));
    expect(after.samples).toBeGreaterThan(0);
  });
