// The app without a window while an agent is connected to its serve (features/tray.tsx): closing the last window keeps it,
// and asked to show itself it opens a window on the project it had. Headless, as Linux:
// nsh test test/tray-agent.test.tsx, against a running `moga serve` on :8790 on examples/tobs with an MCP session open
// (an `initialize` posted to /p/<id>/mcp, and not deleted).
import { expect, open, test } from 'nsh/test';

test('tray: with an agent connected the app stays, and comes back on its project', async () => {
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
  await app.window('main').pressClose();
  await app.waitUntil(() => app.windowIds().length === 0, { timeout: 5000 });
  await app.wait(6000);
  expect(app.quit()).toBe(false);

  await app.reopen();
  await app.waitUntil(() => app.windowIds().some((id) => id.startsWith('project-')), { timeout: 5000 });
  await app.waitFor('id:stage', { timeout: 15000 });
}, 60000);
