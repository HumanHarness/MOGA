// Clicking controls in the preview's lower half (clock input, unit switch, loop, undo) acts on the control alone
// and never triggers preview-below's tap-to-play; clicking empty space there still toggles playback.
// nsh test test/preview-below-controls.test.tsx (and --target web), against a freshly seeded demo (node scripts/studio-seed.ts).
import { expect, open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });

test('clicking controls in preview-below does not trigger playback; clicking empty space still does', async () => {
  const app = await open('../App.tsx', {
    width: 1440,
    height: 900,
    network: 'live',
    platform: 'macos',
    locale: 'zh-CN',
    storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
  });
  await app.waitFor('id:stage-frame', { timeout: 20000 });
  const playingNow = () => app.shows('label:暂停');
  expect(playingNow()).toBe(false);

  // Clicking the clock input, typing a time, and submitting must not start playback.
  await app.press('id:clock');
  await app.wait(300);
  expect(playingNow()).toBe(false);
  await app.clear('id:clock');
  await app.type('id:clock', '2');
  await app.submit('id:clock');
  await app.wait(300);
  expect(playingNow()).toBe(false);

  // Clicking other buttons in the lower row (unit toggle, loop, undo) must not start playback.
  for (const id of ['id:clock-unit', 'id:clock-unit', 'id:loop', 'id:loop', 'id:playbar-undo']) {
    await app.press(id);
    await app.wait(250);
    expect(playingNow()).toBe(false);
  }

  // Empty space in preview-below (left padding of the lower area) still toggles play/pause.
  const below = app.layout('id:preview-below')!;
  const empty = { x: 8, y: below.height / 2 };
  await app.touch([{ id: 1, actions: [{ type: 'down', target: 'id:preview-below', position: empty }, { type: 'up' }] }]);
  await app.waitUntil(playingNow, { timeout: 3000 });
  await app.touch([{ id: 2, actions: [{ type: 'down', target: 'id:preview-below', position: empty }, { type: 'up' }] }]);
  await app.waitUntil(() => !playingNow(), { timeout: 3000 });
}, 60000);
