// A number field dragged across steps its value; carried above the field ten times as fast, below it a tenth, and the
// value goes on from where it is when the speed changes.
//   nsh test test/drag-speed.test.tsx
import { expect, open, test } from 'nsh/test';
import { speedAt } from '../ui/scrub';

test('the speed changes past 32 points and back within 24', () => {
  expect([0, 32, 33, -32, -33].map((up) => speedAt(up, 1))).toEqual([1, 1, 10, 1, 0.1]);
  // between the two lines it keeps the speed it has
  expect([speedAt(28, 10), speedAt(24, 10), speedAt(-28, 0.1), speedAt(-24, 0.1)]).toEqual([10, 1, 0.1, 1]);
  // straight from one side to the other
  expect([speedAt(-40, 10), speedAt(40, 0.1)]).toEqual([0.1, 10]);
});

test('carried up it goes faster, down finer, and never jumps', async () => {
  const app = await open('./drag-speed-entry.tsx', { width: 360, height: 260, colorScheme: 'light' });
  await app.waitFor('id:field', { timeout: 10000 });
  const said = () => {
    const [, at, biggest] = /at (\S+) biggest (\S+)/.exec(app.texts().find((s) => s.startsWith('at ')) ?? '') ?? [];
    return { at: Number(at), biggest: Number(biggest) };
  };
  const move = (x: number, y: number) => ({ type: 'move' as const, position: { x, y } });
  const line = (x: number, y: number) => Array.from({ length: 20 }, (_, k) => move(x + k + 1, y));
  const drag = (moves: ReturnType<typeof move>[]) =>
    app.touch([{ id: 1, actions: [{ type: 'down', target: 'id:field', position: { x: 20, y: 14 } }, ...moves, { type: 'up' }] }]);
  // 20 across beside the press, then straight up: the speed changes and the value stays
  await drag([...line(20, 14), ...Array.from({ length: 60 }, (_, k) => move(40, 14 - k))]);
  await app.waitUntil(() => said().at === 520, { timeout: 3000 });
  expect(said().biggest).toBeLessThan(4);
  // 20 across above it: ten a point
  await drag([...line(20, 14), move(40, -40), ...line(40, -40)]);
  await app.waitUntil(() => said().at === 740, { timeout: 3000 });
  // 20 across below it: a tenth a point
  await drag([...line(20, 14), move(40, 70), ...line(40, 70)]);
  await app.waitUntil(() => said().at === 762, { timeout: 3000 });
}, 60000);
