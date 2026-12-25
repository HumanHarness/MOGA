// The app without a window (features/tray.tsx): closing the last window with exports waiting keeps the app until they are
// written, the ones still in the queue too, and then it quits; with nothing being done
// it quits at once. ./tray-agent.test.tsx is the same with an agent connected. Headless, as Linux:
// nsh test test/tray.test.tsx, against a running `moga serve` on :8790 that can render, on examples/tobs.
import { expect, open, test } from 'nsh/test';

const start = async () => {
  const app = await open('../App.tsx', {
    locale: 'en',
    width: 1440,
    height: 900,
    network: 'live',
    platform: 'linux',
    storage: {
      'moga.ask-analytics': 'off',
      'moga.settings': JSON.stringify({ ui: 'en' }),
      'moga.launcher': 'off',
      'moga.setup': 'done',
      'moga.server': 'http://127.0.0.1:8790',
    },
  });
  await app.waitFor('id:stage', { timeout: 30000 });
  return app;
};

test('tray: with nothing being done, closing the last window quits', async () => {
  const app = await start();
  await app.window('main').pressClose();
  await app.waitUntil(() => app.quit(), { timeout: 5000 });
}, 60000);

test('tray: a window brought back shows the exports still going', async () => {
  const app = await start();
  await app.press('id:rail-exports');
  await app.waitFor('id:export-offer-render-now', { timeout: 10000 });
  await app.press('id:export-offer-render-now');
  await app.waitFor('id:export-list', { timeout: 10000 });
  await app.wait(1500);
  await app.window('main').pressClose();
  await app.waitUntil(() => app.windowIds().length === 0, { timeout: 5000 });
  expect(app.quit()).toBe(false);
  await app.reopen();
  await app.waitUntil(() => app.windowIds().length === 1, { timeout: 5000 });
  await app.waitFor('id:rail-exports', { timeout: 15000 });
  await app.press('id:rail-exports');
  await app.waitFor('id:export-list', { timeout: 10000 });
  expect(app.requests().filter((r) => r.url.endsWith('/api/ops/render')).length).toBe(1);
  // stopped from the window brought back
  await app.press('id:export-stop-1');
  await app.waitUntil(() => app.requests().some((r) => r.url.endsWith('/api/ops/cancel')), { timeout: 5000 });
}, 90000);

test('tray: exports go on without a window, the waiting one too, and the app quits after them', async () => {
  const app = await start();
  await app.press('id:rail-exports');
  await app.waitFor('id:export-offer-render-now', { timeout: 10000 });
  await app.press('id:export-offer-render-now');
  await app.waitFor('id:export-list', { timeout: 10000 });
  await app.press('id:exports-render');
  await app.waitFor('id:export-start', { timeout: 5000 });
  await app.type('id:export-file', 'again');
  await app.press('id:export-start');
  await app.wait(1500);
  await app.window('main').pressClose();
  await app.waitUntil(() => app.windowIds().length === 0, { timeout: 5000 });
  expect(app.quit()).toBe(false);

  // asked to quit, it asks back; kept, both videos are written
  let asked = 0;
  app.onDialog(() => (asked++, 'Keep exporting'));
  await app.quitRequest();
  expect(asked).toBe(1);
  expect(app.quit()).toBe(false);
  await app.waitUntil(() => app.quit(), { timeout: 400000 });
  const written = app.requests().filter((r) => r.url.endsWith('/api/ops/render')).length;
  expect(written).toBe(2);
}, 500000);
