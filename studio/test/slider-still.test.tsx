// A slider holds still under the finger dragging it: the number field beside it keeps room for its range, and a drag
// is measured against the track it began on, so nothing the value changes in the row changes the value back.
//   nsh test test/slider-still.test.tsx
import { expect, open, test } from 'nsh/test';
import { THEMES } from './pictures';

for (const colorScheme of THEMES)
  test(`a slider holds still as its number changes (${colorScheme})`, async () => {
    const app = await open('./slider-still-entry.tsx', { width: 360, height: 260, colorScheme });
    await app.waitFor('id:field-slider', { timeout: 10000 });
    const said = (id: string) => {
      const t = app.texts().find((s) => s.startsWith(`${id} at`)) ?? '';
      const [, at, widths, back] = /at (\S+) widths (\d+) back (\d+)/.exec(t) ?? [];
      return { at: Number(at), widths: Number(widths), back: Number(back) };
    };
    for (const id of ['field', 'grows']) {
      const w = app.layout(`id:${id}-slider`)!.width;
      // a quarter point at a time to the right, over values of two to six digits
      const from = w / 2;
      const steps = Array.from({ length: 240 }, (_, k) => ({ type: 'move' as const, position: { x: from + (k + 1) / 4, y: 14 } }));
      await app.touch([{ id: 1, actions: [{ type: 'down', target: `id:${id}-slider`, position: { x: from, y: 14 } }, ...steps, { type: 'up' }] }]);
      await app.waitUntil(() => said(id).at > 0, { timeout: 3000 });
      expect(said(id).back).toBe(0);
      // 60 points of the track it began on
      expect(Math.abs(said(id).at - (60 / w) * 20000)).toBeLessThan(50);
    }
    expect(said('field').widths).toBe(1);
  }, 60000);
