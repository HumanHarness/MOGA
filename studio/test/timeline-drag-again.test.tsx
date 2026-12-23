// A clip dragged again at once, held while the rows are read again with its first move (#2457): the drag goes on with
// the hand, and both moves are written, so two undos take them back one by one.
// Against a running `moga serve` on its default port with the seeded demo (node scripts/studio-seed.ts), with its track composition
// (node scripts/studio-seed.ts --tracks): nsh test --target web test/timeline-drag-again.test.tsx
import { expect, open, test } from 'nsh/test';
import { openTimeline } from './open-timeline';

const ZH = JSON.stringify({ ui: 'zh-CN' });

test('a clip dragged again at once goes on with the hand while the rows are read again, and both moves are written', async () => {
  const app = await open('../App.tsx', {
    locale: 'zh-CN',
    width: 1600,
    height: 1000,
    colorScheme: 'light',
    network: 'live',
    platform: 'macos',
    storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
  });
  await openTimeline(app, 'cut');
  // the magnet off, so the clip lands where the hand lets it go
  await app.press('id:timeline-snap');
  await app.wait(600);
  const clip = () => app.layout('id:timeline-clip-v2/title')!;
  const before = clip();
  const y = before.height / 2;
  const steps = (from: number, to: number) =>
    Array.from({ length: 10 }, (_, k) => ({ type: 'move' as const, position: { x: from + ((to - from) * (k + 1)) / 10, y } }));
  // dragged, let go, and pressed again the next frame, before the rows have the first move: held while they read it back
  const first = [{ type: 'down' as const, target: 'id:timeline-clip-v2/title', position: { x: 10, y } }, ...steps(10, 70), { type: 'up' as const }];
  const wait = first.map(() => ({ type: 'pause' as const }));
  await app.touch([
    { id: 1, actions: first },
    { id: 2, actions: [...wait, { type: 'down', target: 'id:timeline-clip-v2/title', position: { x: 10, y } }, ...steps(10, 30)] },
  ]);
  await app.wait(2500);
  await app.touch([{ id: 2, actions: [...steps(30, 50), { type: 'up' }] }]);
  await app.wait(2500);
  expect(Math.abs(clip().x - (before.x + 100))).toBeLessThan(8);
  await app.keyboard.press('mod+z');
  await app.wait(2000);
  expect(Math.abs(clip().x - (before.x + 60))).toBeLessThan(8);
  await app.keyboard.press('mod+z');
  await app.wait(2000);
  expect(Math.abs(clip().x - before.x)).toBeLessThan(2);
  await app.press('id:timeline-snap');
  await app.wait(400);
}, 120000);
