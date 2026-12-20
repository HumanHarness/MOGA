// Playhead-follows-edge-trim toggle on the timeline panel header (#2310): defaults to off in both layer and track
// compositions (dragging an edge trims without moving the playhead), clicking the header toggle or tapping its shortcut
// (D) switches it on/off, and holding it temporarily flips follow state.
// Against a running `moga serve` on its default port with the demo seeded with `--tracks`:
//   nsh test --target web test/timeline-edge-follow.test.tsx
import { expect, open, test } from 'nsh/test';

const SERVER = process.env.MOGA_SERVER ?? 'http://127.0.0.1:8790';
const ZH = JSON.stringify({ ui: 'zh-CN' });
const STORAGE = { 'moga.server': SERVER, 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' };

test('timeline header edge-follow toggle defaults off and toggles by click and shortcut in layer and track compositions', async () => {
  const app = await open('../App.tsx', {
    locale: 'zh-CN',
    width: 1600,
    height: 1000,
    colorScheme: 'light',
    network: 'live',
    storage: STORAGE,
  });
  await app.waitFor('id:rail-timeline', { timeout: 30000 });
  await app.press('id:rail-timeline');
  await app.waitFor('id:timeline-edge-follow', { timeout: 10000 });

  // Layer composition (teaser): default OFF
  expect(app.accessibility('id:timeline-edge-follow')?.selected ?? false).toBe(false);

  // Header button click toggles ON and OFF
  await app.press('id:timeline-edge-follow');
  await app.waitUntil(() => app.accessibility('id:timeline-edge-follow')?.selected === true, { timeout: 3000 });
  await app.press('id:timeline-edge-follow');
  await app.waitUntil(() => (app.accessibility('id:timeline-edge-follow')?.selected ?? false) === false, { timeout: 3000 });

  // Shortcut single tap (D) toggles ON and OFF
  await app.keyboard.press('d');
  await app.waitUntil(() => app.accessibility('id:timeline-edge-follow')?.selected === true, { timeout: 3000 });
  await app.keyboard.press('d');
  await app.waitUntil(() => (app.accessibility('id:timeline-edge-follow')?.selected ?? false) === false, { timeout: 3000 });

  // Switch to track composition (cut): toggle is also shown in header and stays OFF by default
  await app.keyboard.press('mod+k');
  await app.type('id:palette-input', 'cut');
  await app.waitFor('id:palette-row-composition:cut', { timeout: 5000 });
  await app.press('id:palette-row-composition:cut');
  await app.waitFor('id:timeline-clip-v1/shot-a', { timeout: 10000 });
  expect(app.accessibility('id:timeline-edge-follow')?.selected ?? false).toBe(false);

  // Shortcut tap (D) works in track composition too
  await app.keyboard.press('d');
  await app.waitUntil(() => app.accessibility('id:timeline-edge-follow')?.selected === true, { timeout: 3000 });
  await app.keyboard.press('d');
  await app.waitUntil(() => (app.accessibility('id:timeline-edge-follow')?.selected ?? false) === false, { timeout: 3000 });
}, 120000);
