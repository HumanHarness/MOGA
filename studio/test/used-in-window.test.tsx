import { expect, open, test } from 'nsh/test';

const base = 'http://127.0.0.1:8790/p/preview/api/ops/';
const ok = (result: unknown) => ({ body: { ok: true, result } });
const lists = Object.fromEntries(
  ['list_templates', 'list_examples', 'list_media', 'list_references', 'history', 'lint'].map((op) => ['POST ' + base + op, ok([])]),
);
const timeline = ok({ composition: 'parent', duration: 6, fps: 30, compositions: [], tracks: [] });

for (const mapped of [true, false])
  test(`a late parent lookup opens and seeks in the requesting window (${mapped ? 'mapped time' : 'fallback to start'})`, async () => {
    const row = { composition: 'parent', element: 'copy', in: '', start: 2, end: 6 };
    const rows = mapped ? [{ ...row, element: 'first', start: 0, end: 1 }, row] : [row];
    const app = await open('./used-in-entry.tsx', {
      network: {
        ...lists,
        ['POST ' + base + 'timeline']: timeline,
        ['POST ' + base + 'used_in']: (r) => {
          const input = JSON.parse(r.body!);
          if (input.composition === 'parent') return ok([]);
          if (input.t === undefined) return { ...ok(rows), delay: 800 };
          return {
            delay: 800,
            body: mapped
              ? {
                  ok: true,
                  result: [
                    { ...rows[0], at: 0.5 },
                    { ...row, at: 4 },
                  ],
                }
              : { ok: false, error: 'Time unavailable', ref: 'E-1234' },
          };
        },
      },
    });
    await app.keyboard.press('f5');
    await app.keyboard.press('f6');
    await app.waitFor(`text:preview/badge/1.5/${rows.length}/picked/frame`);
    await app.keyboard.press('f7');
    await app.press('id:used-in');
    if (mapped) {
      // Two instances in the same parent still need a choice.
      await app.waitFor('id:used-in-parent-first');
      await app.press('id:used-in-parent-copy');
    }
    await app.keyboard.press('f6');
    await app.waitFor('text:preview/parent/' + (mapped ? 4 : 2) + '/0//');
    expect(app.shows('text:other//1.5/0/picked/frame')).toBe(true);
    expect(
      app
        .requests()
        .filter((r) => r.url.endsWith('/used_in'))
        .map((r) => [r.url, JSON.parse(r.body!)]),
    ).toEqual([
      [base + 'used_in', { composition: 'badge' }],
      [base + 'used_in', { composition: 'badge', t: 1.5 }],
      [base + 'used_in', { composition: 'parent' }],
    ]);
  });

test('an inline composition goes up on its parent clock without a timed lookup', async () => {
  const app = await open('./used-in-entry.tsx', {
    network: { ...lists, ['POST ' + base + 'timeline']: timeline, ['POST ' + base + 'used_in']: ok([]) },
  });
  await app.keyboard.press('f8');
  await app.waitFor('id:used-in');
  await app.press('id:used-in');
  await app.waitFor('text:preview/parent/1.5/0//');
  expect(
    app
      .requests()
      .filter((r) => r.url.endsWith('/used_in'))
      .map((r) => JSON.parse(r.body!)),
  ).toEqual([{ composition: 'parent' }]);
});
