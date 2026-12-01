// Moving a panel shows where it will land before it does: while its header is dragged, each place it can go is drawn
// as the room it would take, the one under the pointer fills in and says so, and the panel follows as a chip.
// The preview and the timeline are panels like the others: an icon and a title on top, hidden from the rail.
// Holding a drag needs the headless host: nsh test test/dock.test.tsx (no --target). The pictures come from
// dockshot.test.tsx on the web target.
import { expect, open, test } from 'nsh/test';

test('drop indicator and panel headers', async () => {
  const app = await open('../App.tsx', { width: 1440, height: 900, network: 'live' });
  await app.waitFor('id:part-intro-kicker', { timeout: 20000 });
  expect(app.shows('id:handle-preview')).toBe(true);
  expect(app.shows('id:handle-timeline')).toBe(true);
  // mid-drag: the three places, the right one lit, the chip under the pointer
  await app.press('id:rail-library');
  await app.waitFor('id:panel-library');
  await app.dragAndHold('id:handle-library', { x: 1100, y: 100 });
  await app.waitFor('id:drop-right', { timeout: 3000 });
  expect(app.shows('id:drop-left') && app.shows('id:drop-bottom')).toBe(true);
  await app.waitFor('id:drop-right >> text:松开，素材放在右边', { timeout: 3000 });
  expect(app.shows('id:drag-chip')).toBe(true);
  await app.drop();
  await app.wait(500);
  expect(app.shows('id:drop-right')).toBe(false);
  expect(app.layout('id:panel-library')!.x).toBeGreaterThan(900);
  // back to the left for the next run
  await app.drag('id:handle-library', { x: -1100, y: 0 });
  await app.wait(300);
  // the timeline hides from the rail and from its own header; the preview from its header
  await app.press('id:rail-timeline');
  await app.wait(300);
  expect(app.shows('id:timeline')).toBe(false);
  await app.press('id:rail-timeline');
  await app.waitFor('id:timeline');
  await app.press('id:handle-preview');
  await app.wait(300);
  expect(app.shows('id:stage')).toBe(false);
  await app.press('id:rail-preview');
  await app.waitFor('id:stage');
}, 90000);
