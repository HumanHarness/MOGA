import { expect, open, test } from 'nsh/test';

test('zooming the play bar preserves the frame room and projects baked seconds into the visible time', async () => {
  const app = await open('./bake-zoom-entry.tsx', { width: 800, height: 500, storage: { 'moga.ask-analytics': 'off' } });
  await app.waitFor('id:playbar');
  await app.keyboard.press('f4');
  await app.keyboard.press('f5');
  await app.waitFor('id:playbar-buffered');
  await app.keyboard.press('f9');
  expect(app.shows('id:playbar-buffered')).toBe(true);
  const room = app.layout('id:frame-room')!;
  const bar = app.layout('id:playbar')!;
  await app.keyboard.press('f6');
  await app.waitFor('id:playbar-zoom');
  expect(app.layout('id:frame-room')!.height).toBe(room.height);
  const full = app.layout('id:playbar-buffered')!;
  expect(full.x).toBe(bar.x);
  expect(full.width).toBe(bar.width);
  await app.keyboard.press('f7');
  expect(Math.abs(app.layout('id:playbar-buffered')!.width - bar.width / 2)).toBeLessThan(1);
  await app.keyboard.press('f8');
  expect(app.shows('id:playbar-buffered')).toBe(false);
  await app.keyboard.press('f10');
  expect(app.shows('id:playbar-zoom')).toBe(false);
  expect(app.shows('id:playbar-buffered')).toBe(true);
  expect(app.layout('id:frame-room')!.height).toBe(room.height);
  await app.keyboard.press('f11');
  await app.keyboard.press('f9');
  expect(app.shows('id:note-span-from')).toBe(true);
  expect(app.shows('id:note-span-to')).toBe(true);
  expect(app.shows('id:playbar-range')).toBe(false);
  expect(app.shows('id:playbar-buffered')).toBe(true);
});

test('the overview keeps the playhead and range on the whole clock while its window moves', async () => {
  const app = await open('./bake-zoom-entry.tsx', { width: 800, height: 500 });
  await app.waitFor('id:playbar');
  await app.keyboard.press('f6');
  await app.waitFor('id:playbar-zoom-bar');
  const box = (id: string) => app.layout(`id:playbar-zoom-${id}`)!;
  const bar = box('bar');
  expect(app.shows('id:playbar-zoom-start')).toBe(false);
  expect(app.shows('id:playbar-zoom-end')).toBe(false);
  expect(box('playhead').x).toBe(bar.x);
  await app.keyboard.press('f1');
  expect(app.shows('id:playbar-zoom-start')).toBe(true);
  expect(app.shows('id:playbar-zoom-end')).toBe(false);
  await app.keyboard.press('f11');
  expect(app.shows('id:playbar-zoom-played')).toBe(false);
  const playhead = box('playhead');
  expect(playhead.height).toBeGreaterThan(box('pill').height * 2);
  for (const [id, t] of [
    ['start', 5],
    ['playhead', 10],
    ['end', 15],
  ] as const) {
    const mark = box(id);
    expect(mark.height).toBe(playhead.height);
    expect(mark.width).toBe(playhead.width);
    expect(mark.y).toBe(playhead.y);
    expect(Math.abs(mark.y + mark.height / 2 - bar.y - bar.height / 2)).toBeLessThan(1);
    expect(Math.abs(mark.x + mark.width / 2 - bar.x - (bar.width * t) / (20 - 1 / 30))).toBeLessThan(1);
  }
  const pill = box('pill').x;
  await app.drag('id:playbar-zoom-playhead', { x: bar.width / 4, y: 0 });
  expect(box('pill').x).toBeGreaterThan(pill + bar.width / 8);
  expect(box('playhead').x).toBe(playhead.x);
  // A one-frame range at the left edge has both ends and the playhead at almost the same x.
  await app.keyboard.press('f2');
  expect(box('start').x).toBe(bar.x);
  expect(box('playhead').x).toBe(bar.x);
  expect(box('start').y).toBe(box('playhead').y);
  expect(box('end').y).toBe(box('playhead').y);
  await app.keyboard.press('f12');
  await app.keyboard.press('f3');
  expect(box('end').x + box('end').width).toBe(bar.x + bar.width);
  expect(box('playhead').x + box('playhead').width).toBe(bar.x + bar.width);
});
