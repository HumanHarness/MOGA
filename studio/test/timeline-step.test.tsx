// Every clip of a track composition is reached from the keyboard (#2439, docs/decisions/timeline.md §7.6): under MOGA's
// keys Ctrl/⌘+← → step the pick along a track and Alt+↑ ↓ to the nearest clip on the track above or below, and each
// clip tells a screen reader its name, track and time, and whether it is picked.
// Against `moga serve --project <a copy of examples/tobs with engine/fixture/source/tracks.tsx as compositions/tracks.tsx>`
// on its default port: nsh test --target web test/timeline-step.test.tsx
import { expect, open, test } from 'nsh/test';

const SERVER = process.env.MOGA_SERVER ?? 'http://127.0.0.1:8790';
const EN = JSON.stringify({ ui: 'en' });
const MOGA_KEYS = JSON.stringify({ tracks: 'moga' });

test('the keys step the pick from clip to clip and track to track, and each clip says what it is', async () => {
  const app = await open('../App.tsx', {
    locale: 'en',
    width: 1600,
    height: 1000,
    network: 'live',
    storage: { 'moga.server': SERVER, 'moga.keys.presets': MOGA_KEYS, 'moga.ask-analytics': 'off', 'moga.settings': EN, 'moga.launcher': 'off' },
  });
  await app.waitFor('id:rail-chat', { timeout: 60000 });
  await app.keyboard.press('mod+k');
  await app.type('id:palette-input', 'tracks');
  await app.waitFor('id:palette-row-composition:tracks', { timeout: 5000 });
  await app.press('id:palette-row-composition:tracks');
  await app.press('id:rail-timeline');
  await app.waitFor('id:timeline-clip-main/shot-b', { timeout: 10000 });
  if (app.shows('id:error-notice-close')) await app.press('id:error-notice-close');
  const picked = (id: string) => app.accessibility(`id:timeline-clip-${id}`)?.selected === true;
  const step = async (keys: string, id: string) => {
    await app.keyboard.press(keys);
    await app.waitUntil(() => picked(id), { timeout: 3000 });
  };

  // a clip is named by what a person reads on it, its track and its time
  const label = app.accessibility('id:timeline-clip-main/shot-b')?.label ?? '';
  expect(label).toContain('shot-b');
  expect(label).toContain('track 1');
  expect(label).toContain('6 to 9 seconds');
  expect(picked('main/shot-b')).toBe(false);

  // nothing picked: from the playhead on track 1, then along it; past its last clip the pick stays
  await step('mod+right', 'main/shot-a');
  await step('mod+right', 'main/shot-b');
  await app.keyboard.press('mod+right');
  await app.wait(300);
  expect(picked('main/shot-b')).toBe(true);
  // up to the clip on the track above nearest it (the card ends where shot-b starts), back along that track, and down
  await step('alt+up', 'titles/card');
  expect(picked('main/shot-b')).toBe(false);
  await step('mod+left', 'titles/title');
  await step('alt+down', 'main/shot-a');
  await step('mod+left', 'main/shot-a');
});
