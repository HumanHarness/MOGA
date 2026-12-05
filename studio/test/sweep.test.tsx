// A finger on the element list's rows, on an iPad (features/row-sweep.ts, as tab-elements.tsx uses it): a tap picks; a
// flick scrolls and previews nothing; held, then slid, the preview follows the row under the finger and nothing is
// picked, even when the finger lifts; held near the list's bottom edge, the list scrolls on.
// Touch needs the headless host as an iPad: nsh test test/sweep.test.tsx (no --target).
import { expect, open, test } from 'nsh/test';

type App = Awaited<ReturnType<typeof open>>;
const scrolled = (app: App) => Number(/scrolled (\d+)/.exec(app.texts().find((t) => t.startsWith('scrolled ')) ?? '')?.[1] ?? 0);
const said = (app: App, what: string) => app.texts().find((t) => t.startsWith(`${what} `)) ?? '';

test('a tap picks, a flick scrolls, a hold sweeps the preview along the rows and picks nothing', async () => {
  const app = await open('./sweep-entry.tsx', { width: 1180, height: 820, platform: 'ios', storage: { 'moga.ask-analytics': 'off' } });
  await app.waitFor('id:row-0', { timeout: 10000 });

  // a tap picks the row, with no preview
  await app.press('id:row-1');
  await app.waitFor('text:picked row-1', { timeout: 2000 });
  expect(said(app, 'seen')).toBe('seen none');

  // held, then slid down two rows: the preview passes over three rows, nothing more is picked
  await app.dragAndHold('id:row-2', { x: 0, y: 80 }, { hold: 500 });
  await app.wait(100);
  expect(said(app, 'seen')).toBe('seen row-2,row-3,row-4');
  expect(said(app, 'peeked')).toBe('peeked row-4');
  expect(said(app, 'picked')).toBe('picked row-1');
  await app.drop();
  await app.wait(200);
  // lifted: the preview ends and the lift picks nothing
  expect(said(app, 'peeked')).toBe('peeked none');
  expect(said(app, 'picked')).toBe('picked row-1');

  // held near the bottom edge: the list scrolls under the finger, and the preview moves on with it
  expect(scrolled(app)).toBe(0);
  await app.dragAndHold('id:row-9', { x: 0, y: 0 }, { hold: 500 });
  await app.wait(800);
  expect(scrolled(app)).toBeGreaterThan(40);
  expect(said(app, 'peeked')).not.toBe('peeked row-9');
  await app.drop();
  await app.wait(200);
  expect(said(app, 'picked')).toBe('picked row-1');

  // a flick scrolls the list back and previews nothing
  const before = scrolled(app);
  const seen = said(app, 'seen');
  await app.drag('id:row-12', { x: 0, y: 200 });
  await app.wait(600);
  expect(scrolled(app)).toBeLessThan(before);
  expect(said(app, 'seen')).toBe(seen);
  expect(said(app, 'peeked')).toBe('peeked none');
  expect(said(app, 'picked')).toBe('picked row-1');
}, 60000);
