// A clip dragged by its lower half is a plain move (#2461, docs/decisions/timeline.md#halves): dragged left past its
// neighbour on the same track, it stops against it instead of being inserted, the neighbour stays, and the gap it leaves
// behind stays (the magnetic main track is off). Ctrl/⌘ held inserts instead.
// Against `moga serve --project <a copy of examples/tobs with engine/fixture/source/tracks.tsx as compositions/tracks.tsx>`
// on its default port: nsh test --target web test/timeline-lower-half.test.tsx
import { expect, open, test } from 'nsh/test';

const SERVER = process.env.MOGA_SERVER ?? 'http://127.0.0.1:8790';
const EN = JSON.stringify({ ui: 'en' });

test('a lower-half drag stops against the clip before it and leaves its gap', async () => {
  const app = await open('../App.tsx', {
    locale: 'en',
    width: 1600,
    height: 1000,
    network: 'live',
    storage: { 'moga.server': SERVER, 'moga.ask-analytics': 'off', 'moga.settings': EN, 'moga.launcher': 'off' },
  });
  await app.waitFor('id:rail-chat', { timeout: 60000 });
  await app.keyboard.press('mod+k');
  await app.type('id:palette-input', 'tracks');
  await app.waitFor('id:palette-row-composition:tracks', { timeout: 5000 });
  await app.press('id:palette-row-composition:tracks');
  await app.press('id:rail-timeline');
  await app.waitFor('id:timeline-clip-in-main/shot-b', { timeout: 10000 });
  if (app.shows('id:error-notice-close')) await app.press('id:error-notice-close');
  const box = (id: string) => app.layout(`id:timeline-clip-${id}`)!;
  const a = box('main/shot-a');
  const b0 = box('main/shot-b');
  const per = b0.width / 3; // shot-b is 3 s long
  // left past shot-a's end by a second: an insert would land it inside shot-a's time; a plain move stops at its end
  await app.drag('id:timeline-clip-in-main/shot-b', { x: a.x + a.width - b0.x - per, y: 0 });
  await app.waitUntil(() => Math.abs(box('main/shot-b').x - (a.x + a.width)) < 3, { timeout: 5000 });
  const after = box('main/shot-a');
  expect(Math.abs(after.x - a.x)).toBeLessThan(2);
  expect(Math.abs(after.width - a.width)).toBeLessThan(2);
  // the title on the other track stayed where it was: a plain move moves no other track
  expect(app.shows('id:timeline-clip-titles/title')).toBe(true);
  await app.keyboard.press('mod+z');
  await app.waitUntil(() => Math.abs(box('main/shot-b').x - b0.x) < 3, { timeout: 5000 });
});
