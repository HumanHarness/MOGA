import { expect, open, test } from 'nsh/test';

for (const colorScheme of ['light', 'dark'] as const)
  test(`the bake count measures the same completed seconds as the track (${colorScheme})`, async () => {
    const app = await open('./bake-coverage-entry.tsx', { width: 800, height: 180, colorScheme, locale: 'en' });
    await app.waitFor('id:playbar');
    await app.keyboard.press('f1');
    await app.waitFor('id:bake-count');
    await app.screenshot(`../out/bake-qa/evidence/count-${colorScheme}.png`);
    expect(app.texts().join(' ')).toContain('4 / 16');
    const track = app.layout('id:playbar')!;
    expect(Math.abs(app.layout('id:playbar-buffered')!.width - track.width / 4)).toBeLessThan(2);
    await app.keyboard.press('f4');
    expect(app.texts().join(' ')).toContain('4 / 16');
    await app.keyboard.press('f5');
    expect(app.texts().join(' ')).toContain('3 / 16');
    await app.keyboard.press('f6');
    expect(app.texts().join(' ')).toContain('4 / 16');
    // Even a single frame cancels a wait. Returning to its start must not resurrect it.
    await app.keyboard.press('f2');
    expect(app.shows('id:bake-count')).toBe(false);
    await app.keyboard.press('f3');
    expect(app.shows('id:bake-count')).toBe(false);
    await app.keyboard.press('f7');
    expect(app.texts().join(' ')).toContain('2.5 / 11.5');
  });

test('each published frame grows the actual gray bar before its second finishes', async () => {
  const app = await open('./bake-coverage-entry.tsx', { width: 1440, height: 180 });
  await app.waitFor('id:playbar');
  await app.keyboard.press('f8');
  const pixelsPerFrame = app.layout('id:playbar')!.width / (16 * 30);
  for (const n of [1, 2, 3, 4]) {
    if (n > 1) await app.keyboard.press('f9');
    await app.waitUntil(() => Math.abs((app.layout('id:playbar-buffered')?.width ?? 0) - n * pixelsPerFrame) < 1);
  }
});
