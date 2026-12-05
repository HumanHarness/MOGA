// A finger on a row that names an element (features/peek.ts), on an iPad: held, the element is outlined and nothing is
// picked; let go on the row, the row's press runs (it picks) and the outline goes; dragged off the row, the press is
// cancelled and the outline goes with the finger. The element list's rows, the toolbar's chips and the tab column's tabs
// all peek this way; element-peek.test.tsx drives them over a real stage on the web target, which has no finger.
// Touch needs the headless host as an iPad: nsh test test/peek.test.tsx (no --target).
import { expect, open, test } from 'nsh/test';

test('held, a row outlines its element; let go, it presses; dragged off, it does neither', async () => {
  const app = await open('./peek-entry.tsx', { width: 1180, height: 820, platform: 'ios', storage: { 'moga.ask-analytics': 'off' } });
  await app.waitFor('id:row', { timeout: 10000 });
  expect(app.shows('id:hovered-box')).toBe(false);

  // held still: outlined, not pressed yet
  await app.dragAndHold('id:row', { x: 0, y: 0 }, { hold: 300 });
  await app.waitFor('id:hovered-box', { timeout: 2000 });
  expect(app.shows('text:outlined demo-swatch')).toBe(true);
  expect(app.shows('text:pressed 0')).toBe(true);
  // let go on the row: its press
  await app.drop();
  await app.waitFor('text:pressed 1', { timeout: 2000 });
  await app.waitUntil(() => !app.shows('id:hovered-box'), { timeout: 2000 });

  // held, then dragged off the row: the press is cancelled, and the outline goes
  await app.dragAndHold('id:row', { x: 0, y: 300 }, { hold: 300 });
  await app.wait(200);
  await app.drop();
  await app.wait(300);
  expect(app.shows('text:pressed 1')).toBe(true);
  expect(app.shows('id:hovered-box')).toBe(false);
}, 60000);
